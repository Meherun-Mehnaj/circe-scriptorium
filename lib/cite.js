'use strict';
// Cite while you write: puts a quote and its citation into the draft that is open beside the PDF,
// and the paper into the draft's .bib file.

const { posix } = require('path');
const vscode = require('vscode');
const bib = require('./bibtex.js');

const { fs } = vscode.workspace;
const DRAFT = /\.(tex|ltx|md|markdown|qmd|rmd)$/i;
const NEW_BIB = 'references.bib';

const nameOf = (uri) => uri.path.split('/').pop();
const isTex = (doc) => /\.(tex|ltx)$/i.test(doc.uri.path) || /^(latex|tex)$/.test(doc.languageId);
const isDraft = (doc) => (DRAFT.test(doc.uri.path) || /^(latex|markdown|quarto|rmd)$/.test(doc.languageId))
  && (doc.uri.scheme === 'untitled' || fs.isWritableFileSystem(doc.uri.scheme) === true);
const exists = (uri) => fs.stat(uri).then(() => true, () => false);
const textOf = async (uri) => (await vscode.workspace.openTextDocument(uri)).getText();
const withoutComments = (tex) => tex.replace(/(?<!\\)%.*/g, '');

class Citer {
  constructor(context) {
    this.context = context;
    this.last = null; // the draft used last, and where its cursor was: { uri, position }
    const note = (editor) => { if (editor && isDraft(editor.document)) this.last = { uri: editor.document.uri, position: editor.selection.end }; };
    note(vscode.window.activeTextEditor);
    context.subscriptions.push(
      vscode.window.onDidChangeActiveTextEditor(note),
      vscode.window.onDidChangeTextEditorSelection((e) => { if (e.textEditor === vscode.window.activeTextEditor) note(e.textEditor); }),
    );
  }

  /** Where a citation can go, best first: { doc, editor, position }. `editor` is missing when the draft is in a tab behind another. */
  async targets() {
    const key = this.last?.uri.toString();
    const isLast = (e) => e.document.uri.toString() === key;
    const editors = vscode.window.visibleTextEditors.filter((e) => isDraft(e.document)).sort((a, b) => isLast(b) - isLast(a));
    const found = editors.map((editor) => ({ doc: editor.document, editor, position: editor.selection.end }));
    if (key && !editors.some(isLast) && vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => t.input?.uri?.toString() === key))) {
      const doc = await vscode.workspace.openTextDocument(this.last.uri);
      found.push({ doc, position: doc.validatePosition(this.last.position) });
    }
    return found.filter((t, i) => found.findIndex((o) => o.doc === t.doc) === i);
  }

  /**
   * Offer what can be done with a passage, and do it.
   * @param cited { facts, text, page } `text` may be empty, to cite the paper as a whole
   * @param tell shows a short message where the user clicked
   */
  async cite({ facts, text, page }, tell) {
    const targets = await this.targets();
    for (let n = 0; ;) {
      const target = targets[n];
      const place = target && placeIn(target.doc, target.position);
      const files = place ? await this.bibFiles(target.doc) : { uris: [], declared: false };
      if (place && !place.command) place.command = commandIn(files.main || '') ?? 'cite';
      const library = [];
      for (const uri of files.uris) if (await exists(uri)) library.push({ uri, entries: bib.parse(await textOf(uri)) });
      const all = library.flatMap((l) => l.entries);
      const other = targets.length > 1 && targets[(n + 1) % targets.length];
      const home = library.find((l) => bib.findEntry(l.entries, facts));
      const entry = home && bib.findEntry(home.entries, facts);
      const key = entry?.key ?? bib.makeKey(facts, all);
      const d = bib.details(facts, entry);
      const pick = await vscode.window.showQuickPick(this.choices({ target, other, place, text, page, key, d, entry, facts }), {
        title: `Cite: ${facts.title}`,
        placeHolder: !target ? 'To have this put into a draft, open a .tex or .md file and click where it should go'
          : !place ? `Click inside the text of ${nameOf(target.doc.uri)} first, to show where citations should go`
            : entry ? `In ${nameOf(home.uri)} as ${key}` : `New: ${bib.authorYear(d)}, as ${key}`,
        matchOnDescription: true,
      });
      if (!pick) return;
      if (pick.copy !== undefined) {
        await vscode.env.clipboard.writeText(pick.copy);
        tell(pick.said);
        return;
      }
      if (pick.other) { n = (n + 1) % targets.length; continue; }
      if (pick.lookUp) {
        facts = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Looking up this paper…' }, () => lookUp(facts))
          .catch((err) => { vscode.window.showWarningMessage(`Circe: ${err.message}`); return { ...facts, looked: true }; });
        continue;
      }
      let added = null;
      if (!entry) {
        added = await this.addEntry(target.doc, files, key, facts);
        if (!added) return; // no file was chosen
      }
      await this.insert(target, pick.insert);
      if (added) this.tellAdded(target.doc, files, added, key, facts);
      else tell(`Cited in ${nameOf(target.doc.uri)}.`);
      return;
    }
  }

  choices({ target, other, place, text, page, key, d, entry, facts }) {
    const tex = !target || isTex(target.doc);
    const items = [];
    const separator = (label) => items.push({ label, kind: vscode.QuickPickItemKind.Separator });
    const latex = (cmd) => (text ? `${bib.quoteTex(text)}~\\${cmd}[p.~${page}]{${key}}` : `\\${cmd}{${key}}`);
    if (place) {
      const description = `${nameOf(target.doc.uri)}, line ${place.position.line + 1}`;
      const withQuote = tex ? latex(place.command) : `${bib.quoteMarkdown(text)} [@${key}, p. ${page}]`;
      if (text) items.push({ label: '$(quote) Quote and citation', description, detail: withQuote, insert: { ...place, text: withQuote } });
      const only = tex ? `\\${place.command}{${key}}` : `[@${key}]`;
      items.push({ label: '$(book) Citation only', description: text ? '' : description, detail: place.inside ? `${key}, next to the others` : only, insert: { ...place, text: only, alone: key } });
    }
    if (other) items.push({ label: `$(arrow-swap) Use ${nameOf(other.doc.uri)} instead`, other: true });
    separator('Copy for Overleaf, Word or anywhere else');
    const copy = (label, content, said) => items.push({ label: `$(copy) ${label}`, detail: content.replace(/\s+/g, ' '), copy: content, said });
    copy(text ? 'Copy quote and citation for LaTeX' : 'Copy citation for LaTeX', latex(place?.command ?? 'cite'), 'Copied for LaTeX.');
    copy(text ? 'Copy quote and citation as text' : 'Copy citation as text', text ? `“${text.replace(/“/g, '‘').replace(/”/g, '’')}” (${bib.authorYear(d)}, p. ${page})` : `(${bib.authorYear(d)})`, 'Copied as text.');
    copy('Copy the reference as text', bib.reference(d), 'Reference copied.');
    if (!entry) {
      copy('Copy the BibTeX entry', bib.formatEntry(facts, key), 'BibTeX entry copied.');
      separator('Circe read these details from the PDF, so check them');
      if (!facts.looked) {
        const [where, what] = facts.doi ? ['doi.org', `DOI (${facts.doi})`] : facts.arxiv ? ['doi.org', `arXiv number (${facts.arxiv})`] : ['crossref.org', 'title'];
        items.push({ label: '$(globe) Get the details online', detail: `Asks ${where}, and sends nothing but the paper's ${what}`, lookUp: true });
      }
    }
    return items;
  }

  // ───── The draft ─────

  async insert({ doc, editor }, { position, line, inside, after, text, alone }) {
    let at = position;
    let words = text;
    if (inside && alone) { // the cursor is in \cite{…}: add the key to it
      const before = line.slice(0, position.character);
      words = `${/[{,]\s*$/.test(before) ? '' : ','}${alone}${/^\s*[},]/.test(line.slice(position.character)) ? '' : ','}`;
    } else {
      if (inside) at = new vscode.Position(position.line, after);
      const before = line.slice(0, at.character);
      if (/[^\s([{~]$/.test(before)) words = `${alone && isTex(doc) ? '~' : ' '}${words}`;
      if (/^[\p{L}\p{N}]/u.test(line.slice(at.character))) words += ' ';
    }
    const end = at.translate(0, words.length);
    if (editor && vscode.window.visibleTextEditors.includes(editor)) {
      if (!await editor.edit((b) => b.insert(at, words))) throw new Error(`${nameOf(doc.uri)} can't be changed.`);
      editor.selection = new vscode.Selection(end, end);
      editor.revealRange(new vscode.Range(at.line, 0, at.line, 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    } else {
      const edit = new vscode.WorkspaceEdit();
      edit.insert(doc.uri, at, words);
      if (!await vscode.workspace.applyEdit(edit)) throw new Error(`${nameOf(doc.uri)} can't be changed.`);
    }
    this.last = { uri: doc.uri, position: end };
  }

  // ───── The .bib file ─────

  /** The .bib files of a draft: { uris, declared }, where declared means that the draft names them. */
  async bibFiles(doc) {
    const { uris: declared, main } = await this.namedIn(doc);
    if (declared.length) return { uris: declared, declared: true, main };
    const before = this.context.workspaceState.get(`bib:${doc.uri}`);
    if (before && await exists(vscode.Uri.parse(before))) return { uris: [vscode.Uri.parse(before)], declared: false, sure: true, again: true };
    const uris = await vscode.workspace.findFiles('**/*.bib', '**/{node_modules,.git}/**', 30);
    if (doc.uri.scheme !== 'untitled') {
      const folder = vscode.Uri.joinPath(doc.uri, '..');
      for (const [name] of await fs.readDirectory(folder).then((l) => l, () => [])) {
        const uri = vscode.Uri.joinPath(folder, name);
        if (/\.bib$/i.test(name) && !uris.some((u) => u.toString() === uri.toString())) uris.push(uri);
      }
      const near = (uri) => uri.path.startsWith(`${folder.path}/`) || `${folder.path}/`.startsWith(`${vscode.Uri.joinPath(uri, '..').path.replace(/\/$/, '')}/`);
      uris.sort((a, b) => near(b) - near(a) || a.path.localeCompare(b.path));
      return { uris, declared: false, sure: uris.length === 1 && near(uris[0]) }; // one elsewhere may belong to something else
    }
    return { uris, declared: false };
  }

  /** The .bib files that a draft names, or that the main file of a chapter names: { uris, main }, where `main` is that file's text. */
  async namedIn(doc) {
    if (doc.uri.scheme === 'untitled') return { uris: [] };
    const resolve = (from, names) => names.map((n) => n.trim()).filter((n) => n && !/[\\#]|^https?:/.test(n))
      .map((n) => (/^([a-z]:)?\//i.test(n) ? vscode.Uri.file(n) : vscode.Uri.joinPath(from, '..', n)));
    const text = doc.getText();
    if (!isTex(doc)) {
      const list = text.match(/^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)\s*$/m)?.[1].match(/^bibliography:(.*(?:\r?\n[ \t]*-[ \t].*)*)/m)?.[1] ?? '';
      return { uris: resolve(doc.uri, [...list.matchAll(/"([^"]+\.bib)"|'([^']+\.bib)'|([^\s"'[\],]+\.bib)/g)].map((m) => m[1] ?? m[2] ?? m[3])) };
    }
    const names = (tex) => [
      ...[...withoutComments(tex).matchAll(/\\(?:no)?bibliography\s*\{([^}]+)\}/g)].flatMap((m) => m[1].split(',')).map((n) => n.trim().replace(/(\.bib)?$/, '.bib')),
      ...[...withoutComments(tex).matchAll(/\\addbibresource\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)].map((m) => m[1]),
    ];
    const own = resolve(doc.uri, names(text));
    if (own.length) return { uris: own };
    // A chapter: the file that includes it has the bibliography.
    const root = text.match(/^\s*%\s*!\s*TEX\s+root\s*=\s*(.+?)\s*$/im)?.[1];
    const parents = root ? [vscode.Uri.joinPath(doc.uri, '..', root)] : await vscode.workspace.findFiles('**/*.tex', '**/{node_modules,.git}/**', 200);
    const stem = nameOf(doc.uri).replace(/\.\w+$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const includes = new RegExp(`\\\\(?:input|include|subfile)\\s*\\{(?:[^}]*/)?${stem}(?:\\.tex)?\\s*\\}`);
    for (const uri of parents) {
      try {
        const tex = Buffer.from(await fs.readFile(uri)).toString('utf8');
        if (root || includes.test(tex)) {
          const found = resolve(uri, names(tex));
          if (found.length) return { uris: found, main: tex };
        }
      } catch { /* moved or unreadable */ }
    }
    return { uris: [] };
  }

  /** Add the paper to the draft's .bib file, asking which one only when that isn't clear. Returns the file. */
  async addEntry(doc, files, key, facts) {
    let [uri] = files.uris;
    if (!files.declared && !files.sure) {
      const folder = doc.uri.scheme === 'untitled' ? vscode.workspace.workspaceFolders?.[0]?.uri : vscode.Uri.joinPath(doc.uri, '..');
      if (!folder) throw new Error('Save your draft first, so that its .bib file can go next to it.');
      const fresh = vscode.Uri.joinPath(folder, NEW_BIB);
      uri = fresh;
      if (files.uris.length) {
        const options = files.uris.map((u) => ({ label: vscode.workspace.asRelativePath(u), uri: u }));
        if (!files.uris.some((u) => u.toString() === fresh.toString())) options.push({ label: `$(add) A new ${NEW_BIB}`, uri: fresh });
        uri = (await vscode.window.showQuickPick(options, { title: `Which bibliography does ${nameOf(doc.uri)} use?` }))?.uri;
        if (!uri) return null;
      }
    }
    const entry = bib.formatEntry(facts, key);
    if (await exists(uri)) {
      const file = await vscode.workspace.openTextDocument(uri);
      const wasDirty = file.isDirty;
      const text = file.getText();
      const eol = file.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
      const gap = !text.trim() ? '' : /\n\s*\n$/.test(text) ? '' : /\n$/.test(text) ? '\n' : '\n\n';
      const edit = new vscode.WorkspaceEdit();
      edit.insert(uri, file.positionAt(text.length), `${gap}${entry}\n`.replace(/\n/g, eol));
      if (!await vscode.workspace.applyEdit(edit)) throw new Error(`${nameOf(uri)} can't be changed.`);
      if (!wasDirty) await file.save(); // with unsaved changes of your own in it, saving stays up to you
    } else {
      await fs.writeFile(uri, Buffer.from(`${entry}\n`, 'utf8'));
    }
    if (!files.declared) await this.context.workspaceState.update(`bib:${doc.uri}`, uri.toString());
    return uri;
  }

  /** Say what was added, because details read from a PDF can be wrong. Nothing waits for an answer. */
  async tellAdded(doc, files, uri, key, facts) {
    const missing = [!facts.authors.length && 'authors', !facts.year && 'year'].filter(Boolean).join(' and ');
    const name = nameOf(uri);
    const path = doc.uri.scheme === 'untitled' ? name : posix.relative(vscode.Uri.joinPath(doc.uri, '..').path, uri.path);
    const tex = isTex(doc) && withoutComments(doc.getText());
    const biblatex = tex && /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*biblatex/.test(tex);
    const line = files.declared || files.again ? '' : !isTex(doc) ? `bibliography: ${path}` : biblatex ? `\\addbibresource{${path}}`
      : `${/\\bibliographystyle\s*\{/.test(tex) ? '' : '\\bibliographystyle{plain} '}\\bibliography{${path.replace(/\.bib$/i, '')}}`;
    const open = 'Check the Entry';
    const copy = 'Copy That Line';
    const answer = await vscode.window.showInformationMessage([
      `Added ${key} to ${name}.`,
      missing && `Circe couldn't find the ${missing}, so please fill that in.`,
      line && `${nameOf(doc.uri)} doesn't name that file yet. ${!isTex(doc) ? 'For Pandoc or Quarto, its header needs' : biblatex ? 'Before \\begin{document} it needs' : 'Where the list of references should go, it needs'}: ${line}`,
    ].filter(Boolean).join(' '), open, ...(line ? [copy] : []));
    if (answer === copy) await vscode.env.clipboard.writeText(line);
    if (answer !== open) return;
    const file = await vscode.workspace.openTextDocument(uri);
    const at = file.positionAt(Math.max(0, file.getText().indexOf(`{${key},`)));
    await vscode.window.showTextDocument(file, { viewColumn: vscode.ViewColumn.Beside, selection: new vscode.Range(at, at) });
  }
}

/** The command a LaTeX file cites with already, such as \\citep. */
function commandIn(tex) {
  const used = {};
  for (const [, cmd] of withoutComments(tex).matchAll(/\\(cite|citep|parencite|autocite)\*?\s*(?=[[{])/g)) used[cmd] = (used[cmd] || 0) + 1;
  return Object.entries(used).sort((a, b) => b[1] - a[1])[0]?.[0] ?? (/\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*natbib/.test(tex) ? 'citep' : undefined);
}

/** Where in a draft a citation can go: not before the text begins. Null if the cursor isn't in the text. */
function placeIn(doc, position) {
  const line = doc.lineAt(position.line).text;
  const text = doc.getText();
  const offset = doc.offsetAt(position);
  if (!isTex(doc)) {
    const header = text.match(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/);
    return header && offset < header[0].length ? null : { position, line };
  }
  const tex = text.replace(/(?<!\\)%.*/g, (c) => ' '.repeat(c.length));
  const begin = tex.indexOf('\\begin{document}');
  const end = tex.indexOf('\\end{document}');
  if ((begin >= 0 && offset < begin + 16) || (end >= 0 && offset > end)) return null;
  const inside = /\\\w*cite\w*\*?\s*(\[[^\]]*\]\s*)*\{[^}]*$/i.test(line.slice(0, position.character)) && line.includes('}', position.character);
  return { position, line, command: commandIn(tex), inside, after: inside ? line.indexOf('}', position.character) + 1 : 0 };
}

// ───────────────────────── Details from the internet, only when asked for ─────────────────────────

async function ask(url, accept) {
  let answer;
  try {
    answer = await fetch(url, { headers: { Accept: accept }, signal: AbortSignal.timeout(20000) });
  } catch { throw new Error('The details could not be looked up. Check your internet connection.'); }
  if (!answer.ok) throw new Error(answer.status === 404 ? 'This paper is not listed there.' : `The details could not be looked up (${answer.status}).`);
  return answer.text();
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const clean = (s) => bib.plain((s || '').replace(/<[^>]+>/g, '').replace(/&(?:amp;)?(\w+);/g, (all, n) => entities[n] ?? all));

/** A paper's details as its publisher or arXiv registered them. */
async function lookUp(facts) {
  let doi = facts.doi || (facts.arxiv && `10.48550/arXiv.${facts.arxiv}`);
  if (!doi) {
    const { message } = JSON.parse(await ask(`https://api.crossref.org/works?rows=5&select=DOI,title&query.bibliographic=${encodeURIComponent(facts.title)}`, 'application/json'));
    doi = message.items.find((i) => i.title?.some((t) => bib.squash(clean(t)) === bib.squash(facts.title)))?.DOI;
    if (!doi) throw new Error('No paper with exactly this title is listed at crossref.org.');
  }
  const [entry] = bib.parse(await ask(`https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`, 'application/x-bibtex'));
  const title = clean(entry?.fields.title);
  if (!title) throw new Error('The answer could not be read.');
  const [a, b] = [bib.squash(title), bib.squash(facts.title)];
  if (b && !a.startsWith(b.slice(0, 20)) && !b.startsWith(a.slice(0, 20))) throw new Error(`That number belongs to another paper: ${title}`);

  const f = entry.fields;
  const fromArxiv = /^10\.48550\//i.test(doi);
  const authors = (f.author || '').split(/\s+and\s+/i).map(clean).filter(Boolean);
  const venue = Object.fromEntries(['journal', 'booktitle', 'volume', 'number', 'pages', 'publisher'].map((k) => [k, clean(f[k])]).filter(([, v]) => v));
  return {
    ...facts, looked: true, title, authors: authors.length ? authors : facts.authors,
    // arXiv knows nothing of where a paper appeared; the paper itself may say so.
    ...(fromArxiv ? { year: facts.venue ? facts.year : clean(f.year) || facts.year } : { doi, year: clean(f.year) || facts.year, venue: { type: entry.type, ...venue } }),
  };
}

module.exports = { Citer, lookUp };
