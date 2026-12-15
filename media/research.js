// Reading things out of papers (titles, captions, references) and rendering math.
// Used by the PDF editor and by the Research Library.

/** Returns a function that starts loading a PDF and gives pdf.js's loading task. */
export function pdfOpener(pdfjsLib, base) {
  // A worker can't be started from another origin, so hand it over as a blob.
  const ready = fetch(`${base}/pdfjs/pdf.worker.min.mjs`).then((r) => r.blob()).then((b) => {
    const url = URL.createObjectURL(new Blob([b], { type: 'text/javascript' }));
    pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(url, { type: 'module' });
  });
  return async (data) => {
    await ready;
    return pdfjsLib.getDocument({
      data,
      cMapUrl: `${base}/pdfjs/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${base}/pdfjs/standard_fonts/`,
      useWorkerFetch: false,
      isEvalSupported: false,
    });
  };
}

// ───────────────────────── Math ─────────────────────────

const MATH = /(\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$)/;
export const hasMath = (text) => MATH.test(text || '');

/** Put text into an element, with $inline$ and $$display$$ LaTeX rendered. */
export function renderText(node, text) {
  node.replaceChildren(...(text || '').split(MATH).filter(Boolean).map((part) => {
    const display = part.startsWith('$$') && part.length > 4;
    if (!display && !(MATH.test(part) && part.startsWith('$'))) return document.createTextNode(part);
    return renderLatex(part.slice(display ? 2 : 1, display ? -2 : -1), display);
  }));
  return node;
}

export function renderLatex(latex, displayMode = true) {
  const span = document.createElement(displayMode ? 'div' : 'span');
  span.className = displayMode ? 'math display' : 'math';
  globalThis.katex.render(latex, span, { displayMode, throwOnError: false, trust: false, strict: 'ignore', maxExpand: 500, maxSize: 20 });
  return span;
}

// ───────────────────────── Text of a page ─────────────────────────

/** Lines of a page in reading order: { text, x0, x1, y, h, items }, in PDF points, y = baseline. */
export async function textLines(pdfPage) {
  const { items } = await pdfPage.getTextContent();
  const lines = [];
  let line = null;
  for (const it of items) {
    if (it.str === undefined) continue;
    const [a, b, , d, x, y] = it.transform;
    const upright = Math.abs(b) < Math.abs(a) * 0.1 || (!a && !b);
    if (it.str.trim() && upright) {
      const h = Math.abs(d) || it.height;
      // Spaces come from the gaps on the page: small-caps headings would otherwise read "E XPLAINING".
      const gap = line ? x - line.x1 : 0;
      if (line && (Math.abs(y - line.y) > line.h * 0.6 || gap > line.h * 4 || gap < -line.h * 2)) { lines.push(line); line = null; }
      if (!line) line = { text: '', x0: x, x1: x, y, h: 0, items: [] };
      else if (gap > line.h * 0.16 && !/\s$/.test(line.text) && !/^\s/.test(it.str)) line.text += ' ';
      line.text += it.str;
      line.items.push({ str: it.str, x, y, w: it.width, h, at: line.text.length - it.str.length }); // at: offset in the line's text
      line.x0 = Math.min(line.x0, x);
      line.x1 = Math.max(line.x1, x + it.width);
      line.h = Math.max(line.h, h);
    }
    if (it.hasEOL && line) { lines.push(line); line = null; }
  }
  if (line) lines.push(line);
  return lines;
}

const joinLines = (lines) => lines.map((l) => l.text.trim()).join('\n')
  .replace(/[\uFB00-\uFB06]/g, (c) => c.normalize('NFKC')) // letters joined in print, such as "fi"
  .replace(/(\p{Ll})-\n(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim();

export const squash = (s) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// ───────────────────────── Captions ─────────────────────────

const CAPTION = /^(Figure|Fig\.?|Table|Algorithm|Scheme)\s*([A-Z]?\.?\d+(?:\.\d+)?)/i;

/**
 * The caption that belongs to an area [x0, y0, x1, y1] (PDF points): inside it, or the closest
 * one above or below.
 */
export async function captionNear(pdfPage, [x0, y0, x1, y1]) {
  const lines = await textLines(pdfPage);
  let best = -1;
  let least = 90;
  lines.forEach((l, i) => {
    if (!CAPTION.test(l.text.trim()) || l.x1 < x0 || l.x0 > x1) return;
    const away = l.y > y1 ? l.y - y1 : l.y < y0 ? y0 - l.y : 0;
    if (away < least) { least = away; best = i; }
  });
  if (best < 0) return null;
  const caption = [lines[best]];
  for (let i = best + 1; i < lines.length && caption.length < 14; i++) {
    const last = caption[caption.length - 1];
    const step = last.y - lines[i].y;
    if (step <= 0 || step > last.h * 1.7 || Math.abs(lines[i].h - lines[best].h) > 1.2 || lines[i].x0 > last.x1 || CAPTION.test(lines[i].text.trim())) break;
    caption.push(lines[i]);
  }
  const text = joinLines(caption);
  const [, kind, n] = text.match(CAPTION);
  return { title: `${/^fig/i.test(kind) ? 'Figure' : kind[0].toUpperCase() + kind.slice(1).toLowerCase()} ${n}`, caption: text };
}

// ───────────────────────── Titles ─────────────────────────

/** The title of a paper: the largest text on the first page, or the one in the file's properties. */
export async function paperTitle(pdf) {
  const lines = (await textLines(await pdf.getPage(1))).filter((l) => l.text.trim().length > 2);
  const big = Math.max(0, ...lines.map((l) => l.h));
  const first = lines.findIndex((l) => l.h > big * 0.93);
  const found = [];
  for (let i = first; i >= 0 && i < lines.length && lines[i].h > big * 0.93 && found.length < 5; i++) found.push(lines[i]);
  const shouting = found.length > 0 && found.every((l) => l.text === l.text.toUpperCase());
  let title = joinLines(shouting ? found.map((l) => ({ text: l.text.toLowerCase() })) : found).replace(/[\s*∗†‡§¶\d]+$/, '');
  if (shouting) {
    title = title.replace(/(^|[\s:(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
      .replace(/ (A|An|And|As|At|By|For|From|In|Is|Of|On|Or|The|To|Via|With)(?= )/g, (w) => w.toLowerCase());
  }
  if (title.length >= 8 && title.length < 300) return title;
  const { info } = await pdf.getMetadata().catch(() => ({ info: {} }));
  const meta = (info?.Title || '').trim();
  return meta.length > 8 && !/^(microsoft word|untitled|arxiv)/i.test(meta) ? meta : '';
}

/** All text from the "References" heading on, with letters and digits only, for looking up titles. */
export async function referenceText(pdf) {
  const pages = [];
  for (let n = pdf.numPages; n >= 1; n--) {
    const lines = await textLines(await pdf.getPage(n));
    const at = lines.findLastIndex((l) => /^(\d+\.?\s*)?(references|bibliography)$/i.test(l.text.trim()));
    pages.unshift(lines.slice(Math.max(0, at)).map((l) => l.text).join(''));
    if (at >= 0) return squash(pages.join(''));
  }
  return ''; // no reference list: searching the whole paper would find mere mentions
}

// ───────────────────────── Citations ─────────────────────────

/** Finds which references a piece of text cites: { label, text, page, y }. */
export class Citations {
  constructor(pdf) {
    this.pdf = pdf;
    this.lines = new Map();
  }

  linesOf(page) {
    if (!this.lines.has(page)) this.lines.set(page, this.pdf.getPage(page + 1).then(textLines));
    return this.lines.get(page);
  }

  async find(page, quads, text) {
    const linked = await this.linkedIn(page, quads);
    return linked.length ? linked : this.numbered(text);
  }

  /** Citations that are links in the PDF, as hyperref makes them. */
  async linkedIn(page, quads) {
    const pdfPage = await this.pdf.getPage(page + 1);
    const links = (await pdfPage.getAnnotations()).filter((a) => a.subtype === 'Link' && a.dest);
    const boxes = quads.map((q) => [Math.min(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1])), Math.max(...q.map((p) => p[0])), Math.max(...q.map((p) => p[1]))]);
    const touched = links.filter(({ rect: [x0, y0, x1, y1] }) => boxes.some((b) => {
      const w = Math.min(x1, b[2]) - Math.max(x0, b[0]);
      const h = Math.min(y1, b[3]) - Math.max(y0, b[1]);
      return w > (x1 - x0) * 0.4 && h > (y1 - y0) * 0.4;
    }));
    const found = new Map();
    for (const link of touched) {
      // Figures, equations and sections are links too; references are named "cite.something".
      if (typeof link.dest !== 'string' || !/cite|bib|ref/i.test(link.dest)) continue;
      const key = link.dest;
      if (!found.has(key)) {
        const entry = await this.entryAt(key);
        if (!entry) continue;
        found.set(key, { ...entry, label: '' });
      }
      const words = await this.wordsIn(page, link.rect);
      const entry = found.get(key);
      if (words && !entry.label.includes(words)) entry.label = `${entry.label} ${words}`.trim();
    }
    return [...found.values()].map((e) => ({ ...e, label: e.label || e.text.slice(0, 30) }));
  }

  async wordsIn(page, [x0, y0, x1, y1]) {
    const words = [];
    for (const l of await this.linesOf(page)) {
      if (l.y < y0 - 2 || l.y > y1) continue;
      for (const it of l.items) {
        const per = it.w / it.str.length;
        for (const m of it.str.matchAll(/\S+/g)) {
          const mid = it.x + (m.index + m[0].length / 2) * per;
          if (mid > x0 && mid < x1) words.push(m[0]);
        }
      }
    }
    return words.join(' ').replace(/^[\s([,;]+|[\s)\],;]+$/g, '');
  }

  async place(dest) {
    const explicit = typeof dest === 'string' ? await this.pdf.getDestination(dest) : dest;
    if (!explicit) return null;
    const page = typeof explicit[0] === 'object' ? await this.pdf.getPageIndex(explicit[0]) : explicit[0];
    const kind = explicit[1]?.name;
    const y = kind === 'XYZ' ? explicit[3] : /^FitB?H$/.test(kind) ? explicit[2] : null;
    const x = kind === 'XYZ' ? explicit[2] : 0;
    return Number.isFinite(y) ? { page, x: x || 0, y } : null;
  }

  /** The reference list entry a link points to. It ends where the next entry begins. */
  async entryAt(dest) {
    const at = await this.place(dest);
    if (!at) return null;
    const lines = await this.linesOf(at.page);
    this.starts ??= this.pdf.getDestinations().then((all) => Promise.all(Object.keys(all).filter((k) => /cite|bib/i.test(k)).map((k) => this.place(k))));
    const starts = (await this.starts).filter((s) => s && s.page === at.page && Math.abs(s.x - at.x) < 40 && s.y < at.y - 3);
    const end = Math.max(-Infinity, ...starts.map((s) => s.y));
    const first = lines.findIndex((l) => l.y <= at.y + 1 && l.y > at.y - 30 && l.x0 >= at.x - 12 && l.x0 < at.x + 60);
    if (first < 0) return null;
    const entry = [lines[first]];
    for (let i = first + 1; i < lines.length && entry.length < 12; i++) {
      const l = lines[i];
      const step = entry[entry.length - 1].y - l.y;
      if (step <= 0 || step > l.h * 2.2 || l.y < end) break;
      entry.push(l);
    }
    return { text: joinLines(entry).slice(0, 600), page: at.page, y: Math.round(at.y) };
  }

  /** Papers whose citations are plain text: [12] or [3, 5-7]. */
  async numbered(text) {
    const wanted = new Set();
    for (const [, list] of text.matchAll(/\[(\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*)\]/g)) {
      for (const part of list.split(/[,;]/)) {
        const [a, b = a] = part.split(/[–-]/).map(Number);
        for (let n = a; n <= b && n - a < 20; n++) wanted.add(n);
      }
    }
    if (!wanted.size) return [];
    this.list ??= this.readList();
    const list = await this.list;
    return [...wanted].filter((n) => list.has(n)).map((n) => ({ label: `[${n}]`, ...list.get(n) }));
  }

  async readList() {
    const list = new Map();
    for (let page = this.pdf.numPages - 1; page >= 0; page--) {
      const lines = await this.linesOf(page);
      const heading = lines.findLastIndex((l) => /^(\d+\.?\s*)?(references|bibliography)$/i.test(l.text.trim()));
      let current = null;
      for (const l of lines.slice(heading + 1)) {
        const m = l.text.trim().match(/^\[(\d{1,3})\]\s*(.*)/);
        if (m) {
          current = { page, y: Math.round(l.y + l.h), lines: [{ ...l, text: m[2] }] };
          if (!list.has(Number(m[1]))) list.set(Number(m[1]), current);
        } else if (current && current.lines.length < 12) current.lines.push(l);
      }
      if (heading >= 0) break;
    }
    for (const [n, e] of list) list.set(n, { text: joinLines(e.lines).slice(0, 600), page: e.page, y: e.y });
    return list;
  }
}
