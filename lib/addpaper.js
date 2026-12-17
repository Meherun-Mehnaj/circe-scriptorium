'use strict';
// Add a paper from a link: finds the PDF behind an arXiv, DOI or web address and saves it in the folder.
// Only goes online when someone gives it a link, and takes no for an answer from sites that refuse programs.

const vscode = require('vscode');
const bib = require('./bibtex.js');
const { lookUp } = require('./cite.js');

const { fs } = vscode.workspace;
const AGENT = 'Circe (VS Code extension)';
const MAX = 300 * 1024 * 1024;

const ARXIV = String.raw`(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Za-z]{2})?\/\d{7})(v\d+)?`;
const hostOf = (url) => new URL(url).hostname.replace(/^www\./, '');

/** What someone pasted: { url, doi?, arxiv? }, or null if it can't lead to a paper. */
function interpret(input) {
  const text = input.trim().replace(/^<(.*)>$/, '$1');
  if (!text || /\s/.test(text.replace(/^(arxiv|doi):\s+/i, ''))) return null;
  const arxiv = text.match(new RegExp(String.raw`(?:arxiv\.org\/(?:abs|pdf|html)\/|alphaxiv\.org\/(?:abs|overview|pdf)\/|huggingface\.co\/papers\/|arxiv:\s*|10\.48550\/arxiv\.)${ARXIV}`, 'i'))
    ?? text.match(new RegExp(`^${ARXIV}$`, 'i'));
  if (arxiv) return { arxiv: arxiv[1], url: `https://arxiv.org/abs/${arxiv[1]}${arxiv[2] ?? ''}` };

  let url = null;
  if (/^https?:\/\//i.test(text) || /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}\//i.test(text)) {
    try { url = new URL(/^https?:/i.test(text) ? text : `https://${text}`).href; } catch { return null; }
  }
  let plain = text;
  try { plain = decodeURIComponent(text); } catch { /* a stray % */ }
  let doi = plain.match(/\b10\.\d{4,9}\/[^\s?#"<>]+/)?.[0].replace(/\/(full|pdf|epdf|abstract|html|meta)$|\.pdf$|[.,;/)]+$/gi, '');
  if (doi?.startsWith('10.1101/')) doi = doi.replace(/v\d+(\.full)?$/, ''); // bioRxiv puts the version behind it
  if (doi && (!url || /(^|\.)doi\.org$/.test(hostOf(url)))) url = `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`;
  return url && { url, ...(doi ? { doi } : {}) };
}

// ───────────────────────── The internet ─────────────────────────

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘' };
const decode = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, d, x, name) => {
  const code = d ? Number(d) : x ? parseInt(x, 16) : 0;
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ENTITIES[name] ?? all;
}).replace(/\s+/g, ' ').trim();

/** The citation_… details that journals and archives put into their pages: { title, authors, year, doi, pdf }. */
function describe(html, base) {
  const all = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const of = (name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((v) => v !== undefined);
    const name = (of('name') ?? of('property') ?? '').toLowerCase();
    if (name.startsWith('citation_')) (all[name.slice(9)] ??= []).push(decode(of('content') ?? ''));
  }
  let pdf = null;
  try { pdf = all.pdf_url?.[0] ? new URL(all.pdf_url[0], base).href : null; } catch { /* not an address */ }
  return {
    title: all.title?.[0] ?? '', authors: all.author ?? [], doi: all.doi?.[0]?.match(/10\.\d{4,9}\/\S+/)?.[0] ?? '',
    year: (all.publication_date ?? all.date ?? all.online_date ?? all.year)?.[0].match(/\b(1[89]|20)\d\d\b/)?.[0] ?? '',
    pdf: /^https?:/.test(pdf ?? '') ? pdf : null,
  };
}

/** Fetch an address: { pdf: bytes } or { html, url }. Throws an Error whose message can be shown. */
async function get(url, signal) {
  const host = hostOf(url);
  let answer;
  let bytes;
  try {
    answer = await fetch(url, { headers: { Accept: 'application/pdf, text/html;q=0.9', 'User-Agent': AGENT }, signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]) });
    if (Number(answer.headers.get('content-length')) > MAX) throw Object.assign(new Error('This file is too large for a paper.'), { shown: true });
    if (answer.ok) bytes = new Uint8Array(await answer.arrayBuffer());
    else await answer.body?.cancel();
  } catch (err) {
    if (signal.aborted || err.shown) throw err;
    throw new Error(`${host} could not be reached.`);
  }
  if (!answer.ok) throw new Error(answer.status === 404 ? `${host} has no such page.` : `${host} doesn't let programs download this (${answer.status}).`);
  const start = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  return start.includes('%PDF-') ? { pdf: bytes, url: answer.url } : { html: Buffer.from(bytes).toString('utf8'), url: answer.url };
}

/** The PDF behind an address, directly or through the page that describes it: { pdf, about, from }. */
async function pdfAt(url, signal, found) {
  const first = await get(url, signal);
  if (first.pdf) return { pdf: first.pdf, from: first.url };
  const about = describe(first.html, first.url);
  for (const k of ['title', 'authors', 'year', 'doi']) if (about[k]?.length && !found[k]?.length) found[k] = about[k];
  if (!about.pdf) throw new Error(`No PDF was found on ${hostOf(first.url)}.`);
  if (await found.known?.()) return { known: true };
  const second = await get(about.pdf, signal);
  if (!second.pdf) throw new Error(`${hostOf(about.pdf)} didn't give the PDF. It may need a login or a subscription.`);
  return { pdf: second.pdf, from: second.url };
}

/** Open copies of a published paper, as listed by OpenAlex. */
async function openCopies(doi, signal, found) {
  const url = `https://api.openalex.org/works/doi:${doi.split('/').map(encodeURIComponent).join('/')}?select=title,publication_year,authorships,locations`;
  const answer = await fetch(url, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]) });
  if (!answer.ok) return [];
  const work = await answer.json();
  found.title ||= decode((work.title ?? '').replace(/<[^>]+>/g, ''));
  found.year ||= String(work.publication_year ?? '');
  if (!found.authors?.length) found.authors = (work.authorships ?? []).map((a) => a.author?.display_name).filter(Boolean);
  const urls = (work.locations ?? []).filter((l) => l.is_oa).map((l) => l.pdf_url ?? l.landing_page_url).filter((u) => /^https?:/.test(u ?? ''));
  // The archives that welcome this first.
  return [...new Set(urls)].sort((a, b) => /arxiv\.org|ncbi\.nlm|europepmc/.test(b) - /arxiv\.org|ncbi\.nlm|europepmc/.test(a)).slice(0, 5);
}

/**
 * Find and download a paper. `found` collects what is learned on the way, also when there is no PDF.
 * Returns { pdf, from, copy }: `copy` is set if it isn't the address that was asked for.
 */
async function download(wanted, signal, found) {
  let problem;
  try { return await pdfAt(wanted.url, signal, found); } catch (err) { problem = err; }
  if (signal.aborted) throw problem;
  found.doi ||= wanted.doi ?? '';
  if (found.doi) {
    const copies = await openCopies(found.doi, signal, found).catch(() => []);
    if (copies.length && await found.known?.()) return { known: true };
    for (const url of copies) {
      const arxiv = interpret(url)?.arxiv;
      try { return { ...await pdfAt(arxiv ? `https://arxiv.org/pdf/${arxiv}` : url, signal, { title: 'x', authors: ['x'], year: 'x', doi: 'x' }), copy: true }; } catch { /* the next one, then */ }
      if (signal.aborted) break;
    }
  }
  throw problem;
}

// ───────────────────────── In VS Code ─────────────────────────

/** "Goodfellow 2014 - Explaining and Harnessing Adversarial Examples.pdf" */
function nameFor(found, from) {
  if (!found.title) {
    let last = '';
    try { last = decodeURIComponent(new URL(from).pathname.split('/').filter(Boolean).pop() ?? ''); } catch { /* odd address */ }
    return `${tidy(last.replace(/\.pdf$/i, '')) || 'paper'}.pdf`;
  }
  const author = found.authors?.[0] ?? '';
  const last = author.includes(',') ? author.split(',')[0] : author.split(' ').pop();
  const title = found.title.length > 110 ? found.title.slice(0, 110).replace(/\s+\S*$/, '') : found.title;
  return `${tidy([[last, found.year].filter(Boolean).join(' '), title].filter(Boolean).join(' - '))}.pdf`;
}
const tidy = (s) => s.normalize('NFC').replace(/\s*[:|]\s*/g, ' - ').replace(/[\\/*?"<>\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 160);

const exists = (uri) => fs.stat(uri).then(() => true, () => false);

class PaperAdder {
  /** @param library to know which papers are there already, and which folder they are in */
  constructor(context, library, open) {
    this.context = context;
    this.library = library;
    this.open = open;
  }

  /** With `stay`, the new paper is offered instead of opened at once. */
  async add(stay = false) {
    const clipboard = (await vscode.env.clipboard.readText()).slice(0, 500);
    const ready = interpret(clipboard);
    const input = await vscode.window.showInputBox({
      title: 'Add a Paper from a Link',
      prompt: 'An arXiv link or number, a DOI, the page of a paper, or a link to a PDF. Circe contacts that site to get it.',
      placeHolder: 'https://arxiv.org/abs/1412.6572',
      value: ready && (ready.arxiv || ready.doi || /\.pdf($|[?#])/i.test(ready.url)) ? clipboard.trim() : '',
      validateInput: (v) => (!v.trim() || interpret(v) ? undefined : 'Paste a link, a DOI such as 10.1038/nature14539, or an arXiv number such as 1412.6572.'),
    });
    const wanted = input && interpret(input);
    if (!wanted) return;

    const folder = await this.folder();
    const found = { title: '', authors: [], year: '', doi: '' };
    let have = null;
    found.known = async () => { have ??= found.again ? null : await this.find(found, folder); return !!have; };
    const get = () => vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Getting the paper…', cancellable: true }, async (_, token) => {
      const stop = new AbortController();
      token.onCancellationRequested(() => stop.abort());
      try { return await download(wanted, stop.signal, found); } catch (err) { return { error: err, stopped: stop.signal.aborted }; }
    });
    let result = await get();
    if (result.known) {
      const answer = await vscode.window.showInformationMessage(`You already have this paper: ${vscode.workspace.asRelativePath(have)}`, 'Open It', 'Download Again');
      if (answer === 'Open It') await this.open(have);
      if (answer !== 'Download Again') return;
      found.again = true;
      have = null;
      result = await get();
    }
    if (result.stopped) return;
    if (result.error) { await this.without(wanted, found, result.error); return; }

    const name = nameFor(found, result.from);
    const uri = await vscode.window.showSaveDialog({ defaultUri: folder && vscode.Uri.joinPath(folder, name), filters: { PDF: ['pdf'] }, saveLabel: 'Add Paper', title: 'Where should the paper go?' });
    if (!uri) return;
    await fs.writeFile(uri, result.pdf);
    await this.context.workspaceState.update('papersFolder', vscode.Uri.joinPath(uri, '..').toString());
    const note = result.copy ? ` ${hostOf(wanted.url)} didn't give the PDF, so this is the open copy from ${hostOf(result.from)}. It can differ from the published version.` : '';
    if (!stay) {
      await this.open(uri);
      if (note) vscode.window.showInformationMessage(`Added the paper.${note}`);
    } else if (await vscode.window.showInformationMessage(`Added ${uri.path.split('/').pop()}.${note}`, 'Open It')) await this.open(uri);
  }

  /** Where papers went last, else next to the PDF that is open, else the folder of the workspace. */
  async folder() {
    const last = this.context.workspaceState.get('papersFolder');
    if (last && await exists(vscode.Uri.parse(last))) return vscode.Uri.parse(last);
    const open = vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri;
    if (open && /\.pdf$/i.test(open.path)) return vscode.Uri.joinPath(open, '..');
    return this.library.root;
  }

  /** The paper, if it is in the folder already. */
  async find(found, folder) {
    if (!found.title) return null;
    const same = folder && vscode.Uri.joinPath(folder, nameFor(found, ''));
    return same && await exists(same) ? same : this.library.withTitle(found.title);
  }

  /** There is no PDF to be had: say why, and offer what is left. */
  async without(wanted, found, err) {
    const doi = found.doi || wanted.doi;
    const browser = 'Open in Browser';
    const copy = 'Copy the BibTeX Entry';
    const answer = await vscode.window.showWarningMessage(`Circe: ${err.message} If you can get the PDF in your browser, save it in your folder and it will show up here.`, browser, ...(doi ? [copy] : []));
    if (answer === browser) await vscode.env.openExternal(vscode.Uri.parse(wanted.url, true));
    if (answer !== copy) return;
    const facts = await lookUp({ title: found.title, authors: found.authors, year: found.year, doi, arxiv: '', category: '', venue: null });
    await vscode.env.clipboard.writeText(bib.formatEntry(facts, bib.makeKey(facts, [])));
    vscode.window.showInformationMessage('BibTeX entry copied.');
  }
}

module.exports = { PaperAdder, interpret, describe, nameFor, download };
