# Circe

**Read, draw on and think through PDFs, right inside VS Code.**

Circe is a VS Code extension for people who read a lot of papers. See how your papers connect, down to the exact sentences, and which one answers another's gaps. Keep a notebook beside the PDF, cite straight into your draft, and highlight in any color you like, with butterflies if you want them.

![The Research Library adding a paper from a link, connecting papers, showing where they cite each other, finding gaps and comparing notes](docs/demo-research.gif)

## Why I made this

I needed something like this. I wanted to highlight my PDFs, draw on them, and write my thoughts right next to them in VS Code. I hated that there wasn't an extension that was what I wanted.

So I created one. Then I added some pretty stuff, because why not have butterflies on the page?

I'll keep updating it and adding more. If there's something you wish it did, [tell me](#leave-a-recommendation).

## What it does

**Do research**
- Add a paper from a link: paste an arXiv link, a DOI or the page of a paper, and it lands in your folder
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

**Take notes**
- A notebook attached to the PDF: send sentences or paragraphs to it and write underneath, or add your own text, pictures and stickers
- Format your notes: bold, italic, underline, colors, highlights, headings and lists
- Plain text anywhere on the page: click and type, in any color and size
- Comments on any words, highlight or drawing. They stay hidden until you want them; press `M` and they appear beside the page
- Screenshots of any part of a page, joined into one image if you like
- Math in your notes: write `$x^2$` and it is shown as a formula

![Sending a sentence to the notebook, writing with math, and saving an equation as a card](docs/demo-notes.gif)

![A paper with rainbow highlights, themed tape, sticky notes and typed text, and the notebook beside it](docs/editor.png)

**Write**
- **Cite** a sentence straight into your LaTeX or Markdown draft, with its page, while Circe keeps your `.bib` file filled in. Or copy it for Overleaf or Word

![A quote cited in a LaTeX draft, with the new entry in its .bib file, beside the paper it comes from](docs/cite.png)

**Make it pretty**
- Highlighters and pens in every color, plus 16 rainbows and gradients, or mix your own
- 15 themes for tape, highlights, sticker lines and sticky notes: butterflies, cherry blossom, wildflowers, pocket monsters, super heroes, wizard school, power girls, hearts, bows, cat paws and more
- Sticky notes in eight shapes, including star, heart, cloud, flower and cat. Move, resize and turn them. They start plain; add stickers when you want them
- Light mode, dark mode, and white, sepia or dark pages

![Circe in action: highlighting in rainbow colors, butterfly tape, and star, cloud, cat and heart sticky notes](docs/demo-pretty.gif)

Everything you add to a PDF is saved **inside the PDF**. There is no account, and Circe doesn't send your papers anywhere. It goes online for two things only, and only when you ask: to [add a paper from a link](#add-a-paper-from-a-link), and to [get the details of a paper](#cite-while-you-write) you want to cite.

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
| `V` | Select: click a mark to change it, or select text to highlight it, save it or cite it |
| `T` | Highlight text |
| `H` | Freehand highlighter or themed tape |
| `P` | Pen or a line of stickers |
| `Q` | Send text to the notebook |
| `N` | Sticky note, one per press. Drag it to move it, a corner to resize it, the round knob to turn it |
| `W` | Text: click on the page and type, one per press. Click it to move, resize or turn it, and again to change the words |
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
| `Shift` while turning a note or text | Turn in steps |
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

## Add a paper from a link

Press `F1` and run **Circe: Add a Paper from a Link**, or choose **+ Paper from a link** in the Research Library. Then paste one of these:

- an arXiv link or number, such as `1412.6572`
- a DOI, such as `10.1038/nature14539`
- the page of a paper, for example at CVF, PMLR, ACL Anthology, NeurIPS, Nature or PLOS
- a link to a PDF

Circe downloads the PDF, suggests a name with author, year and title, and asks where to save it.

Circe contacts the site you gave it. If that site doesn't hand out the PDF, Circe sends the paper's DOI to openalex.org, a free index, to find an open copy, and tells you when it used one. An open copy can be a preprint that differs from the published version, also in its page numbers. Circe doesn't get around logins, paywalls or checks for robots. Some sites, such as OpenReview and ACM, turn programs away. Circe then offers to open the page in your browser, and a PDF you save into your folder shows up in the Library by itself.

## Cite while you write

1. Open your draft (`.tex`, `.md`, `.qmd` or `.rmd`) next to the PDF, and click where the citation should go.
2. In the PDF, press `V`, select a sentence and choose **Cite**.
3. Press `Enter`. The quote, the citation and the page are in your draft:

| Draft | What you get |
| --- | --- |
| LaTeX | ``` ``…''~\cite[p.~3]{goodfellow2015explaining} ``` |
| Markdown (Pandoc, Quarto) | `"…" [@goodfellow2015explaining, p. 3]` |

You can also add the citation without the quote, or cite from a highlight or from a card in the Research Library. If your draft cites with `\citep`, `\parencite` or `\autocite`, Circe does too. With the cursor inside `\cite{…}`, the paper is added to the others.

**The .bib file.** Circe uses the one your draft names. If it names none, Circe looks for one nearby, asks if it isn't sure, or starts a `references.bib`, and tells you the line your draft needs. A paper that is in there already keeps its key, and nothing you wrote is changed.

**Overleaf, Word and others.** Choose one of the **Copy** options: for LaTeX, as text, the full reference, or the BibTeX entry.

**Check new entries.** Authors, year and venue are read from the first page of the PDF, so they can be wrong or incomplete. **Get the details online** asks for the registered ones instead. It sends only the paper's DOI or arXiv number to doi.org or, if the PDF has neither, its title to crossref.org. Circe never does this by itself.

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
- Highlights, drawings, text and sticky notes also show up in other PDF readers. The notebook is stored in the PDF too, but only Circe shows it.
- To comment on words without highlighting them, press `V`, select them and choose **Comment**.
- Hidden comments are out of sight, not secret. They are stored in the PDF, so anyone you send it to can find them. Delete them first if they are private. Comments on highlights and drawings are visible in other PDF readers.
- In other readers, sticky notes and text on the page leave out emoji and show `?` for non-Latin letters. The full text is still in the comment that belongs to it.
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
