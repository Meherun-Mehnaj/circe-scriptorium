'use strict';

/** The page of the Research Library. @param {{ base: string, csp: string, nonce: string }} o */
module.exports = function boardHtml({ base, csp, nonce }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${csp} data: blob:; style-src ${csp} 'unsafe-inline'; font-src ${csp} data: blob:; script-src 'nonce-${nonce}' ${csp} 'wasm-unsafe-eval'; connect-src ${csp} blob: data:; worker-src blob:;">
<link rel="stylesheet" href="${base}/katex/katex.min.css">
<link rel="stylesheet" href="${base}/editor.css">
<link rel="stylesheet" href="${base}/board.css">
</head>
<body data-base="${base}" class="board">
<header id="bar">
  <nav role="tablist">
    <button role="tab" data-view="map">Map</button>
    <button role="tab" data-view="gaps">Gaps</button>
    <button role="tab" data-view="cards">Collections</button>
    <button role="tab" data-view="compare">Compare</button>
  </nav>
  <span id="status" role="status"></span>
  <button id="fromLink" title="Paste an arXiv link, a DOI or the page of a paper, and Circe adds the PDF to your folder">+ Paper from a link</button>
</header>
<div id="notice" hidden></div>

<section id="map">
  <div class="strip">
    <select id="addPaper" aria-label="Add a paper"></select>
    <button id="findCites" title="Reads the reference lists and draws an arrow wherever one of your papers cites another. New PDFs are connected by themselves after that.">Connect papers</button>
    <button id="arrange">Arrange</button>
    <span class="push"></span>
    <button id="mapUndo" title="Undo (Ctrl+Z)">Undo</button>
    <button id="mapRedo" title="Redo (Ctrl+Y)">Redo</button>
    <button id="mapFit" title="Show everything (0)">Fit</button>
  </div>
  <div id="mapRow">
  <div id="canvas" tabindex="0">
    <div id="world">
      <svg id="lines"><defs id="arrows"></defs><g id="paths"></g></svg>
      <div id="nodes"></div>
      <svg id="labels"></svg>
    </div>
    <div id="empty" hidden>
      <h2>How do your papers fit together?</h2>
      <p>Put papers on the map, drag from the dot on one to another, and say how they relate: introduces, extends, defends against…</p>
      <div class="row"><button id="addAll" class="main"></button><button id="startCites">Connect my papers for me</button></div>
    </div>
  </div>
  <aside id="panel" aria-label="Details" hidden>
    <button id="panelClose" title="Close (Esc)" aria-label="Close">×</button>
    <div id="panelBody"></div>
  </aside>
  </div>
  <div id="linkEdit" hidden>
    <button id="linkWhere">Show where and how they connect</button>
    <div id="linkLabels"></div>
    <input id="linkText" type="text" maxlength="200" placeholder="Or say it in your own words" aria-label="Relation">
    <div class="row"><button id="linkSwap">Swap direction</button><button id="linkDelete">Delete</button></div>
  </div>
</section>

<section id="gaps" hidden>
  <div class="strip">
    <button id="findGaps">Look for gaps</button>
    <select id="gapPaper" aria-label="Paper"></select>
    <span class="push"></span>
    <button id="exportGaps" title="Save what is shown as a Markdown file">Export</button>
  </div>
  <div id="gapList"></div>
</section>

<section id="cards" hidden>
  <div class="strip">
    <div id="tags" role="group" aria-label="Show"></div>
    <span class="push"></span>
    <select id="fromPaper" aria-label="Paper"></select>
    <input id="search" type="text" placeholder="Search" aria-label="Search">
    <button id="exportCards" title="Save what is shown as a Markdown file">Export</button>
  </div>
  <div id="cardList"></div>
</section>

<section id="compare" hidden>
  <div class="strip"><span id="picks"></span><span class="push"></span><button id="exportCompare" title="Save the comparison as a Markdown file">Export</button></div>
  <div id="table"></div>
  <label id="conclusion">What it adds up to
    <textarea id="conclusionText" rows="4" placeholder="Where they agree, where they differ, what that means for your work…"></textarea>
  </label>
</section>

<script nonce="${nonce}" src="${base}/katex/katex.min.js"></script>
<script nonce="${nonce}" src="${base}/themes.js"></script>
<script nonce="${nonce}" src="${base}/shared.js"></script>
<script nonce="${nonce}" type="module" src="${base}/board.js"></script>
</body>
</html>`;
};
