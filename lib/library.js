'use strict';
// The Research Library: one window over every PDF in the workspace. It shows a map of how papers
// relate, all notebook cards together, and papers side by side.

const vscode = require('vscode');
const crypto = require('crypto');
const pdfio = require('./pdfio.js');
const page = require('./boardhtml.js');
const { squash } = require('./bibtex.js');

const { fs } = vscode.workspace;
const VIEW_TYPE = 'circe.library';
const MAP_FILE = 'circe-map.json';
const CACHE_VERSION = 1;

/** What the Library needs of a paper's marks: everything with words or a picture. */
function digest(marks) {
  return marks
    .filter((m) => (m.kind === 'block'
      ? m.type !== 'sticker' && (m.text || m.title || m.latex || m.quote || m.image)
      : m.comment || (m.kind === 'text' && m.text)))
    .map(({ id, kind, type, tag, title, text, latex, quote, image, stops, comment, refs, source, page: on, created, z }) =>
      ({ id, kind, type, tag, title, text, latex, quote, image, stops, comment, refs, page: source ? source.page : on, created, z }));
}

/** The map file can come from anyone who shares the folder, so only take what fits. */
function cleanMap(raw) {
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []).filter((x) => x && typeof x === 'object');
  const key = (v) => typeof v === 'string' && v.length > 0 && v.length < 2000;
  const place = (v) => Number.isFinite(v) && Math.abs(v) < 1e6;
  return {
    nodes: list(raw.nodes, 5000).filter((n) => key(n.key) && place(n.x) && place(n.y)).map(({ key: k, x, y }) => ({ key: k, x, y })),
    links: list(raw.links, 20000).filter((l) => key(l.id) && key(l.from) && key(l.to) && typeof l.label === 'string')
      .map(({ id, from, to, label }) => ({ id, from, to, label: label.slice(0, 200) })),
    comparisons: list(raw.comparisons, 2000).filter((c) => Array.isArray(c.papers) && c.papers.every(key) && typeof c.text === 'string')
      .map(({ papers, text }) => ({ papers: papers.slice(0, 4), text: text.slice(0, 100000) })),
    // Pairs as "from\nto": connected automatically before (so that a deleted arrow stays away), and gaps that were dismissed.
    ...(Array.isArray(raw.seen) ? { seen: raw.seen.filter(key).slice(0, 50000) } : {}),
    ...(Array.isArray(raw.notGaps) ? { notGaps: raw.notGaps.filter(key).slice(0, 20000) } : {}),
  };
}

class Library {
  /** @param editor the PDF editor: `docs` are the open PDFs, `goTo(uri, id)` shows a mark */
  constructor(context, editor, exportMarkdown) {
    this.context = context;
    this.editor = editor;
    this.exportMarkdown = exportMarkdown;
    this.papers = new Map(); // key -> uri
    this.panel = null;
    this.cache = null;
    this.mapText = '';
    this.mapBroken = false;
    this.mapLoads = 0;
    this.saving = Promise.resolve();
    context.subscriptions.push(vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      deserializeWebviewPanel: async (panel) => this.attach(panel),
    }));
  }

  show(near) {
    this.near = near || this.near;
    if (this.panel) { this.panel.reveal(); return; }
    this.attach(vscode.window.createWebviewPanel(VIEW_TYPE, 'Research Library', vscode.ViewColumn.Active, { retainContextWhenHidden: true }));
  }

  /** The folder whose papers are shown: the workspace, or the folder of the PDF it was opened from. */
  get root() {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (folder) return folder.uri;
    const pdf = this.near || [...this.editor.docs.values()][0]?.uri;
    return pdf && vscode.Uri.joinPath(pdf, '..');
  }

  keyOf(uri) {
    if (vscode.workspace.getWorkspaceFolder(uri)) return vscode.workspace.asRelativePath(uri);
    return uri.path.slice(this.root.path.replace(/\/$/, '').length + 1);
  }

  attach(panel) {
    this.panel = panel;
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const { webview } = panel;
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'icon.png');
    webview.options = { enableScripts: true, localResourceRoots: [media] };
    webview.onDidReceiveMessage((msg) => this.receive(msg).catch((err) => vscode.window.showErrorMessage(`Circe: ${err.message}`)));

    let timer;
    const rescan = () => { clearTimeout(timer); timer = setTimeout(() => this.scan().catch(() => {}), 800); };
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.pdf');
    const listeners = [watcher, watcher.onDidCreate(rescan), watcher.onDidDelete(rescan), watcher.onDidChange(rescan)];
    panel.onDidDispose(() => {
      clearTimeout(timer);
      listeners.forEach((l) => l.dispose());
      this.panel = null;
    });
    webview.html = page({
      base: webview.asWebviewUri(media).toString(), csp: webview.cspSource, nonce: crypto.randomBytes(16).toString('hex'),
    });
  }

  post(message) { this.panel?.webview.postMessage(message); }

  async receive(msg) {
    const uri = this.papers.get(msg.key);
    switch (msg.type) {
      case 'ready':
        this.post({ type: 'look', ui: this.context.globalState.get('prefs')?.ui || 'auto' });
        await this.loadMap();
        await this.scan();
        break;
      case 'open':
        if (uri) await this.editor.goTo(uri, msg.id, msg.spot);
        break;
      case 'read': { // the page asks for a paper to find its title and references
        let data = null;
        // A plain Uint8Array: a Buffer would not arrive as bytes.
        try { if (uri) data = new Uint8Array(await fs.readFile(uri)); } catch { /* gone in the meantime */ }
        this.post({ type: 'bytes', key: msg.key, data });
        break;
      }
      case 'facts': {
        const entry = uri && this.cache[uri.toString()];
        if (!entry) break;
        Object.assign(entry, msg.facts);
        this.saveCache();
        break;
      }
      case 'map':
        this.saving = this.saving.then(() => this.saveMap(msg.map, msg.loads)).catch((err) => vscode.window.showErrorMessage(`Circe: the map could not be saved (${err.message}).`));
        break;
      case 'export':
        await this.exportMarkdown(vscode.Uri.joinPath(this.root, `${msg.title}.md`), msg.title, msg);
        break;
      case 'addPaper':
        await vscode.commands.executeCommand('circe.addPaper', 'library');
        break;
      case 'cite':
        await this.editor.citer.cite(msg, (text) => this.post({ type: 'say', text }));
        break;
      case 'error':
        vscode.window.showErrorMessage(`Circe: ${msg.message}`);
        break;
    }
  }

  // ───── Papers ─────

  get cacheFile() { return vscode.Uri.joinPath(this.context.storageUri || this.context.globalStorageUri, 'library.json'); }

  async loadCache() {
    if (this.cache) return;
    this.cache = {};
    try {
      const saved = JSON.parse(Buffer.from(await fs.readFile(this.cacheFile)).toString('utf8'));
      if (saved.version === CACHE_VERSION) this.cache = saved.files;
    } catch { /* first time */ }
  }

  /** A paper that was seen before, by its title. */
  async withTitle(title) {
    await this.loadCache();
    const wanted = squash(title);
    if (wanted.length < 12) return null;
    for (const [id, entry] of Object.entries(this.cache)) {
      const uri = squash(entry.title) === wanted && vscode.Uri.parse(id);
      if (uri && await fs.stat(uri).then(() => true, () => false)) return uri;
    }
    return null;
  }

  saveCache() {
    clearTimeout(this.cacheTimer);
    this.cacheTimer = setTimeout(() => {
      fs.writeFile(this.cacheFile, Buffer.from(JSON.stringify({ version: CACHE_VERSION, files: this.cache }), 'utf8')).then(undefined, () => {});
    }, 1000);
  }

  async scan() {
    if (this.scanning) { this.again = true; return; }
    this.scanning = true;
    try {
      do {
        this.again = false;
        await this.scanOnce();
      } while (this.again);
    } finally {
      this.scanning = false;
    }
  }

  async scanOnce() {
    await this.loadCache();
    const { root } = this;
    if (!root) { this.post({ type: 'papers', papers: [], noFolder: true }); return; }
    const pattern = vscode.workspace.workspaceFolders ? '**/*.pdf' : new vscode.RelativePattern(root, '**/*.pdf');
    const uris = (await vscode.workspace.findFiles(pattern, '**/node_modules/**')).sort((a, b) => a.path.localeCompare(b.path));
    this.papers = new Map(uris.map((u) => [this.keyOf(u), u]));

    const kept = {};
    let n = 0;
    for (const [key, uri] of this.papers) {
      const id = uri.toString();
      try {
        const { mtime, size } = await fs.stat(uri);
        let entry = this.cache[id];
        if (!entry || entry.mtime !== mtime || entry.size !== size) {
          this.post({ type: 'progress', text: `Reading ${key}`, done: n / this.papers.size });
          let marks = [];
          try { marks = digest((await pdfio.open(await fs.readFile(uri))).marks); } catch { /* encrypted or damaged: list it without notes */ }
          entry = { mtime, size, marks };
        }
        kept[id] = entry;
      } catch { this.papers.delete(key); }
      n++;
    }
    this.cache = kept;
    this.saveCache();
    this.post({ type: 'papers', papers: [...this.papers].map(([key, uri]) => this.paper(key, uri)) });
  }

  paper(key, uri) {
    const { title, refs, gaps, marks } = this.cache[uri.toString()];
    const open = this.editor.docs.get(uri.toString()); // unsaved notes count too
    return { key, title, refs, gaps, marks: open ? digest(open.list()) : marks };
  }

  /** The notes of an open PDF changed. */
  touch(doc) {
    if (!this.panel) return;
    this.touched = (this.touched || new Set()).add(doc);
    clearTimeout(this.touchTimer);
    this.touchTimer = setTimeout(() => {
      for (const d of this.touched) {
        const entry = [...this.papers].find(([, uri]) => uri.toString() === d.uri.toString());
        if (entry && this.cache[d.uri.toString()]) this.post({ type: 'paper', paper: this.paper(...entry) });
      }
      this.touched.clear();
    }, 300);
  }

  /** We wrote the file ourselves: its text is the same, so its title and references still hold. */
  async saved(doc) {
    const entry = this.cache?.[doc.uri.toString()];
    if (!entry) return;
    const { mtime, size } = await fs.stat(doc.uri);
    Object.assign(entry, { mtime, size, marks: digest(doc.list()) });
    this.saveCache();
  }

  // ───── Map ─────

  async loadMap() {
    this.mapText = '';
    this.mapBroken = false;
    let map = cleanMap({});
    if (this.root) {
      await this.findMap();
      try { this.mapText = await this.readMap(); } catch { /* not made yet */ }
      let text = this.mapText;
      if (!text.trim() && this.mapUri !== this.ownMap) { // a new, empty file in the folder takes over the map
        try { text = await this.readMap(this.ownMap); } catch { /* none yet */ }
      }
      if (text.trim()) {
        try { map = cleanMap(JSON.parse(text)); } catch { this.mapBroken = true; }
      }
    }
    this.post({
      type: 'map', map, loads: ++this.mapLoads,
      problem: this.mapBroken ? `The map can't be read, so changes to it are not saved. Repair this file or move it away, then open the Library again: ${this.mapUri.fsPath}` : '',
    });
  }

  /** The map lives in VS Code's storage, so nothing is added to the folder. If the folder has a map file, that one is used. */
  async findMap() {
    const name = crypto.createHash('sha256').update(this.root.toString()).digest('hex').slice(0, 24);
    this.ownMap = vscode.Uri.joinPath(this.context.globalStorageUri, 'maps', `${name}.json`);
    const shared = vscode.Uri.joinPath(this.root, MAP_FILE);
    this.mapUri = await fs.stat(shared).then(() => shared, () => this.ownMap);
  }

  async readMap(uri = this.mapUri) { return Buffer.from(await fs.readFile(uri)).toString('utf8'); }

  /** `loads` tells which map was changed. One from before the last load would undo what was loaded. */
  async saveMap(map, loads) {
    if (this.mapBroken || !this.root || loads !== this.mapLoads) return;
    if (!this.mapUri) await this.findMap();
    let current = '';
    try { current = await this.readMap(); } catch { /* not made yet, or deleted: write it */ }
    if (current && current !== this.mapText) { // changed in another window, or by a git pull
      await this.loadMap();
      vscode.window.showWarningMessage(`Circe: the map was changed outside this window, so it was loaded again. Your last change to the map was not kept.`);
      return;
    }
    const text = `${JSON.stringify(cleanMap(map), null, 1)}\n`;
    await fs.writeFile(this.mapUri, Buffer.from(text, 'utf8'));
    this.mapText = text;
  }
}

module.exports = { Library };
