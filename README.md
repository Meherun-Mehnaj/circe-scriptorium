# Circe

**Read, draw on and think through PDFs, right inside VS Code.**
By Meherun Mehnaj

Circe is a VS Code extension for people who read a lot of papers. Highlight in any color you like, cover pages in rainbows, butterflies and sticky notes, keep a notebook beside the PDF, and see how all your papers connect.

![A paper with rainbow highlights, themed tape and sticky notes, and the notebook beside it](docs/editor.png)

## Why I made this

I needed something like this. I wanted to highlight my PDFs, draw on them, and write my thoughts right next to them in VS Code. I hated that there wasn't an extension that was what I wanted.

So I created one. Then I added some pretty stuff, because why not have butterflies on the page?

I'll keep updating it and adding more. If there's something you wish it did, [tell me](#leave-a-recommendation).

## What it does

**Make it pretty**
- Highlighters and pens in every color, plus 16 rainbows and gradients, or mix your own
- 15 themes for tape, highlights, sticker lines and sticky notes: butterflies, cherry blossom, wildflowers, pocket monsters, super heroes, wizard school, power girls, hearts, bows, cat paws and more
- Sticky notes in eight shapes, including star, heart, cloud, flower and cat
- Light mode, dark mode, and white, sepia or dark pages

**Take notes**
- A notebook attached to the PDF: send sentences or paragraphs to it and write underneath, or add your own text, pictures and stickers
- Comments on any highlight or drawing
- Screenshots of any part of a page, joined into one image if you like
- Math in your notes: write `$x^2$` and it is shown as a formula

**Do research**
- Cards for equations, figures, methods, terms, questions and experiment ideas
- Citations in a passage linked to their entry in the reference list
- A reading timeline: what you highlighted first, what you asked, which notes you rewrote or came back to
- A Research Library across all your papers: a relationship map, searchable collections with a glossary, and side-by-side comparison

![The relationship map, with papers connected by labelled arrows](docs/map.png)

Everything you add to a PDF is saved **inside the PDF**. There is no account, and Circe doesn't send your papers anywhere.

## Install

Circe is available only from the Visual Studio Code Marketplace:

1. In VS Code, open the Extensions view (`Ctrl+Shift+X`).
2. Search for **Circe**, check that the publisher is **Meherun Mehnaj**, and click **Install**.

If you find it for download anywhere else, it isn't from me.

## Getting started

Right-click a PDF in the Explorer and choose **Draw and Highlight (Circe)**.

To open every PDF this way, press `F1` and run **Circe: Open All PDFs in Circe by Default**.

| Key | Tool |
| --- | --- |
| `V` | Select: click a mark to change it, or select text to highlight it or save it |
| `T` | Highlight text |
| `H` | Freehand highlighter or themed tape |
| `P` | Pen or a line of stickers |
| `Q` | Send text to the notebook |
| `N` | Sticky note |
| `X` | Screenshot of a part of the page |
| `E` | Eraser |

More shortcuts:

| Key | Action |
| --- | --- |
| `C` / `S` | Colors and gradients / themes and stickers |
| `B` | Side panel |
| `D` | Dark pages on and off |
| `[` `]` | Smaller, larger |
| `Shift` while drawing | Straight line |
| `Enter` / `Delete` | Comment on / delete the selected mark |
| `Ctrl+Z` `Ctrl+Y` `Ctrl+S` | Undo, redo, save |
| `Ctrl+F` | Find in the PDF |
| `Ctrl+wheel`, `Ctrl+0` | Zoom, fit width |

## The notebook and its cards

Open the side panel with `B`. **+ Card** adds a card to the notebook:

- **Equation** and **Figure or table:** drag around it on the page to keep a picture of it. A figure's caption is filled in when one is found nearby. For an equation, you can type the LaTeX and see it rendered. Circe doesn't turn a picture of an equation into LaTeX for you.
- **Term, Method, Experiment idea, Question:** write your own, or select text on the page and choose **Save as…**

The **Timeline** tab shows your reading in order. When you're done with a paper, **I finished this paper** puts your first note and your questions next to a space for what you think now.

## The Research Library

Open it with the connected-dots button in the toolbar, or press `F1` and run **Circe: Open Research Library**. It covers every PDF in the folder you have open.

- **Map:** add papers and cards, then drag from the pink dot on one to another and say how they relate: introduces, extends, defends against, contradicts, or your own words. **Find citations** reads the reference lists and draws a line wherever one of your papers cites another. Click a paper to see only its connections.
- **Collections:** all your equations, figures, methods, questions and notes in one place, with search and a glossary. Terms and methods with the same name are grouped across papers.
- **Compare:** up to four papers in columns, with your notes lined up by topic and a space for your conclusion.

Each card links back to its PDF. Collections and comparisons can be exported as Markdown. The map and your conclusions are saved as `circe-map.json` in your folder.

## Good to know

- Saving writes into the PDF file itself. Use **Save As** if you want to keep a clean original.
- Highlights, drawings and sticky notes also show up in other PDF readers. The notebook is stored in the PDF too, but only Circe shows it.
- In other readers, sticky notes on the page leave out emoji and show `?` for non-Latin letters. The full text is still in the note's comment.
- Encrypted PDFs can be read but not marked.
- Saving invalidates a digital signature if the PDF has one.
- Finding citations depends on the text in the PDF, so scanned papers won't work, and unusual titles can be missed.

## Leave a recommendation

I'm still adding to this, and I'd love to know what would make it better for you:

- a feature you wish it had
- a theme, sticker or note shape you'd like to see
- something that is confusing or broken

Open an issue in the `circe-scriptorium` repository on GitHub and tell me. If something broke, please say what you clicked and what happened.

## Copyright

Copyright © 2026 Meherun Mehnaj. All rights reserved.

Circe is free to install from the VS Code Marketplace and use. It is not open source: please don't copy, change, re-upload or sell it, or reuse its code or artwork. The full terms are in the [license](LICENSE).

Circe includes [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0), [pdf-lib](https://pdf-lib.js.org/) (MIT) and [KaTeX](https://katex.org/) (MIT), which belong to their authors.

The stickers are original drawings. Some are inspired by well-known characters and stories. Circe is fan-made in that respect and is not connected to or endorsed by their owners.
