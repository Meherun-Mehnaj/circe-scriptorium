// Reads a paper's sentences: where it cites another paper, and what it says about itself.
// Everything here is done by rules on this computer. Nothing is sent anywhere, and nothing is
// made up: every result is a sentence from the paper with its place on the page.

import { Citations, squash } from './research.js';

const FIT = (a, b) => a > b * 0.88 && a < b * 1.12;
const KNOWN = /^(abstract|introduction|related works?|background|preliminaries|motivation|methods?|methodology|approach|experiments?|experimental (setup|results)|evaluation|results|discussion|limitations|future work|conclusions?|conclusions? and .{4,40}|discussion and .{4,40}|summary.{0,30}|acknowledge?ments?|references|bibliography|appendix|supplementary materials?)[.:]?$/i;
// These are headings even when they are no larger than the text. "Method" could be the top of a table.
const PLAIN_HEADING = /^(abstract|references|bibliography|acknowledge?ments?)[.:]?$/i;
const CAPTION = /^(?:figure|fig\.|table|algorithm|listing)\s*[A-Z]?\.?\d+\s*[.:|]/i;
const NUMBERED = /^(?:\d{1,2}(?:\.\d{1,2}){0,3}|[A-Z](?:\.\d{1,2}){0,3})\.?\s+(?=\p{Lu})/u;
// What can stand before a full stop that doesn't end a sentence.
const SHORT = /(?:^|[\s([])(?:et al|e\.g|i\.e|etc|cf|vs|resp|figs?|eqs?|eqns?|secs?|sect|tab|refs?|alg|thm|app|approx|no|w\.r\.t|a\.k\.a|st|dr|prof|\p{Lu}|\p{Lu}\.\p{Lu})\.$/iu;

const tidy = (s) => s.replace(/[ﬀ-ﬆ]/g, (c) => c.normalize('NFKC')).replace(/(\p{Ll})-\n(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ');

/** How a sentence talks about the work it cites, judged by its wording. `label` is the matching relation on the map. */
const CUES = [
  { name: 'builds on it', label: 'extends', test: /\b(?:build(?:s|ing)? (?:up)?on|extend(?:s|ed|ing)?|extensions? of|based on|inspired by|motivated by|generali[sz](?:es|ed|ing) (?:the|of)|adapt(?:s|ed) from|improv(?:e|es|ed|ing) (?:up)?on|(?<!\bthe )follow(?:s|ing)?(?! (?:\w+ )?(?:works?|sections?|tables?|equations?|examples?)\b))\b/i },
  { name: 'sets itself apart', label: '', test: /\b(?:unlike|in contrast (?:to|with)|contrary to|differs? from|as opposed to|contradicts?|rather than)\b/i },
  { name: 'compares with it', label: 'compares with', test: /\b(?:compar(?:e|es|ed|ing|ison|isons|able)|outperform(?:s|ed|ing)?|baselines?|better than|worse than|state[- ]of[- ]the[- ]art)\b/i },
  { name: 'uses it', label: 'uses', test: /\b(?:we|is|are|was|were|by|when) (?:also |then |first )?(?:us(?:e|ed|ing)|adopt(?:ed|ing)?|employ(?:ed|ing)?|appl(?:y|ied|ying)|train(?:ed)? (?:with|on|using)|evaluat(?:e|ed) (?:on|with|using))\b|\busing (?:the )?/i },
  { name: 'credits it with a finding', label: '', test: /(?<!\bwe (?:\w+ )?)\b(?:show(?:s|ed|n)?|demonstrat(?:e|es|ed)|f(?:i|ou)nds?|observ(?:e|es|ed)|introduc(?:e|es|ed)|propos(?:e|es|ed)|discover(?:s|ed)?|argu(?:e|es|ed)|report(?:s|ed)?|suggest(?:s|ed)?)\b/i },
];

// A shortcoming of earlier work, and an answer to it.
const TURN = /^(?:however|but|yet|unfortunately|nevertheless|nonetheless|still|these|this|they|such|it|while|although|though|despite|in practice)\b/i;
const CONTRAST = /\b(?:however|but|yet|unfortunately|nevertheless|nonetheless|although|though|despite|while|whereas)\b/i;
const LACK = /\b(?:fail(?:s|ed|ing|ure)?|cannot|can not|unable|suffer(?:s|ed|ing)?|limitations?|limited|limit(?:s|ing)|lacks?|lacking|drawbacks?|shortcomings?|insufficient|inadequate|ineffective|inefficient|neglect(?:s|ed|ing)?|overlook(?:s|ed|ing)?|vulnerable|broken|circumvented|expensive|costly|time-consuming|impractical|degrad(?:e|es|ed|ing)|sacrific(?:e|es|ed|ing)|unclear|false sense)\b/i;
const WEAK = /\b(?:do(?:es)? not|did not|(?:is|are|was|were) not|requires?|rel(?:y|ies) on|assum(?:e|es|ing)|difficult|problematic|poor(?:ly)?|slow)\b/i;
const ANSWER = /\b(?:we (?:\w+ ){0,2}?(?:address|overcome|tackle|mitigate|solve|alleviate|resolve|avoid|propose|introduce|present|develop|design|replace|remedy)|our (?:\w+ ){0,3}?(?:address|overcome|tackle|mitigate|solve|alleviate|resolve|avoid|introduce)\w*|(?:our|the proposed) (?:method|approach|framework|model|algorithm)\b|(?:this|our) (?:paper|work) (?:address|overcome|tackle|propose|introduce|present|solve)\w*)/i;
const OURS = /\b(?:our (?:method|approach|model|framework|work|proposed)|we propose|we introduce|in this (?:paper|work))\b/i;
const EARLIER = /\b(?:these|this|those|they|them|their|its?|such|existing|prior|previous|current|earlier|most|recent)\b/i;
const FINDING = /\b(?:show(?:s|ed|n)?|f(?:i|ou)nds?|discover\w*|demonstrat\w*|observ\w*|report\w*|reveal\w*|identif\w*|that)\b|:/i;

const DATA = /\b(?:(?:Fashion-?|K|E|Not)?MNIST|CIFAR-?\s?100?(?:-C)?|(?:Tiny-?\s?)?ImageNet(?:-(?:A|R|C|V2|S|O|Sketch|1k|21k|100))?|SVHN|STL-?10|(?:MS[- ]?)?COCO|LAION(?:-\w+)?|CelebA(?:-HQ)?|FFHQ|LSUN|Caltech-?\s?(?:101|256)|Food-?101|Flowers-?102|Oxford ?Pets|OxfordPets|Stanford ?Cars|FGVC-?Aircraft|UCF-?101|SUN-?397|DTD|EuroSAT|PASCAL VOC|VOC ?20\d\d|Cityscapes|GTSRB|LFW|WebText|Common ?Crawl|GLUE|SuperGLUE|SQuAD|MMLU|WikiText(?:-\w+)?|Penn Treebank|IMDB|KITTI|Kinetics(?:-\d+)?|AdvBench|HarmBench|RobustBench)\b/g;
const DATA_NAMED = /\b(\p{Lu}[\p{L}\d]*[\p{Lu}\d-][\p{L}\d-]*)\s+(?:data\s?sets?|benchmark|corpus)\b/gu;

const GROUPS = [
  { id: 'idea', name: 'Main idea', cues: [
    [4, /\b(?:in this (?:paper|work|study|article),? (?:we|our) (?:\w+ ){0,2}?(?:propose|introduce|present|develop|show|study|investigate|argue|explore|identify|focus|demonstrate|explain)|this (?:paper|work) (?:\w+ )?(?:propose|introduce|present|develop|show|stud|investigate|argue|explore|identif|demonstrate)\w*)/i],
    [3, /\bwe (?:also |therefore |first |then |further )?(?:propose|introduce|present|develop|argue|hypothesi[sz]e)\b/i],
    [2.5, /\b(?:our (?:main |key |primary )?contributions?|our (?:key|main|central) (?:idea|insight|observation))\b/i],
    [2, /\bwe (?:also |therefore |further )?(?:show|demonstrate|study|investigate|explain|find|identify|address)\b/i],
  ], at: [[/abstract/i, 3], [/introduction/i, 1.5], [/conclusion/i, 1]], least: 4 },
  { id: 'results', name: 'Results', cues: [
    [2.5, /\b(?:outperform(?:s|ed|ing)?|state[- ]of[- ]the[- ]art|improv(?:e|es|ed|ement)s?|achiev(?:e|es|ed|ing)|reduc(?:e|es|ed|ing)|obtain(?:s|ed)?)\b/i],
    [2, /\d(?:\.\d+)?\s?%/],
    [1.5, /\b(?:accuracy|error rate|robustness|success rate|F1|FID|AUROC|precision|recall)\b/i],
    [2, /\b(?:our results|the results|results (?:show|suggest|indicate)|we (?:find|found|observe|observed) that)\b/i],
  ], at: [[/result|experiment|evaluation/i, 1.5], [/abstract|conclusion/i, 1.5]], least: 4.5 },
  { id: 'limits', name: 'Limits and open questions', tag: 'question', cues: [
    [2, /\blimitations?\b/i],
    [4, /\b(?:limitations? of (?:our|this) |our limitations?|future (?:work|research|directions?)|we leave|left (?:for|to) future|open (?:question|problem)s?|remains? (?:an? )?(?:open|unclear|unknown|challenging)|not yet (?:clear|understood))\b/i],
    [2, /\b(?:our (?:method|approach|work|model|analysis|study|results?)\b.{0,60}\b(?:does not|do not|cannot|only|limited|fails?)|a (?:drawback|weakness|downside) of our)\b/i],
    [1.5, /\b(?:further (?:work|research|study|investigation)|would be interesting|hope that)\b/i],
  ], at: [[/limitation|future/i, 4], [/discussion|conclusion/i, 1.5]], least: 4 },
  { id: 'method', name: 'Method', tag: 'method', cues: [
    [3, /\bour (?:method|approach|framework|algorithm|model|procedure|technique)\b/i],
    [2.5, /\bwe (?:then |first |also |instead )?(?:formulate|define|compute|optimi[sz]e|minimi[sz]e|maximi[sz]e|train|fine-?tune|parameteri[sz]e|generate|construct|design|apply|combine)\b/i],
    [1.5, /\b(?:objective|loss function|algorithm|gradient|architecture|regulari[sz]|perturbation|prompt)\w*\b/i],
    [1, /\b(?:consists? of|is (?:defined|given|computed|obtained) (?:as|by))\b/i],
  ], at: [[/method|approach|algorithm|framework|model|training|proposed|objective/i, 2]], least: 4.5 },
];

export class Reading {
  constructor(pdf, citations = new Citations(pdf)) {
    this.pdf = pdf;
    this.citations = citations;
    this.hyphened = new Set(); // words the paper writes with a hyphen, such as "test-time"
  }

  /** Text as it reads: lines joined, and words put back together that were split at the end of a line. */
  tidy(s) {
    return tidy(s.replace(/([\p{L}\d]+)-\n(\p{L}+)/gu, (all, a, b) => (this.hyphened.has(`${a}-${b}`.toLowerCase()) ? `${a}-${b}` : all)));
  }

  text() { return this.flows ??= this.build(); }

  /**
   * Join the lines of the paper into running text. The main text is one flow that continues over
   * columns and pages; captions, footnotes and the like are flows of their own.
   * A flow is { text, lines: [{ line, page, at, section }] }, with `at` the offset in `text`.
   */
  async build() {
    const pages = [];
    for (let p = 0; p < this.pdf.numPages; p++) pages.push(await this.citations.linesOf(p));
    const sizes = new Map();
    const repeats = new Map();
    const place = (l) => `${Math.round(l.y / 4)}|${squash(l.text).replace(/\d/g, '')}`;
    for (const lines of pages) {
      for (const l of lines) {
        const h = Math.round(l.h * 2) / 2;
        sizes.set(h, (sizes.get(h) || 0) + l.text.length);
        repeats.set(place(l), (repeats.get(place(l)) || 0) + 1);
      }
    }
    for (const l of pages.flat()) for (const [w] of l.text.matchAll(/[\p{L}\d]+-\p{L}+/gu)) this.hyphened.add(w.toLowerCase());
    const size = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 10;

    const main = { text: '', lines: [] };
    const flows = [main];
    this.where = new Map(); // line -> { flow, at, section }
    const add = (flow, glue, line, page, section) => {
      if (flow.text) flow.text += glue;
      const entry = { flow, line, page, at: flow.text.length, section };
      flow.text += line.text;
      flow.lines.push(entry);
      this.where.set(line, entry);
    };
    let section = '';
    let last = null; // the last line of the main text
    pages.forEach((lines, page) => {
      let side = null; // the last line of a caption or footnote
      let caption = false; // captions can be as large as the main text
      for (const l of lines) {
        const text = l.text.trim();
        if (/^\d{1,4}$/.test(text) || repeats.get(place(l)) > 2) { flows.push({ text: '', lines: [] }); add(flows.at(-1), '', l, page, section); continue; }
        const bare = text.replace(NUMBERED, '');
        if (text.length < 90 && (PLAIN_HEADING.test(bare) || (KNOWN.test(bare) && (bare !== text || l.h > size * 1.04)) || (bare !== text && l.h > size * 1.04 && !/[.,;]$/.test(text)))) {
          section = bare === bare.toUpperCase() ? bare[0] + bare.slice(1).toLowerCase() : bare;
          flows.push({ text: '', lines: [] });
          add(flows.at(-1), '', l, page, section);
          last = side = null;
          caption = false;
          continue;
        }
        if (caption) {
          const step = side.y - l.y;
          caption = FIT(l.h, side.h) && step > l.h * 0.5 && step < l.h * 1.6;
        }
        if (CAPTION.test(text)) { caption = true; side = null; }
        if (FIT(l.h, size) && !caption) {
          const step = last && last.page === page ? last.line.y - l.y : -Infinity;
          // Down by about a line, or up to the next column or page: the text goes on.
          const on = last && (step < -2 || (step > l.h * 0.5 && step < l.h * 2));
          add(main, on ? '\n' : '\n\n', l, page, section);
          last = { line: l, page };
          side = null;
        } else {
          const step = side ? side.y - l.y : 0;
          if (!side || !FIT(l.h, side.h) || step < l.h * 0.5 || step > l.h * 2) flows.push({ text: '', lines: [] });
          add(flows.at(-1), '\n', l, page, section);
          side = l;
        }
      }
    });
    return flows;
  }

  /** The sentences of a flow as [from, to]. */
  sentences(flow) {
    if (flow.sentences) return flow.sentences;
    const out = [];
    let start = 0;
    for (const block of flow.text.split('\n\n')) {
      let from = 0;
      for (const m of block.matchAll(/[.!?][)"'”’\]]*(?=\s+[\p{Lu}\d"“‘([])/gu)) {
        if (SHORT.test(block.slice(Math.max(0, m.index - 12), m.index + 1))) continue;
        const to = m.index + m[0].length;
        out.push([start + from, start + to]);
        from = to + block.slice(to).match(/^\s*/)[0].length;
      }
      if (block.slice(from).trim()) out.push([start + from, start + block.length]);
      start += block.length + 2;
    }
    return (flow.sentences = out);
  }

  entryAt(flow, offset) { return flow.lines.findLast((e) => e.at <= offset) ?? flow.lines[0]; }

  /** Where a stretch of text is on a page, one box per line. */
  quads(flow, from, to, page) {
    const xAt = (line, c) => {
      const it = line.items.findLast((i) => i.at <= c) ?? line.items[0];
      return it.x + (Math.min(Math.max(0, c - it.at), it.str.length) / it.str.length) * it.w;
    };
    return flow.lines.filter((e) => e.page === page && e.at < to && e.at + e.line.text.length > from).map(({ line, at }) => {
      const x0 = xAt(line, Math.max(0, from - at));
      const x1 = xAt(line, Math.min(line.text.length, to - at));
      const [y0, y1] = [line.y - line.h * 0.25, line.y + line.h * 0.85];
      return [[x0, y1], [x1, y1], [x1, y0], [x0, y0]].map((p) => p.map((n) => Math.round(n * 100) / 100));
    }).filter(([a, b]) => b[0] - a[0] > 1);
  }

  // ───── Where it cites another paper ─────

  /** Every entry of the reference list that the PDF links to, or that is numbered. */
  async references() {
    return this.refs ??= (async () => {
      const names = Object.keys(await this.pdf.getDestinations().catch(() => ({}))).filter((k) => /cite|bib/i.test(k));
      const list = [];
      for (const dest of names) {
        const entry = await this.citations.entryAt(dest).catch(() => null);
        if (entry) list.push({ dest, entry });
      }
      this.citations.list ??= this.citations.readList();
      for (const [number, entry] of await this.citations.list) list.push({ number, entry });
      return list;
    })();
  }

  /** The entry for a title in a list without links or numbers, as in "Szegedy, C. … 2014". */
  entryByTitle(flows, want) {
    const lines = flows.flatMap((f) => f.lines).filter((e) => /^(references|bibliography)/i.test(e.section)).sort((a, b) => a.page - b.page);
    let all = '';
    const at = lines.map((e) => { const here = all.length; all += squash(e.line.text); return here; });
    const found = all.indexOf(want);
    if (found < 0) return null;
    let first = at.findLastIndex((a) => a <= found);
    const last = at.findLastIndex((a) => a < found + want.length);
    for (let i = first; i > Math.max(-1, first - 6); i--) { // entries hang: only their first line starts at the margin
      const { line, page } = lines[i];
      const column = lines.filter((e) => e.page === page && Math.abs(e.line.x0 - line.x0) < 40).map((e) => e.line.x0);
      if (line.x0 < Math.min(...column) + 2 && /^\p{Lu}/u.test(line.text.trim())) { first = i; break; }
    }
    const { line, page } = lines[first];
    return { text: this.tidy(lines.slice(first, last + 3).map((e) => e.line.text).join('\n')).slice(0, 600), page, y: Math.round(line.y + line.h) };
  }

  /**
   * The sentences that cite the paper with this title:
   * { entry, passages: [{ page, section, parts: [{ text, cite, cue }], how, label, quads }] }.
   */
  async mentions(title) {
    const want = squash(title);
    const flows = await this.text();
    const mine = (await this.references()).filter((r) => squash(r.entry.text).includes(want));
    const entry = mine[0]?.entry ?? this.entryByTitle(flows, want);
    if (!entry) return { entry: null, passages: [], spots: [] };

    let hits = []; // { flow, from, to }
    const dests = new Set(mine.map((r) => r.dest).filter(Boolean));
    if (dests.size) {
      for (let page = 0; page < this.pdf.numPages; page++) {
        const links = (await (await this.pdf.getPage(page + 1)).getAnnotations()).filter((a) => a.subtype === 'Link' && dests.has(a.dest));
        for (const { rect } of links) if (rect[3] - rect[1] < 40) hits.push(...await this.under(page, rect)); // taller ones run over two columns
      }
    }
    const search = (pattern, fits = () => true) => {
      for (const flow of flows) {
        for (const m of flow.text.matchAll(pattern)) {
          if (fits(m) && !/^(references|bibliography)/i.test(this.entryAt(flow, m.index).section)) hits.push({ flow, from: m.index, to: m.index + m[0].length });
        }
      }
    };
    const numbers = mine.map((r) => r.number).filter(Boolean);
    if (!hits.length && numbers.length) {
      search(/\[\s*\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*\s*\]/g, (m) => m[0].slice(1, -1).split(/[,;]/).some((part) => {
        const [a, b = a] = part.split(/[–-]/).map(Number);
        return numbers.some((n) => n >= a && n <= b);
      }));
    }
    if (!hits.length) {
      const [person] = entry.text.split(/[,;]| and | & /);
      const name = person.trim().split(/\s+/).filter((w) => w.length > 2 && !/\.$/.test(w)).at(-1);
      const years = [...entry.text.matchAll(/\b(?:19|20)\d\d\b/g)].map((m) => m[0]);
      if (name && years.length) search(new RegExp(`\\b${name.replace(/[.*+?^$\x7b}()|[\]\\]/g, '\\$&')}\\b[^;]{0,50}?\\b(?:${[...new Set(years)].join('|')})[a-z]?`, 'g'));
    }

    const passages = new Map();
    for (const hit of hits) {
      const [from, to] = this.sentences(hit.flow).find(([a, b]) => hit.from >= a && hit.from < b) ?? [hit.from, hit.to];
      const key = `${flows.indexOf(hit.flow)}:${from}`;
      if (!passages.has(key)) passages.set(key, { flow: hit.flow, from, to, marks: [] });
      passages.get(key).marks.push([hit.from, Math.min(hit.to, to)]);
    }
    const order = (p) => { const e = this.entryAt(p.flow, p.marks[0][0]); return e.page * 1e6 + flows.indexOf(p.flow); };
    const spots = [...passages.values()].sort((a, b) => order(a) - order(b) || a.from - b.from);
    return { entry, spots, passages: spots.map((p) => this.passage(p)) };
  }

  /**
   * Shortcomings this paper sees in the paper with this title, and what it does about them:
   * { gaps: [{ text, page, section, quads }], answers: [the same], near } with `near` true when an
   * answer follows right after a gap, rather than being the paper's main idea in general.
   */
  async gaps(title) {
    const [main] = await this.text();
    const { spots } = await this.mentions(title);
    const all = this.sentences(main);
    const item = ([from, to]) => {
      const { page, section } = this.entryAt(main, from);
      return { text: this.tidy(main.text.slice(from, to)).trim(), page, section, quads: this.quads(main, from, to, page) };
    };
    const said = (i) => this.tidy(main.text.slice(...all[i])).trim();
    const whole = (t) => t.length > 40 && t.length < 520 && /[.!?]["”)]?$/.test(t) && /^["“(]?\p{Lu}/u.test(t);
    const names = (t) => new Set((t.match(/\b(?:\p{Lu}[\p{L}\d]*\p{Lu}[\p{L}\d]*)(?:-[\p{L}\d]+)*/gu) || []).map((w) => w.toLowerCase()));
    const gaps = new Map(); // sentence -> said of several papers at once?
    const answers = new Set();
    for (const { flow, from, marks } of spots) {
      if (flow !== main) continue;
      const i = all.findIndex(([a]) => a === from);
      if (i < 0) continue;
      const group = this.crowd(main, marks[0]) > 2;
      for (const j of [i, i + 1, i + 2]) {
        if (!all[j]) break;
        const text = said(j);
        if (j > i && !TURN.test(text)) break; // it has moved on to something else
        if (!whole(text) || OURS.test(text) || ANSWER.test(text) || /\bnot only\b/i.test(text)) continue;
        if (j === i) {
          // "X [3] fails to …" is about X. "Networks are vulnerable [3]" and "X [3] shows that … fail" are what X found.
          const raw = main.text.slice(...all[i]);
          const cite = marks[0][1] - from;
          const after = raw.slice(cite);
          const lack = after.match(LACK) ?? (CONTRAST.test(raw) ? after.match(WEAK) : null);
          if (!lack || FINDING.test(after.slice(0, lack.index)) || /\b(?:we|our)\b/i.test(raw)) continue;
        } else {
          if (!LACK.test(text) && !(CONTRAST.test(text) && WEAK.test(text) && !/\bwe\b/i.test(text))) continue;
          const before = names(said(i));
          if (!EARLIER.test(text.replace(/^(?:this|it) (?:is|was|has|raises|suggests|shows|means|implies)\b/i, '').replace(/\bit is\b/gi, '')) && ![...names(text)].some((n) => before.has(n))) continue;
        }
        gaps.set(j, group || gaps.get(j) || false);
        for (let k = j + 1; k <= j + 6 && all[k]; k++) {
          if (whole(said(k)) && ANSWER.test(said(k)) && !gaps.has(k)) { answers.add(k); break; }
        }
        break;
      }
    }
    if (!gaps.size) return { gaps: [], answers: [], near: false };
    const near = answers.size > 0;
    const ideas = near ? [] : (await this.overview()).groups.find((g) => g.id === 'idea')?.items.slice(0, 2) ?? [];
    // What is said about this paper alone comes first.
    const found = [...gaps].sort((a, b) => a[1] - b[1]).slice(0, 3);
    return { gaps: found.map(([i, group]) => ({ ...item(all[i]), group })), answers: near ? [...answers].slice(0, 3).map((i) => item(all[i])) : ideas, near };
  }

  /** The text under a link. */
  async under(page, [x0, y0, x1, y1]) {
    const flows = await this.text();
    const hits = [];
    for (const line of await this.citations.linesOf(page)) {
      if (line.y < y0 - 2 || line.y > y1 || line.x1 < x0 || line.x0 > x1) continue;
      let from = Infinity;
      let to = -1;
      for (const it of line.items) {
        const per = it.w / it.str.length;
        for (const m of it.str.matchAll(/\S/g)) {
          const mid = it.x + (m.index + 0.5) * per;
          if (mid > x0 - 0.5 && mid < x1 + 0.5) { from = Math.min(from, it.at + m.index); to = Math.max(to, it.at + m.index + 1); }
        }
      }
      const place = this.where.get(line);
      if (to > 0 && flows.includes(place.flow)) hits.push({ flow: place.flow, from: place.at + from, to: place.at + to });
    }
    return hits;
  }

  passage({ flow, from, to, marks: raw }) {
    const { text } = flow;
    // Links are measured on the page, so move their ends to whole words, then join what belongs together.
    const marks = [];
    for (let [a, b] of raw.sort((x, y) => x[0] - y[0])) {
      const word = /[\p{L}\p{N}]/u;
      while (a < b && !word.test(text[a]) && text[a] !== '[') a++;
      while (a > from && word.test(text[a]) && word.test(text[a - 1])) a--;
      while (b > a && !word.test(text[b - 1]) && !/[.\])]/.test(text[b - 1])) b--;
      while (b < to && word.test(text[b - 1]) && word.test(text[b])) b++;
      const inside = text.slice(a, b);
      if (inside[0] === '[' && !inside.includes(']')) a++;
      if ((inside.endsWith(')') && !inside.includes('(')) || (inside.endsWith(']') && !inside.includes('['))) b--;
      const last = marks.at(-1);
      if (last && (a <= last[1] || /^[\s.,()-]{0,5}$/.test(text.slice(last[1], a)))) last[1] = Math.max(last[1], b);
      else if (b > a) marks.push([a, b]);
    }
    if (!marks.length) marks.push([from, from]);
    const near = [Math.max(from, marks[0][0] - 420), Math.min(to, marks.at(-1)[1] + 320)];
    const { page, section } = this.entryAt(flow, marks[0][0]);
    const whole = text.slice(from, to);
    const table = (whole.match(/\d/g) || []).length > whole.length * 0.14 || (whole.length < 60 && !/[.!?]\s*$/.test(whole));
    const group = this.crowd(flow, marks[0]) > 3;

    // The wording counts only close to the citation, and not when it is one of many.
    let cue = null;
    let spot = null;
    if (!table && !group) {
      let least = 100;
      for (const c of CUES) {
        for (const m of text.slice(...near).matchAll(new RegExp(c.test.source, `${c.test.flags}g`))) {
          const [a, b] = [near[0] + m.index, near[0] + m.index + m[0].length];
          const away = Math.min(...marks.map(([x, y]) => (b <= x ? x - b : a >= y ? a - y : 0)));
          if (away < least) { least = away; cue = c; spot = [a, a + m[0].trimEnd().length]; }
        }
      }
    }
    const cuts = [...marks.map(([a, b]) => [a, b, 'cite']), ...(spot && !marks.some(([a, b]) => spot[0] < b && spot[1] > a) ? [[...spot, 'cue']] : [])].sort((a, b) => a[0] - b[0]);
    const parts = [{ text: near[0] > from ? '… ' : '' }];
    let at = near[0];
    for (const [a, b, kind] of cuts) {
      parts.push({ text: this.tidy(text.slice(at, a)) }, { text: this.tidy(text.slice(a, b)), [kind]: true });
      at = b;
    }
    parts.push({ text: this.tidy(text.slice(at, near[1])) }, { text: near[1] < to ? ' …' : '' });
    return {
      page, section, parts: parts.filter((p) => p.text), quads: this.quads(flow, from, to, page),
      how: table ? 'in a table or list' : group ? 'mentions it along with others' : cue?.name || 'mentions it', label: cue?.label || '',
    };
  }

  /** How many works are cited together around here: 4 for "[3, 5, 8, 12]". */
  crowd({ text }, [from, to]) {
    const open = Math.max(text.lastIndexOf('[', from), text.lastIndexOf('(', from));
    const shut = text.slice(to).search(/[\])]/);
    if (open < 0 || shut < 0 || from - open > 400 || shut > 400) return 1;
    const inside = text.slice(open + 1, to + shut);
    if (/[)\]]/.test(inside.slice(0, Math.max(0, from - open - 1))) && !/\(/.test(inside)) return 1;
    return inside.split(/;|,(?=\s*\d{1,3}\s*(?:,|$))/).length;
  }

  // ───── What it says about itself ─────

  /** { groups: [{ id, name, tag, items: [{ text, page, section, quads }] }], data: [{ name, count, page, quads }] } */
  async overview() {
    const [main] = await this.text();
    const skip = /^(references|bibliography|acknowledge?ments?)/i;
    let appendix = false;
    const list = [];
    this.sentences(main).forEach(([from, to], i, all) => {
      const { page, section } = this.entryAt(main, from);
      if (skip.test(section)) { appendix ||= /^(references|bibliography)/i.test(section); return; }
      const text = this.tidy(main.text.slice(from, to)).trim();
      const letters = (text.match(/[\p{L}\s]/gu) || []).length / text.length;
      if (text.length < 45 || text.length > 420 || letters < 0.82 || !/^["“(]?\p{Lu}/u.test(text) || !/[.!?]["”)]?$/.test(text) || /^(figure|fig\.|table|algorithm)\s*\d/i.test(text)) return;
      list.push({ from, to, page, section, text, late: appendix ? 3 : 0, early: 1 - i / all.length });
    });
    const used = new Set();
    const groups = GROUPS.map(({ id, name, tag, cues, at, least }) => {
      const scored = list.filter((s) => !used.has(s)).map((s) => {
        const cue = cues.reduce((sum, [points, test]) => sum + (test.test(s.text) ? points : 0), 0);
        const place = at.reduce((sum, [test, points]) => sum + (test.test(s.section) ? points : 0), 0);
        return { s, score: cue ? cue + place - s.late - Math.max(0, s.text.length - 260) / 100 : 0 };
      }).filter((x) => x.score >= least).sort((a, b) => b.score - a.score).slice(0, 4).map((x) => x.s);
      scored.forEach((s) => used.add(s));
      return {
        id, name, tag,
        items: scored.sort((a, b) => a.from - b.from).map(({ from, to, page, section, text }) => ({ text, page, section, quads: this.quads(main, from, to, page) })),
      };
    });

    const names = new Map();
    for (const pattern of [DATA, DATA_NAMED]) {
      for (const m of main.text.matchAll(pattern)) {
        const { page, section } = this.entryAt(main, m.index);
        if (skip.test(section)) continue;
        const name = this.tidy(m[1] ?? m[0]);
        const key = squash(name);
        if (!names.has(key)) names.set(key, { name, count: 0, page, quads: this.quads(main, m.index, m.index + m[0].length, page) });
        names.get(key).count++;
      }
    }
    const data = [...names.values()].filter((d) => d.count > 1).sort((a, b) => b.count - a.count).slice(0, 8);
    const order = ['idea', 'method', 'results', 'limits'];
    return { groups: groups.filter((g) => g.items.length).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)), data };
  }
}

/** Show an overview. `go(place)` opens a sentence on its page, `keep(item, tag)` puts it in the notebook. */
export function showOverview(node, { groups, data }, { go, keep }) {
  const make = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
  const out = [];
  for (const { name, tag, items } of groups) {
    out.push(make('h4', '', name));
    for (const item of items) {
      const row = make('div', 'found', '');
      const b = make('button', 'say', '');
      b.title = 'Show it on the page';
      b.append(make('span', 'said', item.text), make('span', 'where', [`Page ${item.page + 1}`, item.section].filter(Boolean).join(' · ')));
      b.addEventListener('click', () => go(item));
      row.append(b);
      if (keep) {
        const k = make('button', 'keep', '+ Notebook');
        k.title = 'Put this sentence in the notebook';
        k.addEventListener('click', () => { keep(item, tag); k.textContent = 'Added'; k.disabled = true; });
        row.append(k);
      }
      out.push(row);
    }
  }
  if (data.length) {
    out.push(make('h4', '', 'Data it uses or mentions'));
    const row = make('div', 'chips', '');
    for (const d of data) {
      const b = make('button', '', `${d.name} ×${d.count}`);
      b.title = `First on page ${d.page + 1}`;
      b.addEventListener('click', () => go(d));
      row.append(b);
    }
    out.push(row);
  }
  if (!out.length) out.push(make('p', 'small', 'I could not find sentences to pick out. This happens with scanned papers and unusual layouts.'));
  else out.push(make('p', 'small', 'These are the paper\'s own sentences, picked by their wording on your computer. It can miss things, so use it as a starting point.'));
  node.replaceChildren(...out);
}
