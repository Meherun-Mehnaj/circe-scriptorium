// Geometry + colour code shared by the webview (SVG) and the extension host (PDF writer),
// so a mark looks the same on screen and in the saved file.
//
// A mark is:
//   { id, page, z, kind: 'pen' | 'marker' | 'text', stops: ['#rrggbb', ...], opacity,
//     size, period, points: [[x, y], ...]        (pen / marker)
//     quads: [[TL, TR, BR, BL], ...], text,      (text)
//     shape, size, points: [[x, y]], layout,     (note: shape name, side length, center, fitted text)
//     size, points: [[x, y]], layout,            (words: font size, top left corner, text broken into lines)
//     comment }                                  (any kind, optional; on a note and in words, what it says)
//     quiet: true                                (text: only carries a comment, drawn while comments are shown)
// The notebook beside the PDF is made of marks too, so that undo, saving and split view treat it
// the same way:
//   { id, page: -1, z, kind: 'block', type: 'quote' | 'text' | 'image' | 'sticker', text,
//     quote, stops, source: { page, quads }      (quote)
//     image: 'data:image/...'                    (image)
//     theme, index,                              (sticker)
//     tag, title, latex, refs }                  (any, optional: see TAGS; refs are the works it cites)
// Every mark may also have `created`, `edited` and `history`: earlier wordings as { t, text }.
// All coordinates are PDF user-space points. One stop = solid colour, several = gradient.
// A mark may also have a `theme` (see themes.js): highlighters become patterned tape and pens a
// line with stickers along it. `tilt` is how far it is turned, in degrees: the page rotation, so that
// stickers stand upright, plus what it was turned by hand.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./themes.js'));
  else root.Circe = factory(root.CirceThemes);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (art) {
  'use strict';
  const { THEMES, NOTES } = art;

  const HEX = /^#[0-9a-f]{6}$/i;
  /** What a notebook card can be. The Research Library collects and compares cards by these. */
  const TAGS = {
    question: { name: 'Question', plural: 'Questions', color: '#ffb454' },
    equation: { name: 'Equation', plural: 'Equations', color: '#7fa8ff' },
    figure: { name: 'Figure', plural: 'Figures and tables', color: '#63d8e8' },
    method: { name: 'Method', plural: 'Methods', color: '#8fd98f' },
    experiment: { name: 'Experiment idea', plural: 'Experiment ideas', color: '#ff8fdc' },
    term: { name: 'Term', plural: 'Terms', color: '#c792ff' },
    reflection: { name: 'Looking back', plural: 'Looking back', color: '#ffe14d' },
  };
  const round = (n) => Math.round(n * 100) / 100;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  /** Degrees from 0 up to 360. */
  const turn = (deg) => round(((deg % 360) + 360) % 360) % 360;

  const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const rgbToHex = (rgb) =>
    '#' + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

  /** Colour at t along a gradient that repeats forever: wraps if it loops, otherwise bounces back. */
  function colorAt(stops, t) {
    const n = stops.length;
    if (n === 1) return stops[0];
    if (stops[0].toLowerCase() === stops[n - 1].toLowerCase()) {
      t = t - Math.floor(t);
    } else {
      t = t - 2 * Math.floor(t / 2);
      if (t > 1) t = 2 - t;
    }
    const x = t * (n - 1);
    const i = Math.min(Math.floor(x), n - 2);
    const a = hexToRgb(stops[i]);
    const b = hexToRgb(stops[i + 1]);
    return rgbToHex(a.map((v, k) => v + (b[k] - v) * (x - i)));
  }

  /** Ramer-Douglas-Peucker: drop points that don't change the shape. */
  function simplify(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let worst = tol;
      let at = -1;
      for (let i = a + 1; i < b; i++) {
        const d = segDistance(pts[i][0], pts[i][1], pts[a], pts[b]);
        if (d > worst) { worst = d; at = i; }
      }
      if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }

  /** Smooth a hand-drawn line (quadratic curves through the midpoints) into a dense polyline. */
  function smooth(pts) {
    if (pts.length < 3) return pts;
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const out = [pts[0]];
    let from = mid(pts[0], pts[1]);
    out.push(from);
    for (let i = 1; i < pts.length - 1; i++) {
      const c = pts[i];
      const to = mid(c, pts[i + 1]);
      const len = Math.hypot(c[0] - from[0], c[1] - from[1]) + Math.hypot(to[0] - c[0], to[1] - c[1]);
      const steps = clamp(Math.ceil(len / 1.5), 1, 16);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        out.push([
          u * u * from[0] + 2 * u * t * c[0] + t * t * to[0],
          u * u * from[1] + 2 * u * t * c[1] + t * t * to[1],
        ]);
      }
      from = to;
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  /** Split a stroke into single-coloured polylines. Solid strokes give exactly one piece. */
  function strokePieces(mark) {
    let line = smooth(mark.points);
    if (line.length === 1) line = [line[0], [line[0][0] + 0.01, line[0][1]]]; // a dot
    if (mark.stops.length === 1) return [{ color: mark.stops[0], pts: line }];

    let total = 0;
    for (let i = 1; i < line.length; i++) total += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    const chunk = Math.max(clamp(mark.size / 4, 1.5, 4), total / 600);
    const period = mark.period || 200;

    const pieces = [];
    let pts = [line[0]];
    let done = 0; // length covered by finished pieces
    let inPiece = 0;
    const flush = () => {
      pieces.push({ color: colorAt(mark.stops, (done + inPiece / 2) / period), pts });
      done += inPiece;
      inPiece = 0;
      pts = [pts[pts.length - 1]];
    };
    for (let i = 1; i < line.length; i++) {
      let a = line[i - 1];
      const b = line[i];
      let len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (inPiece + len >= chunk) {
        const need = chunk - inPiece;
        const t = len ? need / len : 1;
        a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        pts.push(a);
        inPiece = chunk;
        len -= need;
        flush();
      }
      if (len > 0) { pts.push(b); inPiece += len; }
    }
    if (pts.length > 1) flush();
    return pieces;
  }

  /** Start and end of the gradient for a text highlight: one pass across the widest line. */
  function textAxis(mark) {
    const [tl, tr] = mark.quads[0];
    const len = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]) || 1;
    const d = [(tr[0] - tl[0]) / len, (tr[1] - tl[1]) / len];
    let lo = Infinity;
    let hi = -Infinity;
    for (const q of mark.quads) for (const p of q) {
      const s = (p[0] - tl[0]) * d[0] + (p[1] - tl[1]) * d[1];
      lo = Math.min(lo, s);
      hi = Math.max(hi, s);
    }
    return [[tl[0] + d[0] * lo, tl[1] + d[1] * lo], [tl[0] + d[0] * hi, tl[1] + d[1] * hi]];
  }

  /** Pens, notes and text sit on top of the page; highlighters are multiplied onto it. */
  const onTop = (mark) => mark.kind === 'pen' || mark.kind === 'note' || mark.kind === 'words';

  // ── Notes ──
  const shade = (hex, k) => rgbToHex(hexToRgb(hex).map((v) => v * k));
  const LINE = 1.25; // line height / font size

  /** The note itself, then its text as [{ text, x, y }] in sticker coordinates. */
  function noteParts(mark) {
    const { shapes, area } = NOTES[mark.shape];
    const lum = mark.stops.reduce((sum, s) => { const [r, g, b] = hexToRgb(s); return sum + 0.3 * r + 0.59 * g + 0.11 * b; }, 0) / mark.stops.length;
    const ink = lum > 115 ? '#2a2438' : '#ffffff';
    const named = { edge: shade(mark.stops[0], 0.76), ink };
    const { fs, lines } = mark.layout || { fs: 0, lines: [] };
    const top = (area[1] + area[3] - lines.length * fs * LINE) / 2;
    return {
      ink, fs,
      shapes: shapes.map((s) => ({ ...s, ...(s.fill ? { fill: named[s.fill] || s.fill } : {}), ...(s.stroke ? { stroke: named[s.stroke] || s.stroke } : {}) })),
      text: lines.map(([text, w], i) => ({ text, w, x: (area[0] + area[2]) / 2, y: top + fs * (i * LINE + 0.95) })),
    };
  }

  /**
   * Choose the largest font size at which the text fits the note, and break it into lines.
   * `measure` gives the width of a string at font size 1.
   */
  function layoutNote(mark, measure) {
    const [x0, y0, x1, y1] = NOTES[mark.shape].area;
    const unit = 100 / mark.size; // sticker units per point
    const wrap = (fs) => {
      const max = (x1 - x0) / fs;
      const lines = [];
      for (const para of (mark.comment || '').split('\n')) {
        let cur = '';
        for (let word of para.split(/\s+/)) {
          if (cur && measure(`${cur} ${word}`) <= max) { cur += ` ${word}`; continue; }
          if (cur) lines.push(cur);
          while (measure(word) > max && word.length > 1) { // a word wider than the note
            let n = word.length - 1;
            while (n > 1 && measure(word.slice(0, n)) > max) n--;
            lines.push(word.slice(0, n));
            word = word.slice(n);
          }
          cur = word;
        }
        lines.push(cur);
      }
      return lines;
    };
    const none = { fs: 0, lines: [] };
    if (!mark.comment) return none;
    const done = (fs, lines) => ({ fs: round(fs), lines: lines.map((l) => [l, round(measure(l) * fs)]) });
    const room = (fs) => Math.floor((y1 - y0) / (fs * LINE));
    const longest = Math.max(...mark.comment.split(/\s+/).map(measure));
    for (let pt = 14; pt >= 5; pt -= 0.5) {
      if (pt > 5 && longest * pt * unit > x1 - x0) continue; // smaller text rather than a broken word
      const lines = wrap(pt * unit);
      if (lines.length <= room(pt * unit)) return done(pt * unit, lines);
    }
    const fs = 5 * unit;
    const n = room(fs);
    if (n < 2) return none; // too small to read: the text shows on hover
    const lines = wrap(fs).slice(0, n);
    lines[n - 1] = `${lines[n - 1].slice(0, -1)}…`;
    return done(fs, lines);
  }

  // ── Text typed on the page ──
  // Its layout is { lines: [[text, width]] }, with widths at font size 1, so it can be resized as it is.

  /** Break typed text into lines of at most `max` times the font size. */
  function layoutWords(mark, measure, max) {
    const lines = [];
    for (const para of (mark.comment || '').replace(/\t/g, '    ').split('\n')) {
      let cur = '';
      for (let word of para.match(/\s+|\S+/g) ?? []) {
        if (!word.trim() || measure(cur + word) <= max) { cur += word; continue; }
        if (cur) lines.push(cur);
        while (measure(word) > max && word.length > 1) { // longer than a line
          let n = word.length - 1;
          while (n > 1 && measure(word.slice(0, n)) > max) n--;
          lines.push(word.slice(0, n));
          word = word.slice(n);
        }
        cur = word;
      }
      lines.push(cur);
    }
    return { lines: lines.map((l) => l.trimEnd()).map((l) => [l, Math.round(measure(l) * 1000) / 1000]) };
  }

  /** Width and height of typed text in points. */
  const wordsSize = (mark) => [Math.max(0.5, ...mark.layout.lines.map((l) => l[1])) * mark.size, Math.max(1, mark.layout.lines.length) * LINE * mark.size];

  /** A point on typed text: `x` to the right of and `y` below its top left corner, the way it is turned. */
  function wordsAt(mark, x, y) {
    const a = ((mark.tilt || 0) * Math.PI) / 180;
    const [px, py] = mark.points[0];
    return [px + x * Math.cos(a) + y * Math.sin(a), py + x * Math.sin(a) - y * Math.cos(a)];
  }

  /** The colours a theme gives to a kind of mark. */
  const themeStops = (theme, kind) => (kind === 'pen' ? THEMES[theme].line.slice() : [THEMES[theme].base]);

  const stickerSize = (mark) => (mark.kind === 'pen' ? 9 + mark.size * 2.6 : mark.size * THEMES[mark.theme].scale);
  const halfWidth = (mark) => mark.kind === 'note' ? mark.size / 2 : Math.max(mark.size, mark.theme ? stickerSize(mark) : 0) / 2;

  /** Stickers on a themed mark: [{ shapes, matrix }], with the matrix going from sticker to PDF space. */
  function stickers(mark) {
    if (mark.kind === 'words') {
      const a = ((mark.tilt || 0) * Math.PI) / 180;
      const [c, d] = [(Math.cos(a) * mark.size) / 100, (Math.sin(a) * mark.size) / 100];
      const text = mark.layout.lines.map(([line, w], i) => ({ text: line, w: w * 100, x: w * 50, y: 100 * (i * LINE + 0.97) }));
      return [{ shapes: [], matrix: [c, d, d, -c, ...mark.points[0]], text, fs: 100, ink: mark.stops.length > 1 ? 'paint' : mark.stops[0] }];
    }
    if (mark.kind === 'note') {
      const place = (shapes, x, y, size, deg) => {
        const a = ((mark.tilt || 0) * Math.PI) / 180;
        const [ux, uy] = [(Math.cos(a) * mark.size) / 100, (Math.sin(a) * mark.size) / 100];
        const b = a + (deg * Math.PI) / 180;
        const [c, d] = [(Math.cos(b) * mark.size * size) / 100, (Math.sin(b) * mark.size * size) / 100];
        const [px, py] = mark.points[0];
        return { shapes, matrix: [c, d, d, -c, px + x * ux + y * uy, py + x * uy - y * ux] };
      };
      const { shapes, text, fs, ink } = noteParts(mark);
      const out = [{ ...place(shapes, 0, 0, 1, 0), text, fs, ink }];
      if (mark.theme) {
        const set = THEMES[mark.theme].stickers;
        [[-38, -38, 14], [39, -36, -12], [38, 38, 10]].forEach(([x, y, deg], i) => out.push(place(set[i % set.length], x, y, 0.24, deg)));
      }
      return out;
    }
    if (!mark.theme) return [];
    const { stickers: set, gap, scale } = THEMES[mark.theme];
    const out = [];
    const along = (line, size, upright) => {
      const at = [0]; // length from the start to each point
      for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
      const total = at[at.length - 1];
      const step = size * (mark.kind === 'pen' ? 1.9 : gap);
      const n = clamp(Math.floor((total - size) / step) + 1, 1, 2000);
      let i = 1;
      for (let k = 0; k < n; k++) {
        const s = (total - (n - 1) * step) / 2 + k * step; // centred, so both ends look the same
        while (i < line.length - 1 && at[i] < s) i++;
        const a = line[i - 1] || line[0];
        const b = line[i] || a;
        const t = line.length > 1 && at[i] > at[i - 1] ? clamp((s - at[i - 1]) / (at[i] - at[i - 1]), 0, 1) : 0;
        let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (upright) {
          const tilt = ((mark.tilt || 0) * Math.PI) / 180;
          if (mark.kind === 'pen') angle = tilt + (k % 2 ? 0.16 : -0.16);
          else if (Math.cos(angle - tilt) < -1e-6) angle += Math.PI; // drawn right to left: don't hang upside down
        }
        const c = (Math.cos(angle) * size) / 100;
        const d = (Math.sin(angle) * size) / 100;
        out.push({ shapes: set[out.length % set.length], matrix: [c, d, d, -c, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] });
      }
    };
    if (mark.kind === 'text') {
      for (const [tl, tr, br, bl] of mark.quads) {
        const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        along([mid(tl, bl), mid(tr, br)], Math.hypot(tl[0] - bl[0], tl[1] - bl[1]) * scale, false);
      }
    } else {
      along(smooth(mark.points), stickerSize(mark), true);
    }
    return out;
  }

  /** Tape has straight-cut ends; everything else is round. */
  const flatEnds = (mark) => mark.kind === 'marker' && !!mark.theme && mark.points.length > 1;

  /** [minX, minY, maxX, maxY] including the stroke width. */
  function bbox(mark) {
    const [w, h] = mark.kind === 'words' ? wordsSize(mark) : [];
    const pts = mark.kind === 'text' ? mark.quads.flat() : w ? [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => wordsAt(mark, x, y)) : mark.points;
    const a = mark.kind === 'note' ? ((mark.tilt || 0) * Math.PI) / 180 : 0;
    const pad = mark.kind === 'text' || w ? 0 : halfWidth(mark) * (Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
  }

  function segDistance(x, y, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 ? clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1) : 0;
    return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
  }

  /** Is the point on the mark, give or take `tol`? */
  function hit(mark, x, y, tol) {
    const [x0, y0, x1, y1] = bbox(mark);
    if (x < x0 - tol || x > x1 + tol || y < y0 - tol || y > y1 + tol) return false;
    if (mark.kind === 'note') {
      const a = ((mark.tilt || 0) * Math.PI) / 180;
      const [dx, dy] = [x - mark.points[0][0], y - mark.points[0][1]];
      const reach = mark.size / 2 + tol;
      return Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) <= reach && Math.abs(dy * Math.cos(a) - dx * Math.sin(a)) <= reach;
    }
    if (mark.kind === 'words') {
      const a = ((mark.tilt || 0) * Math.PI) / 180;
      const [dx, dy] = [x - mark.points[0][0], y - mark.points[0][1]];
      const [across, down] = [dx * Math.cos(a) + dy * Math.sin(a), dx * Math.sin(a) - dy * Math.cos(a)];
      const [w, h] = wordsSize(mark);
      return across >= -tol && across <= w + tol && down >= -tol && down <= h + tol;
    }
    if (mark.kind === 'text') {
      return mark.quads.some((q) => {
        const b = bbox({ kind: 'text', quads: [q] });
        return x >= b[0] - tol && x <= b[2] + tol && y >= b[1] - tol && y <= b[3] + tol;
      });
    }
    const reach = halfWidth(mark) + tol;
    const p = mark.points;
    if (p.length === 1) return Math.hypot(x - p[0][0], y - p[0][1]) <= reach;
    for (let i = 1; i < p.length; i++) if (segDistance(x, y, p[i - 1], p[i]) <= reach) return true;
    return false;
  }

  function sanitizeBlock(m, num, pt) {
    if (typeof m.id !== 'string' || !/^[\w-]{1,64}$/.test(m.id)) return null;
    const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    const out = { id: m.id, page: -1, z: num(m.z, 0, 1e15, 0), kind: 'block', type: m.type, text: str(m.text, 200000) };
    if (typeof m.tag === 'string' && Object.hasOwn(TAGS, m.tag)) out.tag = m.tag;
    if (str(m.title, 1)) out.title = str(m.title, 500);
    if (str(m.latex, 1)) out.latex = str(m.latex, 10000);
    if (str(m.quote, 1)) out.quote = str(m.quote, 50000);
    if (Array.isArray(m.refs)) {
      const refs = m.refs.filter((r) => r && Number.isInteger(r.page) && r.page >= 0 && Number.isFinite(r.y) && typeof r.text === 'string')
        .slice(0, 60).map((r) => ({ label: str(r.label, 200), text: r.text.slice(0, 1000), page: r.page, y: r.y }));
      if (refs.length) out.refs = refs;
    }
    if (m.source && Number.isInteger(m.source.page) && m.source.page >= 0 && Array.isArray(m.source.quads) && m.source.quads.length) {
      const quads = m.source.quads.map((q) => (Array.isArray(q) && q.length === 4 ? q.map(pt) : [null]));
      if (!quads.some((q) => q.includes(null))) out.source = { page: m.source.page, quads };
    }
    if (Array.isArray(m.stops) && m.stops.length && m.stops.length <= 32 && m.stops.every((s) => typeof s === 'string' && HEX.test(s))) out.stops = m.stops.slice();
    if (m.type === 'text') return out;
    if (m.type === 'image') {
      if (typeof m.image !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(m.image)) return null;
      return { ...out, image: m.image };
    }
    if (m.type === 'sticker') {
      if (typeof m.theme !== 'string' || !Object.hasOwn(THEMES, m.theme) || !THEMES[m.theme].stickers[m.index]) return null;
      return { ...out, theme: m.theme, index: Number(m.index) };
    }
    return m.type === 'quote' && out.quote && out.source ? { ...out, stops: out.stops || ['#ffe14d'] } : null;
  }

  /** Marks are read back out of PDF files, which are untrusted: rebuild them field by field or return null. */
  /** When a mark was made and how its words changed. */
  function history(m, out) {
    const time = (t) => Number.isFinite(t) && t > 0 && t < 1e14;
    if (time(m.created)) out.created = m.created;
    if (time(m.edited)) out.edited = m.edited;
    if (Array.isArray(m.history)) {
      const past = m.history.filter((h) => h && time(h.t) && typeof h.text === 'string').slice(-50).map((h) => ({ t: h.t, text: h.text.slice(0, 20000) }));
      if (past.length) out.history = past;
    }
    return out;
  }

  function sanitize(m) {
    const out = sanitizeMark(m);
    return out && history(m, out);
  }

  function sanitizeMark(m) {
    const num = (v, lo, hi, dflt) => (Number.isFinite(v) ? clamp(v, lo, hi) : dflt);
    const pt = (p) => (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [round(p[0]), round(p[1])] : null);
    if (m && m.kind === 'block') return sanitizeBlock(m, num, pt);
    if (!m || typeof m !== 'object' || !['pen', 'marker', 'text', 'note', 'words'].includes(m.kind)) return null;
    if (typeof m.id !== 'string' || !/^[\w-]{1,64}$/.test(m.id)) return null;
    if (!Number.isInteger(m.page) || m.page < 0) return null;
    if (!Array.isArray(m.stops) || !m.stops.length || m.stops.length > 32) return null;
    if (!m.stops.every((s) => typeof s === 'string' && HEX.test(s))) return null;
    const out = {
      id: m.id, page: m.page, z: num(m.z, 0, 1e15, 0), kind: m.kind,
      stops: m.stops.slice(), opacity: num(m.opacity, 0.05, 1, 1),
    };
    if (typeof m.comment === 'string' && m.comment) out.comment = m.comment.slice(0, 20000);
    const tilt = Number.isFinite(m.tilt) ? turn(m.tilt) : 0;
    if (tilt) out.tilt = tilt;
    if (typeof m.theme === 'string' && Object.hasOwn(THEMES, m.theme)) out.theme = m.theme;
    if (m.kind === 'text') {
      if (!Array.isArray(m.quads) || !m.quads.length) return null;
      out.quads = m.quads.map((q) => (Array.isArray(q) && q.length === 4 ? q.map(pt) : [null]));
      if (out.quads.some((q) => q.includes(null))) return null;
      out.text = typeof m.text === 'string' ? m.text.slice(0, 20000) : '';
      if (m.quiet === true) out.quiet = true;
    } else {
      if (!Array.isArray(m.points) || !m.points.length) return null;
      out.points = m.points.map(pt);
      if (out.points.includes(null)) return null;
      const goodLines = (lines) => Array.isArray(lines) && lines.length < 500
        && lines.every((l) => Array.isArray(l) && typeof l[0] === 'string' && l[0].length < 2000 && Number.isFinite(l[1]));
      if (m.kind === 'words') {
        if (!out.comment) return null;
        delete out.theme;
        out.points.length = 1;
        out.size = num(m.size, 2, 400, 14);
        const lines = goodLines(m.layout?.lines) && m.layout.lines.length ? m.layout.lines : out.comment.split('\n').slice(0, 500).map((l) => [l.slice(0, 2000), l.length / 2]);
        out.layout = { lines: lines.map((l) => [l[0], clamp(l[1], 0, 2000)]) };
        return out;
      }
      if (m.kind === 'note') {
        out.points.length = 1;
        out.size = num(m.size, 16, 400, 110);
        out.shape = typeof m.shape === 'string' && Object.hasOwn(NOTES, m.shape) ? m.shape : 'sticky';
        const { fs, lines } = m.layout || {};
        const good = Number.isFinite(fs) && goodLines(lines);
        out.layout = good ? { fs: clamp(fs, 0, 100), lines: lines.map((l) => [l[0], l[1]]) } : { fs: 0, lines: [] };
        return out;
      }
      out.size = num(m.size, 0.25, 200, 2);
      out.period = num(m.period, 10, 5000, 200);
    }
    return out;
  }

  return { HEX, clamp, round, turn, hexToRgb, rgbToHex, colorAt, simplify, smooth, strokePieces, textAxis, THEMES, NOTES, layoutNote, LINE, layoutWords, wordsSize, wordsAt, onTop, themeStops, stickers, flatEnds, bbox, hit, sanitize, TAGS };
});
