# Circe

**Read, draw on and think through PDFs, right inside VS Code.**

Circe is a VS Code extension for people who read a lot of papers. Highlight in any color you like, cover pages in rainbows, butterflies and sticky notes, keep a notebook beside the PDF, and see how all your papers connect.

[![Watch the Circe demo: a page with star, cloud, cat and heart sticky notes, and a play button](docs/demo.png)](https://github.com/Meherun-Mehnaj/circe-scriptorium/raw/main/demo/circe-demo-small.mp4)

**[Watch the demo](https://github.com/Meherun-Mehnaj/circe-scriptorium/raw/main/demo/circe-demo-small.mp4)** (2 and a half minutes, downloads as a 9 MB video): drawing, sticky notes, the notebook and the whole Research Library.

![A paper with rainbow highlights, themed tape and sticky notes, and the notebook beside it](docs/editor.png)

## Why I made this

I needed something like this. I wanted to highlight my PDFs, draw on them, and write my thoughts right next to them in VS Code. I hated that there wasn't an extension that was what I wanted.

So I created one. Then I added some pretty stuff, because why not have butterflies on the page?

I'll keep updating it and adding more. If there's something you wish it did, [tell me](#leave-a-recommendation).

## What it does

**Make it pretty**
- Highlighters and pens in every color, plus 16 rainbows and gradients, or mix your own
- 15 themes for tape, highlights, sticker lines and sticky notes: butterflies, cherry blossom, wildflowers, pocket monsters, super heroes, wizard school, power girls, hearts, bows, cat paws and more
- Sticky notes in eight shapes, including star, heart, cloud, flower and cat. They start plain; add stickers when you want them
- Light mode, dark mode, and white, sepia or dark pages

**Take notes**
- A notebook attached to the PDF: send sentences or paragraphs to it and write underneath, or add your own text, pictures and stickers
- Comments on any words, highlight or drawing. They stay hidden until you want them; press `M` and they appear beside the page
- Screenshots of any part of a page, joined into one image if you like
- Math in your notes: write `$x^2$` and it is shown as a formula

**Do research**
- Cards for equations, figures, methods, terms, questions and experiment ideas
- Citations in a passage linked to their entry in the reference list
- A reading timeline: what you highlighted first, what you asked, which notes you rewrote or came back to
- An overview of a paper: its main idea, method, results, limits and data, in its own sentences, each one a click away from its page
- Papers that connect themselves: Circe finds who cites whom, and shows the exact sentences where and how
- Gaps: which paper says what an earlier one couldn't do, and how it solves that
- A Research Library across all your papers: a relationship map, searchable collections with a glossary, and side-by-side comparison

![The relationship map, with papers connected by labelled arrows](docs/map.png)

Click an arrow, and Circe shows every place where one paper cites the other:

![The side panel listing the sentences in which one paper cites the other, with their pages](docs/where.png)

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
| `M` | Show or hide comments |
| `B` | Side panel |
| `U` | Put the toolbar away, or bring it back |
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

The **Overview** tab picks out what the paper says about itself. **+ Notebook** keeps a sentence.

The **Timeline** tab shows your reading in order. When you're done with a paper, **I finished this paper** puts your first note and your questions next to a space for what you think now.

## The Research Library

Open it with the connected-dots button in the toolbar, or press `F1` and run **Circe: Open Research Library**. It covers every PDF in the folder you have open.

- **Map:** add papers and cards, then drag from the pink dot on one to another and say how they relate: introduces, extends, defends against, contradicts, or your own words. **Connect papers** reads the reference lists and draws an arrow wherever one of your papers cites another. After the first time, new PDFs are connected by themselves. Click a paper to see only its connections, or choose **Overview** to see what it is about.
- **Where and how:** click an arrow and choose **Show where and how they connect**. A side panel lists every sentence in which one paper cites the other, with the page and what the wording suggests: builds on it, uses it, compares with it. Click a sentence and the PDF opens beside the map with that sentence lit up.
- **Gaps:** **Look for gaps** finds places where a paper says what an earlier one can't do, and pairs them with what it does about it. Use **Not a gap** to take a wrong one off the list, and **Export** to save the rest as Markdown.
- **Collections:** all your equations, figures, methods, questions and notes in one place, with search and a glossary. Terms and methods with the same name are grouped across papers.
- **Compare:** up to four papers in columns, with your notes lined up by topic and a space for your conclusion.

Each card links back to its PDF. Collections and comparisons can be exported as Markdown. The map, your conclusions and the gaps you dismissed are kept in VS Code's own storage on your computer, so nothing is added to your folder. If you want the map to travel with the papers, for example to share it, make an empty file named `circe-map.json` in the folder before you open the Library. Circe then keeps the map there.

## Good to know

- Saving writes into the PDF file itself. Use **Save As** if you want to keep a clean original.
- Highlights, drawings and sticky notes also show up in other PDF readers. The notebook is stored in the PDF too, but only Circe shows it.
- To comment on words without highlighting them, press `V`, select them and choose **Comment**.
- Hidden comments are out of sight, not secret. They are stored in the PDF, so anyone you send it to can find them. Delete them first if they are private. Comments on highlights and drawings are visible in other PDF readers.
- In other readers, sticky notes on the page leave out emoji and show `?` for non-Latin letters. The full text is still in the note's comment.
- Encrypted PDFs can be read but not marked.
- Saving invalidates a digital signature if the PDF has one.
- The overview, the connections and the gaps are sentences from your papers, picked by rules about their wording. No AI is involved and nothing leaves your computer. They will sometimes be wrong or miss something, so treat them as leads and check them in the paper.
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
