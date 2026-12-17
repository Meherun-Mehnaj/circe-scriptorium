'use strict';
// Reads and writes marks as standard PDF annotations (Ink / Highlight / Stamp for notes / FreeText for typed text), so
// every other PDF reader shows them. The original mark is kept as JSON under a private key so that it stays
// fully editable when the file is opened here again.

const { PDFDocument, PDFRawStream, decodePDFRawStream, PDFName, PDFHexString, PDFString, PDFArray, PDFDict, PDFRef } = require('./pdf-lib.min.js');
const { bbox, strokePieces, textAxis, stickers, flatEnds, onTop, wordsSize, hexToRgb, sanitize } = require('../media/shared.js');

const KEY = PDFName.of('CircePDF');
const NOTEBOOK = PDFName.of('CirceNotebook'); // in the document catalog: the side notebook, as JSON
const name = (s) => PDFName.of(s);
const fmt = (n) => String(Math.round(n * 1000) / 1000);
const rgb01 = (hex) => hexToRgb(hex).map((v) => Math.round((v / 255) * 1000) / 1000);

function load(bytes) {
  return PDFDocument.load(bytes, { updateMetadata: false });
}

/** Remove our annotations from the document and return the marks they held. */
function extract(doc) {
  const { context } = doc;
  const marks = [];
  doc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.lookup(name('Annots'));
    if (!(annots instanceof PDFArray)) return;
    const drop = new Set(); // refs to remove (our annotations and any popups attached to them)
    for (let i = annots.size() - 1; i >= 0; i--) {
      const dict = annots.lookup(i);
      if (!(dict instanceof PDFDict)) continue;
      const raw = dict.lookup(KEY);
      if (!(raw instanceof PDFHexString || raw instanceof PDFString)) continue;
      let mark = null;
      try { mark = sanitize({ ...JSON.parse(raw.decodeText()), page: pageIndex }); } catch { /* not ours after all */ }
      if (!mark) continue;
      marks.push(mark);

      const popup = dict.get(name('Popup'));
      if (popup instanceof PDFRef) drop.add(popup);
      for (const ref of appearanceRefs(context, dict)) context.delete(ref);
      const ref = annots.get(i);
      annots.remove(i);
      if (ref instanceof PDFRef) context.delete(ref);
    }
    for (let i = annots.size() - 1; i >= 0; i--) {
      const ref = annots.get(i);
      if (drop.has(ref)) { annots.remove(i); context.delete(ref); }
    }
  });
  marks.push(...takeNotebook(doc));
  return marks.sort((a, b) => a.z - b.z);
}

function takeNotebook(doc) {
  const ref = doc.catalog.get(NOTEBOOK);
  const stream = doc.catalog.lookup(NOTEBOOK);
  if (!(stream instanceof PDFRawStream)) return [];
  let blocks;
  try { blocks = JSON.parse(Buffer.from(decodePDFRawStream(stream).decode()).toString('utf8')); } catch { return []; }
  doc.catalog.delete(NOTEBOOK);
  if (ref instanceof PDFRef) doc.context.delete(ref);
  return Array.isArray(blocks) ? blocks.map(sanitize).filter((b) => b && b.kind === 'block') : [];
}

// Without this every save would leave the previous drawing behind as dead weight in the file.
function appearanceRefs(context, annot) {
  const refs = [];
  const ap = annot.lookup(name('AP'));
  const normal = ap instanceof PDFDict ? ap.get(name('N')) : undefined;
  if (!(normal instanceof PDFRef)) return refs;
  refs.push(normal);
  const stream = context.lookup(normal);
  const res = stream && stream.dict && stream.dict.lookup(name('Resources'));
  const xobjects = res instanceof PDFDict ? res.lookup(name('XObject')) : undefined;
  const inner = xobjects instanceof PDFDict ? xobjects.get(name('Fm0')) : undefined;
  if (inner instanceof PDFRef) refs.push(inner);
  return refs;
}

/** Add marks to the document. Returns how many could not be placed (their page is gone). */
function embed(doc, all) {
  const blocks = all.filter((m) => m.kind === 'block');
  const marks = all.filter((m) => m.kind !== 'block');
  if (blocks.length) {
    const json = new Uint8Array(Buffer.from(JSON.stringify(blocks), 'utf8'));
    doc.catalog.set(NOTEBOOK, doc.context.register(doc.context.flateStream(json)));
  }
  const pages = doc.getPages();
  // Highlighters go underneath pens, exactly as on screen.
  const ordered = [...marks].sort((a, b) => onTop(a) - onTop(b) || a.z - b.z);
  let lost = 0;
  for (const mark of ordered) {
    const page = pages[mark.page];
    if (!page) { lost++; continue; }
    const ref = doc.context.register(annotation(doc.context, mark, page.ref));
    const annots = page.node.lookup(name('Annots'));
    if (annots instanceof PDFArray) annots.push(ref);
    else page.node.set(name('Annots'), doc.context.obj([ref]));
  }
  return lost;
}

function annotation(context, mark, pageRef) {
  const b = bbox(mark);
  const rect = [b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1].map((n) => Math.round(n * 100) / 100);
  const { content: base, resources } = {
    text: textContent,
    note: noteResources,
    words: noteResources,
  }[mark.kind]?.(mark) ?? strokeContent(mark);
  const content = base + stickerContent(mark);

  // The shape is painted opaque inside a transparency group and the opacity is applied to the
  // group as a whole; otherwise every overlap inside one stroke would show as a darker blob.
  const form = { Type: 'XObject', Subtype: 'Form', BBox: rect };
  const inner = context.register(context.flateStream(content, {
    ...form, Resources: resources, Group: { S: 'Transparency', CS: 'DeviceRGB', I: true },
  }));
  const outer = context.register(context.flateStream('/GS0 gs /Fm0 Do', {
    ...form,
    Resources: {
      ExtGState: {
        GS0: { Type: 'ExtGState', ca: mark.opacity, CA: mark.opacity, BM: onTop(mark) ? 'Normal' : 'Multiply' },
      },
      XObject: { Fm0: inner },
    },
  }));

  const dict = context.obj({
    Type: 'Annot',
    Subtype: { text: 'Highlight', note: 'Stamp', words: 'FreeText' }[mark.kind] || 'Ink',
    Rect: rect,
    ...(mark.kind === 'words' ? {} : { C: rgb01(mark.stops[0]) }), // on typed text this would be its background
    CA: mark.opacity,
    F: mark.quiet ? 2 : 4, // hidden comments stay hidden in other readers; the rest is printed
    P: pageRef,
    AP: { N: outer },
  });
  if (mark.kind === 'text') {
    dict.set(name('QuadPoints'), context.obj(mark.quads.flatMap(([tl, tr, br, bl]) => [tl, tr, bl, br].flat())));
  } else if (mark.kind === 'words') { // enough for other programs to edit the text too
    dict.set(name('DA'), PDFString.of(`${rgb01(mark.stops[0]).join(' ')} rg /Helv ${fmt(mark.size)} Tf`));
    dict.set(name('BS'), context.obj({ W: 0 }));
  } else if (mark.kind !== 'note') {
    dict.set(name('InkList'), context.obj([mark.points.flat()]));
    dict.set(name('BS'), context.obj({ W: mark.size, S: 'S' }));
  }
  const contents = mark.comment || mark.text;
  if (contents) dict.set(name('Contents'), PDFHexString.fromText(contents));
  dict.set(name('NM'), PDFHexString.fromText(mark.id));
  dict.set(KEY, PDFHexString.fromText(JSON.stringify(mark)));
  return dict;
}

function strokeContent(mark) {
  const out = [`${flatEnds(mark) ? 0 : 1} J 1 j ${fmt(mark.size)} w`];
  for (const { color, pts } of strokePieces(mark)) {
    const path = pts.map((p, i) => `${fmt(p[0])} ${fmt(p[1])} ${i ? 'l' : 'm'}`).join(' ');
    out.push(`${rgb01(color).join(' ')} RG ${path} S`);
  }
  return { content: out.join('\n'), resources: {} };
}

const OPERATORS = { M: 'm', L: 'l', C: 'c', Z: 'h' };

// The built-in PDF fonts only know the Windows-1252 characters. Others are left out of the drawn
// note (or become "?"), but the annotation's Contents always has the full text.
const WIN = new Map();
for (let i = 32; i < 256; i++) WIN.set(new TextDecoder('windows-1252').decode(Uint8Array.of(i)), i);
function winAnsiHex(text) {
  return [...text.replace(/[\p{Extended_Pictographic}‍️]/gu, '')]
    .map((ch) => (WIN.get(ch) ?? 63).toString(16).padStart(2, '0')).join('');
}

const noteResources = (mark) => ({
  content: '',
  resources: {
    Font: { F0: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' } },
    ...(mark.stops.length > 1 ? { Shading: { Sh0: axialShading(mark.stops, mark.kind === 'words' ? [0, 0, (wordsSize(mark)[0] / mark.size) * 100, 0] : [-50, 0, 50, 0]) } } : {}),
  },
});

function stickerContent(mark) {
  let out = '';
  for (const { shapes, matrix, text = [], fs, ink } of stickers(mark)) {
    out += `\nq ${matrix.map((n) => n.toFixed(5)).join(' ')} cm 1 J 1 j`;
    for (const s of shapes) {
      const path = s.d.replace(/([MLCZ])([^MLCZ]*)/g, (_, op, nums) => `${nums.trim()} ${OPERATORS[op]} `);
      if (s.fill === 'paint' && mark.stops.length > 1) {
        out += ` q ${path}W n /Sh0 sh Q`;
        if (!s.stroke) continue;
        out += ` ${rgb01(s.stroke).join(' ')} RG ${fmt(s.w)} w ${path}S`;
        continue;
      }
      if (s.fill) out += ` ${rgb01(s.fill === 'paint' ? mark.stops[0] : s.fill).join(' ')} rg`;
      if (s.stroke) out += ` ${rgb01(s.stroke).join(' ')} RG ${fmt(s.w)} w`;
      out += ` ${path}${s.fill && s.stroke ? 'B' : s.fill ? 'f' : 'S'}`;
    }
    if (text.length) {
      const painted = ink === 'paint'; // the letters become a stencil for the gradient
      out += ` ${painted ? 'BT 7 Tr' : `${rgb01(ink).join(' ')} rg BT`} /F0 ${fmt(fs)} Tf`; // -1: the sticker box has y pointing down
      for (const t of text) out += ` 1 0 0 -1 ${fmt(t.x - t.w / 2)} ${fmt(t.y)} Tm <${winAnsiHex(t.text)}> Tj`;
      out += painted ? ' ET /Sh0 sh' : ' ET';
    }
    out += ' Q';
  }
  return out;
}

function textContent(mark) {
  const quads = mark.quads.map((q) => q.map((p, i) => `${fmt(p[0])} ${fmt(p[1])} ${i ? 'l' : 'm'}`).join(' ') + ' h').join('\n');
  if (mark.stops.length === 1) return { content: `${rgb01(mark.stops[0]).join(' ')} rg\n${quads} f`, resources: {} };

  return { content: `q\n${quads} W n\n/Sh0 sh\nQ`, resources: { Shading: { Sh0: axialShading(mark.stops, textAxis(mark).flat()) } } };
}

function axialShading(stops, coords) {
  const colors = stops.map(rgb01);
  const parts = colors.slice(1).map((c, i) => ({ FunctionType: 2, Domain: [0, 1], C0: colors[i], C1: c, N: 1 }));
  const fn = parts.length === 1 ? parts[0] : {
    FunctionType: 3, Domain: [0, 1], Functions: parts,
    Bounds: parts.slice(1).map((_, i) => (i + 1) / parts.length),
    Encode: parts.flatMap(() => [0, 1]),
  };
  return { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: coords, Function: fn, Extend: [true, true] };
}

/** Split a file into what the viewer should render (our marks removed) and the marks themselves. */
async function open(bytes) {
  const doc = await load(bytes);
  const marks = extract(doc);
  return { marks, view: marks.length ? await save(doc) : bytes };
}

/** Put `marks` into the file, replacing whatever marks of ours it already holds. */
async function write(bytes, marks) {
  const doc = await load(bytes);
  extract(doc);
  const lost = embed(doc, marks);
  return { bytes: await save(doc), lost };
}

const save = (doc) => doc.save({ addDefaultPage: false, updateFieldAppearances: false });

module.exports = { open, write };
