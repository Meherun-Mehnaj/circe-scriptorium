'use strict';
// BibTeX and citations as text: reading and writing entries, and wording a quote for LaTeX, Markdown or Word.

const squash = (s) => (s || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// ───────────────────────── Reading ─────────────────────────

const COMBINING = { '"': '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327', k: '\u0328', r: '\u030A', d: '\u0323', b: '\u0331' };
const LETTERS = { ss: 'ß', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', i: 'i', j: 'j' };

/** The words of a BibTeX value, without its LaTeX. */
function plain(value) {
  return (value || '')
    .replace(/\\(["'`^~=.])\s*(?:\{\s*\\?(\p{L})\s*\}|\\?(\p{L}))/gu, (_, a, x, y) => (x ?? y) + COMBINING[a])
    .replace(/\\([uvHckrdb])\s*\{\s*\\?(\p{L})\s*\}/gu, (_, a, x) => x + COMBINING[a])
    .replace(/\\(ss|ae|AE|oe|OE|aa|AA|[oOlLij])(?![A-Za-z])\s?/g, (_, x) => LETTERS[x])
    .replace(/\\([&%$#_{}])/g, '$1').replace(/\\[A-Za-z]+\s?/g, '')
    .replace(/[{}]/g, '').replace(/~/g, ' ').replace(/--/g, '–').replace(/\s+/g, ' ').trim().normalize('NFC');
}

/** All entries of a .bib file: { type, key, fields }, with field names in lower case and values as written. */
function parse(text) {
  const entries = [];
  const start = /@\s*(\w+)\s*([{(])/g;
  for (let m; (m = start.exec(text));) {
    const type = m[1].toLowerCase();
    if (['comment', 'string', 'preamble'].includes(type)) continue;
    let i = start.lastIndex;
    const key = /[^,})]*/y;
    key.lastIndex = i;
    const name = key.exec(text)[0].trim();
    i = key.lastIndex;
    const fields = {};
    while (text[i] === ',') {
      const field = /,\s*([\w:+-]+)\s*=\s*/y;
      field.lastIndex = i;
      const f = field.exec(text);
      if (!f) break; // the comma after the last field
      i = field.lastIndex;
      let value = '';
      for (;;) {
        const from = i;
        if (text[i] === '{' || text[i] === '"') {
          const quoted = text[i] === '"';
          let depth = quoted ? 0 : 1;
          for (i++; i < text.length; i++) {
            if (text[i] === '\\') i++;
            else if (text[i] === '{') depth++;
            else if (text[i] === '}') { depth--; if (!quoted && !depth) break; } else if (quoted && text[i] === '"' && !depth) break;
          }
          value += text.slice(from + 1, i);
          i++;
        } else {
          while (i < text.length && !/[,})#\s]/.test(text[i])) i++;
          value += text.slice(from, i);
        }
        const more = /\s*#\s*/y;
        more.lastIndex = i;
        if (!more.exec(text)) break;
        i = more.lastIndex;
      }
      while (/\s/.test(text[i] ?? '')) i++;
      fields[f[1].toLowerCase()] ??= value.trim();
    }
    if (name) entries.push({ type, key: name, fields });
    start.lastIndex = Math.max(start.lastIndex, i);
  }
  return entries;
}

const arxivOf = (fields) => [fields.eprint, fields.journal, fields.note, fields.url, fields.doi].join(' ').match(/(?:^|[^\d.])(\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?!\d)/i)?.[1].toLowerCase();
const bareDoi = (doi) => plain(doi).toLowerCase().replace(/^.*?(?=10\.\d{4})/, '');

/** The entry that is about this paper already. */
function findEntry(entries, facts) {
  const title = squash(facts.title);
  return entries.find(({ fields }) => (facts.doi && fields.doi && bareDoi(fields.doi) === facts.doi.toLowerCase())
    || (title.length > 8 && squash(plain(fields.title)) === title)
    || (facts.arxiv && arxivOf(fields) === facts.arxiv.toLowerCase()));
}

// ───────────────────────── Writing ─────────────────────────

const MATH = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'varepsilon', ϵ: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu',
  ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', φ: 'varphi', ϕ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega', Γ: 'Gamma', Δ: 'Delta', Θ: 'Theta', Λ: 'Lambda', Ξ: 'Xi', Π: 'Pi',
  Σ: 'Sigma', Φ: 'Phi', Ψ: 'Psi', Ω: 'Omega', '≤': 'leq', '≥': 'geq', '≠': 'neq', '≈': 'approx', '×': 'times', '±': 'pm', '∈': 'in', '∞': 'infty', '∇': 'nabla', '∂': 'partial', '∑': 'sum',
  '∏': 'prod', '√': 'surd', '→': 'to', '←': 'leftarrow', '·': 'cdot', '∼': 'sim', '∥': 'parallel', '∗': 'ast', '⊂': 'subset', '∪': 'cup', '∩': 'cap', '∀': 'forall', '∃': 'exists', '≪': 'll', '≫': 'gg', '′': 'prime',
};
const SPECIAL = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', _: '\\_', '%': '\\%', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };

/** Words as LaTeX source. */
const escapeTex = (s) => s.normalize('NFC')
  .replace(/[\u{1D400}-\u{1D7FF}]/gu, (c) => c.normalize('NFKC')) // letters from a math alphabet
  .replace(/[\\{}$&#_%~^]/g, (c) => SPECIAL[c])
  .replace(/−/g, '$-$').replace(/–/g, '--').replace(/—/g, '---').replace(/…/g, '\\ldots{}').replace(/\u00A0/g, '~').replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
  .replace(/./gu, (c) => (MATH[c] ? `$\\${MATH[c]}$` : c));

/** Inside quotation marks, the quotation marks of the paper become single ones. */
function quoteTex(words) {
  const inner = words.replace(/["“”„]/g, (c, i) => (c === '”' || (c === '"' && i && !/[\s([]/.test(words[i - 1])) ? '’' : '‘'));
  const text = escapeTex(inner).replace(/‘/g, '`').replace(/’/g, "'");
  return `\`\`${text}${text.endsWith("'") ? '\\,' : ''}''`;
}
const quoteMarkdown = (words) => `"${words.replace(/["“”„]/g, "'").replace(/[\\*_[\]<>`$@]/g, '\\$&')}"`;

/** "PGD" and "ImageNet" keep their capitals in every bibliography style. */
const keepCapitals = (title) => title.split(' ').map((w) => (w.split('-').some((p) => /\p{L}.*\p{Lu}/u.test(p)) ? w.replace(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/u, '{$&}') : w)).join(' ');

/** The fields of a new entry. */
function entryOf(facts) {
  const f = {};
  f.title = facts.title && keepCapitals(escapeTex(facts.title));
  f.author = facts.authors.map(escapeTex).join(' and ');
  Object.assign(f, Object.fromEntries(Object.entries(facts.venue || {}).filter(([k]) => k !== 'type').map(([k, v]) => [k, escapeTex(v)])));
  f.year = facts.year;
  if (facts.arxiv) {
    f.eprint = facts.arxiv;
    f.archiveprefix = 'arXiv';
    f.primaryclass = facts.category;
  }
  f.doi = facts.doi;
  if (facts.arxiv && !facts.doi) f.url = `https://arxiv.org/abs/${facts.arxiv}`;
  const type = facts.venue?.type || (facts.venue?.booktitle ? 'inproceedings' : facts.venue?.journal ? 'article' : 'misc');
  return { type, fields: Object.fromEntries(Object.entries(f).filter(([, v]) => v)) };
}

function formatEntry(facts, key) {
  const { type, fields } = entryOf(facts);
  const names = { archiveprefix: 'archivePrefix', primaryclass: 'primaryClass' };
  return `@${type}{${key},\n${Object.entries(fields).map(([k, v]) => `  ${names[k] ?? k} = {${v}}`).join(',\n')}\n}`;
}

const ascii = (s) => s.replace(/ß/g, 'ss').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').replace(/[æÆ]/g, 'ae').replace(/[œŒ]/g, 'oe').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');

/** goodfellow2015explaining, as Google Scholar makes them, and different from every key in use. */
function makeKey(facts, entries) {
  const last = ascii((facts.authors[0] || '').split(',')[0]);
  const word = (facts.title || '').split(/[\s:/–—-]+/).map(ascii).find((w) => w.length > 1 && !/^(an|the|on|of|in|for|to|and|is|are|do|how|what|when|why|with|from|by|at)$/.test(w)) || '';
  const base = `${last}${facts.year}${word}` || 'paper';
  const used = new Set(entries.map((e) => e.key.toLowerCase()));
  if (!used.has(base)) return base;
  for (let n = 0; ; n++) {
    const key = base + (n < 26 ? String.fromCharCode(98 + n) : n);
    if (!used.has(key)) return key;
  }
}

// ───────────────────────── As text ─────────────────────────

/** What is needed to name a paper in words: from its entry if there is one, else from the PDF. */
function details(facts, entry) {
  if (!entry) return facts;
  const f = entry.fields;
  const authors = (f.author || '').split(/\s+and\s+/i).map(plain).filter(Boolean).map((a) => {
    if (a.includes(',') || !a.includes(' ')) return a;
    const parts = a.split(' ');
    return `${parts.at(-1)}, ${parts.slice(0, -1).join(' ')}`;
  });
  return { ...facts, title: plain(f.title) || facts.title, authors: authors.length ? authors : facts.authors, year: f.year || f.date?.slice(0, 4) || facts.year, venue: { booktitle: plain(f.booktitle), journal: plain(f.journal) }, doi: f.doi ? bareDoi(f.doi) : facts.doi };
}

const lastName = (a) => a.split(',')[0];
function authorYear(d) {
  const a = d.authors.filter((x) => x.toLowerCase() !== 'others').map(lastName);
  const who = !a.length ? `“${d.title}”` : a.length > 2 || a.length < d.authors.length ? `${a[0]} et al.` : a.join(' & ');
  return [who, d.year || 'n.d.'].join(', ');
}

/** A reference in words, for a reference list that is kept by hand. */
function reference(d) {
  const people = d.authors.filter((x) => x.toLowerCase() !== 'others').map((a) => {
    const [last, first = ''] = a.split(/,\s*/);
    return [last, first.split(/[\s.]+/).filter(Boolean).map((w) => `${w.split('-').map((p) => p[0]).join('.-')}.`).join(' ')].filter(Boolean).join(', ');
  });
  const who = people.length > 1 ? `${people.slice(0, -1).join(', ')}, & ${people.at(-1)}` : people[0] || '';
  const where = d.venue?.booktitle ? `In ${d.venue.booktitle}.` : d.venue?.journal ? `${d.venue.journal}.` : d.arxiv ? `arXiv:${d.arxiv}.` : '';
  const link = d.doi ? `https://doi.org/${d.doi}` : d.arxiv ? `https://arxiv.org/abs/${d.arxiv}` : '';
  return [who, `(${d.year || 'n.d.'}).`, `${d.title}${/[.?!]$/.test(d.title) ? '' : '.'}`, where, link].filter(Boolean).join(' ');
}

module.exports = { squash, plain, parse, findEntry, formatEntry, makeKey, quoteTex, quoteMarkdown, details, authorYear, reference };
