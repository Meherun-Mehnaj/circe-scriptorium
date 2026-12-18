# What's new

## 1.5.2

**Smoother writing in the notebook**
- The formatting bar only appears when you select words, and it floats just above them. It no longer gets in the way while you type.
- Press `Backspace` in an empty cell to remove it and carry on at the end of the cell above. A cell you empty and then leave disappears, and Undo brings it back.
- Press `↑` on the first line or `↓` on the last line of a cell to move to the next cell.
- Clicking the space between cells no longer makes a new cell. Clicking below the last cell does, unless an empty one is already there.
- Shortcuts: type `# ` to `#### ` for headings, `- ` for a bulleted list, or `1. ` for a numbered list.
- More colors: 16 text colors and 16 highlight colors, plus **Custom…** to pick any color you like.

## 1.5.1

- Pasting into the notebook works again. Pasted text keeps its line breaks, and Ctrl+Z takes the whole paste back in one step.

## 1.5.0

**Format your notebook**
- Select words in the notebook and make them bold, italic, underlined or struck through, give them a color, or highlight them. Turn a line into a heading (four sizes), a bulleted list or a numbered list.
- A small bar appears when you select words. `Ctrl+B`, `Ctrl+I` and `Ctrl+U` work too.
- You see the formatting as you type. Underneath it is kept as Markdown, so an exported notebook keeps it, and the Research Library shows it on your cards.
- Text you paste comes in as plain words, so it matches the rest of your note.

## 1.4.0

**Text on the page**
- Press `W`, or the T button, click anywhere on the page and type. The words go right onto the page, without a note around them. Click somewhere else or press `Esc` when you're done.
- Any color or gradient, and any size. Click the text to move, resize or turn it, and click it again to change the words.
- It is saved as ordinary PDF text, so other PDF readers show it too.

**Sticky notes you can handle**
- Drag a note to move it. This now works with the highlighter and the notebook tool too, not only with Select.
- Drag a corner to make a note bigger or smaller, and the round knob to turn it. Hold `Shift` to turn in steps. Drawings have the same handles.
- The note tool puts down one note and then goes back to Select, so the next click doesn't leave another one.

**Add a paper from a link**
- Paste an arXiv link, a DOI, the page of a paper or a link to a PDF, and Circe downloads it into your folder, with a tidy name. Use **+ Paper from a link** in the Research Library, or press `F1` and run **Circe: Add a Paper from a Link**.
- When a publisher doesn't give out the PDF, Circe looks for an open copy, and tells you if it used one.
- If you have the paper already, Circe opens that one instead.

## 1.3.0

**Cite while you write**
- Select a sentence in a PDF and choose **Cite**. Circe puts the quote, the citation and the page into your LaTeX or Markdown draft, and adds the paper to your `.bib` file.
- A paper that is in your `.bib` file already keeps its key and isn't added twice.
- Writing in Overleaf or Word? Copy the quote with its citation, the reference, or the BibTeX entry instead.
- **Cite** is also on highlights and on the cards in the Research Library.
- Authors, year, venue and page number are read from the PDF. If you want, Circe can get the registered details from doi.org or crossref.org. It only goes online when you choose that.

## 1.2.2

- The Circe page now shows it in action: drawing and sticky notes, the notebook, and the Research Library. Nothing changed in the extension itself.

## 1.2.1

- Put the toolbar away with the small arrow under it, or press `U`. Click the arrow again to bring it back.
- The fit button switches between fitting the width and showing the whole page. Before, it did nothing when the width already fitted.

## 1.2.0

**For research**
- **Where and how:** click an arrow on the map to see every sentence in which one paper cites the other, with its page. Click a sentence and the PDF opens beside the map with it lit up.
- **Gaps:** which paper says what an earlier one couldn't do, and how it solves that. You can filter, dismiss and export them.
- **Overview:** a paper's main idea, method, results, limits and data in its own sentences, beside the PDF and on the map.
- **Connect papers:** after the first time, new PDFs are connected by themselves. Arrows you delete stay deleted.
- The map is no longer saved in your paper folder. If a folder already has a `circe-map.json`, it is still used.
- If the map changes in another window or through a `git pull`, quick edits here no longer overwrite it.

**For reading**
- **Hidden comments:** comment on any words without highlighting them. Comments stay out of sight until you press `M`.
- Sticky notes start plain. Stickers are there when you want them, under **+ Stickers**.
- What you type right after opening a note or comment is no longer lost.

## 1.1.2

- The name is now simply Circe.

## 1.1.1

- A new icon: a magic wand.

## 1.1.0

- First version on the Marketplace: highlighters, pens, themed tape and sticky notes, a notebook beside the PDF, screenshots, math, cards, a reading timeline and the Research Library.
