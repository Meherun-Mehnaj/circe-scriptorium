// Formatted notebook text: bold, italic, underline, strikethrough, text colors, highlights, headings and lists.
// It is kept as Markdown, so an exported notebook keeps its formatting:
//   # to ####, - item, 1. item, **bold**, *italic*, <u>underline</u>, ~~strikethrough~~,
//   ==highlight==, <mark style="background:#a8d8ff">highlight</mark>, <span style="color:#e5484d">color</span>
// $math$ is left alone.

export const MATH = /(\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$)/;
const MATH_ALL = new RegExp(MATH.source, 'g');

export const HIGHLIGHT = '#ffe14d'; // what ==text== means
export const TEXT_COLORS = [
  ['Red', '#e5484d'], ['Crimson', '#c2185b'], ['Orange', '#f76b15'], ['Amber', '#e5a00d'], ['Gold', '#b8860b'], ['Lime', '#7cb518'], ['Green', '#30a46c'], ['Teal', '#12a594'],
  ['Cyan', '#00a2c7'], ['Blue', '#3e8ef7'], ['Navy', '#2f4fbf'], ['Indigo', '#6e56cf'], ['Purple', '#8e4ec6'], ['Pink', '#e93d82'], ['Brown', '#a0522d'], ['Gray', '#8b8d98'],
];
export const HIGHLIGHTS = [
  ['Yellow', HIGHLIGHT], ['Lemon', '#fff59d'], ['Peach', '#ffd6b8'], ['Orange', '#ffcf99'], ['Coral', '#ffb3ab'], ['Pink', '#ffc2e3'], ['Rose', '#f7a8c8'], ['Lavender', '#e6d9ff'],
  ['Purple', '#d9c2ff'], ['Periwinkle', '#c5cdff'], ['Blue', '#a8d8ff'], ['Aqua', '#a6f0ea'], ['Mint', '#c8f5d8'], ['Green', '#b6f2a0'], ['Lime', '#e1f7a0'], ['Gray', '#dcdde3'],
];

const ESCAPABLE = '\\*~=<#-.)';
const ORDER = ['bg', 'color', 'b', 'i', 'u', 's']; // outermost first

/** '#abc', '#aabbcc' or 'rgb(…)' as '#aabbcc'; null for none, transparent or anything else. */
export function hex(value) {
  const v = String(value || '').trim().toLowerCase();
  let m = v.match(/^#([\da-f]{3})$/);
  if (m) return `#${[...m[1]].map((c) => c + c).join('')}`;
  if (/^#[\da-f]{6}$/.test(v)) return v;
  m = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
  if (!m || (m[4] !== undefined && parseFloat(m[4]) === 0)) return null;
  return `#${m.slice(1, 4).map((n) => Math.min(255, +n).toString(16).padStart(2, '0')).join('')}`;
}

// ───────────────────────── Markdown → lines ─────────────────────────

/** Lines of { kind: p | h1…h4 | ul | ol, runs: [{ text, s: { b, i, u, s, color, bg }, math }] }. */
export function parse(md) {
  const maths = [];
  const safe = String(md || '').replace(MATH_ALL, (m) => `\u0001${maths.push(m) - 1}\u0002`);
  return safe.split('\n').map((line) => {
    let kind = 'p';
    let m;
    if ((m = line.match(/^(#{1,4}) (.*)$/))) { kind = `h${m[1].length}`; line = m[2]; }
    else if ((m = line.match(/^[-*] (.*)$/))) { kind = 'ul'; line = m[1]; }
    else if ((m = line.match(/^\d+[.)] (.*)$/))) { kind = 'ol'; line = m[1]; }
    // ** bold ** with spaces inside, as people type it by hand, is bold too.
    line = line.replace(/(^|\s)\*\*\s+([^*\s][^*]*?)\s*\*\*(?![*\p{L}\p{N}])/gu, '$1**$2**');
    return { kind, runs: inline(line, maths) };
  });
}

const TAGS = [
  [/^<span style="color: ?(#[\da-fA-F]{3,6});?">/, (m) => ({ type: 'color', val: hex(m[1]) })],
  [/^<mark style="background(?:-color)?: ?(#[\da-fA-F]{3,6});?">/, (m) => ({ type: 'bg', val: hex(m[1]) })],
  [/^<mark>/, () => ({ type: 'bg', val: HIGHLIGHT })],
  [/^<u>/, () => ({ type: 'u' })],
];
const CLOSING = { '</span>': 'color', '</mark>': 'bg', '</u>': 'u' };

function inline(text, maths) {
  const root = { type: 'root', kids: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const add = (x) => {
    const kids = top().kids;
    if (typeof x === 'string' && typeof kids[kids.length - 1] === 'string') kids[kids.length - 1] += x;
    else kids.push(x);
  };
  // A frame that never closes was only text after all.
  const undo = (frame) => { stack.splice(stack.indexOf(frame), 1); add(frame.marker); for (const k of frame.kids) add(k); };
  const closeTo = (frame) => { while (top() !== frame) undo(top()); stack.pop(); add(frame); };
  const open = (type, marker, val) => { stack.push({ type, marker, val, kids: [] }); };
  const find = (type, val) => [...stack].reverse().find((f) => f.type === type && (val === undefined || f.marker === val));

  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const c = text[i];
    if (c === '\u0001') {
      const end = text.indexOf('\u0002', i);
      add({ type: 'math', text: maths[+text.slice(i + 1, end)] });
      i = end + 1;
      continue;
    }
    if (c === '\\' && ESCAPABLE.includes(text[i + 1] ?? '')) { add(text[i + 1]); i += 2; continue; }
    if (c === '*' || ((c === '~' || c === '=') && text[i + 1] === c)) {
      let n = 0;
      while (text[i + n] === c) n++;
      const before = text[i - 1];
      const after = text[i + n];
      const canClose = before !== undefined && !/\s/.test(before);
      const canOpen = after !== undefined && !/\s/.test(after);
      i += n;
      if (c !== '*') {
        // ~~ and == come in pairs; a third one is plain text.
        const type = c === '~' ? 's' : 'bg';
        const marker = c + c;
        for (let pairs = Math.floor(n / 2); pairs > 0; pairs--) {
          const f = canClose && find(type, marker);
          if (f) closeTo(f);
          else if (canOpen) open(type, marker, type === 'bg' ? HIGHLIGHT : undefined);
          else add(marker);
        }
        if (n % 2) add(c);
        continue;
      }
      while (n > 0) {
        const t = top();
        if (canClose && t.type === 'i' && t.marker === '*') { closeTo(t); n -= 1; continue; }
        if (canClose && t.type === 'b' && n >= 2) { closeTo(t); n -= 2; continue; }
        const b = canClose && n >= 2 && find('b');
        const it = canClose && find('i', '*');
        if (b || it) { closeTo(b || it); n -= b ? 2 : 1; continue; }
        if (canOpen) { if (n >= 2) { open('b', '**'); n -= 2; } else { open('i', '*'); n -= 1; } continue; }
        add('*'.repeat(n));
        n = 0;
      }
      continue;
    }
    if (c === '<') {
      const close = Object.keys(CLOSING).find((t) => rest.startsWith(t));
      if (close) {
        const f = find(CLOSING[close]);
        if (f && f.marker.startsWith('<')) { closeTo(f); i += close.length; continue; }
      }
      let hit = null;
      for (const [re, make] of TAGS) { const m = rest.match(re); if (m) { hit = [m[0], make(m)]; break; } }
      if (hit) { open(hit[1].type, hit[0], hit[1].val); i += hit[0].length; continue; }
    }
    add(c);
    i++;
  }
  while (stack.length > 1) undo(top());

  const runs = [];
  const walk = (kids, s) => {
    for (const k of kids) {
      if (typeof k === 'string') runs.push({ text: k, s });
      else if (k.type === 'math') runs.push({ text: k.text, s, math: true });
      else walk(k.kids, { ...s, [k.type]: k.val ?? true });
    }
  };
  walk(root.kids, {});
  return runs;
}

/** The words alone, for searching and for short mentions. */
export function plain(md) {
  let n = 0;
  return parse(md).map((l) => {
    n = l.kind === 'ol' ? n + 1 : 0;
    return (l.kind === 'ul' ? '- ' : l.kind === 'ol' ? `${n}. ` : '') + l.runs.map((r) => r.text).join('');
  }).join('\n');
}

// ───────────────────────── Lines → page ─────────────────────────

/**
 * The text as elements. With `math`, a function that draws LaTeX, math is drawn; without, it stays as
 * typed, as it should while editing.
 */
export function render(md, math) {
  const out = document.createDocumentFragment();
  let list = null;
  for (const line of parse(md)) {
    let parent = out;
    if (line.kind === 'ul' || line.kind === 'ol') {
      if (list?.dataset.kind !== line.kind) {
        list = document.createElement(line.kind);
        list.dataset.kind = line.kind;
        out.append(list);
      }
      parent = list;
    } else list = null;
    const node = document.createElement(line.kind === 'p' ? 'div' : line.kind.startsWith('h') ? line.kind : 'li');
    for (const r of line.runs) node.append(runNode(r, math));
    if (!node.childNodes.length) node.append(document.createElement('br'));
    parent.append(node);
  }
  for (const l of out.querySelectorAll('[data-kind]')) l.removeAttribute('data-kind');
  return out;
}

function runNode(r, math) {
  let node = r.math && math ? math(r.text) : document.createTextNode(r.text);
  const wrap = (tag, style) => {
    const w = document.createElement(tag);
    if (style) w.setAttribute('style', style);
    w.append(node);
    node = w;
  };
  for (const k of [...ORDER].reverse()) {
    const v = r.s[k];
    if (!v) continue;
    if (k === 'bg') wrap('span', `background-color: ${v};`);
    else if (k === 'color') wrap('span', `color: ${v};`);
    else wrap(k);
  }
  return node;
}

// ───────────────────────── Page → Markdown ─────────────────────────

const BLOCKS = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'PRE']);

/** What an editable element shows, as Markdown. `ink` is the plain text color, which isn't kept as a color. */
export function toMarkdown(root, ink) {
  const lines = [];
  let line = null;
  const start = (kind) => { line = { kind, runs: [] }; lines.push(line); };
  const walk = (node, s, kind) => {
    for (const n of node.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) {
        if (!line) start(kind);
        line.runs.push({ text: n.data.replace(/\u00a0/g, ' '), s });
        continue;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = n.tagName;
      if (tag === 'BR') {
        if (!line) start(kind);
        line = null;
        continue;
      }
      if (n.classList.contains('math') || n.classList.contains('katex')) continue; // never in the editor
      const inner = styleOf(n, s, ink);
      if (!BLOCKS.has(tag)) { walk(n, inner, kind); continue; }
      line = null;
      if (tag === 'UL' || tag === 'OL') walk(n, inner, tag === 'UL' ? 'ul' : 'ol');
      else walk(n, inner, /^H[1-6]$/.test(tag) ? `h${Math.min(4, +tag[1])}` : kind === 'ul' || kind === 'ol' ? kind : 'p');
      line = null;
    }
  };
  walk(root, {}, 'p');
  let n = 0;
  return lines.map((l) => {
    n = l.kind === 'ol' ? n + 1 : 0;
    const text = lineMarkdown(l.runs);
    if (l.kind === 'p') return text.replace(/^(#{1,6} |[-*] |\d+[.)] )/, (m) => (/\d/.test(m[0]) ? m.replace(/([.)])/, '\\$1') : `\\${m}`));
    if (!text.trim()) return '';
    return `${l.kind === 'ul' ? '-' : l.kind === 'ol' ? `${n}.` : '#'.repeat(+l.kind[1])} ${text}`;
  }).join('\n');
}

function styleOf(el, s, ink) {
  const out = { ...s };
  const tag = el.tagName;
  const st = el.style;
  if (tag === 'B' || tag === 'STRONG') out.b = true;
  if (tag === 'I' || tag === 'EM') out.i = true;
  if (tag === 'U' || tag === 'INS') out.u = true;
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') out.s = true;
  if (tag === 'MARK') out.bg = hex(st.backgroundColor) || HIGHLIGHT;
  if (tag === 'FONT' && el.hasAttribute('color')) out.color = hex(el.getAttribute('color'));
  if (st.fontWeight) out.b = st.fontWeight === 'bold' || st.fontWeight === 'bolder' || +st.fontWeight >= 600;
  if (st.fontStyle) out.i = st.fontStyle !== 'normal';
  const deco = st.textDecorationLine || st.textDecoration;
  if (deco) { out.u = deco.includes('underline'); out.s = deco.includes('line-through'); }
  if (st.color) out.color = hex(st.color);
  if (st.backgroundColor) out.bg = hex(st.backgroundColor);
  if (out.color && out.color === hex(ink)) out.color = null;
  for (const k of ORDER) if (!out[k]) delete out[k];
  return out;
}

const same = (a, b) => ORDER.every((k) => (a[k] || null) === (b[k] || null));
const opener = ([k, v]) => ({ bg: v === HIGHLIGHT ? '==' : `<mark style="background:${v}">`, color: `<span style="color:${v}">`, b: '**', i: '*', u: '<u>', s: '~~' })[k];
const closer = ([k, v]) => ({ bg: v === HIGHLIGHT ? '==' : '</mark>', color: '</span>', b: '**', i: '*', u: '</u>', s: '~~' })[k];

function escape(text) {
  return text.split(MATH).map((part, i) => (i % 2 ? part : part
    .replace(new RegExp(`\\\\(?=[${ESCAPABLE.replace(/[\\\]-]/g, '\\$&')}])`, 'g'), '\\\\')
    .replace(/\*/g, '\\*')
    .replace(/~(?=~)/g, '\\~')
    .replace(/=(?==)/g, '\\=')
    .replace(/<(?=\/?(span|mark|u)\b)/g, '\\<'))).join('');
}

/** One line: styles open and close in a fixed order, so they always nest, and never around spaces. */
function lineMarkdown(runs) {
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && same(last.s, r.s)) last.text += r.text; else merged.push({ ...r });
  }
  let out = '';
  let pending = '';
  const stack = [];
  for (const r of merged) {
    if (!r.text.trim()) { pending += r.text; continue; }
    const want = ORDER.filter((k) => r.s[k]).map((k) => [k, r.s[k]]);
    let keep = 0;
    while (keep < stack.length && keep < want.length && stack[keep][0] === want[keep][0] && stack[keep][1] === want[keep][1]) keep++;
    const lead = r.text.match(/^\s*/)[0];
    const trail = r.text.match(/\s*$/)[0];
    while (stack.length > keep) out += closer(stack.pop());
    out += pending + lead;
    pending = trail;
    for (const w of want.slice(keep)) { out += opener(w); stack.push(w); }
    out += escape(r.text.slice(lead.length, r.text.length - trail.length));
  }
  while (stack.length) out += closer(stack.pop());
  return out + pending;
}
