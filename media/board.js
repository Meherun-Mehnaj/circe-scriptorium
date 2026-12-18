// The Research Library page: map, gaps, collections, comparison.
import * as pdfjsLib from './pdfjs/pdf.min.mjs';
import { Reading, showOverview } from './reading.js';
import { citeFacts, joinAccents, paperTitle, pdfOpener, printedPage, referenceText, renderLatex, renderText, squash } from './research.js';
import { plain } from './richtext.js';

const { TAGS, clamp } = globalThis.Circe;
const vscode = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const openPdf = pdfOpener(pdfjsLib, document.body.dataset.base);

const KINDS = {
  ...TAGS,
  note: { name: 'Note', plural: 'Notes', color: '#b9b3c9' },
  highlight: { name: 'Highlight', plural: 'Highlights', color: '#ff9f43' },
};
const RELATIONS = {
  'introduces': '#5fd35f', 'extends': '#4da3ff', 'uses': '#2ec4b6', 'defends against': '#a66bff', 'attacks': '#ff5c5c',
  'contradicts': '#ff8c2d', 'compares with': '#e0b000', 'cites': '#8b8b9a',
};
const OTHER = '#ff6bd6';

let papers = new Map(); // key -> { key, title, refs, marks }
let map = { nodes: [], links: [], comparisons: [] };
let loaded = false;

const state = { view: 'map', tag: 'all', from: '', compare: [], ...vscode.getState() };
const keep = (change) => { Object.assign(state, change); vscode.setState(state); };

function debounce(fn, ms) {
  let t;
  return () => { clearTimeout(t); t = setTimeout(fn, ms); };
}

function make(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

const fileName = (key) => key.split('/').pop().replace(/\.pdf$/i, '');
const titleOf = (key) => papers.get(key)?.title || fileName(key);
const wordsOf = (m) => (m.kind === 'block' ? m.text : m.comment) || '';
const quoteOf = (m) => (m.kind === 'block' ? m.quote : m.text) || '';
/** Notebook text is formatted; notes and comments on the page are plain. */
const showWords = (node, m) => renderText(node, wordsOf(m), m.kind === 'block');
const plainWords = (m) => (m.kind === 'block' ? plain(wordsOf(m)) : wordsOf(m));

function kindOf(m) {
  if (m.tag) return m.tag;
  if (/\?\s*$/.test(plainWords(m))) return 'question';
  return m.kind === 'block' || m.comment ? 'note' : 'highlight';
}

/** Every card of every paper, in reading order. */
const allCards = () => [...papers.values()].flatMap((paper) =>
  [...paper.marks].sort((a, b) => (a.page ?? -1) - (b.page ?? -1) || a.z - b.z).map((m) => ({ paper, m, kind: kindOf(m) })));

const openAt = (key, id, spot) => vscode.postMessage({ type: 'open', key, id, spot });
let statusTimer;
function status(text, stay = false) {
  clearTimeout(statusTimer);
  $('status').textContent = text;
  if (!stay) statusTimer = setTimeout(() => { $('status').textContent = ''; }, 6000);
}

// ───────────────────────── Views ─────────────────────────

const refresh = debounce(() => draw(), 50);
function draw() {
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-selected', b.dataset.view === state.view);
  for (const id of ['map', 'gaps', 'cards', 'compare']) $(id).hidden = id !== state.view;
  ({ map: drawMap, gaps: drawGaps, cards: drawCards, compare: drawCompare })[state.view]();
}
$('fromLink').addEventListener('click', () => vscode.postMessage({ type: 'addPaper' }));
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => { closeLink(); keep({ view: b.dataset.view }); draw(); });

function fillPapers(select, first, keys = [...papers.keys()]) {
  const { value } = select;
  select.replaceChildren(new Option(first, ''), ...keys.map((k) => new Option(titleOf(k), k)).sort((a, b) => a.text.localeCompare(b.text)));
  select.value = value;
  if (select.selectedIndex < 0) select.value = '';
}

// ───────────────────────── A card ─────────────────────────

function cardNode({ paper, m, kind }, { showPaper = true } = {}) {
  const node = make('article', 'card2');
  node.style.setProperty('--tag', KINDS[kind].color);
  const head = make('header');
  head.append(make('span', 'label', KINDS[kind].name));
  if (m.title) head.append(make('strong', '', m.title));
  node.append(head);
  if (m.image) {
    const img = new Image();
    img.src = m.image;
    img.alt = m.title || m.text || 'Picture';
    node.append(img);
  }
  if (m.latex?.trim()) node.append(renderLatex(m.latex));
  if (quoteOf(m)) node.append(make('blockquote', '', quoteOf(m)));
  if (wordsOf(m)) node.append(showWords(make('div', 'words'), m));
  const foot = make('footer');
  const page = m.page >= 0 ? `page ${m.page + 1}` : 'notebook';
  const go = make('button', 'go', showPaper ? `${titleOf(paper.key)}, ${page}` : page[0].toUpperCase() + page.slice(1));
  go.title = `Open ${paper.key} here`;
  go.addEventListener('click', () => openAt(paper.key, m.id));
  foot.append(go);
  const quote = make('button', '', 'Cite');
  quote.title = 'Put it and its citation in your LaTeX or Markdown draft, or copy it';
  quote.addEventListener('click', () => cite(paper.key, m));
  foot.append(quote);
  const key = `${paper.key}#${m.id}`;
  if (!nodeAt(key)) {
    const add = make('button', '', '+ Map');
    add.title = 'Put it on the map, next to its paper';
    add.addEventListener('click', () => {
      addNodes([paper.key, key]);
      add.remove();
      status('Added to the map.');
    });
    foot.append(add);
  }
  node.append(foot);
  return node;
}

// ───────────────────────── Collections ─────────────────────────

function shownCards() {
  const find = $('search').value.trim().toLowerCase();
  return allCards().filter(({ paper, m, kind }) => (state.tag === 'all' || kind === state.tag) && (!state.from || paper.key === state.from)
    && (!find || [m.title, plainWords(m), quoteOf(m), m.latex, paper.title, paper.key].some((s) => s?.toLowerCase().includes(find))));
}

/** Terms and methods are grouped by name, so one that turns up in several papers is seen as one. Everything else by paper. */
function groups(cards) {
  const byName = state.tag === 'term' || state.tag === 'method';
  const found = new Map();
  for (const c of cards) {
    const name = byName ? c.m.title?.trim() || 'Without a name' : titleOf(c.paper.key);
    const id = byName ? name.toLowerCase() : c.paper.key;
    if (!found.has(id)) found.set(id, { name, cards: [] });
    found.get(id).cards.push(c);
  }
  const list = [...found.values()];
  for (const g of list) {
    const n = new Set(g.cards.map((c) => c.paper.key)).size;
    g.note = byName ? (n > 1 ? `in ${n} papers` : '') : `${g.cards.length}`;
  }
  return { byName, list: byName ? list.sort((a, b) => a.name.localeCompare(b.name)) : list };
}

function drawCards() {
  const counts = {};
  for (const { kind } of allCards()) counts[kind] = (counts[kind] || 0) + 1;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  $('tags').replaceChildren(...[['all', { plural: 'All', color: 'conic-gradient(#ff5c5c, #ffe14d, #5fd35f, #4da3ff, #ff6bd6, #ff5c5c)' }], ...Object.entries(KINDS)].map(([tag, { plural, color }]) => {
    const b = make('button');
    const dot = make('i');
    dot.style.setProperty('--tag', color);
    b.append(dot, `${tag === 'term' ? 'Glossary' : plural} ${tag === 'all' ? total : counts[tag] || 0}`);
    b.setAttribute('aria-pressed', state.tag === tag);
    b.addEventListener('click', () => { keep({ tag }); drawCards(); });
    return b;
  }));
  fillPapers($('fromPaper'), 'All papers');
  if (!papers.has(state.from)) state.from = '';
  $('fromPaper').value = state.from;

  const cards = shownCards();
  const { byName, list } = groups(cards);
  $('cardList').dataset.empty = !loaded ? 'Reading your papers…'
    : total ? 'Nothing here matches.' : 'Nothing collected yet. Open a PDF, select a sentence and choose "Save as…", or use "+ Card" in its notebook.';
  $('cardList').replaceChildren(...list.flatMap((g) => {
    const head = make('h3', '', g.name);
    head.append(make('small', '', g.note));
    const stack = make('div', 'stack');
    stack.append(...g.cards.map((c) => cardNode(c, { showPaper: byName })));
    return [head, stack];
  }));
  $('exportCards').disabled = !cards.length;
}
$('fromPaper').addEventListener('change', (e) => { keep({ from: e.target.value }); drawCards(); });
$('search').addEventListener('input', debounce(() => drawCards(), 120));

// ───────────────────────── Export ─────────────────────────

/** Turns cards into Markdown; pictures go into `files`. */
function writer() {
  const files = [];
  const card = ({ paper, m, kind }, withPaper) => {
    const parts = [`**${[KINDS[kind].name, m.title].filter(Boolean).join(': ')}**${withPaper ? ` (${titleOf(paper.key)}${m.page >= 0 ? `, page ${m.page + 1}` : ''})` : m.page >= 0 ? ` (page ${m.page + 1})` : ''}`];
    if (m.image) {
      const [, ext, data] = m.image.match(/^data:image\/(\w+);base64,(.*)$/s);
      const name = `${files.length + 1}.${ext === 'jpeg' ? 'jpg' : ext}`;
      files.push({ name, data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) });
      parts.push(`![](<{{files}}/${name}>)`);
    }
    if (m.latex?.trim()) parts.push(`$$\n${m.latex.trim()}\n$$`);
    if (quoteOf(m)) parts.push(`> ${quoteOf(m)}`);
    if (wordsOf(m).trim()) parts.push(wordsOf(m).trim());
    return parts.join('\n\n');
  };
  return { files, card };
}

$('exportCards').addEventListener('click', () => {
  const title = state.tag === 'all' ? 'Research notes' : state.tag === 'term' ? 'Glossary' : KINDS[state.tag].plural;
  const { files, card } = writer();
  const { byName, list } = groups(shownCards());
  const body = list.map((g) => [`## ${g.name}`, ...g.cards.map((c) => card(c, byName))].join('\n\n')).join('\n\n');
  vscode.postMessage({ type: 'export', title, markdown: `# ${title}\n\n${body}\n`, files });
});

// ───────────────────────── Compare ─────────────────────────

const samePapers = (a, b) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

function compared() {
  let keys = state.compare.filter((k) => papers.has(k));
  if (!keys.length) { // start with the two papers that have the most notes
    keys = [...papers.values()].filter((p) => p.marks.length).sort((a, b) => b.marks.length - a.marks.length).slice(0, 2).map((p) => p.key);
  }
  return keys;
}

function drawCompare() {
  const keys = compared();
  const slots = keys.length < 4 ? [...keys, ''] : keys;
  $('picks').replaceChildren(...slots.map((key, i) => {
    const select = make('select');
    select.setAttribute('aria-label', `Paper ${i + 1}`);
    fillPapers(select, key ? 'Remove' : '+ Add a paper', [...papers.keys()].filter((k) => k === key || !keys.includes(k)));
    select.value = key;
    select.addEventListener('change', () => {
      saveConclusion();
      const next = keys.slice();
      next[i] = select.value;
      keep({ compare: next.filter(Boolean) });
      drawCompare();
    });
    return select;
  }));

  const table = $('table');
  table.dataset.empty = loaded ? 'Choose the papers to compare. What you wrote about each one lines up here by topic.' : 'Reading your papers…';
  table.style.gridTemplateColumns = `repeat(${Math.max(1, keys.length)}, minmax(220px, 1fr))`;
  const cards = allCards();
  const nodes = keys.map((k) => make('div', 'top', titleOf(k)));
  for (const [kind, { plural, color }] of Object.entries(KINDS)) {
    const columns = keys.map((k) => cards.filter((c) => c.kind === kind && c.paper.key === k));
    if (!columns.some((c) => c.length)) continue;
    const head = make('h3');
    const dot = make('i');
    dot.style.setProperty('--tag', color);
    head.append(dot, plural);
    nodes.push(head, ...columns.map((list) => {
      const cell = make('div');
      if (list.length) cell.append(...list.map((c) => cardNode(c, { showPaper: false })));
      else cell.append(make('div', 'none', 'Nothing noted'));
      return cell;
    }));
  }
  if (keys.length && nodes.length === keys.length) nodes.push(make('h3', '', 'No notes on these papers yet.'));
  table.replaceChildren(...nodes);
  $('conclusion').hidden = !keys.length;
  $('exportCompare').disabled = !keys.length;
  const area = $('conclusionText');
  if (document.activeElement !== area) area.value = map.comparisons.find((c) => samePapers(c.papers, keys))?.text || '';
}

function saveConclusion() {
  const keys = compared();
  const { value } = $('conclusionText');
  const old = map.comparisons.find((c) => samePapers(c.papers, keys));
  if (!keys.length || (old?.text || '') === value) return;
  map.comparisons = map.comparisons.filter((c) => c !== old);
  if (value.trim()) map.comparisons.push({ papers: keys, text: value });
  saveMap();
}
$('conclusionText').addEventListener('input', debounce(() => { if (state.view === 'compare') saveConclusion(); }, 700));
$('conclusionText').addEventListener('blur', saveConclusion);

$('exportCompare').addEventListener('click', () => {
  saveConclusion();
  const keys = compared();
  const { files, card } = writer();
  const cards = allCards().filter((c) => keys.includes(c.paper.key));
  const parts = [`# Comparison`, keys.map((k) => `- ${titleOf(k)}`).join('\n')];
  for (const [kind, { plural }] of Object.entries(KINDS)) {
    if (!cards.some((c) => c.kind === kind)) continue;
    parts.push(`## ${plural}`);
    for (const k of keys) {
      const own = cards.filter((c) => c.kind === kind && c.paper.key === k);
      parts.push(`### ${titleOf(k)}`, ...(own.length ? own.map((c) => card(c, false)) : ['Nothing noted.']));
    }
  }
  if ($('conclusionText').value.trim()) parts.push('## What it adds up to', $('conclusionText').value.trim());
  vscode.postMessage({ type: 'export', title: 'Comparison', markdown: `${parts.join('\n\n')}\n`, files });
});

// ───────────────────────── Map: data ─────────────────────────

const nodeAt = (key) => map.nodes.find((n) => n.key === key);

/** What a node stands for. Papers are "folder/file.pdf", cards "folder/file.pdf#id". */
function lookUp(key) {
  if (papers.has(key)) return { paper: papers.get(key) };
  const m = key.match(/^(.+)#([\w-]{1,64})$/);
  if (!m || !papers.has(m[1])) return {};
  const paper = papers.get(m[1]);
  const mark = paper.marks.find((x) => x.id === m[2]);
  return mark ? { paper, card: { paper, m: mark, kind: kindOf(mark) } } : {};
}
const paperKey = (key) => (papers.has(key) || !/#[\w-]{1,64}$/.test(key) ? null : key.slice(0, key.lastIndexOf('#')));

const past = [];
const future = [];
const snapshot = () => JSON.stringify({ nodes: map.nodes, links: map.links });
let mapLoads = 0; // which map this is, when the file was loaded again
const saveMap = () => vscode.postMessage({ type: 'map', map, loads: mapLoads });

/** Change the map so that it can be undone. */
function change(run) {
  const before = snapshot();
  run();
  if (snapshot() === before) return;
  past.push(before);
  if (past.length > 200) past.shift();
  future.length = 0;
  saveMap();
  refresh();
}

function step(from, to) {
  if (!from.length) return;
  to.push(snapshot());
  Object.assign(map, JSON.parse(from.pop()));
  closeLink();
  saveMap();
  drawMap();
}
const undo = () => step(past, future);
const redo = () => step(future, past);

// ───────────────────────── Map: drawing ─────────────────────────

const view = { x: 40, y: 40, k: 1 };
const nodes = new Map(); // key -> element
let picked = null; // key of the selected node
let connecting = null; // key of the node a new link starts from, after "Connect"
let editing = null; // id of the link being edited
let panel = null; // what the side panel shows: { type: 'link', id } or { type: 'paper', key }

function place() {
  $('world').style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  $('canvas').style.backgroundPosition = `${view.x}px ${view.y}px`;
  $('canvas').style.backgroundSize = `${24 * view.k}px ${24 * view.k}px`;
}

function nodeContent(key) {
  const { paper, card } = lookUp(key);
  const node = make('div', `node ${paperKey(key) ? 'card' : 'paper'}`);
  node.tabIndex = 0;
  if (!paper) {
    node.classList.toggle('gone', loaded);
    node.append(make('div', 'name', fileName(paperKey(key) || key)));
    node.append(make('div', 'where', !loaded ? 'Reading…' : paperKey(key) ? 'This card was deleted.' : 'This PDF was moved or deleted.'));
  } else if (card) {
    const { m, kind } = card;
    node.style.setProperty('--tag', KINDS[kind].color);
    const pill = make('span', 'pill', KINDS[kind].name);
    node.append(pill);
    if (m.title) node.append(make('div', 'name', m.title));
    if (m.image) {
      const img = new Image();
      img.src = m.image;
      img.alt = '';
      img.draggable = false;
      img.addEventListener('load', () => drawLinks());
      node.append(img);
    }
    if (m.latex?.trim()) node.append(renderLatex(m.latex));
    if (wordsOf(m)) node.append(showWords(make('div', 'words'), m));
    else if (!m.title && !m.image && quoteOf(m)) node.append(renderText(make('div', 'words'), quoteOf(m)));
  } else {
    node.append(make('div', 'name', titleOf(key)));
    if (paper.title) node.append(make('div', 'where', fileName(key)));
    const counts = {};
    for (const m of paper.marks) counts[kindOf(m)] = (counts[kindOf(m)] || 0) + 1;
    const row = make('div', 'counts');
    for (const kind of Object.keys(KINDS)) {
      if (!counts[kind]) continue;
      const n = make('span');
      n.title = KINDS[kind].plural;
      const dot = make('i');
      dot.style.setProperty('--tag', KINDS[kind].color);
      n.append(dot, String(counts[kind]));
      row.append(n);
    }
    if (row.children.length) node.append(row);
  }
  const dot = make('button', 'dot');
  dot.tabIndex = -1;
  dot.title = 'Drag to another paper or card to connect them';
  dot.setAttribute('aria-label', 'Connect');
  node.append(dot);
  if (key === picked) {
    node.classList.add('on');
    const tools = make('div', 'nodeTools');
    const tool = (text, title, run) => {
      const b = make('button', '', text);
      b.title = title;
      b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
      tools.append(b);
    };
    if (paper) tool('Open', 'Open the PDF here (double-click)', () => openAt(paper.key, card?.m.id));
    tool('Connect', 'Then click what it relates to', () => { connecting = key; status('Click the paper or card it relates to. Esc to cancel.', true); });
    if (paper && !card) {
      tool('Overview', 'Its main idea, method, results and limits, in its own words', () => showPanel({ type: 'paper', key }));
      const own = paper.marks.filter((m) => kindOf(m) !== 'highlight' && !nodeAt(`${key}#${m.id}`));
      if (own.length) tool(`+ ${own.length} card${own.length > 1 ? 's' : ''}`, 'Put its notes and cards on the map', () => addNodes(own.map((m) => `${key}#${m.id}`)));
    }
    tool('Remove', 'Take it off the map (Delete). The PDF and its notes stay.', () => removeNode(key));
    node.append(tools);
  }
  node.dataset.key = key;
  return node;
}

function drawMap() {
  fillPapers($('addPaper'), '+ Add a paper', [...papers.keys()].filter((k) => !nodeAt(k)));
  $('addPaper').disabled = $('addPaper').options.length < 2;
  $('empty').hidden = !loaded || map.nodes.length > 0;
  $('addAll').textContent = papers.size === 1 ? 'Add your paper' : `Add all ${papers.size} papers`;
  $('addAll').hidden = $('startCites').hidden = !papers.size;
  $('mapUndo').disabled = !past.length;
  $('mapRedo').disabled = !future.length;
  $('arrange').disabled = $('mapFit').disabled = !map.nodes.length;
  $('findCites').disabled = papers.size < 2 || finding;
  if (picked && !nodeAt(picked)) picked = null;
  if (panel?.type === 'link' && !map.links.some((l) => l.id === panel.id)) closePanel();

  const focused = document.activeElement?.closest?.('.node')?.dataset.key;
  nodes.clear();
  $('nodes').replaceChildren(...map.nodes.map((n) => {
    const node = nodeContent(n.key);
    node.style.left = `${n.x}px`;
    node.style.top = `${n.y}px`;
    nodes.set(n.key, node);
    return node;
  }));
  if (focused) nodes.get(focused)?.focus({ preventScroll: true });
  place();
  drawLinks();
}

const boxOf = (n) => {
  const node = nodes.get(n.key);
  const w = node?.offsetWidth || 220;
  const h = node?.offsetHeight || 70;
  return { x: n.x, y: n.y, w, h, cx: n.x + w / 2, cy: n.y + h / 2 };
};

/** Where the line from inside a box towards a point leaves the box. */
function edge(b, [px, py], gap) {
  const dx = px - b.cx;
  const dy = py - b.cy;
  if (!dx && !dy) return [b.cx, b.cy];
  const t = Math.min((b.w / 2 + gap) / Math.abs(dx || 1e-9), (b.h / 2 + gap) / Math.abs(dy || 1e-9));
  return [b.cx + dx * t, b.cy + dy * t];
}

function svgEl(tag, attrs, text) {
  const node = document.createElementNS(SVG, tag);
  for (const k in attrs) node.setAttribute(k, attrs[k]);
  if (text) node.textContent = text;
  return node;
}

const colorOf = (label) => (Object.hasOwn(RELATIONS, label) ? RELATIONS[label] : OTHER);
$('arrows').append(...[...Object.values(RELATIONS), OTHER].map((c) => {
  const marker = svgEl('marker', { id: `arrow-${c.slice(1)}`, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: 'userSpaceOnUse', orient: 'auto' });
  marker.append(svgEl('path', { d: 'M0 0L10 5L0 10z', fill: c }));
  return marker;
}));

function drawLinks() {
  const boxes = new Map(map.nodes.map((n) => [n.key, boxOf(n)]));
  const out = [];
  const labels = [];
  const near = new Set(); // what the selected node is linked to
  for (const l of map.links) if (l.from === picked || l.to === picked) near.add(l.from).add(l.to);
  const crowded = map.links.filter((l) => l.label === 'cites').length > 12;
  for (const n of map.nodes) { // a card hangs on its paper
    const home = boxes.get(paperKey(n.key));
    if (!home) continue;
    const b = boxes.get(n.key);
    const [x1, y1] = edge(home, [b.cx, b.cy], 0);
    const [x2, y2] = edge(b, [home.cx, home.cy], 0);
    out.push(svgEl('path', { class: 'tie', d: `M${x1} ${y1}L${x2} ${y2}` }));
  }
  const pairs = new Map();
  for (const l of map.links) {
    const a = boxes.get(l.from);
    const b = boxes.get(l.to);
    if (!a || !b) continue;
    // Several links between the same two fan out instead of covering each other.
    const pair = [l.from, l.to].sort().join('\n');
    const nth = pairs.get(pair) || 0;
    pairs.set(pair, nth + 1);
    const side = (nth % 2 ? -1 : 1) * Math.ceil(nth / 2) * 46 * (l.from < l.to ? 1 : -1);
    const len = Math.hypot(b.cx - a.cx, b.cy - a.cy) || 1;
    const mid = [(a.cx + b.cx) / 2 - ((b.cy - a.cy) / len) * side * 2, (a.cy + b.cy) / 2 + ((b.cx - a.cx) / len) * side * 2];
    const [x1, y1] = edge(a, mid, 2);
    const [x2, y2] = edge(b, mid, 4);
    const d = `M${x1} ${y1}Q${mid[0]} ${mid[1]} ${x2} ${y2}`;
    const color = colorOf(l.label);
    const mine = l.from === picked || l.to === picked;
    const quiet = l.label === 'cites' && crowded && !mine && l.id !== editing && l.id !== panel?.id;
    const g = svgEl('g', { class: ['link', (l.id === editing || l.id === panel?.id) && 'on', quiet && 'quiet', near.size && !mine && 'dim'].filter(Boolean).join(' '), 'data-id': l.id });
    g.append(
      svgEl('path', { class: 'line', d, stroke: color, 'marker-end': `url(#arrow-${color.slice(1)})` }),
      svgEl('path', { class: 'grab', d }),
    );
    g.append(svgEl('title', {}, `${titleOf(l.from)} ${l.label} ${titleOf(l.to)}`));
    // In a crowd, citations are told by their thin gray line; the label shows up for the selected paper.
    if (!quiet && !(near.size && !mine)) labels.push(svgEl('text', { 'data-id': l.id, x: (x1 + 2 * mid[0] + x2) / 4, y: (y1 + 2 * mid[1] + y2) / 4 + 4 }, l.label));
    out.push(g);
  }
  $('paths').replaceChildren(...out);
  $('labels').replaceChildren(...labels);
  for (const [key, node] of nodes) node.classList.toggle('dim', near.size > 0 && !near.has(key) && !near.has(paperKey(key)));
}

// ───────────────────────── Map: editing ─────────────────────────

/** Put papers or cards on the map, each in free space near its paper or the middle of the view. */
function addNodes(keys) {
  const fresh = keys.filter((k) => !nodeAt(k));
  if (!fresh.length) return;
  change(() => {
    const r = $('canvas').getBoundingClientRect();
    const boxes = map.nodes.map(boxOf);
    for (const key of fresh) {
      const home = nodeAt(paperKey(key));
      const [cx, cy] = home ? [home.x + 20, home.y + 130] : [((r.width || 900) / 2 - view.x) / view.k - 110, ((r.height || 600) / 2 - view.y) / view.k - 40];
      const spot = freeSpot(boxes, cx, cy, home ? 190 : 220, home ? 110 : 90);
      map.nodes.push({ key, x: spot.x, y: spot.y });
      boxes.push(spot);
    }
  });
}

function freeSpot(boxes, cx, cy, w, h) {
  for (let ring = 0; ; ring++) {
    const n = ring ? ring * 8 : 1;
    for (let i = 0; i < n; i++) {
      const a = Math.PI / 2 + (i / n) * Math.PI * 2;
      const b = { x: Math.round(cx + Math.cos(a) * ring * 90), y: Math.round(cy + Math.sin(a) * ring * 70), w, h };
      if (!boxes.some((o) => b.x < o.x + o.w + 36 && o.x < b.x + w + 36 && b.y < o.y + o.h + 30 && o.y < b.y + h + 30)) return b;
    }
  }
}

function removeNode(key) {
  closeLink();
  change(() => {
    // A paper takes its cards along.
    const gone = new Set([key, ...map.nodes.map((n) => n.key).filter((k) => paperKey(k) === key)]);
    map.nodes = map.nodes.filter((n) => !gone.has(n.key));
    map.links = map.links.filter((l) => !gone.has(l.from) && !gone.has(l.to));
  });
}

function link(from, to, label) {
  const made = { id: crypto.randomUUID(), from, to, label };
  map.links.push(made);
  return made;
}

function connect(from, to, at) {
  connecting = null;
  status('');
  if (from === to) return;
  let made;
  change(() => { made = link(from, to, 'relates to'); });
  drawMap();
  editLink(made.id, at);
}

/** Spread everything out: related things close together, nothing on top of anything. */
function arrange() {
  const sim = new Map(map.nodes.map((n, i) => {
    const b = boxOf(n);
    return [n.key, { n, w: b.w, h: b.h, x: Math.cos(i * 2.4) * 60 * Math.sqrt(i + 1), y: Math.sin(i * 2.4) * 60 * Math.sqrt(i + 1), tied: false }];
  }));
  const springs = [];
  const tie = (a, b, length) => {
    if (!a || !b || a === b) return;
    springs.push([a, b, length]);
    for (const s of [a, b]) { s.tied = true; s.links = (s.links || 0) + 1; }
  };
  for (const l of map.links) tie(sim.get(l.from), sim.get(l.to), 330);
  for (const n of map.nodes) tie(sim.get(paperKey(n.key)), sim.get(n.key), 210);
  const all = [...sim.values()];
  const net = all.filter((s) => s.tied);
  const ROUNDS = 400;
  for (let round = 0; round < ROUNDS; round++) {
    const heat = 60 * (1 - round / ROUNDS) + 1;
    for (const s of net) { s.fx = -s.x * 0.006; s.fy = -s.y * 0.016; } // windows are wider than high
    for (let i = 0; i < net.length; i++) {
      for (let j = i + 1; j < net.length; j++) {
        const [a, b] = [net[i], net[j]];
        const dx = a.x - b.x || 0.1;
        const dy = a.y - b.y || 0.1;
        const d = Math.hypot(dx, dy);
        const f = 1600 / Math.max(60, d);
        a.fx += (dx / d) * f; a.fy += (dy / d) * f; b.fx -= (dx / d) * f; b.fy -= (dy / d) * f;
      }
    }
    for (const [a, b, length] of springs) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const f = ((d - length) * 0.12) / Math.min(a.links, b.links); // or much-cited papers pull everything into one heap
      a.fx += (dx / d) * f; a.fy += (dy / d) * f; b.fx -= (dx / d) * f; b.fy -= (dy / d) * f;
    }
    for (const s of net) {
      const f = Math.hypot(s.fx, s.fy) || 1;
      s.x += (s.fx / f) * Math.min(f, heat);
      s.y += (s.fy / f) * Math.min(f, heat);
    }
    if (round > ROUNDS * 0.5) separate(net);
  }
  for (let i = 0; i < 200 && separate(net); i++);

  // What isn't related to anything yet goes underneath, in rows.
  const bottom = net.length ? Math.max(...net.map((s) => s.y + s.h / 2)) + 90 : 0;
  const loose = all.filter((s) => !s.tied).sort((a, b) => titleOf(a.n.key).localeCompare(titleOf(b.n.key)));
  const perRow = Math.max(3, Math.ceil(Math.sqrt(loose.length * 1.6)));
  let y = bottom;
  for (let i = 0; i < loose.length; i += perRow) {
    const row = loose.slice(i, i + perRow);
    row.forEach((s, c) => { s.x = (c - (perRow - 1) / 2) * 260; s.y = y + s.h / 2; });
    y += Math.max(...row.map((s) => s.h)) + 40;
  }
  for (const s of all) Object.assign(s.n, { x: Math.round(s.x - s.w / 2), y: Math.round(s.y - s.h / 2) });
}

function separate(list) {
  let moved = false;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [a, b] = [list[i], list[j]];
      const ox = (a.w + b.w) / 2 + 60 - Math.abs(a.x - b.x);
      const oy = (a.h + b.h) / 2 + 44 - Math.abs(a.y - b.y);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      if (ox < oy * 1.8) { const s = (a.x < b.x ? -1 : 1) * (ox / 2 + 0.5); a.x += s; b.x -= s; } else { const s = (a.y < b.y ? -1 : 1) * (oy / 2 + 0.5); a.y += s; b.y -= s; }
    }
  }
  return moved;
}

function fit() {
  const r = $('canvas').getBoundingClientRect();
  if (!map.nodes.length || !r.width) return;
  const boxes = map.nodes.map(boxOf);
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const w = Math.max(...boxes.map((b) => b.x + b.w)) - x0;
  const h = Math.max(...boxes.map((b) => b.y + b.h)) - y0;
  view.k = clamp(Math.min((r.width - 60) / w, (r.height - 60) / h), 0.15, 1.1);
  view.x = (r.width - w * view.k) / 2 - x0 * view.k;
  view.y = (r.height - h * view.k) / 2 - y0 * view.k;
  place();
}

$('addPaper').addEventListener('change', (e) => { if (e.target.value) addNodes([e.target.value]); });
$('addAll').addEventListener('click', () => {
  addNodes([...papers.keys()]);
  drawMap();
  arrange(); // part of the same step: the papers had no places of their own yet
  saveMap();
  drawMap();
  fit();
});
$('arrange').addEventListener('click', () => { change(arrange); drawMap(); fit(); });
$('mapFit').addEventListener('click', fit);
$('mapUndo').addEventListener('click', undo);
$('mapRedo').addEventListener('click', redo);

// ───────────────────────── Map: pointer and keys ─────────────────────────

const canvas = $('canvas');
const toWorld = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left - view.x) / view.k, (e.clientY - r.top - view.y) / view.k]; };
const nodeUnder = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.node');
let drag = null;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button > 1 || e.target.closest('#empty, .nodeTools')) return;
  const linkNode = e.target.closest('g.link, #labels text');
  const node = e.target.closest('.node');
  if (linkNode && !connecting) { editLink(linkNode.dataset.id, e); return; }
  closeLink();
  const key = node?.dataset.key;
  if (connecting && key) { connect(connecting, key, e); return; }
  if (e.target.closest('.dot')) drag = { type: 'link', key };
  else if (node) drag = { type: 'node', key, before: snapshot() };
  else drag = { type: 'pan' };
  Object.assign(drag, { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false });
  if (drag.type === 'node') {
    const n = nodeAt(key);
    drag.group = [n, ...map.nodes.filter((o) => paperKey(o.key) === key)].map((o) => ({ o, x: o.x, y: o.y })); // cards move with their paper
  } else drag.from = { ...view };
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  if (drag.type === 'pan') {
    canvas.classList.add('panning');
    view.x = drag.from.x + dx;
    view.y = drag.from.y + dy;
    place();
  } else if (drag.type === 'node') {
    for (const { o, x, y } of drag.group) {
      o.x = Math.round(x + dx / view.k);
      o.y = Math.round(y + dy / view.k);
      nodes.get(o.key).style.left = `${o.x}px`;
      nodes.get(o.key).style.top = `${o.y}px`;
    }
    drawLinks();
  } else {
    const target = nodeUnder(e);
    for (const [key, n] of nodes) n.classList.toggle('target', n === target && key !== drag.key);
    const b = boxOf(nodeAt(drag.key));
    drag.line ??= $('lines').appendChild(svgEl('path', { stroke: OTHER, 'stroke-width': 2.5, fill: 'none', 'marker-end': `url(#arrow-${OTHER.slice(1)})`, 'pointer-events': 'none' }));
    const [x, y] = toWorld(e);
    drag.line.setAttribute('d', `M${b.x + b.w} ${b.cy}L${x} ${y}`);
  }
});

function endDrag(e, cancelled) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  canvas.classList.remove('panning');
  d.line?.remove();
  for (const n of nodes.values()) n.classList.remove('target');
  if (cancelled) { if (d.before) { Object.assign(map, JSON.parse(d.before)); drawMap(); } return; }
  if (d.type === 'link' && d.moved) {
    const target = nodeUnder(e)?.dataset.key;
    if (target) connect(d.key, target, e);
  } else if (d.type === 'node' && d.moved) {
    past.push(d.before);
    future.length = 0;
    saveMap();
    drawMap();
  } else if (!d.moved) {
    if (d.type === 'pan' && connecting) { connecting = null; status(''); }
    const next = d.key ?? null;
    if (picked !== next) { picked = next; drawMap(); }
    if (next) nodes.get(next)?.focus({ preventScroll: true });
  }
}
canvas.addEventListener('pointerup', (e) => endDrag(e, false));
canvas.addEventListener('pointercancel', (e) => endDrag(e, true));
canvas.addEventListener('dblclick', (e) => {
  const key = e.target.closest('.node')?.dataset.key;
  const { paper, card } = key ? lookUp(key) : {};
  if (paper) openAt(paper.key, card?.m.id);
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  closeLink();
  const r = canvas.getBoundingClientRect();
  const k = clamp(view.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), 0.15, 2.5);
  const [px, py] = [e.clientX - r.left, e.clientY - r.top];
  view.x = px - ((px - view.x) / view.k) * k;
  view.y = py - ((py - view.y) / view.k) * k;
  view.k = k;
  place();
}, { passive: false });

addEventListener('keydown', (e) => {
  if (state.view !== 'map') return;
  if (e.key === 'Escape') { connecting = null; status(''); if (editing) closeLink(); else closePanel(); return; }
  if (e.target.matches('input, textarea, select')) return;
  const key = e.key.toLowerCase();
  const done = () => { e.preventDefault(); e.stopPropagation(); };
  if ((e.ctrlKey || e.metaKey) && (key === 'y' || (key === 'z' && e.shiftKey))) { done(); redo(); }
  else if ((e.ctrlKey || e.metaKey) && key === 'z') { done(); undo(); }
  else if (e.ctrlKey || e.metaKey || e.altKey) return;
  else if (key === '0') fit();
  else if (key === 'delete' || key === 'backspace') {
    if (editing) { $('linkDelete').click(); done(); } else if (picked) { removeNode(picked); done(); }
  } else if (key === 'enter' && e.target.matches('.node')) {
    done();
    const at = e.target.getBoundingClientRect();
    const next = e.target.dataset.key;
    if (connecting) connect(connecting, next, { clientX: at.left, clientY: at.bottom });
    else { picked = next; drawMap(); }
  }
});

// ───────────────────────── Map: a link ─────────────────────────

function editLink(id, at) {
  editing = id;
  picked = null;
  drawMap();
  const l = map.links.find((x) => x.id === id);
  $('linkLabels').replaceChildren(...Object.entries(RELATIONS).map(([label, color]) => {
    const b = make('button');
    const dot = make('i');
    dot.style.setProperty('--tag', color);
    b.append(dot, label);
    b.setAttribute('aria-pressed', l.label === label);
    b.addEventListener('click', () => { relabel(label); closeLink(); });
    return b;
  }));
  $('linkText').value = Object.hasOwn(RELATIONS, l.label) || l.label === 'relates to' ? '' : l.label;
  const box = $('linkEdit');
  box.hidden = false;
  box.style.left = `${clamp(at.clientX + 8, 8, Math.max(8, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${clamp(at.clientY + 8, 8, Math.max(8, innerHeight - box.offsetHeight - 8))}px`;
}

function closeLink() {
  if (!editing) return;
  const own = $('linkText').value.trim();
  const l = map.links.find((x) => x.id === editing);
  if (own && l && l.label !== own && !$('linkText').dataset.done) relabel(own);
  delete $('linkText').dataset.done;
  editing = null;
  $('linkEdit').hidden = true;
  drawLinks();
}

/** Labels are replaced, not changed in place, so that undo has both. */
function relabel(label) {
  $('linkText').dataset.done = '1';
  change(() => { map.links = map.links.map((l) => (l.id === editing ? { ...l, label } : l)); });
}
$('linkText').addEventListener('keydown', (e) => { if (e.key === 'Enter') closeLink(); });
$('linkText').addEventListener('input', () => { delete $('linkText').dataset.done; });
$('linkSwap').addEventListener('click', () => {
  change(() => { map.links = map.links.map((l) => (l.id === editing ? { ...l, from: l.to, to: l.from } : l)); });
  drawLinks();
});
$('linkDelete').addEventListener('click', () => {
  $('linkText').dataset.done = '1';
  change(() => { map.links = map.links.filter((l) => l.id !== editing); });
  closeLink();
});

// ───────────────────────── Titles and citations ─────────────────────────

const waiting = new Map(); // key -> resolve
const bytesOf = (key) => new Promise((resolve) => {
  waiting.set(key, resolve);
  vscode.postMessage({ type: 'read', key });
});

/** Read a paper's title, and its reference list if asked. Found once, then remembered by VS Code. */
let queue = Promise.resolve();
function learn(key, withRefs) {
  queue = queue.then(async () => {
    const paper = papers.get(key);
    if (!paper || (paper.title !== undefined && (!withRefs || paper.refs !== undefined))) return;
    const facts = { title: paper.title ?? '', ...(withRefs ? { refs: '' } : {}) };
    const data = await bytesOf(key);
    if (data) {
      let task;
      try {
        task = await openPdf(data);
        const pdf = await task.promise;
        facts.title ||= await paperTitle(pdf);
        if (withRefs) facts.refs = await referenceText(pdf);
      } catch (err) { console.warn(`Could not read ${key}: ${err.message}`); } // encrypted or damaged: keep the file name
      await task?.destroy();
    }
    Object.assign(papers.get(key) ?? {}, facts);
    vscode.postMessage({ type: 'facts', key, facts });
  });
  return queue;
}

/** Ask VS Code to put a card and its citation in the draft, or to copy them. */
async function cite(key, m) {
  status(`Reading ${titleOf(key)}…`, true);
  const data = await bytesOf(key);
  const name = fileName(key);
  let facts = { title: titleOf(key), authors: [], year: '', doi: '', arxiv: '', category: '', venue: null };
  let page = String(m.page + 1);
  let task;
  try {
    task = await openPdf(data);
    const pdf = await task.promise;
    facts = await citeFacts(pdf, name);
    facts.title ||= titleOf(key);
    if (m.page >= 0) page = await printedPage(pdf, m.page);
  } catch (err) { console.warn(`Could not read ${key}: ${err.message}`); } // cite it by its name then
  await task?.destroy();
  status('');
  vscode.postMessage({ type: 'cite', facts, text: m.page >= 0 ? joinAccents(quoteOf(m)) : '', page });
}

let finding = false;
const pairOf = (from, to) => `${from}\n${to}`;

/** Which papers cite which: [[from, to]]. Reads the reference lists that haven't been read yet. */
async function citedPairs() {
  const keys = [...papers.keys()];
  for (const [i, key] of keys.entries()) {
    if (papers.get(key)?.refs === undefined) status(`Reading references, ${i + 1} of ${keys.length}…`, true);
    await learn(key, true);
  }
  const list = [...papers.values()].map((p) => ({ key: p.key, title: squash(p.title || ''), refs: p.refs || '' }));
  // Very short titles could turn up inside other words.
  return list.flatMap((a) => list.filter((b) => a.key !== b.key && a.title !== b.title && b.title.length >= 12 && a.refs.includes(b.title)).map((b) => [a.key, b.key]));
}

/** With `auto`, only connect what is new, and leave the view as it is. */
async function findCitations({ auto = false } = {}) {
  if (finding) return;
  finding = true;
  if (state.view === 'map') drawMap();
  let pairs;
  try { pairs = await citedPairs(); } finally { finding = false; }
  const seen = new Set(map.seen);
  const found = pairs.filter(([from, to]) => !map.links.some((l) => l.from === from && l.to === to) && !(auto && seen.has(pairOf(from, to))));
  const all = [...new Set([...seen, ...pairs.map(([from, to]) => pairOf(from, to))])];
  const fresh = all.length !== map.seen?.length;
  map.seen = all;
  if (fresh && !found.length) saveMap();
  if (found.length) {
    const wasEmpty = !map.nodes.length;
    change(() => {
      const r = { boxes: map.nodes.map(boxOf) };
      for (const key of new Set(found.flat())) {
        if (nodeAt(key)) continue;
        const spot = freeSpot(r.boxes, 0, 0, 220, 90);
        map.nodes.push({ key, x: spot.x, y: spot.y });
        r.boxes.push(spot);
      }
      for (const [from, to] of found) link(from, to, 'cites');
      if (wasEmpty) { drawMap(); arrange(); }
    });
    if (state.view === 'map') { drawMap(); if (!auto) fit(); }
  }
  if (auto) return found.length;
  const unread = [...papers.values()].filter((p) => !p.refs).length;
  if (state.view === 'map') drawMap();
  status(`${found.length ? `Added ${found.length} citation${found.length > 1 ? 's' : ''}.` : 'No new citations between these papers.'}${unread ? ` ${unread} had no reference list I could read.` : ''}`);
}
$('findCites').addEventListener('click', () => findCitations());
$('startCites').addEventListener('click', () => findCitations());

/** Once someone has connected their papers, or looked for gaps, new PDFs are taken in without asking. */
async function keepUp() {
  if (!$('notice').hidden) return;
  const n = map.seen ? await findCitations({ auto: true }) : 0;
  if ([...papers.values()].some((p) => p.gaps)) await findGaps({ auto: true });
  if (n) status(`Connected ${n} new citation${n > 1 ? 's' : ''}. Undo takes them off the map again.`);
}

// ───────────────────────── Reading a paper ─────────────────────────

const studies = new Map(); // what was found, until the files change

/** Open a paper and run something on it. One at a time, after the titles and references. */
function study(key, name, run) {
  const id = `${key}\n${name}`;
  if (studies.has(id)) return studies.get(id);
  const result = queue.then(async () => {
    const data = papers.has(key) && await bytesOf(key);
    if (!data) return null;
    let task;
    try {
      task = await openPdf(data);
      return await run(new Reading(await task.promise));
    } catch (err) {
      console.warn(`Could not read ${key}: ${err.message}`);
      return null;
    } finally {
      await task?.destroy();
    }
  });
  queue = result.catch(() => {});
  studies.set(id, result);
  result.then((r) => { if (!r) studies.delete(id); });
  return result;
}

/** A sentence from a paper. Clicking it opens the paper there. `item` has `text`, or `parts` with the citation marked. */
function sentence(key, item, note = '') {
  const b = make('button', 'say');
  b.title = `Open ${fileName(key)} here`;
  const said = make('span', 'said');
  for (const p of item.parts ?? [{ text: item.text }]) said.append(p.cite ? make('mark', '', p.text) : p.cue ? make('em', '', p.text) : p.text);
  b.append(said, make('span', 'where', [`Page ${item.page + 1}`, item.section, note].filter(Boolean).join(' · ')));
  b.addEventListener('click', () => openAt(key, undefined, { page: item.page, quads: item.quads }));
  return b;
}

// ───────────────────────── Side panel ─────────────────────────


function closePanel() {
  if (!panel) return;
  panel = null;
  $('panel').hidden = true;
  drawLinks();
}
$('panelClose').addEventListener('click', closePanel);

async function showPanel(next) {
  closeLink();
  panel = next;
  $('panel').hidden = false;
  drawLinks();
  const body = $('panelBody');
  const waitFor = (title) => body.replaceChildren(make('h3', '', title), make('p', 'small', 'Reading…'));
  const parts = next.type === 'paper' ? await paperPanel(next.key, waitFor) : await linkPanel(map.links.find((l) => l.id === next.id), waitFor);
  if (panel !== next) return; // something else was chosen in the meantime
  body.replaceChildren(...parts);
  $('panel').scrollTop = 0;
}

async function paperPanel(key, waitFor) {
  waitFor(titleOf(key));
  const found = await study(key, 'overview', (reading) => reading.overview());
  const node = make('div');
  if (found) showOverview(node, found, { go: ({ page, quads }) => openAt(key, undefined, { page, quads }) });
  else node.append(make('p', 'small', 'This PDF could not be read.'));
  const links = map.links.filter((l) => (l.from === key || l.to === key) && papers.has(l.from) && papers.has(l.to));
  const list = links.map((l) => {
    const b = make('button', 'say');
    b.append(make('span', 'said', titleOf(l.from === key ? l.to : l.from)), make('span', 'where', l.from === key ? `This paper ${l.label} it` : `It ${l.label} this paper`));
    b.title = 'Show where and how they connect';
    b.addEventListener('click', () => showPanel({ type: 'link', id: l.id }));
    return b;
  });
  return [make('h3', '', titleOf(key)), node, ...(list.length ? [make('h4', '', 'Connections'), ...list] : [])];
}

/** Where one paper cites the other, how, and which gap it answers. */
async function linkPanel(link, waitFor) {
  const [from, to] = [link.from, link.to].map((k) => paperKey(k) || k);
  const head = make('h3', '', titleOf(from));
  head.append(make('span', 'rel', ` ${link.label} `), titleOf(to));
  waitFor(head.textContent);
  if (from === to) return [head, make('p', 'small', 'Both ends belong to the same paper.')];

  const look = async (a, b) => {
    await learn(b, false);
    const title = papers.get(b)?.title;
    return title && papers.has(a) ? study(a, pairOf('link', b), async (reading) => ({ ...await reading.mentions(title), gap: await reading.gaps(title) })) : null;
  };
  const out = [head];
  let any = false;
  for (const [a, b] of [[from, to], [to, from]]) {
    const found = await look(a, b);
    if (!found?.entry) continue;
    any = true;
    const { passages, gap, entry } = found;
    const clear = passages.filter((p) => p.how !== 'in a table or list');
    const tables = passages.filter((p) => p.how === 'in a table or list');
    if (gap.gaps.length && !map.notGaps?.includes(pairOf(a, b))) {
      out.push(make('h4', '', 'The gap it answers'), ...gap.gaps.map((g) => sentence(a, g, g.group && 'said of several papers')),
        make('h4', '', gap.near ? 'What it does about it' : 'Its own approach'), ...gap.answers.map((g) => sentence(a, g)));
    }
    out.push(make('h4', '', passages.length
      ? `${a === from ? 'Cited' : `${titleOf(a)} also cites the first one`} in ${passages.length} place${passages.length > 1 ? 's' : ''}`
      : `${titleOf(a)} has it in its reference list, but I could not find where it is mentioned`));
    const counts = {};
    for (const p of clear) counts[p.how] = (counts[p.how] || 0) + 1;
    const ways = Object.entries(counts).sort((x, y) => y[1] - x[1]);
    if (ways.length) {
      const row = make('div', 'ways');
      row.append(...ways.map(([how, n]) => make('span', '', `${how} ×${n}`)));
      out.push(row);
    }
    const best = ['extends', 'uses', 'compares with'].map((label) => [label, clear.filter((p) => p.label === label).length]).sort((x, y) => y[1] - x[1])[0];
    if (a === link.from && b === link.to && link.label === 'cites' && best[1]) {
      const b2 = make('button', 'suggest', `Label the arrow “${best[0]}”`);
      b2.title = 'A suggestion from the wording below. You can change it by clicking the arrow.';
      b2.addEventListener('click', () => {
        change(() => { map.links = map.links.map((l) => (l.id === link.id ? { ...l, label: best[0] } : l)); });
        showPanel({ type: 'link', id: link.id });
      });
      out.push(b2);
    }
    const nodesOf = (list) => list.map((p) => sentence(a, p, p.how));
    const FIRST = 6;
    out.push(...nodesOf(clear.slice(0, FIRST)));
    const rest = [...clear.slice(FIRST), ...tables];
    if (rest.length) {
      const more = make('button', 'more', `Show ${rest.length} more${tables.length ? ', including tables and lists' : ''}`);
      more.addEventListener('click', () => more.replaceWith(...nodesOf(rest)));
      out.push(more);
    }
    const source = sentence(a, { text: entry.text, page: entry.page, section: 'reference list', quads: [[[40, entry.y + 2], [560, entry.y + 2], [560, entry.y - 12], [40, entry.y - 12]]] });
    source.classList.add('entry');
    out.push(source);
  }
  if (!any) out.push(make('p', 'small', 'Neither paper cites the other, as far as I can tell, so there is no passage to show. The connection is one you made yourself.'));
  else out.push(make('p', 'small', 'The sentences are from the papers. “Builds on it”, “uses it” and the gap are read from the wording on your computer, so check them before you rely on them.'));
  return out;
}
$('linkWhere').addEventListener('click', () => showPanel({ type: 'link', id: editing }));

// ───────────────────────── Gaps ─────────────────────────

const GAP_RULES = 1; // raise this when the rules change, so that papers are read again
let lookingForGaps = false;
let looked = false;
const gapsOf = (key) => (papers.get(key)?.gaps?.rules === GAP_RULES ? papers.get(key).gaps.found : null);

async function findGaps({ auto = false } = {}) {
  if (lookingForGaps || papers.size < 2) return;
  lookingForGaps = true;
  if (state.view === 'gaps') drawGaps();
  try {
    const wanted = new Map(); // paper -> the papers it cites that weren't looked at yet
    for (const [from, to] of await citedPairs()) if (!gapsOf(from)?.[to]) wanted.set(from, [...(wanted.get(from) ?? []), to]);
    let n = 0;
    for (const [from, cited] of wanted) {
      status(`Looking for gaps, paper ${++n} of ${wanted.size}…`, true);
      const found = await study(from, pairOf('gaps', cited.join('\n')), async (reading) => {
        const all = {};
        for (const to of cited) all[to] = await reading.gaps(papers.get(to)?.title || '');
        return all;
      });
      if (!found || !papers.has(from)) continue;
      const gaps = { rules: GAP_RULES, found: { ...gapsOf(from), ...found } };
      papers.get(from).gaps = gaps;
      vscode.postMessage({ type: 'facts', key: from, facts: { gaps } });
      if (state.view === 'gaps') drawGaps();
    }
    status('');
    looked = true;
  } finally {
    lookingForGaps = false;
  }
  if (state.view === 'gaps') drawGaps();
  else if (!auto) status('Done. See the Gaps tab.');
}
$('findGaps').addEventListener('click', () => findGaps());

/** One entry per paper that answers gaps: { key, answers, gaps: [{ to, items }] }. */
function shownGaps() {
  const only = $('gapPaper').value;
  const list = [];
  for (const { key } of papers.values()) {
    const gaps = Object.entries(gapsOf(key) ?? {})
      .filter(([to, g]) => g.gaps.length && papers.has(to) && !map.notGaps?.includes(pairOf(key, to)) && (!only || only === key || only === to));
    if (!gaps.length) continue;
    const answers = new Map(); // the same sentence often answers several gaps
    for (const near of [true, false]) {
      for (const [, g] of gaps) if (g.near === near && (near || !answers.size)) for (const a of g.answers) answers.set(a.text, a);
    }
    list.push({ key, answers: [...answers.values()].slice(0, 4), gaps: gaps.map(([to, g]) => ({ to, items: g.gaps })) });
  }
  return list.sort((a, b) => b.gaps.length - a.gaps.length);
}

function drawGaps() {
  fillPapers($('gapPaper'), 'All papers');
  const done = looked || [...papers.keys()].some(gapsOf);
  const list = shownGaps();
  $('findGaps').disabled = lookingForGaps || papers.size < 2;
  $('findGaps').textContent = lookingForGaps ? 'Looking…' : 'Look for gaps';
  $('findGaps').hidden = done && !lookingForGaps;
  $('exportGaps').disabled = !list.length;
  $('gapList').dataset.empty = !loaded ? 'Reading your papers…'
    : lookingForGaps ? 'Reading your papers. Results show up here as they are found.'
      : done ? 'No gaps found here. Papers don\'t always say outright what was missing in earlier work.'
        : 'Which paper solves what another one left open, and how? “Look for gaps” reads your papers for places where one says what another can\'t do, and what it does about it.';
  $('gapList').replaceChildren(...list.map(({ key, answers, gaps }) => {
    const node = make('article', 'solver');
    node.append(make('h3', '', titleOf(key)));
    const left = make('div');
    left.append(make('h4', '', 'Gaps it answers'));
    for (const { to, items } of gaps) {
      const block = make('div', 'gap');
      const top = make('header');
      const not = make('button', '', 'Not a gap');
      not.title = 'Take this one off the list';
      not.addEventListener('click', () => { map.notGaps = [...(map.notGaps ?? []), pairOf(key, to)]; saveMap(); drawGaps(); });
      top.append(make('strong', '', `In ${titleOf(to)}`), not);
      block.append(top, ...items.map((g) => sentence(key, g, g.group && 'said of several papers')));
      left.append(block);
    }
    const right = make('div');
    right.append(make('h4', '', 'How it solves them'), ...answers.map((a) => sentence(key, a)));
    node.append(left, right);
    return node;
  }), ...(list.length ? [make('p', 'small', 'These are the papers\' own sentences, found by their wording on your computer. They are what the newer paper says about the older one, so treat them as leads and check them.')] : []));
}
$('gapPaper').addEventListener('change', drawGaps);

$('exportGaps').addEventListener('click', () => {
  const line = (x) => `- ${x.text} (page ${x.page + 1})`;
  const body = shownGaps().map(({ key, answers, gaps }) => [`## ${titleOf(key)}`, '### Gaps it answers',
    ...gaps.map(({ to, items }) => `**In ${titleOf(to)}**\n\n${items.map(line).join('\n')}`), '### How it solves them', answers.map(line).join('\n')].join('\n\n')).join('\n\n');
  vscode.postMessage({ type: 'export', title: 'Research gaps', markdown: `# Which paper answers which gap\n\nSentences found by their wording. Check them before you rely on them.\n\n${body}\n`, files: [] });
});

// ───────────────────────── Messages ─────────────────────────

let fitted = false;
addEventListener('message', ({ data: msg }) => {
  if (msg.type === 'look') {
    if (msg.ui === 'auto') delete document.documentElement.dataset.ui; else document.documentElement.dataset.ui = msg.ui;
  } else if (msg.type === 'map') {
    map = msg.map;
    mapLoads = msg.loads;
    past.length = future.length = 0;
    $('notice').textContent = msg.problem;
    $('notice').hidden = !msg.problem;
    refresh();
  } else if (msg.type === 'progress') {
    status(`${msg.text}…`, true);
  } else if (msg.type === 'papers') {
    papers = new Map(msg.papers.map((p) => [p.key, p]));
    loaded = true;
    status(msg.noFolder ? 'Open a folder with PDFs to use the Library.' : '', msg.noFolder);
    draw();
    if (!fitted && state.view === 'map') { fitted = true; fit(); }
    studies.clear();
    for (const key of papers.keys()) if (papers.get(key).title === undefined) learn(key, false).then(refresh);
    keepUp();
  } else if (msg.type === 'paper') {
    papers.set(msg.paper.key, { ...papers.get(msg.paper.key), ...msg.paper });
    refresh();
  } else if (msg.type === 'say') {
    status(msg.text);
  } else if (msg.type === 'bytes') {
    waiting.get(msg.key)?.(msg.data);
    waiting.delete(msg.key);
  }
});
addEventListener('unhandledrejection', (e) => vscode.postMessage({ type: 'error', message: String(e.reason?.message || e.reason) }));

draw();
vscode.postMessage({ type: 'ready' });
