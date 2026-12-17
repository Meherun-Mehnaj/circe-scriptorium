'use strict';

const svg = (body) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const ICONS = {
  select: svg('<path d="M5 3l14 8-6 1.5L10 19z"/>'),
  text: svg('<path d="M7 16 11 5h2l4 11M8.5 12h7"/><path d="M4 20.5h16" stroke-width="3.5" opacity=".55"/>'),
  marker: svg('<path d="M9 14l-2 2v3h4l2-2M9 14l8-10 4 4-9 9z"/>'),
  pen: svg('<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/>'),
  eraser: svg('<path d="M8 20l-5-5L13 5l7 7-8 8z"/><path d="M8 10l7 7M8 20h12"/>'),
  themes: svg('<path d="M12 10C10 3 3 3 4 8c.5 3 4 4 8 3 4 1 7.5 0 8-3 1-5-6-5-8 2zM12 11c-5 0-7 4-5 7 2 2 5 0 5-4 0 4 3 6 5 4 2-3 0-7-5-7zM12 8v9"/>'),
  note: svg('<path d="M4 4h16v11l-5 5H4z"/><path d="M20 15h-5v5M8 9h8M8 13h4"/>'),
  words: svg('<path d="M5 7V5h14v2M12 5v14M9 19h6"/>'),
  quote: svg('<path d="M6 4h11a2 2 0 0 1 2 2v14H8a2 2 0 0 1-2-2zM6 4v14M10 9h5M10 13h5"/>'),
  comments: svg('<path d="M4 5h16v11h-9l-4 4v-4H4z"/><path d="M8 9h8M8 12h5"/>'),
  snip: svg('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="12" r="3"/>'),
  library: svg('<circle cx="6" cy="7" r="3"/><circle cx="18" cy="6" r="2.5"/><circle cx="15" cy="18" r="3"/><path d="M9 7l6.5-.7M7.5 9.6l6 6M17.5 8.5L16 15"/>'),
  look: svg('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'),
  side: svg('<path d="M4 5h16v14H4zM14 5v14M16.5 9h1M16.5 12h1"/>'),
  undo: svg('<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5 5 0 010 10h-3"/>'),
  redo: svg('<path d="M16 5l4 4-4 4"/><path d="M20 9H10a5 5 0 000 10h3"/>'),
  save: svg('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>'),
  find: svg('<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>'),
  fitWidth: svg('<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>'),
  fitPage: svg('<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>'),
  fold: svg('<path d="M5 15l7-6 7 6"/>'),
};

const button = (attrs, title, icon) => `<button ${attrs} title="${title}" aria-label="${title}">${icon}</button>`;

/** @param {{ base: string, csp: string, nonce: string }} o  `base` is the URL of the media folder. */
module.exports = function html({ base, csp, nonce }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${csp} data: blob:; style-src ${csp} 'unsafe-inline'; font-src ${csp} data: blob:; script-src 'nonce-${nonce}' ${csp} 'wasm-unsafe-eval'; connect-src ${csp} blob: data:; worker-src blob:;">
<link rel="stylesheet" href="${base}/pdfjs/pdf_viewer.css">
<link rel="stylesheet" href="${base}/katex/katex.min.css">
<link rel="stylesheet" href="${base}/editor.css">
</head>
<body data-base="${base}">
<header id="toolbar">
  <div class="group" id="tools" role="toolbar" aria-label="Tools">
    ${button('data-tool="select"', 'Select, move, delete marks (V)', ICONS.select)}
    ${button('data-tool="text"', 'Highlight text: drag over words (T)', ICONS.text)}
    ${button('data-tool="marker"', 'Freehand highlighter (H)', ICONS.marker)}
    ${button('data-tool="pen"', 'Pen (P)', ICONS.pen)}
    ${button('data-tool="quote"', 'To notebook: drag over words to put them in the notebook (Q)', ICONS.quote)}
    ${button('data-tool="note"', 'Sticky note: click where it should go. Press again for another one (N)', ICONS.note)}
    ${button('data-tool="words"', 'Text: click where it should go and type. Press again for another one (W)', ICONS.words)}
    ${button('data-tool="eraser"', 'Eraser: removes whole marks (E)', ICONS.eraser)}
    ${button('data-tool="snip"', 'Screenshot: drag around a part of the page (X)', ICONS.snip)}
  </div>
  <div class="group" id="colors">
    <button id="current" title="All colors and gradients (C)" aria-label="All colors and gradients"><i></i></button>
    ${button('id="themesToggle"', 'Themed tape and stickers (S)', ICONS.themes)}
    <div id="quick"></div>
  </div>
  <div class="group sliders">
    <label title="Thickness ( [ and ] )">Size <input id="size" type="range" min="0" max="100"><output id="sizeOut"></output></label>
    <label title="Opacity">Opacity <input id="opacity" type="range" min="5" max="100"><output id="opacityOut"></output></label>
  </div>
  <div class="group right">
    ${button('id="undo"', 'Undo (Ctrl+Z)', ICONS.undo)}
    ${button('id="redo"', 'Redo (Ctrl+Y)', ICONS.redo)}
    ${button('id="save"', 'Save into the PDF (Ctrl+S)', ICONS.save)}
    <span class="sep"></span>
    ${button('id="findToggle"', 'Find (Ctrl+F)', ICONS.find)}
    <span class="pages"><input id="page" type="text" inputmode="numeric" aria-label="Page"> / <span id="pageCount">…</span></span>
    <button id="zoomOut" title="Zoom out (Ctrl+-)" aria-label="Zoom out">−</button>
    <output id="zoom"></output>
    <button id="zoomIn" title="Zoom in (Ctrl+=)" aria-label="Zoom in">+</button>
    ${button('id="fit"', 'Fit width (Ctrl+0)', ICONS.fitWidth + ICONS.fitPage)}
    ${button('id="library"', 'Research Library: map, collections and comparison across your papers', ICONS.library)}
    ${button('id="lookToggle"', 'Light, dark and page color (D switches dark pages on and off)', ICONS.look)}
    <button id="commentsToggle" title="Show comments (M)" aria-label="Show comments">${ICONS.comments}<span id="commentCount"></span></button>
    ${button('id="sideToggle"', 'Notebook, notes and screenshots (B)', ICONS.side)}
  </div>
  ${button('id="barToggle" aria-expanded="true"', 'Put the toolbar away (U)', ICONS.fold)}
</header>

<div id="palette" hidden>
  <div class="mixer">
    <div id="sv"><i></i></div>
    <input id="hue" type="range" min="0" max="360" aria-label="Hue">
    <div class="row">
      <span id="chip"></span>
      <input id="hex" type="text" maxlength="7" spellcheck="false" aria-label="Hex color">
      <button id="keep" title="Keep the current color or gradient in My colors">♥ Keep</button>
    </div>
    <h3>Make a gradient</h3>
    <div id="draft"></div>
    <div class="row">
      <button id="draftAdd" title="Add the mixed color to the gradient">+ Add color</button>
      <button id="draftUse">Use it</button>
      <button id="draftClear">Clear</button>
    </div>
  </div>
  <div class="swatches">
    <h3>Rainbows and gradients</h3>
    <div id="gradients"></div>
    <h3>Every color</h3>
    <div id="grid"></div>
    <h3 id="mineTitle">My colors</h3>
    <div id="mine"></div>
  </div>
</div>

<div id="look" hidden>
  <h3>Interface</h3>
  <div class="uses" data-pref="ui" role="group" aria-label="Interface">
    <button data-value="auto">Match VS Code</button><button data-value="light">Light</button><button data-value="dark">Dark</button>
  </div>
  <h3>Pages</h3>
  <div class="uses" data-pref="pages" role="group" aria-label="Pages">
    <button data-value="white">White</button><button data-value="sepia">Sepia</button><button data-value="dark">Dark</button>
  </div>
</div>

<div id="themes" hidden>
  <h3>Themed tape and stickers</h3>
  <div class="uses" role="group" aria-label="Use as">
    <button data-use="text">On text</button>
    <button data-use="marker">Tape</button>
    <button data-use="pen">Sticker line</button>
    <button data-use="note">Sticky note</button>
  </div>
  <div id="themeList"></div>
</div>

<div id="findbar" hidden>
  <input id="findInput" type="text" placeholder="Find in PDF" aria-label="Find in PDF">
  <span id="findStatus"></span>
  <button id="findPrev" title="Previous (Shift+Enter)" aria-label="Previous match">↑</button>
  <button id="findNext" title="Next (Enter)" aria-label="Next match">↓</button>
  <button id="findClose" title="Close (Esc)" aria-label="Close find">×</button>
</div>

<div id="hint" hidden></div>
<div id="refs" hidden></div>
<div id="notice" hidden></div>
<div id="main">
  <main id="stage"><div id="container" tabindex="0"><div id="viewer" class="pdfViewer"></div></div></main>
  <aside id="margin" aria-label="Comments" hidden><div id="comments"></div></aside>
  <aside id="side" hidden>
    <div id="sideGrip" title="Drag to resize"></div>
    <div class="tabs">
      <button data-tab="book">Notebook</button>
      <button data-tab="notes">On the page</button>
      <button data-tab="shots">Shots</button>
      <button data-tab="time">Timeline</button>
      <button data-tab="over" title="The main idea, method, results and limits, in the paper's own words">Overview</button>
      <button id="sideClose" title="Close panel" aria-label="Close panel">×</button>
    </div>
    <section id="bookTab">
      <div class="row">
        <button id="bookText">+ Text</button>
        <button id="bookImage" title="You can also paste or drop a picture">+ Picture</button>
        <button id="bookSticker">+ Sticker</button>
        <select id="bookCard" title="Add a card that the Research Library collects">
          <option value="">+ Card…</option>
          <option value="equation">Equation (drag around it)</option>
          <option value="figure">Figure or table (drag around it)</option>
          <option value="term">Term</option>
          <option value="method">Method</option>
          <option value="experiment">Experiment idea</option>
          <option value="question">Question</option>
        </select>
        <button id="bookExport" title="Save the notebook as a Markdown file with its pictures">Export</button>
        <input id="bookFile" type="file" accept="image/*" multiple hidden>
      </div>
      <div id="stickerPick" hidden></div>
      <div id="bookList"></div>
    </section>
    <section id="notesTab">
      <div class="row"><button id="notesCopy" title="Copy all notes, comments and highlighted text">Copy all as Markdown</button></div>
      <div id="noteList"></div>
    </section>
    <section id="timeTab">
      <div class="row">
        <select id="timeFilter" aria-label="Show">
          <option value="all">Everything</option>
          <option value="question">Questions</option>
          <option value="change">Changed thoughts</option>
          <option value="visit">Revisited</option>
        </select>
        <button id="finished" title="Write down what you think now, next to what you thought at first">I finished this paper</button>
      </div>
      <div id="timeList"></div>
    </section>
    <section id="overTab"><div id="overview"></div></section>
    <section id="shotsTab">
      <label><input id="shotMarks" type="checkbox"> Include my marks and notes</label>
      <label><input id="shotCopy" type="checkbox"> Copy each one right away</label>
      <label>Quality
        <select id="shotScale"><option value="2">Normal</option><option value="4">High</option><option value="6">Very high</option></select>
      </label>
      <div class="row">
        <button id="shotsSave">Save all</button>
        <button id="shotsJoin" title="Stack the parts into one image, in the order shown">Join into one</button>
        <button id="shotsClear">Clear</button>
      </div>
      <div id="shotList"></div>
    </section>
  </aside>
</div>
<div id="brush" hidden></div>
<div id="snipBox" hidden></div>
<div id="tip" hidden></div>
<div id="toast" role="status" hidden></div>
<div id="actions" hidden>
  <button id="actComment">Comment</button>
  <button id="actQuote">To notebook</button>
  <button id="actCite" title="Put this quote and its citation in your LaTeX or Markdown draft, or copy it">Cite</button>
  <button id="actRefs">References</button>
  <button id="actDelete">Delete</button>
</div>
<div id="selBar" hidden>
  <button data-sel="quote">To notebook</button>
  <button data-sel="highlight">Highlight</button>
  <button data-sel="comment" title="A comment that stays hidden until you show comments (M)">Comment</button>
  <button data-sel="cite" title="Put this quote and its citation in your LaTeX or Markdown draft, or copy it">Cite</button>
  <select id="selCard" title="Put it in the notebook as a card">
    <option value="">Save as…</option><option value="term">Term</option><option value="method">Method</option>
    <option value="experiment">Experiment idea</option><option value="question">Question</option>
  </select>
</div>
<div id="noteEdit" hidden>
  <div id="noteLook">
    <div id="noteShapes" role="group" aria-label="Shape"></div>
    <div id="noteColors" role="group" aria-label="Color"></div>
    <button id="noteStickersToggle">+ Stickers</button>
    <div id="noteStickers" role="group" aria-label="Stickers" hidden></div>
  </div>
  <textarea id="noteText" rows="4" placeholder="Write something…" aria-label="Note text"></textarea>
  <div class="row"><button id="noteDelete">Delete</button><button id="noteDone" title="Ctrl+Enter">Done</button></div>
</div>

<script nonce="${nonce}" src="${base}/katex/katex.min.js"></script>
<script nonce="${nonce}" src="${base}/themes.js"></script>
<script nonce="${nonce}" src="${base}/shared.js"></script>
<script nonce="${nonce}" type="module" src="${base}/editor.js"></script>
</body>
</html>`;
};
