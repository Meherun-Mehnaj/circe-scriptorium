'use strict';
const vscode = require('vscode');
const crypto = require('crypto');
const pdfio = require('./lib/pdfio.js');
const html = require('./lib/html.js');
const { Library } = require('./lib/library.js');
const { Citer } = require('./lib/cite.js');
const { PaperAdder } = require('./lib/addpaper.js');
const { sanitize } = require('./media/shared.js');

const VIEW_TYPE = 'circe.editor';
const { fs } = vscode.workspace;

/** An open PDF: the bytes to render (without our marks) and the marks on top of them. */
class CirceDocument {
  constructor(uri) {
    this.uri = uri;
    this.marks = new Map();
    this.panels = new Set();
    this.ready = new Set(); // panels whose page is running
    this.view = new Uint8Array();
    this.locked = ''; // why this file can't be saved, if it can't
    this.mtime = 0;
    this.saved = '';
    this.disposables = [];
  }

  list() { return [...this.marks.values()].sort((a, b) => a.z - b.z); }
  get dirty() { return JSON.stringify(this.list()) !== this.saved; }

  setMarks(marks) { this.marks = new Map(marks.map((m) => [m.id, m])); }

  /** Read the file. With keepMarks, only the pages are refreshed and unsaved marks stay. */
  async read(keepMarks = false) {
    const bytes = await fs.readFile(this.uri);
    this.mtime = (await fs.stat(this.uri)).mtime;
    let marks = [];
    try {
      const opened = await pdfio.open(bytes);
      this.view = opened.view;
      this.locked = '';
      marks = opened.marks;
    } catch (err) {
      this.view = bytes;
      this.locked = /encrypted/i.test(String(err))
        ? 'This PDF is encrypted, so marks can\'t be saved into it. It is open for reading only.'
        : `This PDF can't be edited (${err.message || err}). It is open for reading only.`;
    }
    this.saved = JSON.stringify(marks);
    if (!keepMarks) this.setMarks(marks);
  }

  apply(changes, side) {
    for (const c of changes) {
      if (c[side]) this.marks.set(c.id, c[side]);
      else this.marks.delete(c.id);
    }
  }

  post(message, except) {
    for (const p of this.panels) if (p !== except) p.webview.postMessage(message);
  }

  loadMessage() {
    return { type: 'load', name: this.uri.path.split('/').pop(), data: new Uint8Array(this.view), marks: this.list(), locked: this.locked };
  }

  dispose() { this.disposables.forEach((d) => d.dispose()); }
}

class CirceEditor {
  constructor(context) {
    this.context = context;
    this.changed = new vscode.EventEmitter();
    this.onDidChangeCustomDocument = this.changed.event;
    this.docs = new Map(); // open PDFs by address
    this.wanted = new Map(); // a mark to show once its PDF is open
  }

  async openCustomDocument(uri, { backupId }) {
    const doc = new CirceDocument(uri);
    await doc.read();
    if (backupId) {
      const backup = JSON.parse(Buffer.from(await fs.readFile(vscode.Uri.parse(backupId))).toString('utf8'));
      doc.setMarks(backup.map(sanitize).filter(Boolean));
    }
    this.watch(doc);
    const key = uri.toString();
    this.docs.set(key, doc);
    doc.disposables.push({ dispose: () => { this.docs.delete(key); this.library.touch(doc); } });
    return doc;
  }

  // Reload when something else rewrites the file, for example a LaTeX build.
  watch(doc) {
    const folder = vscode.Uri.joinPath(doc.uri, '..');
    const file = doc.uri.path.split('/').pop().replace(/[[\]{}*?]/g, '?');
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, file), false, false, true);
    let timer;
    const onChange = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          if (doc.saving || (await fs.stat(doc.uri)).mtime === doc.mtime) return;
          await doc.read(doc.dirty);
          doc.post(doc.loadMessage());
          this.library.touch(doc);
        } catch { /* mid-write or deleted: the next event will catch up */ }
      }, 400);
    };
    doc.disposables.push(watcher, watcher.onDidChange(onChange), watcher.onDidCreate(onChange), { dispose: () => clearTimeout(timer) });
  }

  resolveCustomEditor(doc, panel) {
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const { webview } = panel;
    webview.options = { enableScripts: true, localResourceRoots: [media] };
    doc.panels.add(panel);
    panel.onDidDispose(() => { doc.panels.delete(panel); doc.ready.delete(panel); });
    const visits = `visits:${doc.uri}`;

    webview.onDidReceiveMessage((msg) => {
      switch (msg.type) {
        case 'ready':
          webview.postMessage({ ...doc.loadMessage(), prefs: this.context.globalState.get('prefs'), visits: this.context.workspaceState.get(visits) });
          doc.ready.add(panel);
          this.deliver(doc, panel);
          break;
        case 'edit':
          this.edit(doc, panel, msg);
          break;
        case 'prefs':
          this.context.globalState.update('prefs', msg.prefs);
          this.library.post({ type: 'look', ui: msg.prefs.ui });
          break;
        case 'command':
          if (msg.command === 'circe.library') vscode.commands.executeCommand(msg.command, doc.uri);
          if (['undo', 'redo', 'workbench.action.files.save'].includes(msg.command)) vscode.commands.executeCommand(msg.command);
          break;
        case 'visit':
          this.context.workspaceState.update(visits, { ...this.context.workspaceState.get(visits), [msg.id]: msg.times });
          break;
        case 'saveImages':
          saveImages(doc.uri, msg.images).catch((err) => vscode.window.showErrorMessage(`Circe: ${err.message}`));
          break;
        case 'exportNotebook':
          exportNotebook(doc.uri, msg).catch((err) => vscode.window.showErrorMessage(`Circe: ${err.message}`));
          break;
        case 'cite':
          this.citer.cite(msg, (text) => webview.postMessage({ type: 'say', text })).catch((err) => vscode.window.showErrorMessage(`Circe: ${err.message}`));
          break;
        case 'error':
          vscode.window.showErrorMessage(`Circe: ${msg.message}`);
          break;
      }
    });
    webview.html = html({
      base: webview.asWebviewUri(media).toString(),
      csp: webview.cspSource,
      nonce: crypto.randomBytes(16).toString('hex'),
    });
  }

  /** Open a PDF and, if given, show one of its marks, or a spot: { page, quads }. */
  async goTo(uri, id, spot) {
    const key = uri.toString();
    if (id || spot) this.wanted.set(key, { id, spot });
    const open = [...(this.docs.get(key)?.panels ?? [])][0];
    if (open) open.reveal();
    else await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE, spot ? vscode.ViewColumn.Beside : undefined); // keep what is being read next to it
    const doc = this.docs.get(key);
    if (doc && open && doc.ready.has(open)) this.deliver(doc, open);
  }

  deliver(doc, panel) {
    const key = doc.uri.toString();
    const wanted = this.wanted.get(key);
    this.wanted.delete(key);
    if (wanted) panel.webview.postMessage({ type: 'goto', ...wanted });
  }

  edit(doc, panel, { label, changes }) {
    doc.apply(changes, 'after');
    this.library.touch(doc);
    doc.post({ type: 'patch', changes, side: 'after' }, panel);
    const step = (side) => () => {
      doc.apply(changes, side);
      doc.post({ type: 'patch', changes, side });
      this.library.touch(doc);
    };
    this.changed.fire({ document: doc, label, undo: step('before'), redo: step('after') });
  }

  async saveTo(doc, target) {
    if (doc.locked) throw new Error(doc.locked);
    // Always start from what is on disk now, so a file rebuilt in the meantime isn't rolled back.
    const { bytes, lost } = await pdfio.write(await fs.readFile(doc.uri), doc.list());
    await fs.writeFile(target, bytes);
    if (lost) vscode.window.showWarningMessage(`Circe: ${lost} mark(s) were dropped because their page no longer exists.`);
  }

  async saveCustomDocument(doc) {
    doc.saving = true;
    try {
      const snapshot = JSON.stringify(doc.list());
      await this.saveTo(doc, doc.uri);
      doc.saved = snapshot;
      doc.mtime = (await fs.stat(doc.uri)).mtime;
      await this.library.saved(doc);
    } finally {
      doc.saving = false;
    }
  }

  saveCustomDocumentAs(doc, target) { return this.saveTo(doc, target); }

  async revertCustomDocument(doc) {
    await doc.read();
    doc.post(doc.loadMessage());
    this.library.touch(doc);
  }

  async backupCustomDocument(doc, { destination }) {
    await fs.writeFile(destination, Buffer.from(JSON.stringify(doc.list()), 'utf8'));
    return { id: destination.toString(), delete: () => fs.delete(destination).then(undefined, () => {}) };
  }
}

function exportNotebook(pdf, msg) {
  const title = pdf.path.split('/').pop().replace(/\.pdf$/i, '');
  return exportMarkdown(vscode.Uri.joinPath(pdf, '..', `${title} notebook.md`), title, msg);
}

/** Ask where to write Markdown, with its pictures in a folder beside it. */
async function exportMarkdown(defaultUri, title, { markdown, files }) {
  const uri = await vscode.window.showSaveDialog({ defaultUri, filters: { Markdown: ['md'] } });
  if (!uri) return;
  const folder = `${uri.path.split('/').pop().replace(/\.md$/i, '')} files`;
  for (const { name, data } of files) await fs.writeFile(vscode.Uri.joinPath(uri, '..', folder, name), data);
  const text = markdown.replaceAll('{{files}}', encodeURIComponent(folder)).replace('{{title}}', () => title);
  await fs.writeFile(uri, Buffer.from(text, 'utf8'));
  await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.Beside });
}

/** Save screenshots, next to the PDF by default: one through a save dialog, several into a folder. */
async function saveImages(pdf, images) {
  const folder = vscode.Uri.joinPath(pdf, '..');
  const base = pdf.path.split('/').pop().replace(/\.pdf$/i, '');
  const free = async (dir, page) => {
    for (let n = 1; ; n++) {
      const uri = vscode.Uri.joinPath(dir, `${base} p${page} part ${n}.png`);
      try { await fs.stat(uri); } catch { return uri; }
    }
  };
  if (images.length === 1) {
    const uri = await vscode.window.showSaveDialog({ defaultUri: await free(folder, images[0].page), filters: { PNG: ['png'] } });
    if (uri) await fs.writeFile(uri, images[0].data);
    return;
  }
  const picked = await vscode.window.showOpenDialog({
    defaultUri: folder, canSelectFolders: true, canSelectFiles: false, openLabel: `Save ${images.length} Screenshots Here`,
  });
  if (!picked) return;
  for (const { page, data } of images) await fs.writeFile(await free(picked[0], page), data);
  vscode.window.showInformationMessage(`Saved ${images.length} screenshots.`);
}

function activeUri() {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input && input.uri;
}

function activate(context) {
  const editor = new CirceEditor(context);
  editor.citer = new Citer(context);
  const library = new Library(context, editor, exportMarkdown);
  editor.library = library;
  const adder = new PaperAdder(context, library, (uri) => vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE));
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, editor, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true,
    }),
    vscode.commands.registerCommand('circe.open', async (uri) => {
      uri = uri || activeUri();
      if (!uri) {
        const picked = await vscode.window.showOpenDialog({ filters: { PDF: ['pdf'] } });
        if (!picked) return;
        [uri] = picked;
      }
      await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
    }),
    vscode.commands.registerCommand('circe.library', (near) => library.show(near instanceof vscode.Uri ? near : undefined)),
    vscode.commands.registerCommand('circe.addPaper', (from) => adder.add(from === 'library').catch((err) => vscode.window.showErrorMessage(`Circe: ${err.message}`))),
    vscode.commands.registerCommand('circe.makeDefault', async () => {
      const config = vscode.workspace.getConfiguration('workbench');
      const current = config.inspect('editorAssociations')?.globalValue || {};
      await config.update('editorAssociations', { ...current, '*.pdf': VIEW_TYPE }, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage('PDFs now open in Circe.');
    }),
  );
}

module.exports = { activate };
