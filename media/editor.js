import * as pdfjsLib from './pdfjs/pdf.min.mjs';
import { Reading, showOverview } from './reading.js';
import { captionNear, Citations, citeFacts, hasMath, joinAccents, pdfOpener, printedPage, renderLatex, renderText } from './research.js';
import { HIGHLIGHTS, plain, render, TEXT_COLORS, toMarkdown } from './richtext.js';

const R = globalThis.Circe;
const { clamp, round } = R;
const vscode = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
const BASE = document.body.dataset.base;
const SVG = 'http://www.w3.org/2000/svg';

globalThis.pdfjsLib = pdfjsLib; // pdf_viewer.mjs expects to find it here
const { EventBus, PDFFindController, PDFLinkService, PDFViewer } = await import('./pdfjs/pdf_viewer.mjs');

// ───────────────────────── Colors ─────────────────────────

const QUICK = ['#ffe14d', '#ff9f43', '#ff5c5c', '#ff6bd6', '#a66bff', '#4da3ff', '#2ed9c3', '#5fd35f', '#1a1a1a'];
const GRADIENTS = {
  'Rainbow': ['#ff2d2d', '#ff8c00', '#ffe600', '#2ecc40', '#00b7ff', '#5b4bff', '#c04bff', '#ff2d2d'],
  'Pastel rainbow': ['#ffb3ba', '#ffdfba', '#ffffba', '#baffc9', '#bae1ff', '#d5baff', '#ffb3ba'],
  'Neon rainbow': ['#ff00aa', '#ff7b00', '#eaff00', '#00ff9d', '#00c3ff', '#b300ff', '#ff00aa'],
  'Unicorn': ['#ff9de2', '#c9a0ff', '#8ecbff', '#a0ffe6', '#fff3a0', '#ff9de2'],
  'Cotton candy': ['#ffb6e6', '#b6d8ff'],
  'Sunset': ['#ffd05c', '#ff7e5f', '#e0417f', '#6a3093'],
  'Fire': ['#fff04d', '#ff9500', '#ff3b00', '#b00020'],
  'Peach': ['#ffe5b4', '#ffb199', '#ff8fab'],
  'Gold': ['#fff3b0', '#f4c430', '#b8860b', '#f4c430', '#fff3b0'],
  'Lime': ['#f4ff61', '#a8ff3e', '#1fd1a5'],
  'Forest': ['#b7e778', '#4caf50', '#0b6b3a'],
  'Mermaid': ['#7cffcb', '#33c9dc', '#7a5cff', '#ff8adf'],
  'Ocean': ['#a1ffef', '#2fb8ff', '#2451d6'],
  'Aurora': ['#00ffa3', '#00c2ff', '#8f5bff', '#00ffa3'],
  'Galaxy': ['#ff6ec7', '#7b2ff7', '#1b1f6b', '#00d4ff'],
  'Berry': ['#ff8fb1', '#c2185b', '#4a148c'],
};
const CYCLE = ['#ff8a8a', '#ffb454', '#ffe14d', '#7fe07f', '#63d8e8', '#7fa8ff', '#c792ff', '#ff8fdc'];
const NOTE_COLORS = [
  ['#fff08a'], ['#ffc9de'], ['#d8c8ff'], ['#bfe3ff'], ['#bdf2d5'], ['#ffd3ad'],
  GRADIENTS['Cotton candy'], GRADIENTS.Peach, GRADIENTS['Pastel rainbow'],
];
const MAX_STOPS = 12;

const css = (stops, angle = 90) => (stops.length === 1 ? stops[0] : `linear-gradient(${angle}deg, ${stops.join(', ')})`);

function hsvToHex(h, s, v) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return R.rgbToHex([f(5) * 255, f(3) * 255, f(1) * 255]);
}

function hexToHsv(hex) {
  const [r, g, b] = R.hexToRgb(hex).map((c) => c / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max];
}

// ───────────────────────── State ─────────────────────────

const prefs = {
  tool: 'text',
  paint: { pen: { stops: GRADIENTS.Rainbow }, marker: { stops: ['#ffe14d'] }, text: { stops: ['#ffe14d'] }, note: { stops: ['#fff08a'] }, words: { stops: ['#1d1d1f'] } },
  size: { pen: 2.5, marker: 14, note: 110, words: 14 },
  opacity: { pen: 1, marker: 0.5, text: 0.5, note: 1, words: 1 },
  shape: 'sticky',
  sideWidth: 340,
  ui: 'auto',
  pages: 'white',
  shot: { marks: true, copy: true, scale: 4 },
  mine: [],
  draft: [],
  cycle: 0,
  folded: false, // the toolbar is put away
  comments: false, // comments stay out of sight until asked for
};
let mixed = '#ff6bd6'; // the color in the mixer
let inkTool = 'text'; // last tool that has a color; the palette edits this one
let drawTool = 'text'; // the same, but never one that puts down a single mark
const marks = new Map();
const overlays = new Map(); // page index -> overlay
let selected = null;
let locked = '';
let note = null; // while the note editor is open: { id, before: the mark as VS Code knows it }

/** Text that only carries a comment is drawn while comments are shown, or while it is being worked on. */
const shown = (m) => !m.quiet || prefs.comments || selected?.id === m.id || note?.id === m.id;

const THEME_OPACITY = { pen: 1, marker: 0.9, text: 0.5, note: 1, words: 1 };
const PLAIN_OPACITY = { pen: 1, marker: 0.5, text: 0.5, note: 1, words: 1 };

/** Sticky notes and typed text: what they say is on the page itself, not in a comment about it. */
const speaks = (m) => m?.kind === 'note' || m?.kind === 'words';
/** Is this text being typed on the page right now? Then the box it is typed in stands in for it. */
const beingTyped = (m) => m.kind === 'words' && note?.id === m.id;

const savePrefs = debounce(() => vscode.postMessage({ type: 'prefs', prefs }), 300);
function debounce(fn, ms) {
  let t;
  return () => { clearTimeout(t); t = setTimeout(fn, ms); };
}

const REVISIT = 10 * 60 * 1000; // coming back after this long counts as a new visit
const words = (m) => (m.kind === 'block' ? [m.title, m.text].filter(Boolean).join(': ') : m.comment || '');

/** Record a change that has already been applied here, so that VS Code can undo, redo and save it. */
function commit(label, changes) {
  const now = Date.now();
  for (const { before, after } of changes) {
    if (!after) continue;
    if (!before) after.created ??= now;
    else if (words(before) !== words(after)) {
      // Keep the earlier wording for the timeline, but not every pause while writing.
      const written = before.edited ?? before.created ?? now;
      if (words(before) && now - written > REVISIT) after.history = [...(before.history ?? []), { t: written, text: words(before) }].slice(-50);
      after.edited = now;
    }
  }
  if (changes.length) vscode.postMessage({ type: 'edit', label, changes });
}

function put(mark) {
  remove(mark.id);
  marks.set(mark.id, mark);
  overlays.get(mark.page)?.draw(mark);
  refreshNotes();
  refreshTime();
  if (mark.kind === 'block') refreshBook();
}

function remove(id) {
  const old = marks.get(id);
  if (!old) return;
  marks.delete(id);
  overlays.get(old.page)?.erase(id);
  refreshNotes();
  refreshTime();
  if (old.kind === 'block') { unsaved.delete(id); refreshBook(); }
}

// ───────────────────────── PDF viewer ─────────────────────────

const container = $('container');
const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus });
const findController = new PDFFindController({ eventBus, linkService });
const viewer = new PDFViewer({
  container,
  viewer: $('viewer'),
  eventBus,
  linkService,
  findController,
  annotationMode: pdfjsLib.AnnotationMode.ENABLE,
  annotationEditorMode: pdfjsLib.AnnotationEditorType.DISABLE,
  imageResourcesPath: `${BASE}/pdfjs/images/`,
});
linkService.setViewer(viewer);

const openPdf = pdfOpener(pdfjsLib, BASE);
let loadingTask = null;
let citations = null;
let facts = null; // what a reference to this paper needs, once asked for
let fileName = '';
let overview = null; // what the paper says about itself, once asked for

async function loadPdf(data) {
  const restore = viewer.pdfDocument && { top: container.scrollTop, left: container.scrollLeft, scale: viewer.currentScaleValue };
  if (loadingTask) {
    viewer.setDocument(null);
    linkService.setDocument(null);
    await loadingTask.destroy();
  }
  overlays.clear();
  loadingTask = await openPdf(data);
  const pdf = await loadingTask.promise;
  citations = new Citations(pdf);
  facts = null;
  overview = null;
  drawOverview();
  eventBus.on('pagesinit', () => {
    viewer.currentScaleValue = restore ? restore.scale : 'page-width';
    if (restore) container.scrollTo(restore.left, restore.top);
  }, { once: true });
  viewer.setDocument(pdf);
  linkService.setDocument(pdf);
  $('pageCount').textContent = pdf.numPages;
  $('page').value = 1;
}

eventBus.on('pagerendered', ({ pageNumber }) => {
  const index = pageNumber - 1;
  if (overlays.has(index)) return;
  const view = viewer.getPageView(index);
  const overlay = new Overlay(view.div, view.pdfPage);
  overlays.set(index, overlay);
  for (const m of sorted()) if (m.page === index) overlay.draw(m);
  if (selected?.page === index) overlay.outline(selected);
});

const sorted = () => [...marks.values()].sort((a, b) => a.z - b.z);

/** The two SVG layers on a page. Their content is in PDF coordinates; the browser does the scaling. */
class Overlay {
  constructor(pageDiv, pdfPage) {
    this.viewport = pdfPage.getViewport({ scale: 1 });
    const { width, height, transform } = this.viewport;
    const layer = (cls) => {
      const svg = el('svg', { class: `marks ${cls}`, viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none' });
      const g = el('g', { transform: `matrix(${transform.join(' ')})` });
      svg.append(g);
      return [svg, g];
    };
    [this.under, this.underG] = layer('under'); // highlighters, multiplied onto the page
    [this.over, this.overG] = layer('over'); // pens and the selection outline
    this.nodes = new Map();
    this.badges = new Map(); // dots on marks that have a comment
    // pdf.js clears the page element whenever it re-renders it.
    const attach = () => { if (!this.over.isConnected) pageDiv.append(this.under, this.over); };
    attach();
    new MutationObserver(attach).observe(pageDiv, { childList: true });
  }

  toPdf(clientX, clientY) {
    const r = this.over.getBoundingClientRect();
    const x = clamp((clientX - r.left) / r.width, 0, 1) * this.viewport.width;
    const y = clamp((clientY - r.top) / r.height, 0, 1) * this.viewport.height;
    return this.viewport.convertToPdfPoint(x, y);
  }

  /** Screen pixels per PDF point. */
  get scale() { return this.over.getBoundingClientRect().width / this.viewport.width; }

  draw(mark) {
    if (!shown(mark)) { this.erase(mark.id); return; }
    const node = markNode(mark, prefs.pages === 'dark');
    if (beingTyped(mark)) node.style.display = 'none';
    const old = this.nodes.get(mark.id);
    if (old) {
      old.replaceWith(node);
    } else {
      const parent = R.onTop(mark) ? this.overG : this.underG;
      const after = [...parent.children].find((c) => Number(c.dataset.z) > mark.z); // keep stacking order after undo
      parent.insertBefore(node, after || null);
    }
    this.nodes.set(mark.id, node);
    this.badges.get(mark.id)?.remove();
    this.badges.delete(mark.id);
    if (prefs.comments && mark.comment && !speaks(mark)) {
      const [, , x, y] = R.bbox(mark);
      const badge = el('g', { class: 'badge', transform: `translate(${x} ${y})` });
      badge.append(el('circle', { r: 4.5, fill: mark.stops[0] }), el('circle', { r: 1.6, class: 'dot' }));
      this.badges.set(mark.id, badge);
      this.overG.append(badge);
    }
  }

  erase(id) {
    this.nodes.get(id)?.remove();
    this.nodes.delete(id);
    this.badges.get(id)?.remove();
    this.badges.delete(id);
  }

  outline(mark) {
    this.box?.remove();
    this.box = null;
    if (!mark || beingTyped(mark)) return;
    this.box = el('g', {});
    const grips = gripsOf(mark);
    if (grips) {
      const r = 5.5 / this.scale;
      this.box.append(
        el('path', { class: 'outline', d: `M${grips.corners.map((p) => p.join(' ')).join('L')}Z` }),
        el('path', { class: 'stem', d: `M${grips.stem.join(' ')}L${grips.knob.join(' ')}` }),
        ...grips.corners.map(([cx, cy]) => el('circle', { class: 'grip', cx, cy, r })),
        el('circle', { class: 'grip knob', cx: grips.knob[0], cy: grips.knob[1], r: r * 1.15 }),
      );
    } else {
      const [x0, y0, x1, y1] = R.bbox(mark);
      this.box.append(el('rect', { class: 'outline', x: x0 - 3, y: y0 - 3, width: x1 - x0 + 6, height: y1 - y0 + 6, rx: 2 }));
    }
    this.overG.append(this.box);
  }
}

function el(tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const k in attrs) node.setAttribute(k, attrs[k]);
  return node;
}

// ───────────────────────── Resizing and turning ─────────────────────────

const turned = ([x, y], a, [cx, cy] = [0, 0]) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)];
const radians = (deg) => ((deg || 0) * Math.PI) / 180;

/** The box around a note or drawing, turned as it is: { center, half: [w, h], angle }. Null for what can't be resized. */
function frameOf(mark) {
  if (mark.kind === 'note') return { center: mark.points[0], half: [mark.size / 2, mark.size / 2], angle: radians(mark.tilt) };
  if (mark.kind === 'words') {
    const [w, h] = R.wordsSize(mark);
    return { center: R.wordsAt(mark, w / 2, h / 2), half: [w / 2, h / 2], angle: radians(mark.tilt) };
  }
  if (mark.kind === 'text' || mark.points.length < 2) return null;
  const [x0, y0, x1, y1] = R.bbox(mark);
  const { rotation } = overlays.get(mark.page).viewport;
  const half = [(x1 - x0) / 2, (y1 - y0) / 2];
  return { center: [(x0 + x1) / 2, (y0 + y1) / 2], half: rotation % 180 ? half.reverse() : half, angle: radians(rotation) };
}

/** Where a mark can be taken hold of, in PDF coordinates: its corners, and a knob above it to turn it. */
function gripsOf(mark, pad = 3) {
  const overlay = overlays.get(mark.page);
  const frame = !locked && overlay && frameOf(mark);
  if (!frame) return null;
  const { center, half: [w, h], angle } = frame;
  const at = (x, y) => turned([center[0] + x, center[1] + y], angle, center);
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => at(x * (w + pad), y * (h + pad)));
  const reach = h + pad + 24 / overlay.scale;
  const { width, height } = overlay.viewport;
  const fits = (p) => { const [x, y] = overlay.viewport.convertToViewportPoint(...p); return x > 5 && y > 5 && x < width - 5 && y < height - 5; };
  const side = fits(at(0, reach)) || !fits(at(0, -reach)) ? 1 : -1; // below the mark when it is at the top of the page
  return { ...frame, corners, stem: at(0, side * (h + pad)), knob: at(0, side * reach), side };
}

/** What the pointer would take hold of on the selected mark: { type: 'turn' } or { type: 'resize', corner }. */
function gripAt(x, y) {
  const grips = selected && shown(selected) && MOVERS.includes(prefs.tool) && gripsOf(selected);
  if (!grips) return null;
  const overlay = overlays.get(selected.page);
  const r = overlay.over.getBoundingClientRect();
  const away = (p) => { const [px, py] = overlay.viewport.convertToViewportPoint(...p); return Math.hypot(r.left + px * overlay.scale - x, r.top + py * overlay.scale - y); };
  if (away(grips.knob) < 12) return { type: 'turn' };
  const corner = grips.corners.findIndex((p) => away(p) < 10);
  return corner < 0 ? null : { type: 'resize', corner };
}

/** The mark as it would be with the pointer at `p`. */
function reshaped(g, p, shift) {
  const { mark, frame } = g;
  if (g.type === 'turn') {
    const angle = (q) => Math.atan2(q[1] - frame.center[1], q[0] - frame.center[0]);
    let by = ((angle(p) - angle(g.start)) * 180) / Math.PI;
    const upright = speaks(mark) ? (mark.tilt || 0) - g.overlay.viewport.rotation : 0;
    const to = R.turn(upright + by);
    const straight = Math.round(to / 90) * 90;
    if (shift) by = Math.round(to / 15) * 15 - upright;
    else if (Math.abs(to - straight) < 3) by = straight - upright; // easy to set straight again
    return { ...mark, tilt: R.turn((mark.tilt || 0) + by), ...(mark.kind === 'note' ? {} : { points: mark.points.map((q) => turned(q, radians(by), frame.center).map(round)) }) };
  }
  // The opposite corner stays where it is.
  const [corner, anchor] = [g.corners[g.corner], g.corners[(g.corner + 2) % 4]];
  const across = [corner[0] - anchor[0], corner[1] - anchor[1]];
  const to = [p[0] - g.start[0] + across[0], p[1] - g.start[1] + across[1]];
  let k = (to[0] * across[0] + to[1] * across[1]) / (across[0] ** 2 + across[1] ** 2);
  const [lo, hi] = speaks(mark) ? SIZES[mark.kind].map((s) => s / mark.size) : [8 / Math.max(...frame.half) / 2, 12];
  k = clamp(k, Math.min(lo, 1), Math.max(hi, 1));
  const after = { ...mark, points: mark.points.map((q) => q.map((v, i) => round(anchor[i] + k * (v - anchor[i])))), ...(speaks(mark) ? { size: round(mark.size * k) } : {}) };
  return mark.kind === 'note' ? fitNote(after) : after; // typed text keeps its lines
}

/** Show with the pointer what a press would do. */
function showGrip(e) {
  const grip = gripAt(e.clientX, e.clientY);
  let cursor = '';
  if (grip?.type === 'turn') cursor = 'turn';
  else if (grip) {
    const { corners, center } = gripsOf(selected);
    const { viewport } = overlays.get(selected.page);
    const [a, b] = [viewport.convertToViewportPoint(...corners[grip.corner]), viewport.convertToViewportPoint(...center)];
    cursor = ['ew', 'nwse', 'ns', 'nesw'][((Math.round(Math.atan2(a[1] - b[1], a[0] - b[0]) / (Math.PI / 4)) % 4) + 4) % 4];
  } else if (!locked && MOVERS.includes(prefs.tool)) {
    const page = pageAt(e.target);
    const overlay = overlays.get(page);
    const at = overlay?.toPdf(e.clientX, e.clientY);
    const over = overlay && topMarkAt(page, at, 2 / overlay.scale);
    if (prefs.tool === 'words') cursor = ''; // a click types
    else if (speaks(over) || (over && over.id === selected?.id && over.kind !== 'text')) cursor = 'move';
  }
  if (container.dataset.grip !== cursor) container.dataset.grip = cursor;
}

let gradients = 0; // previews and the page can show the same mark at once, so ids must differ

/** Pens and text too dark to see on a dark page are shown light there. */
const lightened = (color) => (Math.max(...R.hexToRgb(color)) < 70 ? '#e8e6e3' : color);

/** With `onDark`, pens too dark to see on a dark page are shown light. The mark itself stays as it is. */
function markNode(mark, onDark = false) {
  const visible = (color) => (onDark ? lightened(color) : color);
  const g = el('g', { opacity: mark.opacity, 'data-z': mark.z, 'data-id': mark.id, ...(mark.theme ? { class: 'themed' } : {}) });
  const path = (pts) => 'M' + pts.map((p) => `${round(p[0])} ${round(p[1])}`).join('L');
  if (mark.kind === 'text') {
    let fill = mark.stops[0];
    if (mark.stops.length > 1) {
      const [a, b] = R.textAxis(mark);
      const id = `grad-${++gradients}`;
      const grad = el('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
      mark.stops.forEach((c, i) => grad.append(el('stop', { offset: i / (mark.stops.length - 1), 'stop-color': c })));
      g.append(grad);
      fill = `url(#${id})`;
    }
    g.append(el('path', { d: mark.quads.map((q) => path(q) + 'Z').join(''), fill }));
  } else if (!speaks(mark)) {
    for (const { color, pts } of R.strokePieces(mark)) {
      g.append(el('path', {
        d: path(pts), stroke: visible(color), 'stroke-width': mark.size,
        fill: 'none', 'stroke-linecap': R.flatEnds(mark) ? 'butt' : 'round', 'stroke-linejoin': 'round',
      }));
    }
  }
  let paint = mark.stops[0];
  if (speaks(mark) && mark.stops.length > 1) {
    const id = `grad-${++gradients}`;
    const [x1, x2] = mark.kind === 'words' ? [0, (R.wordsSize(mark)[0] / mark.size) * 100] : [-50, 50];
    const grad = el('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1, y1: 0, x2, y2: 0 });
    mark.stops.forEach((c, i) => grad.append(el('stop', { offset: i / (mark.stops.length - 1), 'stop-color': c })));
    g.append(grad);
    paint = `url(#${id})`;
  }
  for (const { shapes, matrix, text = [], fs, ink } of R.stickers(mark)) {
    const sticker = el('g', { transform: `matrix(${matrix.map((n) => n.toFixed(5)).join(' ')})`, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    for (const s of shapes) sticker.append(el('path', { d: s.d, fill: s.fill === 'paint' ? paint : s.fill || 'none', ...(s.stroke ? { stroke: s.stroke, 'stroke-width': s.w } : {}) }));
    for (const t of text) {
      const node = el('text', { x: t.x, y: t.y, 'font-size': fs, 'font-family': 'Helvetica, Arial, sans-serif', 'text-anchor': 'middle', style: 'font-kerning: none; white-space: pre', fill: ink === 'paint' ? paint : mark.kind === 'words' ? visible(ink) : ink });
      node.textContent = t.text;
      sticker.append(node);
    }
    g.append(sticker);
  }
  return g;
}

// ───────────────────────── Making marks ─────────────────────────

/** Colors and theme for a new mark. "Next color each time" moves on by one here. */
function nextLook(tool) {
  const paint = prefs.paint[tool];
  if (paint.theme) return { stops: paint.stops.slice(), theme: paint.theme };
  if (!paint.cycle) return { stops: paint.stops.slice() };
  const c = CYCLE[prefs.cycle % CYCLE.length];
  prefs.cycle = (prefs.cycle + 1) % CYCLE.length;
  refreshControls();
  return { stops: [c] };
}

function newMark(kind, page, extra) {
  return { id: crypto.randomUUID(), page, z: Date.now(), kind, ...nextLook(kind), opacity: prefs.opacity[kind], ...extra };
}

/** The selected text, per page: [{ page, quads, text }]. */
function readSelection() {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return [];
  const range = sel.getRangeAt(0);
  const pages = new Map(); // page index -> { rects, text }
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  // When a selection sits inside a single text node the walker's root is that node itself.
  for (let n = walker.root.nodeType === Node.TEXT_NODE ? walker.root : walker.nextNode(); n; n = walker.nextNode()) {
    if (!range.intersectsNode(n) || !n.parentElement.closest('.textLayer')) continue;
    const part = document.createRange();
    part.setStart(n, n === range.startContainer ? range.startOffset : 0);
    part.setEnd(n, n === range.endContainer ? range.endOffset : n.length);
    const page = Number(n.parentElement.closest('.page').dataset.pageNumber) - 1;
    if (!pages.has(page)) pages.set(page, { rects: [], text: '' });
    const entry = pages.get(page);
    const span = n.parentElement.closest('.textLayer span:not(.highlight)');
    if (span?.previousElementSibling?.tagName === 'BR' && span.contains(n) && !n.previousSibling) entry.text += '\n';
    entry.text += part.toString();
    if (part.toString().trim()) entry.rects.push(...[...part.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5));
  }
  const found = [];
  for (const [page, { rects, text }] of pages) {
    const overlay = overlays.get(page);
    if (!overlay || !rects.length) continue;
    found.push({
      page,
      quads: mergeLines(rects).map((r) =>
        [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]].map(([x, y]) => overlay.toPdf(x, y).map(round))),
      // Put words back together that were hyphenated at the end of a line.
      text: text.replace(/[\uFB00-\uFB06]/g, (c) => c.normalize('NFKC')).replace(/(\p{Ll})-\s*\n\s*(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim(),
    });
  }
  return found;
}

/** Turn the current text selection into highlights, one per page. */
function highlightSelection() {
  if (locked) return [];
  const found = readSelection();
  if (!found.length) return [];
  getSelection().removeAllRanges();
  const look = nextLook('text'); // one color even when it spans pages
  const made = found.map((part) => ({
    id: crypto.randomUUID(), page: part.page, z: Date.now(), kind: 'text', ...look, opacity: prefs.opacity.text, quads: part.quads, text: part.text,
  }));
  made.forEach(put);
  commit('Highlight text', made.map((m) => ({ id: m.id, before: null, after: m })));
  savePrefs();
  return made;
}

/** Join the boxes of neighbouring words into one box per line. */
function mergeLines(rects) {
  const lines = [];
  for (const r of rects) {
    const box = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    const h = box.bottom - box.top;
    const line = lines.find((l) => {
      const overlap = Math.min(l.bottom, box.bottom) - Math.max(l.top, box.top);
      const gap = Math.max(l.left, box.left) - Math.min(l.right, box.right);
      const tall = Math.max(h, l.bottom - l.top);
      return overlap > 0.5 * Math.min(h, l.bottom - l.top) && gap < tall * 1.2;
    });
    if (!line) { lines.push(box); continue; }
    line.left = Math.min(line.left, box.left);
    line.right = Math.max(line.right, box.right);
    line.top = Math.min(line.top, box.top);
    line.bottom = Math.max(line.bottom, box.bottom);
  }
  return lines;
}

// ───────────────────────── Pointer ─────────────────────────

let gesture = null;
const MOVERS = ['select', 'note', 'words', 'text', 'quote']; // tools that let you take hold of a note

const pageAt = (target) => {
  const div = target.closest?.('.page');
  return div ? overlays.get(Number(div.dataset.pageNumber) - 1) && Number(div.dataset.pageNumber) - 1 : undefined;
};
/** The page next to a point in the margin around it, so that a screenshot can start a little outside. */
const pageBeside = ({ clientX: x, clientY: y, target }) => {
  if (!container.contains(target)) return undefined;
  return [...overlays].find(([, o]) => {
    const r = o.over.getBoundingClientRect();
    return x > r.left - 60 && x < r.right + 60 && y > r.top - 10 && y < r.bottom + 10 && x < container.getBoundingClientRect().left + container.clientWidth;
  })?.[0];
};
const topMarkAt = (page, [x, y], tol) =>
  sorted().reverse().sort((a, b) => R.onTop(b) - R.onTop(a)).find((m) => m.page === page && shown(m) && R.hit(m, x, y, tol));

container.addEventListener('pointerdown', (e) => {
  closePopups();
  const wasEditing = !!note;
  closeNote();
  $('tip').hidden = $('selBar').hidden = $('refs').hidden = true;
  if (e.button !== 0 || gesture) return;
  const grip = gripAt(e.clientX, e.clientY);
  if (grip) {
    const overlay = overlays.get(selected.page);
    gesture = { ...grip, overlay, page: selected.page, start: overlay.toPdf(e.clientX, e.clientY), mark: selected, frame: frameOf(selected), corners: gripsOf(selected, 0).corners };
    container.dataset.grip = grip.type === 'turn' ? 'turning' : container.dataset.grip;
    e.preventDefault();
    container.focus({ preventScroll: true });
    container.setPointerCapture(e.pointerId);
    return;
  }
  const page = pageAt(e.target) ?? (prefs.tool === 'snip' ? pageBeside(e) : undefined);
  if (page === undefined) return;
  const overlay = overlays.get(page);
  const at = overlay.toPdf(e.clientX, e.clientY);
  const base = { page, overlay, start: at, x: e.clientX, y: e.clientY };

  // Notes can be picked up and dragged straight away.
  const under = MOVERS.includes(prefs.tool) && !locked ? topMarkAt(page, at, 2 / overlay.scale) : null;
  const again = !!under && under.id === selected?.id;
  if (speaks(under)) select(under);
  else if (selected && (prefs.tool === 'text' || prefs.tool === 'quote')) select(null);

  if (prefs.tool === 'words' && under?.kind === 'words') {
    e.preventDefault();
    openNote(under);
    return;
  }
  const add = { note: addNote, words: addWords }[prefs.tool];
  if (add && under?.kind !== prefs.tool) {
    e.preventDefault();
    if (wasEditing) container.focus({ preventScroll: true }); // that click just closed the last note
    else if (!locked) add(page, overlay, at);
    return;
  }
  if (prefs.tool === 'snip') {
    gesture = { ...base, type: 'snip' };
  } else if (prefs.tool === 'pen' || prefs.tool === 'marker') {
    if (locked) return;
    gesture = {
      ...base, type: 'draw',
      mark: newMark(prefs.tool, page, { points: [at.map(round)], size: prefs.size[prefs.tool], period: 200, tilt: overlay.viewport.rotation }),
    };
    overlay.draw(gesture.mark);
  } else if (prefs.tool === 'eraser') {
    if (locked) return;
    gesture = { ...base, type: 'erase', gone: [], last: at };
    eraseAlong(gesture, at);
  } else if (MOVERS.includes(prefs.tool) && selected?.page === page && selected.kind !== 'text' && !locked
      && R.hit(selected, at[0], at[1], 5 / overlay.scale)) {
    gesture = { ...base, type: 'move', again };
  } else {
    gesture = { ...base, type: 'click' }; // let the browser select text; a plain click picks a mark
    return;
  }
  e.preventDefault();
  container.focus({ preventScroll: true });
  container.setPointerCapture(e.pointerId);
});

container.addEventListener('pointermove', (e) => {
  moveBrush(e);
  if (gesture && e.pointerType === 'mouse' && !e.buttons) endGesture(e, false); // let go where nobody told us
  if (!gesture) { hoverComment(e); showGrip(e); return; }
  const { overlay } = gesture;
  if (gesture.type === 'draw') {
    const pts = gesture.mark.points;
    if (e.shiftKey) {
      pts.length = 1;
      pts.push(straight(pts[0], overlay.toPdf(e.clientX, e.clientY)));
    } else {
      const coalesced = e.getCoalescedEvents?.() ?? [];
      for (const c of coalesced.length ? coalesced : [e]) {
        const p = overlay.toPdf(c.clientX, c.clientY);
        const last = pts[pts.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) * overlay.scale >= 1) pts.push(p.map(round));
      }
    }
    gesture.frame ||= requestAnimationFrame(() => {
      if (gesture?.type !== 'draw') return;
      gesture.frame = 0;
      overlay.draw(gesture.mark);
    });
  } else if (gesture.type === 'erase') {
    eraseAlong(gesture, overlay.toPdf(e.clientX, e.clientY));
  } else if (gesture.type === 'click') {
    selectByHand(gesture, e);
  } else if (gesture.type === 'snip') {
    showSnip(snipRect(gesture, e));
  } else if (gesture.type === 'resize' || gesture.type === 'turn') {
    $('actions').hidden = true;
    gesture.after = reshaped(gesture, overlay.toPdf(e.clientX, e.clientY), e.shiftKey);
    gesture.queued ||= requestAnimationFrame(() => {
      if (!gesture?.after) return;
      gesture.queued = 0;
      overlay.draw(gesture.after);
      overlay.outline(gesture.after);
    });
  } else if (gesture.type === 'move') {
    $('actions').hidden = true;
    const p = overlay.toPdf(e.clientX, e.clientY);
    gesture.delta = [p[0] - gesture.start[0], p[1] - gesture.start[1]];
    const shift = `translate(${gesture.delta.join(' ')})`;
    overlay.nodes.get(selected.id).setAttribute('transform', shift);
    overlay.box?.setAttribute('transform', shift);
  }
});

/**
 * The browser doesn't start a text selection when the drag begins in a margin or between letters.
 * When that happens, select from the nearest text instead.
 */
function selectByHand(g, e) {
  if (!['text', 'quote', 'select'].includes(prefs.tool) || !(e.buttons & 1)) return;
  if (!g.byHand) {
    if (!getSelection().isCollapsed) g.native = true;
    if (g.native || Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
    g.moves = (g.moves || 0) + 1;
    if (g.moves < 4) return; // the browser's own selection shows up a moment after the first moves
    g.byHand = true;
    g.from = caretNear(textBoxes(g.page), g.x, g.y, 24);
  }
  if (!g.from) return;
  const target = pageAt(e.target) ?? g.page;
  const to = caretNear(textBoxes(target), e.clientX, e.clientY, Infinity);
  if (to) getSelection().setBaseAndExtent(g.from.node, g.from.offset, to.node, to.offset);
}

function textBoxes(page) {
  const layer = viewer.getPageView(page).div.querySelector('.textLayer');
  const found = [];
  if (!layer) return found;
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.data.trim()) continue;
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    if (node.length > 2 && box.height > box.width * 2) continue; // vertical text, such as the arXiv stamp
    found.push({ node, box });
  }
  return found;
}

/** The text position closest to a point, at most `reach` pixels above or below it. */
function caretNear(boxes, x, y, reach) {
  let best = null;
  let least = Infinity;
  for (const entry of boxes) {
    const { box } = entry;
    const dx = Math.max(box.left - x, 0, x - box.right);
    const dy = Math.max(box.top - y, 0, y - box.bottom);
    if (dy <= reach && dx + dy * 4 < least) { least = dx + dy * 4; best = entry; }
  }
  if (!best) return null;
  const { node } = best;
  const range = document.createRange();
  range.setStart(node, 0);
  const edge = (i) => { range.setEnd(node, i); return i ? range.getBoundingClientRect().right : best.box.left; };
  let lo = 0;
  let hi = node.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (edge(mid) <= x) lo = mid; else hi = mid;
  }
  return { node, offset: x - edge(lo) < edge(hi) - x ? lo : hi };
}

addEventListener('pointerdown', (e) => { if (gesture && e.pointerType === 'mouse') endGesture(e, false); }, true); // a drag whose end was missed
container.addEventListener('pointerup', (e) => endGesture(e, false));
container.addEventListener('pointercancel', (e) => endGesture(e, true));

function endGesture(e, cancelled) {
  const g = gesture;
  gesture = null;
  if (!g) return;
  if (g.type === 'draw') {
    if (g.frame) cancelAnimationFrame(g.frame);
    if (cancelled) { g.overlay.erase(g.mark.id); return; }
    g.mark.points = R.simplify(g.mark.points, 0.15);
    put(g.mark);
    commit(g.mark.kind === 'pen' ? 'Draw' : 'Highlight', [{ id: g.mark.id, before: null, after: g.mark }]);
    savePrefs();
  } else if (g.type === 'erase') {
    commit('Erase', g.gone.map((m) => ({ id: m.id, before: m, after: null })));
  } else if (g.type === 'snip') {
    showSnip(null);
    const r = snipRect(g, e);
    if (!cancelled && r.width > 5 && r.height > 5) takeShot(g.page, r);
  } else if (g.type === 'resize' || g.type === 'turn') {
    if (g.queued) cancelAnimationFrame(g.queued);
    container.dataset.grip = '';
    const after = cancelled ? null : g.after;
    put(after ?? g.mark);
    select(after ?? g.mark);
    if (after) commit(g.type === 'turn' ? 'Turn' : 'Resize', [{ id: after.id, before: g.mark, after }]);
  } else if (g.type === 'move') {
    const d = cancelled ? null : g.delta;
    if (d && Math.hypot(...d) > 0.2) {
      const before = selected;
      const after = { ...before, points: before.points.map((p) => [round(p[0] + d[0]), round(p[1] + d[1])]) };
      put(after);
      select(after);
      commit('Move mark', [{ id: after.id, before, after }]);
    } else {
      put(selected);
      select(selected);
      if (opensOnClick(selected) || (g.again && selected.kind === 'words')) openNote(selected); // text opens on the second click
    }
  } else if (g.type === 'click') {
    const still = Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4;
    if (!still) return;
    const mark = topMarkAt(g.page, g.start, 4 / g.overlay.scale) || null;
    if (prefs.tool === 'select') select(mark);
    if (mark && opensOnClick(mark)) openNote(mark);
  }
}

// On the window, because dragging over text may end outside the page.
addEventListener('pointerup', (e) => {
  const run = { text: highlightSelection, quote: () => quoteSelection(), select: showSelectionBar }[prefs.tool];
  if (run && !e.target.closest?.('#toolbar, #palette, #themes, #findbar, #side, #noteEdit, #actions, #selBar, #refs')) setTimeout(run);
});

/** Shift draws a straight line, snapped flat or upright when it is nearly so. */
function straight(a, b) {
  const dx = Math.abs(b[0] - a[0]);
  const dy = Math.abs(b[1] - a[1]);
  if (dy < dx * 0.1) return [round(b[0]), a[1]];
  if (dx < dy * 0.1) return [a[0], round(b[1])];
  return b.map(round);
}

function eraseAlong(g, to) {
  const tol = 6 / g.overlay.scale;
  const from = g.last;
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / tol));
  for (let i = 1; i <= steps; i++) {
    const x = from[0] + ((to[0] - from[0]) * i) / steps;
    const y = from[1] + ((to[1] - from[1]) * i) / steps;
    for (const m of [...marks.values()]) {
      if (m.page === g.page && shown(m) && R.hit(m, x, y, tol)) { g.gone.push(m); remove(m.id); }
    }
  }
  g.last = to;
}

const opensOnClick = (m) => m.kind === 'note' || (!!m.comment && m.kind !== 'words' && (prefs.comments || m.quiet));

/** Draw a mark that only carries a comment, or typed text, again: it may have to appear or disappear. */
function redrawQuiet(id) {
  const m = marks.get(id);
  if (m?.quiet || m?.kind === 'words') overlays.get(m.page)?.draw(m);
}

function select(mark) {
  if (selected) overlays.get(selected.page)?.outline(null);
  const was = selected;
  selected = mark;
  if (was && was.id !== mark?.id) redrawQuiet(was.id);
  if (mark) redrawQuiet(mark.id);
  if (was?.id !== mark?.id) placeComments();
  if (mark) overlays.get(mark.page)?.outline(mark);
  placeActions();
  refreshControls();
}

function deleteSelected() {
  if (!selected || locked) return;
  const m = selected;
  select(null);
  remove(m.id);
  commit('Delete mark', [{ id: m.id, before: m, after: null }]);
}

// ───────────────────────── Notes and comments ─────────────────────────

/** Where a mark is on the screen. */
function screenBox(mark) {
  const overlay = overlays.get(mark.page);
  if (!overlay) return null;
  const [x0, y0, x1, y1] = R.bbox(mark);
  const r = overlay.over.getBoundingClientRect();
  const k = overlay.scale;
  const a = overlay.viewport.convertToViewportPoint(x0, y0);
  const b = overlay.viewport.convertToViewportPoint(x1, y1);
  return {
    left: r.left + Math.min(a[0], b[0]) * k, right: r.left + Math.max(a[0], b[0]) * k,
    top: r.top + Math.min(a[1], b[1]) * k, bottom: r.top + Math.max(a[1], b[1]) * k,
  };
}

/** Put a floating box just below a mark, or above it when there is no room. */
function placeNear(popup, mark) {
  const box = screenBox(mark);
  const area = container.getBoundingClientRect();
  if (!box || box.bottom < area.top || box.top > area.bottom) return false;
  popup.hidden = false;
  const side = gripsOf(mark)?.side; // leave its handles free
  const below = box.bottom + (side ? (side < 0 ? 42 : 14) : 8);
  const top = below + popup.offsetHeight < innerHeight ? below : box.top - popup.offsetHeight - (side ? (side > 0 ? 42 : 14) : 8);
  popup.style.top = `${clamp(top, area.top + 4, Math.max(area.top + 4, innerHeight - popup.offsetHeight - 4))}px`;
  popup.style.left = `${clamp(box.left, 8, Math.max(8, area.right - popup.offsetWidth - 20))}px`;
  return true;
}

function placeActions() {
  const show = selected && !locked && !note && placeNear($('actions'), selected);
  if (!show) $('actions').hidden = true;
  $('actQuote').hidden = $('actCite').hidden = selected?.kind !== 'text';
  offerRefs();
  if (show) $('actComment').textContent = selected.kind === 'note' ? 'Edit note' : selected.kind === 'words' ? 'Edit text' : selected.comment ? 'Edit comment' : 'Comment';
}
$('actComment').addEventListener('click', () => openNote(selected));
$('actDelete').addEventListener('click', deleteSelected);
$('actCite').addEventListener('click', () => cite(selected.page, selected.text));
$('actQuote').addEventListener('click', () => addQuote(selected.page, selected.quads, selected.text, selected.stops));

const ruler = document.createElement('canvas').getContext('2d');
const measure = (s) => {
  ruler.font = '100px Helvetica, Arial, sans-serif';
  ruler.fontKerning = 'none'; // PDF text has none either
  return ruler.measureText(s).width / 100;
};
/** Wrap the text of a note, or text typed on the page, again after its words, shape or size changed. */
function fitNote(mark) {
  if (mark.kind === 'note') return { ...mark, layout: R.layoutNote(mark, measure) };
  if (mark.kind === 'words') return { ...mark, layout: R.layoutWords(mark, measure, roomFor(mark) / mark.size) };
  return mark;
}

/** How wide typed text can get before it leaves the page, in points. */
function roomFor(mark) {
  const { viewport } = overlays.get(mark.page);
  const [x, y] = viewport.convertToViewportPoint(...mark.points[0]);
  const [x1, y1] = viewport.convertToViewportPoint(...R.wordsAt(mark, 1, 0));
  const until = (at, step, end) => (Math.abs(step) < 1e-3 ? Infinity : ((step > 0 ? end - 6 : 6) - at) / step);
  return Math.max(60, Math.min(until(x, x1 - x, viewport.width), until(y, y1 - y, viewport.height)));
}

function addNote(page, overlay, at) {
  const mark = fitNote(newMark('note', page, {
    points: [at.map(round)], size: prefs.size.note, shape: prefs.shape, tilt: overlay.viewport.rotation,
  }));
  cleanNotes(); // a theme picked for this note doesn't carry over to the next one
  put(mark);
  commit('Add note', [{ id: mark.id, before: null, after: mark }]);
  setTool('select'); // one note per click on the tool
  inkTool = drawTool; // choosing a color later is not meant to bring the notes back
  select(mark);
  openNote(mark);
}

/** Start typing where the page was clicked. VS Code hears about it once there is something to keep. */
function addWords(page, overlay, at) {
  const size = prefs.size.words;
  const tilt = overlay.viewport.rotation;
  const mark = newMark('words', page, { points: [at], size, tilt, layout: { lines: [] } });
  mark.points = [R.wordsAt(mark, 0, -0.62 * size).map(round)]; // the first line is level with the pointer
  put(mark);
  setTool('select');
  inkTool = drawTool;
  select(mark);
  openNote(mark, true);
}

/** New notes start without stickers, in the last plain color. */
function cleanNotes() {
  const { theme, plain } = prefs.paint.note;
  if (!theme) return;
  prefs.paint.note = { stops: plain ?? ['#fff08a'] };
  savePrefs();
}

function openNote(mark, isNew = false) {
  if (locked && mark.kind === 'words') return; // it can be read as it is
  $('noteStickers').hidden = true;
  closeNote();
  note = { id: mark.id, before: isNew ? null : mark };
  redrawQuiet(mark.id);
  if (mark.kind === 'words') select(mark); // without its handles while typing
  visit(mark);
  $('actions').hidden = true;
  $('tip').hidden = true;
  $('noteText').value = mark.comment || '';
  $('noteText').readOnly = !!locked;
  $('noteDelete').hidden = !!locked;
  $('noteLook').hidden = mark.kind !== 'note' || !!locked;
  refreshNoteLook();
  if (!placeEditor(mark)) { note = null; if (isNew) remove(mark.id); else redrawQuiet(mark.id); return; }
  $('noteText').focus({ preventScroll: true }); // at once, or the first letters typed would switch tools
  setTimeout(() => { if (note?.id === mark.id) $('noteText').focus({ preventScroll: true }); }); // a click on the page takes the focus back
}

/** The editor of a note or comment opens beside it. Text is typed right on the page, looking as it will. */
function placeEditor(mark) {
  const box = $('noteEdit');
  const field = $('noteText');
  const onPage = mark.kind === 'words';
  if (box.classList.contains('onPage') !== onPage) {
    box.style.cssText = field.style.cssText = '';
    box.classList.toggle('onPage', onPage);
    field.placeholder = onPage ? 'Type here' : 'Write something…';
  }
  if (!onPage) return placeNear(box, mark);
  const overlay = overlays.get(mark.page);
  const area = container.getBoundingClientRect();
  if (!overlay) return false;
  const r = overlay.over.getBoundingClientRect();
  const k = overlay.scale;
  const [x, y] = overlay.viewport.convertToViewportPoint(...mark.points[0]);
  const [left, top] = [r.left + x * k - area.left, r.top + y * k - area.top];
  if (top < -mark.size * k || top > container.clientHeight) return false;
  box.hidden = false;
  Object.assign(box.style, { left: `${area.left}px`, top: `${area.top}px`, width: `${container.clientWidth}px`, height: `${container.clientHeight}px` });
  const dark = prefs.pages === 'dark';
  const stops = dark ? mark.stops.map(lightened) : mark.stops;
  const painted = stops.length > 1;
  Object.assign(field.style, {
    left: `${left}px`, top: `${top}px`, transform: `rotate(${overlay.viewport.rotation - (mark.tilt || 0)}deg)`,
    fontSize: `${mark.size * k}px`, maxWidth: `${roomFor(mark) * k + 1}px`, opacity: mark.opacity,
    color: painted ? 'transparent' : stops[0], caretColor: stops[0], backgroundImage: painted ? css(stops) : 'none',
  });
  return true;
}

// Scrolling over the box goes to the page under it.
$('noteEdit').addEventListener('wheel', (e) => {
  if (!$('noteEdit').classList.contains('onPage')) return;
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) container.dispatchEvent(new WheelEvent('wheel', e));
  else container.scrollBy(e.deltaX, e.deltaY);
}, { passive: false });

function writtenNote() {
  const mark = marks.get(note.id);
  const text = $('noteText').value;
  return { ...mark, comment: (mark.kind === 'words' ? text.trim() && text.trimEnd() : text.trim()) || undefined };
}

// The page follows along while you type; VS Code hears about it once, in saveNote.
$('noteText').addEventListener('input', () => {
  if (!note || locked) return;
  const mark = fitNote(writtenNote());
  put(mark);
  if (selected?.id === mark.id) selected = mark;
  if (mark.kind !== 'words') return;
  const over = $('noteText').getBoundingClientRect().bottom + 12 - container.getBoundingClientRect().bottom;
  if (over > 0) container.scrollTop += over; // keep the line being typed in view
});

/** Hand over what was typed. Runs whenever the editor might go away, so that nothing is lost. */
function saveNote() {
  if (!note || locked || !marks.has(note.id)) return;
  const after = marks.get(note.id);
  const { before } = note; // null for a comment that VS Code hasn't heard of yet
  if ((after.comment || '') === (before?.comment || '')) return;
  if ((after.quiet || after.kind === 'words') && !after.comment) return; // closeNote removes it
  note.before = after;
  commit({ note: 'Write note', words: before ? 'Edit text' : 'Add text' }[after.kind] ?? 'Comment', [{ id: after.id, before, after }]);
}

function closeNote() {
  if (!note) return;
  const { id, before } = note;
  saveNote();
  const mark = marks.get(id);
  note = null;
  $('noteEdit').hidden = true;
  if ((mark?.quiet || mark?.kind === 'words') && !mark.comment) { // nothing was written, or all of it was deleted
    if (selected?.id === id) select(null);
    remove(id);
    if (before) commit(mark.kind === 'words' ? 'Delete text' : 'Delete comment', [{ id, before, after: null }]);
  } else if (mark?.comment && !speaks(mark) && !prefs.comments && mark.comment !== before?.comment) {
    say('Comment saved. Press M to show or hide comments.');
  }
  redrawQuiet(id);
  if (mark?.kind === 'words' && selected?.id === id) overlays.get(mark.page)?.outline(mark);
  placeActions();
}

$('noteDone').addEventListener('click', () => { closeNote(); container.focus({ preventScroll: true }); });
$('noteDelete').addEventListener('click', () => {
  saveNote();
  const mark = marks.get(note.id);
  const known = note.before;
  note = null;
  $('noteEdit').hidden = true;
  if (selected) select(null);
  if (mark.quiet) {
    remove(mark.id);
    if (known) commit('Delete comment', [{ id: mark.id, before: known, after: null }]);
  } else if (mark.kind === 'note') {
    remove(mark.id);
    commit('Delete note', [{ id: mark.id, before: mark, after: null }]);
  } else if (mark.comment) {
    const after = { ...mark, comment: undefined };
    put(after);
    commit('Delete comment', [{ id: mark.id, before: mark, after }]);
  }
});
addEventListener('blur', () => { saveNote(); saveBook(); });

/** Change color, shape or size of the note that is being edited. */
function styleNote(change) {
  if (!note) return;
  select(marks.get(note.id));
  if (change.shape) { prefs.shape = change.shape; savePrefs(); }
  if (change.stops) { prefs.paint.note = { stops: change.stops }; change = { ...change, theme: selected.theme }; }
  restyle(change);
  $('noteText').focus();
}

for (const stops of NOTE_COLORS) $('noteColors').append(swatch(stops, stops.length > 1 ? 'Gradient' : stops[0], () => styleNote({ stops })));

// Stickers on a note are an extra: they are only there when picked here or in the themes.
for (const [theme, name] of [['', 'No stickers'], ...Object.entries(R.THEMES).map(([id, t]) => [id, t.name])]) {
  const b = document.createElement('button');
  b.title = name;
  b.setAttribute('aria-label', name);
  b.dataset.sticker = theme;
  b.append(theme ? stickerIcon(theme, 0, 22) : 'None');
  b.addEventListener('click', () => styleNote({ theme: theme || undefined }));
  $('noteStickers').append(b);
}
$('noteStickersToggle').addEventListener('click', () => {
  $('noteStickers').hidden = !$('noteStickers').hidden;
  refreshNoteLook();
  placeNear($('noteEdit'), marks.get(note.id));
  $('noteText').focus();
});

function refreshNoteLook() {
  const mark = note && marks.get(note.id);
  if (mark?.kind !== 'note') return;
  $('noteShapes').replaceChildren(...Object.entries(R.NOTES).map(([shape, { name }]) => {
    const b = document.createElement('button');
    b.title = name;
    b.setAttribute('aria-label', name);
    b.setAttribute('aria-pressed', shape === mark.shape);
    b.append(notePreview({ ...mark, shape, theme: undefined }, 26));
    b.addEventListener('click', () => styleNote({ shape }));
    return b;
  }));
  for (const b of $('noteColors').children) b.setAttribute('aria-pressed', b.dataset.stops === mark.stops.join());
  for (const b of $('noteStickers').children) b.setAttribute('aria-pressed', b.dataset.sticker === (mark.theme || ''));
  $('noteStickersToggle').textContent = mark.theme ? `Stickers: ${R.THEMES[mark.theme].name}` : '+ Stickers';
  $('noteStickersToggle').setAttribute('aria-expanded', !$('noteStickers').hidden);
}

function notePreview(mark, s) {
  const svg = el('svg', { viewBox: `0 0 ${s} ${s}`, width: s, height: s });
  const flip = el('g', { transform: `matrix(1 0 0 -1 0 ${s})` });
  flip.append(markNode({ ...mark, kind: 'note', opacity: 1, tilt: 0, size: s - 2, points: [[s / 2, s / 2]], layout: null }));
  svg.append(flip);
  return svg;
}

function hoverComment(e) {
  const page = note || prefs.tool === 'snip' ? undefined : pageAt(e.target);
  const overlay = overlays.get(page);
  const mark = overlay && topMarkAt(page, overlay.toPdf(e.clientX, e.clientY), 3 / overlay.scale);
  // A note you can already read in full needs no bubble.
  const readable = mark?.kind === 'words' || (mark?.kind === 'note' && mark.layout.lines.length && !mark.layout.lines.at(-1)[0].endsWith('…'));
  const tip = $('tip');
  tip.hidden = !mark?.comment || !!readable || (mark.kind !== 'note' && !prefs.comments);
  if (tip.hidden) return;
  tip.textContent = mark.comment;
  tip.style.left = `${clamp(e.clientX + 14, 8, Math.max(8, innerWidth - tip.offsetWidth - 8))}px`;
  tip.style.top = `${clamp(e.clientY + 16, 8, Math.max(8, innerHeight - tip.offsetHeight - 8))}px`;
}
container.addEventListener('pointerleave', () => { $('tip').hidden = true; });
const followScroll = () => {
  $('tip').hidden = true;
  if (note && marks.has(note.id) && !placeEditor(marks.get(note.id))) closeNote();
  placeActions();
};
container.addEventListener('scroll', followScroll);
container.addEventListener('scroll', () => { $('selBar').hidden = true; });
eventBus.on('scalechanging', () => setTimeout(() => {
  if (selected) overlays.get(selected.page)?.outline(selected); // its handles stay the same size on the screen
  followScroll();
}));

/** Everything worth reading back, in page order from top to bottom. */
const noteworthy = () => [...marks.values()]
  .filter((m) => m.comment || (m.kind === 'text' && m.text))
  .sort((a, b) => a.page - b.page || R.bbox(b)[3] - R.bbox(a)[3]);

const refreshNotes = debounce(() => {
  refreshComments();
  const list = noteworthy();
  $('notesCopy').disabled = !list.length;
  $('noteList').dataset.empty = 'Notes, comments and highlighted text show up here.';
  $('noteList').replaceChildren(...list.map((m) => {
    const b = document.createElement('button');
    b.className = 'item';
    b.style.setProperty('--mark', css(m.stops, 180));
    const add = (tag, cls, text) => {
      if (!text) return;
      const n = document.createElement(tag);
      n.className = cls;
      n.textContent = text;
      b.append(n);
    };
    add('span', 'where', `Page ${m.page + 1}`);
    add('q', 'quote', m.kind === 'text' ? m.text : '');
    add('span', 'comment', m.comment);
    b.addEventListener('click', () => goTo(m));
    return b;
  }));
}, 50);

// Comments beside the page, each next to the words it is about. They scroll along with the page.

const commentCards = new Map(); // mark id -> its card
const commented = () => noteworthy().filter((m) => m.comment && !speaks(m));

function refreshComments() {
  const list = commented();
  $('commentCount').textContent = list.length || '';
  const title = `${prefs.comments ? 'Hide' : 'Show'} comments (M)`;
  $('commentsToggle').title = title;
  $('commentsToggle').setAttribute('aria-label', `${title}, ${list.length} in this PDF`);
  $('commentsToggle').setAttribute('aria-pressed', prefs.comments);
  $('margin').hidden = !prefs.comments;
  if (!prefs.comments) return;
  commentCards.clear();
  for (const m of list) {
    const b = document.createElement('button');
    b.className = 'item';
    b.style.setProperty('--mark', css(m.stops, 180));
    for (const [tag, cls, text] of [['q', 'quote', m.kind === 'text' ? m.text : ''], ['span', 'comment', m.comment]]) {
      if (!text) continue;
      const n = document.createElement(tag);
      n.className = cls;
      n.textContent = text;
      b.append(n);
    }
    b.addEventListener('click', () => {
      setTool('select');
      const now = marks.get(m.id);
      if (!now) return;
      select(now);
      openNote(now);
      if (!note) goTo(now); // its place on the page is out of view
    });
    commentCards.set(m.id, b);
  }
  $('comments').replaceChildren(...commentCards.values());
  $('margin').dataset.empty = list.length ? '' : 'No comments yet. Press V, select some words and choose Comment.';
  placeComments();
}

function placeComments() {
  if (!prefs.comments || !viewer.pdfDocument || !commentCards.size) return;
  const from = container.getBoundingClientRect().top - container.scrollTop;
  const cards = [];
  for (const [id, node] of commentCards) {
    const m = marks.get(id);
    const view = m && m.page < viewer.pagesCount && viewer.getPageView(m.page);
    if (!view) continue;
    const [x0, y0, x1, y1] = R.bbox(m);
    const y = Math.min(view.viewport.convertToViewportPoint(x0, y0)[1], view.viewport.convertToViewportPoint(x1, y1)[1]);
    node.classList.toggle('active', selected?.id === id);
    cards.push({ id, node, y: view.div.getBoundingClientRect().top + view.div.clientTop + y - from });
  }
  for (const c of cards) c.h = c.node.offsetHeight;
  cards.sort((a, b) => a.y - b.y);
  const gap = 8;
  const pushUp = (last) => { for (let i = last; i >= 0; i--) cards[i].y = Math.min(cards[i].y, cards[i + 1].y - gap - cards[i].h); };
  const pushDown = (first) => { for (let i = first; i < cards.length; i++) cards[i].y = Math.max(cards[i].y, cards[i - 1].y + cards[i - 1].h + gap); };
  const active = cards.findIndex((c) => c.id === selected?.id);
  if (active >= 0) { // the chosen one sits right at its place and the others make room
    pushUp(active - 1);
    pushDown(active + 1);
  } else if (cards.length) {
    pushDown(1);
    const end = cards[cards.length - 1];
    end.y = Math.min(end.y, container.scrollHeight - end.h - gap);
    pushUp(cards.length - 2);
  }
  for (const { node, y } of cards) node.style.top = `${Math.round(y)}px`;
  scrollComments();
}
const scrollComments = () => { $('comments').style.transform = `translateY(${-container.scrollTop}px)`; };
container.addEventListener('scroll', scrollComments);
eventBus.on('scalechanging', () => setTimeout(placeComments));
eventBus.on('pagesloaded', () => placeComments());
new ResizeObserver(() => placeComments()).observe($('viewer'));
$('margin').addEventListener('wheel', (e) => { if (!e.ctrlKey) container.scrollTop += e.deltaY; }, { passive: true });

function toggleComments() {
  closeNote();
  prefs.comments = !prefs.comments;
  if (!prefs.comments && selected?.quiet) select(null);
  $('tip').hidden = true;
  for (const m of sorted()) if (m.comment && !speaks(m)) overlays.get(m.page)?.draw(m);
  refreshComments();
  savePrefs();
}
$('commentsToggle').addEventListener('click', toggleComments);

/** A short message that goes away by itself. */
function say(text) {
  const box = $('toast');
  box.textContent = text;
  box.hidden = false;
  clearTimeout(say.timer);
  say.timer = setTimeout(() => { box.hidden = true; }, 4000);
}

function goTo(mark) {
  closeNote();
  setTool('select');
  const [x, , , y] = R.bbox(mark);
  viewer.scrollPageIntoView({ pageNumber: mark.page + 1, destArray: [null, { name: 'XYZ' }, Math.max(0, x - 80), y + 90, null] });
  setTimeout(() => { if (marks.has(mark.id)) select(marks.get(mark.id)); }, 250);
}

$('notesCopy').addEventListener('click', (e) => {
  const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ');
  const lines = [];
  let page = -1;
  for (const m of noteworthy()) {
    if (m.page !== page) { page = m.page; lines.push(`${lines.length ? '\n' : ''}## Page ${page + 1}\n`); }
    if (m.kind === 'text' && m.text) lines.push(`- > ${oneLine(m.text)}${m.comment ? `\n  - ${oneLine(m.comment)}` : ''}`);
    else lines.push(`- ${oneLine(m.comment)}`);
  }
  navigator.clipboard.writeText(`${lines.join('\n')}\n`).then(() => flash(e.target, 'Copied'));
});

function flash(button, text) {
  if (!button) return;
  const was = button.dataset.label ??= button.textContent;
  button.textContent = text;
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { button.textContent = was; }, 1200);
}

// ───────────────────────── Screenshots ─────────────────────────

const shots = []; // { blob, url, page, n }
let shotCount = 0;

function snipRect(g, e) {
  const r = g.overlay.over.getBoundingClientRect();
  const x = clamp(e.clientX, r.left, r.right);
  const y = clamp(e.clientY, r.top, r.bottom);
  return { left: Math.min(x, g.x), top: Math.min(y, g.y), width: Math.abs(x - g.x), height: Math.abs(y - g.y) };
}
function showSnip(r) {
  $('snipBox').hidden = !r;
  if (r) for (const k in r) $('snipBox').style[k] = `${r[k]}px`;
}

/** Render part of a page again at high resolution, rather than copying pixels off the screen. */
async function takeShot(page, rect) {
  const overlay = overlays.get(page);
  const r = overlay.over.getBoundingClientRect();
  const k = overlay.scale;
  const [x, y, w, h] = [(rect.left - r.left) / k, (rect.top - r.top) / k, rect.width / k, rect.height / k];
  const scale = Math.min(prefs.shot.scale, 8000 / Math.max(w, h));
  const canvas = newCanvas(w * scale, h * scale);
  const ctx = canvas.getContext('2d');
  const { pdfPage } = viewer.getPageView(page);
  const withMarks = prefs.shot.marks && !snipFor;
  await pdfPage.render({
    canvasContext: ctx, viewport: pdfPage.getViewport({ scale }), transform: [1, 0, 0, 1, -x * scale, -y * scale],
    annotationMode: pdfjsLib.AnnotationMode.ENABLE, background: '#ffffff',
  }).promise;
  if (withMarks) {
    for (const top of [false, true]) {
      const mine = sorted().filter((m) => m.page === page && !m.quiet && R.onTop(m) === top);
      if (!mine.length) continue;
      const svg = el('svg', { viewBox: `${x} ${y} ${w} ${h}`, width: canvas.width, height: canvas.height, preserveAspectRatio: 'none' });
      const g = el('g', { transform: `matrix(${overlay.viewport.transform.join(' ')})` });
      g.append(...mine.map(markNode));
      svg.append(g);
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
      await img.decode();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = top ? 'source-over' : 'multiply';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }
  }
  if (!snipFor) { await addShot(canvas, page); return; }

  const tag = snipFor;
  setSnipFor(null);
  setTool('select');
  const corners = [[rect.left, rect.top], [rect.left + rect.width, rect.top], [rect.left + rect.width, rect.top + rect.height], [rect.left, rect.top + rect.height]];
  const quad = corners.map(([cx, cy]) => overlay.toPdf(cx, cy).map(round));
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  const found = tag === 'figure' ? await captionNear(pdfPage, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]).catch(() => null) : null;
  addBlock({
    type: 'image', tag, image: shrink(canvas), source: { page, quads: [quad] }, stops: [R.TAGS[tag].color],
    ...(found ? { title: found.title, quote: found.caption } : {}),
  });
}

let snipFor = null; // 'equation' or 'figure' while the next screenshot should become such a card
function setSnipFor(tag) {
  snipFor = tag;
  $('hint').hidden = !tag;
  $('hint').textContent = tag === 'equation' ? 'Drag around the equation. Esc to cancel.' : 'Drag around the figure or table. Its caption is picked up by itself. Esc to cancel.';
}

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

async function addShot(canvas, page) {
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
  const shot = { blob, url: URL.createObjectURL(blob), page, n: ++shotCount };
  shots.push(shot);
  showSide('shots');
  refreshShots();
  $('shotList').lastElementChild.scrollIntoView({ block: 'nearest' });
  if (prefs.shot.copy) copyShot(shot);
}

const copyShot = (shot) => navigator.clipboard.write([new ClipboardItem({ 'image/png': shot.blob })])
  .then(() => flash($('shotList').children[shots.indexOf(shot)]?.querySelector('.copy'), 'Copied'));
const forHost = async (shot) => ({ page: shot.page + 1, data: new Uint8Array(await shot.blob.arrayBuffer()) });
const saveShots = async (list) => vscode.postMessage({ type: 'saveImages', images: await Promise.all(list.map(forHost)) });

function refreshShots() {
  $('shotList').dataset.empty = 'Press X, then drag around a part of the page. Every part you take is added here.';
  $('shotsSave').disabled = $('shotsClear').disabled = !shots.length;
  $('shotsJoin').disabled = shots.length < 2;
  $('shotList').replaceChildren(...shots.map((shot, i) => {
    const box = document.createElement('div');
    box.className = 'shot';
    const img = new Image();
    img.src = shot.url;
    img.alt = `Screenshot ${shot.n}, page ${shot.page + 1}`;
    const row = document.createElement('div');
    row.className = 'row';
    const button = (text, title, onClick, cls = '') => {
      const b = document.createElement('button');
      b.className = cls;
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', onClick);
      row.append(b);
      return b;
    };
    button('Copy', 'Copy this image', () => copyShot(shot), 'copy');
    button('Save', 'Save this image', () => saveShots([shot]));
    button('To notebook', 'Put this image in the notebook', () => addImage(shot.blob)).disabled = !!locked;
    button('↑', 'Move up', () => { shots.splice(i - 1, 0, ...shots.splice(i, 1)); refreshShots(); }).disabled = !i;
    button('×', 'Remove', () => { URL.revokeObjectURL(shot.url); shots.splice(i, 1); refreshShots(); });
    box.append(img, row);
    return box;
  }));
}

$('shotsSave').addEventListener('click', () => saveShots(shots));
$('shotsClear').addEventListener('click', () => {
  for (const s of shots.splice(0)) URL.revokeObjectURL(s.url);
  refreshShots();
});
$('shotsJoin').addEventListener('click', async () => {
  const images = await Promise.all(shots.map((s) => createImageBitmap(s.blob)));
  const gap = 24;
  const width = Math.max(...images.map((i) => i.width));
  const height = images.reduce((sum, i) => sum + i.height + gap, -gap);
  const fit = Math.min(1, 16000 / height);
  const canvas = newCanvas(width * fit, height * fit);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(fit, fit);
  let y = 0;
  for (const i of images) { ctx.drawImage(i, 0, y); y += i.height + gap; }
  await addShot(canvas, shots[0].page);
});

for (const [id, key] of [['shotMarks', 'marks'], ['shotCopy', 'copy']]) {
  $(id).addEventListener('change', (e) => { prefs.shot[key] = e.target.checked; savePrefs(); });
}
$('shotScale').addEventListener('change', (e) => { prefs.shot.scale = Number(e.target.value); savePrefs(); });

// ───────────────────────── Notebook ─────────────────────────

const blocks = () => sorted().filter((m) => m.kind === 'block');
const unsaved = new Map(); // blocks with typing VS Code hasn't heard about: id -> what it knows (null: nothing yet)
let lastBlock = null; // new blocks go below the one used last

/** With `stay`, the side panel keeps showing what it shows. */
function addBlock(fields, stay = false) {
  if (locked) return;
  const list = blocks();
  const i = list.findIndex((b) => b.id === lastBlock);
  const z = i < 0 || i === list.length - 1 ? Math.max(Date.now(), (list.at(-1)?.z ?? 0) + 1) : (list[i].z + list[i + 1].z) / 2;
  const block = { id: crypto.randomUUID(), page: -1, z, kind: 'block', text: '', ...fields };
  lastBlock = block.id;
  if (!stay) showSide('book');
  put(block);
  if (block.type === 'text' && !block.tag) unsaved.set(block.id, null); // not worth keeping until something is written
  else commit('Add to notebook', [{ id: block.id, before: null, after: block }]);
  refreshBook();
  if (stay) return;
  const node = blockNodes.get(block.id).node;
  node.scrollIntoView({ block: 'nearest' });
  setTimeout(() => {
    const title = node.querySelector('input.title:not([data-filled])');
    if (title) title.focus({ preventScroll: true });
    else { const area = node.querySelector('.rich'); if (area) focusEnd(area); }
  });
}

async function addQuote(page, quads, quote, stops, card = {}, stay = false) {
  // Look up what the passage cites, but never keep anyone waiting for it.
  const refs = await Promise.race([citations.find(page, quads, quote).catch(() => []), new Promise((r) => setTimeout(r, 1500, []))]);
  addBlock({ type: 'quote', quote, stops: stops.slice(), source: { page, quads }, ...(refs.length ? { refs } : {}), ...card }, stay);
}

function quoteSelection(card) {
  const found = readSelection();
  if (!found.length || locked) return;
  getSelection().removeAllRanges();
  addQuote(found[0].page, found[0].quads, found.map((f) => f.text).join(' '), card ? [R.TAGS[card].color] : shownStops('text'),
    card ? { tag: card, ...(card === 'term' && found[0].text.length < 120 ? { title: found[0].text.replace(/[.,;:]$/, '') } : {}) } : {});
}

/** Comment on the selected words without coloring them. */
function commentSelection() {
  const found = readSelection();
  if (!found.length || locked) return;
  getSelection().removeAllRanges();
  const mark = {
    id: crypto.randomUUID(), page: found[0].page, z: Date.now(), kind: 'text', quiet: true, stops: ['#ffd54f'], opacity: 0.4,
    quads: found[0].quads, text: found.map((f) => f.text).join(' '),
  };
  put(mark);
  select(mark);
  openNote(mark, true);
}

/** Ask VS Code to put a passage and its citation in the draft, or to copy them. */
async function cite(page, text) {
  const pdf = viewer.pdfDocument;
  if (!pdf) return;
  facts ??= citeFacts(pdf, fileName).catch((err) => { facts = null; throw err; });
  const about = await facts;
  vscode.postMessage({ type: 'cite', facts: { ...about, title: about.title || fileName.replace(/\.pdf$/i, '') }, text: joinAccents(text || ''), page: await printedPage(pdf, page) });
}

function citeSelection() {
  const found = readSelection();
  if (!found.length) return;
  getSelection().removeAllRanges();
  cite(found[0].page, found.map((f) => f.text).join(' '));
}

/** With the select tool, offer what can be done with the words that were just selected. */
function showSelectionBar() {
  const sel = getSelection();
  const bar = $('selBar');
  bar.hidden = true;
  if (!sel.rangeCount || sel.isCollapsed || !sel.toString().trim()) return;
  if (!container.contains(sel.anchorNode)) return; // text in the side panel
  const r = [...sel.getRangeAt(0).getClientRects()].filter((box) => box.width > 0.5).at(-1);
  if (!r) return;
  bar.hidden = false;
  bar.style.left = `${clamp(r.right - bar.offsetWidth / 2, 8, innerWidth - bar.offsetWidth - 8)}px`;
  bar.style.top = `${clamp(r.bottom + 8, 8, innerHeight - bar.offsetHeight - 8)}px`;
}
$('selCard').addEventListener('change', (e) => {
  const card = e.target.value;
  e.target.value = '';
  $('selBar').hidden = true;
  if (card) quoteSelection(card);
});
for (const b of $('selBar').querySelectorAll('button')) {
  b.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the selection
  b.addEventListener('click', () => {
    $('selBar').hidden = true;
    ({ quote: () => quoteSelection(), comment: commentSelection, highlight: highlightSelection, cite: citeSelection })[b.dataset.sel]();
  });
}

/** Add a picture, scaled down so that the PDF doesn't balloon. */
async function addImage(file) {
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) { vscode.postMessage({ type: 'error', message: 'That file is not a picture this can read.' }); return; }
  const fit = Math.min(1, 1600 / Math.max(picture.width, picture.height));
  const canvas = newCanvas(picture.width * fit, picture.height * fit);
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
  addBlock({ type: 'image', image: shrink(canvas) });
}

/** PNG, or WebP when that is smaller for a big picture. */
function shrink(canvas) {
  let image = canvas.toDataURL('image/png');
  if (image.length > 700000) {
    const small = canvas.toDataURL('image/webp', 0.9); // keeps transparency, unlike JPEG
    if (small.length < image.length) image = small;
  }
  return image;
}

function stickerIcon(theme, index, size) {
  const svg = el('svg', { viewBox: '-50 -50 100 100', width: size, height: size, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  for (const s of R.THEMES[theme].stickers[index]) svg.append(el('path', { d: s.d, fill: s.fill || 'none', ...(s.stroke ? { stroke: s.stroke, 'stroke-width': s.w } : {}) }));
  return svg;
}

const saveBookSoon = debounce(() => saveBook(), 1000);

const TYPED = ['text', 'title', 'latex'];
const written = (block) => TYPED.some((k) => block[k]?.trim());

/** Hand typing over to VS Code. */
function saveBook() {
  for (const [id, before] of unsaved) {
    const after = marks.get(id);
    if (!after || (!before && !written(after))) continue;
    unsaved.delete(id);
    if (!before || TYPED.some((k) => (before[k] || '') !== (after[k] || ''))) commit('Write in notebook', [{ id, before, after }]);
  }
}

function moveBlock(block, step) {
  const list = blocks();
  const other = list[list.findIndex((b) => b.id === block.id) + step];
  if (!other) return;
  saveBook();
  const [a, b] = [marks.get(block.id), marks.get(other.id)];
  const [a2, b2] = [{ ...a, z: b.z }, { ...b, z: a.z }];
  put(a2);
  put(b2);
  commit('Move in notebook', [{ id: a.id, before: a, after: a2 }, { id: b.id, before: b, after: b2 }]);
}

function deleteBlock(id) {
  const isNew = unsaved.get(id) === null;
  const block = unsaved.get(id) ?? marks.get(id); // as VS Code last heard of it, so one undo brings back the words too
  unsaved.delete(id);
  if (!isNew) saveBook();
  remove(id);
  if (!isNew) commit('Delete from notebook', [{ id, before: block, after: null }]);
}

/** Remember what was typed into a block; saveBook passes it on. */
function typeInto(id, key, value) {
  const before = marks.get(id);
  if (!unsaved.has(id)) unsaved.set(id, before);
  const after = { ...before, [key]: value };
  marks.set(id, after);
  blockNodes.get(id).block = after; // its node already shows it
  saveBookSoon();
}

function leaveBlock(id) {
  setTimeout(() => {
    if (blockNodes.get(id)?.node.contains(document.activeElement) || !document.hasFocus()) return;
    const b = marks.get(id);
    if (unsaved.get(id) === null && b && !written(b)) remove(id); // opened but never used
    else if (b?.type === 'text' && !b.tag && !written(b)) deleteBlock(id); // written in once, emptied since: no empty cells left behind
    else saveBook();
  });
}

function retag(id, tag) {
  const isNew = unsaved.get(id) === null;
  if (!isNew) saveBook();
  const before = marks.get(id);
  const after = { ...before, tag: tag || undefined };
  put(after);
  commit('Change card', [{ id, before: isNew ? null : before, after }]);
}

const TITLES = { term: 'The term', method: 'Name of the method', equation: 'Name of the equation', figure: 'Figure or table', experiment: 'Name of the idea', reflection: 'Title' };
const PROMPTS = {
  term: 'What it means, in your own words…', method: 'How it works, what it needs, where it fails…', equation: 'What it says, what the symbols are…',
  figure: 'What it shows…', experiment: 'What to try, and what you expect…', question: 'What do you want to know?', reflection: 'How did your view change?',
};

function renderBlock(block) {
  const { id, tag } = block;
  const node = document.createElement('div');
  node.className = `block ${block.type}`;
  const make = (name, cls, text) => {
    const n = document.createElement(name);
    n.className = cls;
    if (text) n.textContent = text;
    return n;
  };
  if (block.type !== 'sticker' && (!locked || tag)) {
    const head = make('div', 'cardHead');
    const pill = make('select', 'pill');
    pill.title = 'What kind of card this is';
    pill.disabled = !!locked;
    pill.append(new Option('Note', ''), ...Object.entries(R.TAGS).map(([k, { name }]) => new Option(name, k)));
    pill.value = tag || '';
    if (tag) pill.style.setProperty('--tag', R.TAGS[tag].color);
    pill.classList.toggle('plain', !tag);
    pill.addEventListener('change', () => retag(id, pill.value));
    head.append(pill);
    if (TITLES[tag] || block.title) {
      const title = make('input', 'title');
      title.type = 'text';
      title.value = block.title || '';
      if (block.title) title.dataset.filled = '';
      title.readOnly = !!locked;
      title.placeholder = TITLES[tag] || 'Title';
      title.setAttribute('aria-label', title.placeholder);
      title.addEventListener('input', () => typeInto(id, 'title', title.value));
      title.addEventListener('blur', () => leaveBlock(id));
      head.append(title);
    }
    node.append(head);
  }
  if (block.type === 'image') {
    const img = new Image();
    img.src = block.image;
    img.alt = block.title || block.text || 'Picture';
    if (block.source) {
      img.className = 'linked';
      img.title = `Show in the PDF (page ${block.source.page + 1})`;
      img.addEventListener('click', () => showSource(block));
    }
    node.append(img);
  } else if (block.type === 'sticker') {
    node.append(stickerIcon(block.theme, block.index, 56));
  }
  if (block.quote) {
    const b = make('button', 'from');
    b.title = 'Show in the PDF';
    b.style.setProperty('--mark', css(block.stops ?? ['#ffe14d'], 180));
    b.append(make('q', '', block.quote));
    if (block.source) b.append(make('span', 'where', `Page ${block.source.page + 1}`));
    b.addEventListener('click', () => { if (block.source) showSource(block); });
    node.append(b);
  }
  if (block.refs) {
    const row = make('div', 'refRow');
    for (const r of block.refs) {
      const b = make('button', 'ref', r.label);
      b.title = r.text;
      b.addEventListener('click', () => showRefs([r], b));
      row.append(b);
    }
    node.append(row);
  }
  if (tag === 'equation' || block.latex) node.append(latexField(block));
  if (block.type !== 'sticker') {
    // Formatted as you type, and kept as Markdown.
    const area = make('div', 'rich formatted');
    area.contentEditable = locked ? 'false' : 'true';
    area.spellcheck = true;
    area.setAttribute('role', 'textbox');
    area.setAttribute('aria-multiline', 'true');
    area.dataset.placeholder = PROMPTS[tag] || { quote: 'Write about this…', image: 'Add a caption…', text: 'Write anything… $x^2$ becomes math' }[block.type];
    area.setAttribute('aria-label', area.dataset.placeholder);
    area.append(render(block.text));
    let text = block.text;
    const blank = () => area.classList.toggle('blank', !area.textContent.trim() && !area.querySelector('li, h1, h2, h3, h4'));
    blank();
    const shown = make('div', 'shown'); // the text with its math rendered, while it isn't being edited
    const show = () => {
      const math = hasMath(text) && document.activeElement !== area;
      if (math) renderText(shown, text, true);
      shown.hidden = !math;
      area.hidden = math;
    };
    shown.addEventListener('click', () => { shown.hidden = true; area.hidden = false; focusEnd(area); });
    area.addEventListener('keydown', (e) => keyInCell(e, area, id));
    area.addEventListener('input', (e) => {
      if (e.inputType === 'insertText' && e.data === ' ' && lineShortcut(area)) return; // it changes the text again
      text = toMarkdown(area, getComputedStyle(area).color);
      blank();
      typeInto(id, 'text', text);
      placeFormatBar();
    });
    area.addEventListener('focus', () => showFormatBar(area));
    area.addEventListener('blur', () => { setTimeout(show); leaveBlock(id); hideFormatBarSoon(); });
    area.addEventListener('paste', (e) => {
      if (pictures(e.clipboardData).length) return; // a picture becomes a block of its own
      e.preventDefault();
      const lines = e.clipboardData.getData('text/plain').split(/\r?\n/);
      const html = lines.map((l) => l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')).join('<br>');
      // VS Code pastes with an editing command, and the page refuses one command inside another: insert once it's done.
      setTimeout(() => {
        if (document.activeElement !== area) return;
        if (lines.length > 1) document.execCommand('insertHTML', false, html); // one step to undo, lines kept
        else document.execCommand('insertText', false, lines[0]);
      });
    });
    area.addEventListener('drop', (e) => {
      if (e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      const at = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (at) { getSelection().removeAllRanges(); getSelection().addRange(at); }
      document.execCommand('insertText', false, e.dataTransfer.getData('text/plain'));
    });
    show();
    node.append(area, shown);
  }
  node.addEventListener('focusin', () => { lastBlock = id; });
  node.addEventListener('pointerdown', () => { lastBlock = id; });
  if (!locked) {
    const tools = make('div', 'blockTools');
    for (const [text, title, run] of [['↑', 'Move up', () => moveBlock(block, -1)], ['↓', 'Move down', () => moveBlock(block, 1)], ['×', 'Delete', () => deleteBlock(id)]]) {
      const b = make('button', '', text);
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', run);
      tools.append(b);
    }
    node.append(tools);
  }
  return node;
}

function latexField(block) {
  const box = document.createElement('div');
  box.className = 'latex';
  const area = document.createElement('textarea');
  area.value = block.latex || '';
  area.rows = 1;
  area.spellcheck = false;
  area.readOnly = !!locked;
  area.placeholder = 'LaTeX, such as \\eta = \\epsilon\\,\\mathrm{sign}(\\nabla_x J)';
  area.setAttribute('aria-label', 'LaTeX');
  const view = document.createElement('div');
  const show = () => view.replaceChildren(...(area.value.trim() ? [renderLatex(area.value)] : []));
  area.addEventListener('input', () => { typeInto(block.id, 'latex', area.value); show(); });
  area.addEventListener('blur', () => leaveBlock(block.id));
  show();
  box.append(area, view);
  return box;
}

// ───────────────────────── Moving between cells ─────────────────────────

/** The writing area of the nearest block before (-1) or after (1) this one that has one. */
function neighbourArea(id, step) {
  const list = blocks();
  for (let i = list.findIndex((b) => b.id === id) + step; i >= 0 && i < list.length; i += step) {
    const area = blockNodes.get(list[i].id)?.node.querySelector('.rich');
    if (area) return area;
  }
  return null;
}

/** Put the caret at the start or the end of a cell. */
function enterCell(area, atEnd) {
  if (area.hidden) { // its math was drawn: show the text to edit instead
    area.hidden = false;
    const shown = area.nextElementSibling;
    if (shown?.classList.contains('shown')) shown.hidden = true;
  }
  area.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(area);
  range.collapse(!atEnd);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
  area.scrollIntoView({ block: 'nearest' });
}

/** Whether the caret is on the first (-1) or the last (1) line of its cell. */
function caretAtEdge(area, step) {
  const sel = getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return false;
  const range = sel.getRangeAt(0);
  let rect = range.getClientRects()[0];
  if (!rect) {
    const n = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer.childNodes[range.startOffset] ?? range.startContainer : range.startContainer.parentElement;
    rect = (n.nodeType === Node.ELEMENT_NODE ? n : n.parentElement).getBoundingClientRect();
  }
  const box = area.getBoundingClientRect();
  return step < 0 ? rect.top - box.top < 14 : box.bottom - rect.bottom < 14;
}

const emptyCell = (area, id) => {
  const b = marks.get(id);
  return b?.type === 'text' && !b.tag && !b.title && !b.latex && !area.textContent && !area.querySelector('li, h1, h2, h3, h4');
};

function keyInCell(e, area, id) {
  if (e.isComposing || locked || e.ctrlKey || e.metaKey || e.altKey) return;
  // Backspace in an empty cell removes it and goes on writing in the one above.
  if (e.key === 'Backspace' && emptyCell(area, id)) {
    e.preventDefault();
    const to = neighbourArea(id, -1) ?? neighbourArea(id, 1);
    const atEnd = to === neighbourArea(id, -1);
    deleteBlock(id);
    if (to) enterCell(to, atEnd);
    return;
  }
  // Up from the first line and down from the last go on to the next cell.
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey) {
    const step = e.key === 'ArrowUp' ? -1 : 1;
    const to = caretAtEdge(area, step) && neighbourArea(id, step);
    if (to) { e.preventDefault(); enterCell(to, step < 0); }
  }
}

/** "# ", "## "…, "- " or "1. " at the start of a line make a heading or a list, as in other writing apps. */
function lineShortcut(area) {
  const sel = getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return false;
  const caret = sel.getRangeAt(0);
  const node = caret.startContainer;
  if (node.nodeType !== Node.TEXT_NODE || !area.contains(node)) return false;
  // the box the line is in: a line of its own, or the cell
  let box = node.parentNode;
  while (box !== area && !/^(DIV|P|LI|H\d)$/.test(box.tagName)) box = box.parentNode;
  if (box !== area && !/^(DIV|P)$/.test(box.tagName)) return false; // a list or a heading already
  let top = node;
  while (top.parentNode !== box) top = top.parentNode;
  // the line starts after the last box or line break before the words
  let prev = top.previousSibling;
  while (prev && !(prev.nodeType === Node.ELEMENT_NODE && /^(DIV|P|H\d|UL|OL|BR)$/.test(prev.tagName))) prev = prev.previousSibling;
  const before = document.createRange();
  if (prev) before.setStartAfter(prev); else before.setStart(box, 0);
  before.setEnd(caret.startContainer, caret.startOffset);
  const m = before.toString().replace(/\u00a0/g, ' ').match(/^(#{1,4}|[-*]|1[.)]) $/);
  if (!m) return false;
  sel.removeAllRanges();
  sel.addRange(before);
  document.execCommand('delete');
  if (m[1].startsWith('#')) format('formatBlock', `h${m[1].length}`);
  else format(m[1] === '-' || m[1] === '*' ? 'insertUnorderedList' : 'insertOrderedList');
  return true;
}

function focusEnd(area) {
  area.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(area);
  range.collapse(false);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
}

// ───────────────────────── Formatting in the notebook ─────────────────────────

let writing = null; // the notebook text being written in
let picking = null; // { area, range } while the system's color picker is open
const fmtBar = document.createElement('div');
fmtBar.id = 'fmtBar';
fmtBar.hidden = true;
fmtBar.setAttribute('role', 'toolbar');
fmtBar.setAttribute('aria-label', 'Formatting');
const fmtMenu = document.createElement('div');
fmtMenu.id = 'fmtMenu';
fmtMenu.hidden = true;
document.body.append(fmtBar, fmtMenu);

const STYLES = [['div', 'Normal text'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['h4', 'Heading 4']];

/** A formatting command on the selected words, or on what is typed next. */
function format(command, value) {
  if (!writing) return;
  writing.focus({ preventScroll: true });
  document.execCommand('styleWithCSS', false, command === 'foreColor' || command === 'hiliteColor');
  document.execCommand(command, false, value);
  document.execCommand('styleWithCSS', false, false);
  fmtMenu.hidden = true;
  refreshFormatBar();
}

function fmtButton(label, title, run, wrap) {
  const b = document.createElement('button');
  b.title = title;
  b.setAttribute('aria-label', title);
  if (wrap) { const w = document.createElement(wrap); w.textContent = label; b.append(w); } else b.textContent = label;
  b.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the selection
  b.addEventListener('click', run);
  fmtBar.append(b);
  return b;
}

/** A small menu under a button of the bar. */
function openFmtMenu(button, items) {
  if (!fmtMenu.hidden && fmtMenu.dataset.for === button.title) { fmtMenu.hidden = true; return; }
  fmtMenu.replaceChildren(...items);
  for (const b of fmtMenu.querySelectorAll('button')) b.addEventListener('pointerdown', (e) => e.preventDefault());
  fmtMenu.dataset.for = button.title;
  fmtMenu.hidden = false;
  const r = button.getBoundingClientRect();
  fmtMenu.style.left = `${clamp(r.left, 4, innerWidth - fmtMenu.offsetWidth - 4)}px`;
  fmtMenu.style.top = `${r.bottom + 4 + fmtMenu.offsetHeight < innerHeight ? r.bottom + 4 : r.top - fmtMenu.offsetHeight - 4}px`;
}

function swatches(colors, first, run) {
  const row = document.createElement('div');
  row.className = 'fmtSwatches';
  for (const [name, color] of [first, ...colors]) {
    const b = document.createElement('button');
    b.title = name;
    b.setAttribute('aria-label', name);
    b.className = color ? 'swatch' : 'swatch none';
    if (color) b.style.background = color;
    else b.textContent = name;
    b.addEventListener('click', () => run(color));
    row.append(b);
  }
  // any other color, from the system's color picker
  const custom = document.createElement('label');
  custom.className = 'fmtCustom';
  custom.title = 'Custom color';
  const input = document.createElement('input');
  input.type = 'color';
  input.value = colors[0][1];
  custom.append(input, 'Custom…');
  custom.addEventListener('pointerdown', () => { // before the words lose the focus
    const sel = getSelection();
    picking = writing && sel.rangeCount ? { area: writing, range: sel.getRangeAt(0).cloneRange() } : null;
  });
  input.addEventListener('change', () => {
    const was = picking;
    picking = null;
    if (!was?.area.isConnected) return;
    writing = was.area;
    was.area.focus({ preventScroll: true });
    getSelection().removeAllRanges();
    getSelection().addRange(was.range);
    run(input.value);
  });
  row.append(custom);
  return row;
}

const fmtStyle = fmtButton('Normal text', 'Text style', () => openFmtMenu(fmtStyle, STYLES.map(([tag, name]) => {
  const b = document.createElement('button');
  b.className = `fmtStyle ${tag}`;
  b.textContent = name;
  b.addEventListener('click', () => format('formatBlock', tag));
  return b;
})));
fmtStyle.classList.add('fmtStyleButton');
const fmtStates = [
  ['bold', fmtButton('B', 'Bold (Ctrl+B)', () => format('bold'), 'b')],
  ['italic', fmtButton('I', 'Italic (Ctrl+I)', () => format('italic'), 'i')],
  ['underline', fmtButton('U', 'Underline (Ctrl+U)', () => format('underline'), 'u')],
  ['strikeThrough', fmtButton('S', 'Strikethrough', () => format('strikeThrough'), 's')],
];
const fmtColor = fmtButton('A', 'Text color', () => openFmtMenu(fmtColor, [
  swatches(TEXT_COLORS, ['Automatic', null], (c) => format('foreColor', c || getComputedStyle(writing).color)),
]), 'span');
fmtColor.classList.add('fmtColor');
const fmtMark = fmtButton('ab', 'Highlight', () => openFmtMenu(fmtMark, [
  swatches(HIGHLIGHTS, ['No highlight', null], (c) => format('hiliteColor', c || 'transparent')),
]), 'mark');
fmtMark.classList.add('fmtMark');
fmtStates.push(
  ['insertUnorderedList', fmtButton('•', 'Bulleted list', () => format('insertUnorderedList'))],
  ['insertOrderedList', fmtButton('1.', 'Numbered list', () => format('insertOrderedList'))],
);
fmtButton('Tx', 'Clear formatting', () => { format('removeFormat'); format('hiliteColor', 'transparent'); format('formatBlock', 'div'); }).classList.add('fmtClear');

function refreshFormatBar() {
  if (!writing) return;
  for (const [command, b] of fmtStates) b.setAttribute('aria-pressed', document.queryCommandState(command));
  const block = document.queryCommandValue('formatBlock').toLowerCase();
  fmtStyle.textContent = (STYLES.find(([tag]) => tag === block) ?? STYLES[0])[1];
}

function showFormatBar(area) {
  writing = area;
  placeFormatBar();
}

/** Only while words are selected, floating just above them, so it never covers what is being typed. */
function placeFormatBar() {
  if (picking) return; // the system's color picker is open: keep the bar and the menu as they are
  const sel = getSelection();
  const on = writing && !locked && !pointerHeld && sel.rangeCount && !sel.isCollapsed && writing.contains(sel.anchorNode) && writing.contains(sel.focusNode);
  if (!on) {
    if (!fmtBar.hidden || !fmtMenu.hidden) { fmtBar.hidden = true; fmtMenu.hidden = true; }
    return;
  }
  const r = sel.getRangeAt(0).getBoundingClientRect();
  const side = $('side').getBoundingClientRect();
  const top = $('bookList').getBoundingClientRect().top;
  const wasHidden = fmtBar.hidden;
  fmtBar.hidden = false;
  fmtBar.style.maxWidth = `${side.width - 12}px`;
  const h = fmtBar.offsetHeight;
  const w = fmtBar.offsetWidth;
  fmtBar.style.left = `${clamp(r.left + r.width / 2 - w / 2, side.left + 6, side.right - w - 6)}px`;
  fmtBar.style.top = `${r.top - h - 8 >= top ? r.top - h - 8 : r.bottom + 8}px`;
  if (wasHidden) fmtMenu.hidden = true;
  refreshFormatBar();
}

function hideFormatBarSoon() {
  setTimeout(() => {
    if (picking) return;
    if (writing && writing === document.activeElement) return;
    writing = null;
    placeFormatBar();
  });
}

// While a selection is being dragged, wait until the button is let go.
let pointerHeld = false;
addEventListener('pointerdown', (e) => { if (!fmtBar.contains(e.target) && !fmtMenu.contains(e.target)) { picking = null; pointerHeld = true; placeFormatBar(); } }, true);
addEventListener('pointerup', () => { if (pointerHeld) { pointerHeld = false; setTimeout(placeFormatBar); } }, true);
document.addEventListener('selectionchange', () => { if (writing) placeFormatBar(); });
$('bookList').addEventListener('scroll', () => { if (!fmtBar.hidden) placeFormatBar(); }, { passive: true });
fmtBar.addEventListener('pointerdown', (e) => e.preventDefault()); // a click between buttons doesn't end the writing

const blockNodes = new Map(); // id -> { block, node }; a node is reused as long as its block is the same
function refreshBook() {
  const list = blocks();
  const active = document.activeElement?.closest?.('.block') ? document.activeElement : null;
  const activeId = active && [...blockNodes].find(([, v]) => v.node.contains(active))?.[0];
  const FIELDS = 'textarea, input, select, .rich';
  const at0 = activeId ? [...blockNodes.get(activeId).node.querySelectorAll(FIELDS)] : [];
  const sel = getSelection();
  const caret = active?.isContentEditable && sel.rangeCount ? [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset] : null;
  for (const id of blockNodes.keys()) if (!marks.has(id)) blockNodes.delete(id);
  const nodes = list.map((block) => {
    let entry = blockNodes.get(block.id);
    if (entry?.block !== block) blockNodes.set(block.id, entry = { block, node: renderBlock(block) });
    return entry.node;
  });
  const now = [...$('bookList').children];
  if (now.length !== nodes.length || now.some((n, i) => n !== nodes[i])) {
    $('bookList').replaceChildren(...nodes); // this drops the focus, so put it back
    const nth = active && at0.indexOf(active);
    const area = active?.matches('textarea, input, .rich') && blockNodes.get(activeId)?.node.querySelectorAll(FIELDS)[nth];
    if (area?.isContentEditable) {
      area.focus({ preventScroll: true });
      if (caret && area.contains(caret[0]) && area.contains(caret[2])) sel.setBaseAndExtent(...caret);
      else focusEnd(area);
    } else if (area) {
      area.focus({ preventScroll: true });
      area.setSelectionRange(active.selectionStart, active.selectionEnd);
    }
  }
  $('bookList').dataset.empty = 'Your notebook for this PDF. Press Q and drag over a sentence or paragraph to bring it here, or just start writing.';
  $('bookExport').disabled = !list.length;
}

/** Scroll to where a quote came from and light it up for a moment. */
function showSource(block) {
  visit(block);
  lightUp(block.source, block.stops);
}

function lightUp({ page, quads }, stops = ['#ffe14d'], ms = 2000) {
  if (page >= viewer.pagesCount) return;
  const [x, , , y] = R.bbox({ kind: 'text', quads });
  viewer.scrollPageIntoView({ pageNumber: page + 1, destArray: [null, { name: 'XYZ' }, Math.max(0, x - 80), y + 90, null] });
  const light = (tries) => {
    const overlay = overlays.get(page);
    if (!overlay) { if (tries) setTimeout(light, 150, tries - 1); return; }
    const glow = markNode({ id: 'glow', z: 0, kind: 'text', stops, opacity: 0.7, quads });
    glow.removeAttribute('data-id');
    glow.classList.add('glow');
    glow.style.animationDuration = `${ms}ms`;
    overlay.underG.append(glow);
    setTimeout(() => glow.remove(), ms);
  };
  light(20);
}

$('bookText').addEventListener('click', () => addBlock({ type: 'text' }));
$('bookImage').addEventListener('click', () => $('bookFile').click());
$('bookFile').addEventListener('change', async (e) => {
  for (const file of [...e.target.files]) await addImage(file);
  e.target.value = '';
});
$('bookSticker').addEventListener('click', () => {
  const pick = $('stickerPick');
  pick.hidden = !pick.hidden;
  if (pick.children.length) return;
  for (const [theme, { name, stickers }] of Object.entries(R.THEMES)) {
    if (theme === 'dots' || theme === 'stripes') continue;
    stickers.forEach((_, index) => {
      const b = document.createElement('button');
      b.title = name;
      b.setAttribute('aria-label', `${name} ${index + 1}`);
      b.append(stickerIcon(theme, index, 30));
      b.addEventListener('click', () => addBlock({ type: 'sticker', theme, index }));
      pick.append(b);
    });
  }
});
// The free space below the last block is for writing too.
// Only below the last cell: a click in the gap between two cells shouldn't make a new one far below.
let downOnList = false; // a selection dragged out of a cell ends in a click on the list: that is not a click on the space
$('bookList').addEventListener('pointerdown', (e) => { downOnList = e.target === $('bookList'); });
$('bookList').addEventListener('click', (e) => {
  if (e.target !== $('bookList') || !downOnList || locked) return;
  const last = $('bookList').lastElementChild;
  if (last && e.clientY < last.getBoundingClientRect().bottom) return;
  const b = blocks().at(-1);
  const area = b && blockNodes.get(b.id)?.node.querySelector('.rich');
  if (area && b.type === 'text' && !b.tag && !written(b)) { enterCell(area, true); return; } // an empty one is there already
  lastBlock = null;
  addBlock({ type: 'text' });
});

const pictures = (data) => [...(data?.files ?? [])].filter((f) => f.type.startsWith('image/'));
addEventListener('paste', async (e) => {
  const files = pictures(e.clipboardData);
  if (!files.length || locked) return;
  e.preventDefault();
  for (const f of files) await addImage(f);
});
$('side').addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
$('side').addEventListener('drop', async (e) => {
  const files = pictures(e.dataTransfer);
  if (!files.length) return;
  e.preventDefault();
  for (const f of files) await addImage(f);
});

/** The notebook as Markdown. {{title}} and {{files}} are filled in once the file name is known. */
$('bookExport').addEventListener('click', async () => {
  saveBook();
  const files = [];
  const parts = ['# Notes on {{title}}'];
  const attach = (name, data) => { files.push({ name, data }); return `{{files}}/${name}`; };
  for (const b of blocks()) {
    if (b.tag || b.title) parts.push(`## ${[b.tag && R.TAGS[b.tag].name, b.title].filter(Boolean).join(': ')}`);
    if (b.quote) parts.push(`> ${b.quote}${b.source ? `\n>\n> (page ${b.source.page + 1})` : ''}`);
    if (b.type === 'image') {
      const blob = await (await fetch(b.image)).blob();
      parts.push(`![](${attach(`picture-${files.length + 1}.${blob.type.split('/')[1]}`, new Uint8Array(await blob.arrayBuffer()))})`);
    }
    if (b.type === 'sticker') {
      const svg = new XMLSerializer().serializeToString(stickerIcon(b.theme, b.index, 56));
      parts.push(`![](${attach(`sticker-${files.length + 1}.svg`, new TextEncoder().encode(svg))})`);
    }
    if (b.latex?.trim()) parts.push(`$$\n${b.latex.trim()}\n$$`);
    if (b.text.trim()) parts.push(b.text.trim());
    if (b.refs) parts.push(b.refs.map((r) => `- ${r.label}: ${r.text}`).join('\n'));
  }
  vscode.postMessage({ type: 'exportNotebook', markdown: `${parts.join('\n\n')}\n`, files });
});

$('bookCard').addEventListener('change', (e) => {
  const tag = e.target.value;
  e.target.value = '';
  if (tag === 'equation' || tag === 'figure') {
    setTool('snip');
    setSnipFor(tag);
  } else if (tag) addBlock({ type: 'text', tag });
});
$('library').addEventListener('click', () => command('circe.library'));

// ───────────────────────── References ─────────────────────────

let refsFor = null; // the highlight whose references are being looked up or offered
let refsFound = [];
async function offerRefs() {
  const button = $('actRefs');
  const mark = selected?.kind === 'text' ? selected : null;
  if (mark && mark === refsFor) { button.hidden = !refsFound.length; return; }
  refsFor = mark;
  refsFound = [];
  button.hidden = true;
  if (!mark) return;
  const found = await citations.find(mark.page, mark.quads, mark.text || '').catch(() => []);
  if (refsFor !== mark || !found.length) return;
  refsFound = found;
  button.hidden = false;
  button.textContent = found.length === 1 ? 'Reference' : `References (${found.length})`;
}
$('actRefs').addEventListener('click', () => showRefs(refsFound, $('actRefs')));

function showRefs(refs, near) {
  const box = $('refs');
  box.replaceChildren(...refs.map((r) => {
    const b = document.createElement('button');
    b.className = 'item';
    b.title = 'Show in the reference list';
    const label = document.createElement('strong');
    label.textContent = r.label;
    const text = document.createElement('span');
    text.textContent = r.text;
    b.append(label, text);
    b.addEventListener('click', () => { box.hidden = true; goToPlace(r.page, 0, r.y + 60); });
    return b;
  }));
  box.hidden = false;
  const r = near.getBoundingClientRect();
  box.style.left = `${clamp(r.left, 8, Math.max(8, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${r.bottom + 6 + box.offsetHeight < innerHeight ? r.bottom + 6 : Math.max(8, r.top - box.offsetHeight - 6)}px`;
}

const goToPlace = (page, x, y) =>
  viewer.scrollPageIntoView({ pageNumber: page + 1, destArray: [null, { name: 'XYZ' }, Math.max(0, x), y, null] });

// ───────────────────────── Timeline ─────────────────────────

let visits = {}; // mark id -> times it was looked at again. Kept by VS Code, not in the PDF: reading isn't an edit.

function visit(mark) {
  const now = Date.now();
  const last = Math.max(mark.created ?? made(mark), mark.edited ?? 0, ...(visits[mark.id] ?? []));
  if (!words(mark) && mark.kind !== 'block') return;
  if (now - last < REVISIT) return;
  visits[mark.id] = [...(visits[mark.id] ?? []), now].slice(-30);
  vscode.postMessage({ type: 'visit', id: mark.id, times: visits[mark.id] });
  refreshTime();
}

const made = (m) => m.created ?? (m.z > 1e12 ? Math.round(m.z) : 0); // z is the creation time for older marks
const isQuestion = (m, text) => m.tag === 'question' || /\?\s*$/.test(saidIn(m, text));
/** Notebook text without its formatting, for short mentions. */
const saidIn = (m, text) => (m.kind === 'block' ? plain(text || '') : text || '');

/** Everything that happened, oldest first: { t, type, mark, text, before }. */
function happenings() {
  const list = [];
  for (const mark of marks.values()) {
    const t = made(mark);
    if (!t || mark.type === 'sticker') continue;
    const versions = [...(mark.history ?? []), { t: mark.edited ?? t, text: words(mark) }];
    list.push({ t, type: 'new', mark, text: versions[0].text });
    for (let i = 1; i < versions.length; i++) list.push({ t: versions[i].t, type: 'change', mark, text: versions[i].text, before: versions[i - 1].text });
    for (const v of visits[mark.id] ?? []) list.push({ t: v, type: 'visit', mark, text: words(mark) });
  }
  return list.sort((a, b) => a.t - b.t);
}

function saidAs({ type, mark, text }) {
  if (type === 'visit') return 'Came back to';
  if (type === 'change') return 'Rewrote';
  if (isQuestion(mark, text)) return 'Asked';
  if (mark.tag) return { equation: 'Saved an equation', figure: 'Saved a figure', method: 'Noted a method', experiment: 'Had an experiment idea', term: 'Learned a term', reflection: 'Looked back' }[mark.tag];
  if (mark.kind === 'block') return { quote: 'Quoted', image: 'Added a picture', text: 'Wrote' }[mark.type];
  if (mark.quiet) return 'Commented';
  return { text: 'Highlighted', note: 'Stuck a note', words: 'Wrote on the page', pen: 'Drew', marker: 'Marked' }[mark.kind];
}

const refreshTime = debounce(() => {
  if ($('side').hidden || tab !== 'time') return;
  const filter = $('timeFilter').value;
  const shown = [];
  for (const h of happenings()) {
    if (filter === 'question' && !isQuestion(h.mark, h.text)) continue;
    if ((filter === 'change' || filter === 'visit') && h.type !== filter) continue;
    // A drawing is many strokes: show them as one.
    const last = shown[shown.length - 1];
    const plain = (x) => x.type === 'new' && !x.text && (x.mark.kind === 'pen' || x.mark.kind === 'marker');
    if (last && plain(h) && plain(last) && last.mark.kind === h.mark.kind && last.mark.page === h.mark.page && h.t - last.t < REVISIT) { last.n = (last.n || 1) + 1; continue; }
    shown.push(h);
  }
  const nodes = [];
  let day = '';
  for (const h of shown) {
    const when = new Date(h.t);
    const date = when.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    if (date !== day) {
      day = date;
      const head = document.createElement('h4');
      head.textContent = date;
      nodes.push(head);
    }
    const b = document.createElement('button');
    b.className = `item moment ${h.type}`;
    b.style.setProperty('--mark', css(h.mark.stops ?? [h.mark.tag ? R.TAGS[h.mark.tag].color : '#9a94ad'], 180));
    const add = (tag, cls, text) => { if (text) { const n = document.createElement(tag); n.className = cls; renderText(n, text); b.append(n); } };
    const page = h.mark.kind === 'block' ? h.mark.source?.page : h.mark.page;
    add('span', 'where', `${when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} · ${saidAs(h)}${h.n ? ` ${h.n} times` : ''}${page >= 0 && page !== undefined ? ` · page ${page + 1}` : ''}`);
    add('q', 'quote', h.type === 'new' ? (h.mark.kind === 'text' ? h.mark.text : h.mark.quote) : '');
    add('del', 'comment', h.before && saidIn(h.mark, h.before));
    add('span', 'comment', saidIn(h.mark, h.text));
    b.addEventListener('click', () => goToAny(h.mark));
    nodes.push(b);
  }
  $('timeList').dataset.empty = filter === 'all'
    ? 'What you highlight, ask and write shows up here in order.'
    : { question: 'No questions yet. Notes that end with a question mark count too.', change: 'When you rewrite a note later on, the old and new wording show up here.', visit: 'Notes you come back to after a while show up here.' }[filter];
  $('timeList').replaceChildren(...nodes);
}, 80);
$('timeFilter').addEventListener('change', () => refreshTime());

$('finished').addEventListener('click', () => {
  const list = happenings().filter((h) => h.type === 'new' && h.text);
  const first = list[0];
  const asked = list.filter((h) => isQuestion(h.mark, h.text));
  const said = [
    first && `My first note was: “${saidIn(first.mark, first.text).replace(/\s*\n\s*/g, ' ').trim()}”`,
    asked.length && `I asked:\n${asked.map((h) => `- ${saidIn(h.mark, h.text).replace(/\s*\n\s*/g, ' ').trim()}`).join('\n')}`,
    'Now I think: ',
  ].filter(Boolean);
  lastBlock = null;
  addBlock({ type: 'text', tag: 'reflection', title: 'After reading', text: said.join('\n\n') });
});

/** Show any mark: on its page, or in the notebook. */
function goToAny(mark) {
  if (mark.kind !== 'block') { goTo(mark); visit(mark); return; }
  if (mark.source) showSource(mark); else visit(mark);
  showSide('book');
  refreshBook();
  const node = blockNodes.get(mark.id)?.node;
  node?.scrollIntoView({ block: 'center' });
  node?.animate([{ outline: '2px solid transparent' }, { outline: '2px solid #ff6bd6' }, { outline: '2px solid transparent' }], 1600);
}

let pendingGoto = null; // what the Research Library asked for, until the pages are there: { id } or { spot }
function followGoto() {
  if (!pendingGoto || !viewer.pdfDocument || !overlays.size) return;
  const { id, spot } = pendingGoto;
  pendingGoto = null;
  if (spot) { lightUp(spot, ['#ffe14d'], 7000); return; }
  const mark = marks.get(id);
  if (mark) goToAny(mark);
}
eventBus.on('pagerendered', () => followGoto());

// ───────────────────────── Overview ─────────────────────────

async function drawOverview() {
  if (tab !== 'over' || $('side').hidden || overview || !viewer.pdfDocument) return;
  const mine = overview = new Reading(viewer.pdfDocument, citations);
  const wait = document.createElement('p');
  wait.className = 'small';
  wait.textContent = 'Reading…';
  $('overview').replaceChildren(wait);
  const found = await mine.overview().catch(() => ({ groups: [], data: [] }));
  if (overview !== mine) return; // another file was loaded in the meantime
  showOverview($('overview'), found, {
    go: (place) => lightUp(place, undefined, 5000),
    keep: locked ? undefined : ({ page, quads, text }, tag) => addQuote(page, quads, text, [tag ? R.TAGS[tag].color : '#ffe14d'], tag ? { tag } : {}, true),
  });
}

// ───────────────────────── Side panel ─────────────────────────

const grip = $('sideGrip');
grip.addEventListener('pointerdown', (e) => { grip.setPointerCapture(e.pointerId); e.preventDefault(); });
grip.addEventListener('pointermove', (e) => {
  if (!grip.hasPointerCapture(e.pointerId)) return;
  prefs.sideWidth = Math.round(clamp(innerWidth - e.clientX, 240, Math.max(240, innerWidth * 0.7)));
  $('side').style.width = `${prefs.sideWidth}px`;
});
grip.addEventListener('pointerup', savePrefs);

let tab = 'book';
function showSide(which) {
  tab = which || tab;
  $('side').hidden = false;
  $('side').style.width = `${prefs.sideWidth}px`;
  $('bookTab').hidden = tab !== 'book';
  $('notesTab').hidden = tab !== 'notes';
  $('shotsTab').hidden = tab !== 'shots';
  $('timeTab').hidden = tab !== 'time';
  $('overTab').hidden = tab !== 'over';
  drawOverview();
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', b.dataset.tab === tab);
  refreshTime();
  $('shotMarks').checked = prefs.shot.marks;
  $('shotCopy').checked = prefs.shot.copy;
  $('shotScale').value = prefs.shot.scale;
}
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => showSide(b.dataset.tab));
$('sideClose').addEventListener('click', () => { $('side').hidden = true; });
$('sideToggle').addEventListener('click', () => { if ($('side').hidden) showSide(); else $('side').hidden = true; });

// The ring that shows the size and color of the brush.
const brush = $('brush');
function moveBrush(e) {
  const draws = prefs.tool === 'pen' || prefs.tool === 'marker' || prefs.tool === 'eraser';
  const page = draws && !locked ? pageAt(document.elementFromPoint(e.clientX, e.clientY) || e.target) : undefined;
  brush.hidden = page === undefined;
  if (brush.hidden) return;
  const d = prefs.tool === 'eraser' ? 14 : Math.max(5, prefs.size[prefs.tool] * overlays.get(page).scale);
  brush.style.width = brush.style.height = `${d}px`;
  brush.style.transform = `translate(${e.clientX - d / 2}px, ${e.clientY - d / 2}px)`;
  brush.style.background = prefs.tool === 'eraser' ? '' : css(shownStops(prefs.tool));
}
container.addEventListener('pointerleave', () => { brush.hidden = true; });
container.addEventListener('scroll', () => { brush.hidden = true; });

// ───────────────────────── Toolbar ─────────────────────────

// Sizes in points. The slider is logarithmic, so it is finer at the small end.
const SIZES = { pen: [0.5, 40], marker: [0.5, 40], note: [24, 300], words: [6, 144] };
const sizeRange = () => SIZES[selected?.kind ?? inkTool] || SIZES.pen;
const sliderToSize = (v) => { const [lo, hi] = sizeRange(); return lo * (hi / lo) ** (v / 100); };
const sizeToSlider = (s) => { const [lo, hi] = sizeRange(); return (100 * Math.log(s / lo)) / Math.log(hi / lo); };

const shownStops = (tool) => (prefs.paint[tool].cycle ? [CYCLE[prefs.cycle % CYCLE.length]] : prefs.paint[tool].stops);

function setTool(tool) {
  closeNote();
  if (tool !== prefs.tool) ({ text: highlightSelection, quote: () => quoteSelection() })[tool]?.(); // use text that is already selected
  $('selBar').hidden = true;
  if (tool !== 'snip') setSnipFor(null);
  prefs.tool = tool;
  if (prefs.paint[tool]) inkTool = tool;
  if (!['note', 'words'].includes(inkTool)) drawTool = inkTool;
  if (tool !== 'select' && !(speaks(selected) && selected.kind === tool) && selected) select(null);
  if (!['text', 'select', 'quote'].includes(tool)) getSelection().removeAllRanges();
  container.dataset.tool = tool;
  brush.hidden = true;
  refreshControls();
  savePrefs();
}

function refreshControls() {
  const kind = selected?.kind ?? inkTool;
  const stops = selected?.stops ?? shownStops(inkTool);
  const opacity = selected?.opacity ?? prefs.opacity[inkTool];
  const size = selected ? selected.size : prefs.size[inkTool];
  for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.tool === prefs.tool);
  const theme = selected ? selected.theme : prefs.paint[inkTool].theme;
  const chip = $('current').firstElementChild;
  chip.style.background = css(stops);
  chip.replaceChildren(...(theme ? [themePreview(theme, kind, 40, 22)] : []));
  $('themesToggle').setAttribute('aria-pressed', !!theme);
  $('themesToggle').disabled = kind === 'words'; // plain text stays plain
  $('keep').disabled = !!theme;
  for (const b of $('themeList').children) b.setAttribute('aria-pressed', b.dataset.theme === theme);
  for (const b of document.querySelectorAll('[data-use]')) {
    b.setAttribute('aria-pressed', b.dataset.use === kind);
    b.disabled = !!selected && b.dataset.use !== kind;
  }
  for (const b of $('quick').children) b.setAttribute('aria-pressed', !theme && b.dataset.stops === stops.join());
  $('size').disabled = !size;
  $('size').value = size ? sizeToSlider(size) : 0;
  $('sizeOut').textContent = size ? `${size < 10 ? size.toFixed(1) : Math.round(size)}` : '–';
  $('opacity').value = opacity * 100;
  $('opacityOut').textContent = `${Math.round(opacity * 100)}%`;
  $('cycle')?.setAttribute('aria-pressed', !selected && !!prefs.paint[inkTool].cycle);
}

let editing = null; // the selected mark as it was before a slider started moving

/** Change the look of the selected mark, or of the current tool when nothing is selected. */
function restyle(change, done = true) {
  if (selected?.quiet) return; // a hidden comment has no look of its own
  if (change.stops) {
    const kind = selected?.kind ?? inkTool;
    if (kind === 'words' && change.theme) return;
    const was = selected ? selected.theme : prefs.paint[inkTool].theme;
    // Tape needs to be more solid than a plain highlighter, so switching between them resets the opacity.
    if (!was !== !change.theme) change = { ...change, opacity: (change.theme ? THEME_OPACITY : PLAIN_OPACITY)[kind] };
    change = { ...change, theme: change.theme || undefined };
  }
  if (selected && !locked) {
    const { cycle, ...look } = change;
    if (!selected.size) delete look.size;
    editing ??= selected;
    if (!done) saveNote(); // typed words are their own undo step
    else if (note?.id === selected.id) { saveNote(); editing = editing === selected ? marks.get(note.id) : editing; }
    const styled = { ...selected, ...look };
    const after = styled.kind === 'words' && !look.size ? styled : fitNote(styled); // a new color doesn't move the lines
    put(after);
    select(after);
    if (beingTyped(after)) {
      placeEditor(after);
      if (change.stops) prefs.paint.words = { stops: change.stops }; // and for the next text
      if (change.size) prefs.size.words = change.size;
      if (done) { savePrefs(); $('noteText').focus({ preventScroll: true }); }
      if (!note.before) { if (done) editing = null; return; } // nothing typed yet
    }
    if (done) {
      commit('Restyle mark', [{ id: after.id, before: editing, after }]);
      editing = null;
      if (note?.id === after.id) { note.before = after; refreshNoteLook(); }
    }
    return;
  }
  if (change.stops) {
    const old = prefs.paint[inkTool];
    prefs.paint[inkTool] = { stops: change.stops, theme: change.theme, ...(inkTool === 'note' && change.theme ? { plain: old.theme ? old.plain : old.stops } : {}) };
  }
  if (change.opacity) prefs.opacity[inkTool] = change.opacity;
  if (change.size && prefs.size[inkTool]) prefs.size[inkTool] = change.size;
  // Choosing a color means you want to draw with it.
  if (change.stops && !prefs.paint[prefs.tool]) setTool(inkTool);
  refreshControls();
  savePrefs();
}

function swatch(stops, title, onClick) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.style.background = css(stops);
  b.title = title;
  b.setAttribute('aria-label', title);
  b.dataset.stops = stops.join();
  b.addEventListener('click', onClick);
  return b;
}

for (const b of $('tools').children) b.addEventListener('click', () => setTool(b.dataset.tool));
for (const c of QUICK) $('quick').append(swatch([c], c, () => restyle({ stops: [c] })));
for (const n of ['Rainbow', 'Pastel rainbow']) $('quick').append(swatch(GRADIENTS[n], n, () => restyle({ stops: GRADIENTS[n] })));

const slider = (id, read) => {
  $(id).addEventListener('input', (e) => restyle(read(Number(e.target.value)), false));
  $(id).addEventListener('change', (e) => restyle(read(Number(e.target.value))));
};
slider('size', (v) => ({ size: round(sliderToSize(v)) }));
slider('opacity', (v) => ({ opacity: v / 100 }));

const command = (name) => vscode.postMessage({ type: 'command', command: name });
$('undo').addEventListener('click', () => command('undo'));
$('redo').addEventListener('click', () => command('redo'));
$('save').addEventListener('click', () => command('workbench.action.files.save'));

// ───────────────────────── Palette ─────────────────────────

const palette = $('palette');
const themes = $('themes');

/** Show a popup under its button, or hide it if it is already showing. */
function toggle(popup, button, prepare) {
  const open = popup.hidden;
  closePopups();
  if (!open) return;
  prepare?.();
  popup.hidden = false;
  const r = (button.offsetParent ? button : $('barToggle')).getBoundingClientRect(); // opened with a key while the toolbar is away
  popup.style.top = `${r.bottom + 8}px`;
  popup.style.left = `${clamp(r.left - 20, 8, Math.max(8, innerWidth - popup.offsetWidth - 8))}px`;
}
function closePopups() { palette.hidden = themes.hidden = $('look').hidden = true; }

function foldToolbar(folded) {
  prefs.folded = folded;
  closePopups();
  $('toolbar').classList.toggle('folded', folded);
  const title = folded ? 'Bring the toolbar back (U)' : 'Put the toolbar away (U)';
  $('barToggle').title = title;
  $('barToggle').setAttribute('aria-label', title);
  $('barToggle').setAttribute('aria-expanded', !folded);
}
$('barToggle').addEventListener('click', () => { foldToolbar(!prefs.folded); savePrefs(); });

// Light and dark. Only the view changes: saved files and screenshots keep white pages.
function applyLook() {
  const changed = container.dataset.pages && (container.dataset.pages === 'dark') !== (prefs.pages === 'dark');
  document.documentElement.dataset.ui = prefs.ui;
  container.dataset.pages = prefs.pages;
  for (const row of document.querySelectorAll('[data-pref]')) {
    for (const b of row.children) b.setAttribute('aria-pressed', b.dataset.value === prefs[row.dataset.pref]);
  }
  if (changed) for (const m of marks.values()) if (m.kind === 'pen') overlays.get(m.page)?.draw(m);
}
$('lookToggle').addEventListener('click', () => toggle($('look'), $('lookToggle')));
for (const row of document.querySelectorAll('[data-pref]')) {
  for (const b of row.children) b.addEventListener('click', () => { prefs[row.dataset.pref] = b.dataset.value; applyLook(); savePrefs(); });
}

$('current').addEventListener('click', () => toggle(palette, $('current'), () => {
  const stops = selected?.stops ?? shownStops(inkTool);
  if (stops.length === 1) setMixed(stops[0], false);
}));

// Themes. Previews are real marks, drawn by the same code as the ones on the page.
function themePreview(theme, kind, w, h) {
  if (kind === 'note') {
    const s = Math.min(h * (w > 60 ? 1.9 : 1), w);
    return notePreview({ id: 'preview', z: 0, shape: prefs.shape, theme, stops: R.themeStops(theme, kind) }, s);
  }
  const pen = kind === 'pen';
  const wave = Array.from({ length: 13 }, (_, i) => [6 + ((w - 12) * i) / 12, h / 2 + (w > 60 ? Math.sin(i / 1.9) * 4 : 0)]);
  const mark = {
    id: 'preview', z: 0, kind: pen ? 'pen' : 'marker', theme, stops: R.themeStops(theme, kind), opacity: 1, period: w,
    size: pen ? 2 : h, points: pen ? wave : [[0, h / 2], [w, h / 2]],
  };
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h });
  const flip = el('g', { transform: `matrix(1 0 0 -1 0 ${h})` });
  flip.append(markNode(mark));
  svg.append(flip);
  return svg;
}

function refreshThemes() {
  const kind = selected?.kind ?? inkTool;
  $('themeList').replaceChildren(...Object.entries(R.THEMES).map(([id, { name }]) => {
    const b = document.createElement('button');
    b.dataset.theme = id;
    const label = document.createElement('span');
    label.textContent = name;
    b.append(themePreview(id, kind, 132, 24), label);
    b.addEventListener('click', () => restyle({ stops: R.themeStops(id, selected?.kind ?? inkTool), theme: id }));
    return b;
  }));
  refreshControls();
}
$('themesToggle').addEventListener('click', () => toggle(themes, $('themesToggle'), refreshThemes));
for (const b of document.querySelectorAll('[data-use]')) {
  b.addEventListener('click', () => {
    const { theme } = prefs.paint[inkTool];
    setTool(b.dataset.use);
    if (theme) restyle({ stops: R.themeStops(theme, inkTool), theme }); // take the theme along
    refreshThemes();
  });
}

let hsv = [0, 0, 0];
function setMixed(hex, use, done = true) {
  mixed = hex.toLowerCase();
  if (hsvToHex(...hsv) !== mixed) {
    const next = hexToHsv(mixed);
    hsv = next[1] ? next : [hsv[0], next[1], next[2]]; // grays have no hue: keep the slider where it is
  }
  $('sv').style.setProperty('--hue', hsvToHex(hsv[0], 1, 1));
  $('sv').firstElementChild.style.cssText = `left:${hsv[1] * 100}%;top:${(1 - hsv[2]) * 100}%;background:${mixed}`;
  $('hue').value = hsv[0];
  $('chip').style.background = mixed;
  if (document.activeElement !== $('hex')) $('hex').value = mixed;
  if (use) restyle({ stops: [mixed] }, done);
}
function mixHsv(h, s, v, done) {
  hsv = [h, s, v];
  setMixed(hsvToHex(h, s, v), true, done);
}

const sv = $('sv');
const svMove = (e, done) => {
  const r = sv.getBoundingClientRect();
  mixHsv(hsv[0], clamp((e.clientX - r.left) / r.width, 0, 1), 1 - clamp((e.clientY - r.top) / r.height, 0, 1), done);
};
sv.addEventListener('pointerdown', (e) => { sv.setPointerCapture(e.pointerId); svMove(e, false); });
sv.addEventListener('pointermove', (e) => { if (sv.hasPointerCapture(e.pointerId)) svMove(e, false); });
sv.addEventListener('pointerup', (e) => svMove(e, true));
// 360 is the same red as 0, but keeping it at 359.9 stops the handle from jumping back to the left.
const hueMove = (done) => (e) => mixHsv(Math.min(359.9, Number(e.target.value)), hsv[1] || 1, hsv[2] || 1, done);
$('hue').addEventListener('input', hueMove(false));
$('hue').addEventListener('change', hueMove(true));
$('hex').addEventListener('input', (e) => {
  const v = e.target.value.trim().replace(/^#?/, '#').replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
  if (R.HEX.test(v)) setMixed(v, true);
});

const cycle = document.createElement('button');
cycle.id = 'cycle';
cycle.textContent = 'Next color each time';
cycle.title = 'Every new mark takes the next color of the rainbow';
cycle.style.setProperty('--stripes', css(CYCLE.flatMap((c, i) => [`${c} ${(i / CYCLE.length) * 100}%`, `${c} ${((i + 1) / CYCLE.length) * 100}%`])));
cycle.addEventListener('click', () => {
  if (selected) select(null);
  const { stops, theme, cycle: on } = prefs.paint[inkTool];
  if (theme) prefs.opacity[inkTool] = PLAIN_OPACITY[inkTool];
  prefs.paint[inkTool] = { stops, cycle: !on };
  if (!prefs.paint[prefs.tool]) setTool(inkTool);
  refreshControls();
  savePrefs();
});
for (const [n, stops] of Object.entries(GRADIENTS)) $('gradients').append(swatch(stops, n, () => restyle({ stops })));
$('gradients').append(cycle);

// Columns are hues (plus gray), rows go from pale to deep.
const SHADES = [[0.2, 1], [0.4, 1], [0.65, 1], [0.95, 1], [1, 0.75], [1, 0.45]];
SHADES.forEach(([s, v], row) => {
  for (let h = 0; h < 360; h += 24) addGridColor(hsvToHex(h, s, v));
  addGridColor(hsvToHex(0, 0, 1 - row / (SHADES.length - 1)));
});
function addGridColor(c) { $('grid').append(swatch([c], c, () => setMixed(c, true))); }

function refreshMine() {
  $('mineTitle').hidden = !prefs.mine.length;
  $('mine').replaceChildren(...prefs.mine.map((stops, i) => {
    const b = swatch(stops, 'Click to use, right-click to remove', () => restyle({ stops }));
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      prefs.mine.splice(i, 1);
      refreshMine();
      savePrefs();
    });
    return b;
  }));
}
function keep(stops) {
  if (prefs.mine.some((s) => s.join() === stops.join())) return;
  prefs.mine.unshift(stops.slice());
  prefs.mine.length = Math.min(prefs.mine.length, 48);
  refreshMine();
  savePrefs();
}
$('keep').addEventListener('click', () => keep(selected?.stops ?? shownStops(inkTool)));

function refreshDraft() {
  const draft = $('draft');
  draft.style.background = prefs.draft.length ? css(prefs.draft) : '';
  draft.dataset.empty = prefs.draft.length ? '' : 'Mix a color, then add it here';
  draft.replaceChildren(...prefs.draft.map((c, i) => swatch([c], `${c}: click to remove`, () => {
    prefs.draft.splice(i, 1);
    refreshDraft();
  })));
  $('draftAdd').disabled = prefs.draft.length >= MAX_STOPS;
  $('draftUse').disabled = prefs.draft.length < 2;
  $('draftClear').disabled = !prefs.draft.length;
  savePrefs();
}
$('draftAdd').addEventListener('click', () => { prefs.draft.push(mixed); refreshDraft(); });
$('draftClear').addEventListener('click', () => { prefs.draft = []; refreshDraft(); });
$('draftUse').addEventListener('click', () => { const s = prefs.draft.slice(); keep(s); restyle({ stops: s }); });

// ───────────────────────── Pages, zoom, find ─────────────────────────

eventBus.on('pagechanging', ({ pageNumber }) => { $('page').value = pageNumber; });
eventBus.on('scalechanging', ({ scale }) => { $('zoom').textContent = `${Math.round(scale * 100)}%`; });
$('page').addEventListener('change', (e) => {
  const n = parseInt(e.target.value, 10);
  if (n >= 1 && n <= viewer.pagesCount) viewer.currentPageNumber = n;
  e.target.value = viewer.currentPageNumber;
});
$('page').addEventListener('focus', (e) => e.target.select());

const zoomBy = (scaleFactor, origin) => { if (viewer.pdfDocument) viewer.updateScale({ drawingDelay: 250, scaleFactor, origin }); };
const fitWidth = () => { if (viewer.pdfDocument) viewer.currentScaleValue = 'page-width'; };
$('zoomIn').addEventListener('click', () => zoomBy(1.15));
$('zoomOut').addEventListener('click', () => zoomBy(1 / 1.15));
// Where the width already fits, the button shows the whole page instead, so a click always does something.
$('fit').addEventListener('click', () => {
  if (!viewer.pdfDocument) return;
  if ($('fit').dataset.next !== 'page') { fitWidth(); return; }
  const pageNumber = viewer.currentPageNumber;
  viewer.currentScaleValue = 'page-fit';
  viewer.scrollPageIntoView({ pageNumber });
});
eventBus.on('scalechanging', () => {
  const page = viewer.currentScaleValue === 'page-width';
  const title = page ? 'Show the whole page' : 'Fit width (Ctrl+0)';
  $('fit').dataset.next = page ? 'page' : 'width';
  $('fit').title = title;
  $('fit').setAttribute('aria-label', title);
});
container.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  zoomBy(Math.exp(-clamp(e.deltaY, -60, 60) / 300), [e.clientX, e.clientY]);
}, { passive: false });
new ResizeObserver(() => {
  if (viewer.pdfDocument && /^page-/.test(viewer.currentScaleValue)) viewer.currentScaleValue = viewer.currentScaleValue;
}).observe(container);

const findbar = $('findbar');
const find = (type, findPrevious = false) => eventBus.dispatch('find', {
  source: window, type, query: $('findInput').value, findPrevious,
  caseSensitive: false, entireWord: false, highlightAll: true, matchDiacritics: false,
});
function openFind() { findbar.hidden = false; $('findInput').focus(); $('findInput').select(); }
function closeFind() {
  findbar.hidden = true;
  eventBus.dispatch('findbarclose', { source: window });
  container.focus({ preventScroll: true });
}
const showMatches = ({ matchesCount }) => {
  const { current, total } = matchesCount;
  $('findStatus').textContent = $('findInput').value ? (total ? `${current} of ${total}` : 'No matches') : '';
};
eventBus.on('updatefindmatchescount', showMatches);
eventBus.on('updatefindcontrolstate', showMatches);
$('findToggle').addEventListener('click', () => (findbar.hidden ? openFind() : closeFind()));
$('findClose').addEventListener('click', closeFind);
$('findInput').addEventListener('input', () => find(''));
$('findNext').addEventListener('click', () => find('again'));
$('findPrev').addEventListener('click', () => find('again', true));
$('findInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') find('again', e.shiftKey); });

// ───────────────────────── Keyboard ─────────────────────────

const TOOL_KEYS = { v: 'select', t: 'text', h: 'marker', p: 'pen', e: 'eraser', n: 'note', w: 'words', x: 'snip', q: 'quote' };
addEventListener('keydown', (e) => {
  const typing = e.target.matches('input[type=text], textarea, select') || e.target.isContentEditable;
  const mod = e.ctrlKey || e.metaKey;
  // VS Code would undo the last mark; while typing, undo should undo the typing.
  if (typing && mod && /^[zy]$/i.test(e.key)) { e.stopImmediatePropagation(); return; }
  // Bold, italic and underline in the notebook, instead of VS Code's side bar and panel.
  if (e.target.isContentEditable && mod && !e.shiftKey && !e.altKey && /^[biu]$/i.test(e.key)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    format({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]);
    return;
  }
  if (e.target.isContentEditable && e.key === 'Escape') {
    if (!fmtMenu.hidden) fmtMenu.hidden = true; else e.target.blur();
    e.stopImmediatePropagation();
    return;
  }
  if ((note || unsaved.size) && mod && e.key.toLowerCase() === 's') {
    // Keep the order: first the note, then the file.
    e.preventDefault();
    e.stopImmediatePropagation();
    saveNote();
    saveBook();
    command('workbench.action.files.save');
    return;
  }
  if (e.key === 'Escape' || (note && mod && e.key === 'Enter')) {
    if (note) { closeNote(); container.focus({ preventScroll: true }); } else if (!palette.hidden || !themes.hidden || !$('look').hidden) closePopups();
    else if (!$('refs').hidden) $('refs').hidden = true;
    else if (snipFor) setTool('select');
    else if (!findbar.hidden) closeFind();
    else if (selected) select(null);
    else getSelection().removeAllRanges();
    return;
  }
  if (mod) {
    const action = { f: openFind, 0: fitWidth, '=': () => zoomBy(1.15), '+': () => zoomBy(1.15), '-': () => zoomBy(1 / 1.15) }[e.key.toLowerCase()];
    if (action) { e.preventDefault(); e.stopImmediatePropagation(); action(); }
    return;
  }
  if (e.altKey || typing) return;
  const key = e.key.toLowerCase();
  if (TOOL_KEYS[key]) setTool(TOOL_KEYS[key]);
  else if (key === 'c') $('current').click();
  else if (key === 's') $('themesToggle').click();
  else if (key === 'b') $('sideToggle').click();
  else if (key === 'm') toggleComments();
  else if (key === 'u') $('barToggle').click();
  else if (key === 'd') { prefs.pages = prefs.pages === 'dark' ? 'white' : 'dark'; applyLook(); savePrefs(); }
  else if (key === 'enter' && selected && !e.target.matches('button')) openNote(selected);
  else if (key === 'delete' || key === 'backspace') deleteSelected();
  else if (key === '[' || key === ']') {
    const size = selected ? selected.size : prefs.size[inkTool];
    if (size) restyle({ size: round(clamp(size * (key === ']' ? 1.2 : 1 / 1.2), ...sizeRange())) });
  } else return;
  e.preventDefault();
}, true);

// ───────────────────────── Messages from the extension ─────────────────────────

function notice(text) {
  $('notice').hidden = !text;
  $('notice').textContent = text;
}

addEventListener('message', async ({ data: msg }) => {
  if (msg.type === 'load') {
    if (msg.prefs) {
      for (const k in msg.prefs) {
        const v = msg.prefs[k];
        prefs[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...prefs[k], ...v } : v;
      }
      if (['eraser', 'note', 'words', 'snip'].includes(prefs.tool)) prefs.tool = 'select'; // start with a tool that a stray click can't hurt
      cleanNotes();
      for (const p of Object.values(prefs.paint)) if (p.theme && !Object.hasOwn(R.THEMES, p.theme)) delete p.theme;
      applyLook();
      foldToolbar(prefs.folded);
      refreshMine();
      refreshDraft();
    }
    note = null;
    $('noteEdit').hidden = true;
    select(null);
    marks.clear();
    unsaved.clear();
    for (const m of msg.marks) marks.set(m.id, m);
    visits = msg.visits ?? visits;
    refreshNotes();
    refreshTime();
    refreshBook();
    if (blocks().length && $('side').hidden) showSide('book');
    locked = msg.locked;
    fileName = msg.name;
    for (const n of $('selBar').children) n.hidden = !!locked && n.dataset.sel !== 'cite'; // citing doesn't change the PDF
    for (const id of ['bookText', 'bookImage', 'bookSticker', 'bookCard', 'selCard', 'finished']) $(id).disabled = !!locked;
    notice(locked);
    setTool(prefs.tool);
    try {
      await loadPdf(msg.data);
    } catch (err) {
      notice(err.name === 'PasswordException'
        ? 'This PDF needs a password, which Circe does not support.'
        : `Could not open this PDF: ${err.message}`);
    }
  } else if (msg.type === 'patch') {
    const reselect = selected?.id;
    if (note && msg.changes.some((c) => c.id === note.id)) { note = null; $('noteEdit').hidden = true; }
    select(null);
    for (const c of msg.changes) {
      if (c[msg.side]) put(c[msg.side]);
      else remove(c.id);
    }
    if (reselect && marks.has(reselect)) select(marks.get(reselect));
  } else if (msg.type === 'say') {
    say(msg.text);
  } else if (msg.type === 'goto') {
    pendingGoto = msg;
    followGoto();
  }
});

addEventListener('unhandledrejection', (e) => {
  if (e.reason?.name !== 'RenderingCancelledException') vscode.postMessage({ type: 'error', message: String(e.reason?.message || e.reason) });
});

refreshMine();
refreshDraft();
refreshNotes();
refreshShots();
refreshBook();
applyLook();
setTool(prefs.tool);
setMixed(mixed, false);
vscode.postMessage({ type: 'ready' });
