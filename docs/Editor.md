# Write and edit LaTeX

## Insert a figure, table or reference

Open **Insert** above the editor. Choose **Insert figure** to place an image or **Table** to pick the number of rows and columns. Choose **Symbols** to search by name or LaTeX command.

For a cross-reference, place a label after the heading or caption, then refer to its key.

```tex
\section{Methods}\label{sec:methods}
See Section~\ref{sec:methods}.
```

Type `\ref{` and choose a project label from the completion list. For a bibliography entry, use `\cite{` or [type `@` in prose](Citations.md). Press ⌃Space or ⌥Esc to reopen completions.

To add a package, open **More actions** (the sliders icon in the top toolbar) and choose **LaTeX packages**. Check the `\usepackage` line in the main file's preamble. For a missing package on your Mac, see [Install TeX packages](CompilationEngines.md#fix-a-failed-build).

## Navigate and rename

- Press F12 or ⌘-click a reference to go to its definition. Press F2 on a symbol to rename it across the project.
- Open **Outline** in the Explorer to jump to a heading. An empty outline starts collapsed and opens when you add the first heading. Click a section name above the source to jump to a parent heading. Press ⇧⌘J to [find the passage in the PDF](PDFPreview.md#jump-between-the-source-and-pdf).
- Press F8 or ⇧F8 to move between problems. For a compiler error, open **Logs** in the preview.
- In **Settings → Appearance → Editor**, set **When a file moves** to **Ask**, **Always update** or **Never update** to control how Simpleafy updates paths after a move or rename. With **Always update**, a notice names the files it rewrote and every file it could not update.

For additional LaTeX diagnostics, open a `.tex` file and choose **More actions → Project info**. If Simpleafy offers TexLab, click **Set up**, review the download and click **Install TexLab**. BibTeX checks run locally without TexLab.

## Write lists and equations

Press Enter after `\begin{itemize}` to insert the matching `\end{itemize}`. Press Enter on an `\item` line to start the next item, or ⇧Enter to continue the same item on a new line. To wrap existing text in an environment, select it and press ⌥⌘E.

With automatic pairing enabled, type `$` for inline math or a second `$` inside the empty pair for display math. The editor also pairs `\(`, `\[` and sized delimiters such as `\left(`. Backspace between an empty pair removes both sides.

| Type in math | With automatic braces |
| --- | --- |
| `x^10` | `x^{10}` |
| `x_ij` | `x_{ij}` |
| `\sum_i=1^n` | `\sum_{i=1}^n` |

Adjust **Auto-close math**, **Auto-close environments** and **Brace subscripts and superscripts** under **Settings → Appearance → Editor**. These options depend on **Auto-close brackets**. Turn on **Keep operators in subscripts and superscripts** to group `e^x+y` as `e^{x+y}`. Type a space before `+` to end the exponent.

Turn on **Math preview** to see the equation at the cursor. Use ⌘K → **Toggle Fast math** for shortcuts such as `//` to insert a fraction in math.

## Snippets

1. Select a block you reuse, such as a table with a caption. Run **Save selection as snippet** from the command palette (⌘K).
2. Give it a name and a trigger such as `rtab`. Choose how it expands. Under **Make these into fields**, select the parts to fill in each time.
3. Check the preview and click **Save snippet**.
4. Run **Insert snippet** or type the trigger and press Tab for a Tab expansion. Use Tab and ⇧Tab to move between fields. Esc keeps the text and ends field editing.

## Proofreading

In **Settings → General**, turn on **Spellcheck** and select a **Spelling dictionary**. Choosing a language downloads its dictionary if needed. To remove a downloaded pack, open **Settings → Downloads → Dictionaries**. To use a different dictionary for one paper, choose **More actions → Project info → Spell-check language**.

**Grammar & style (Harper)** checks English prose. Select an **English dialect** in General. Choosing a non-English spelling dictionary pauses English grammar checking. Both checks run locally and skip math, comments, URLs and citation keys.

Open an underlined word to apply a suggestion or ignore it for now, in this project or everywhere. **Settings → Dictionary** lists ignored words, dismissed findings and disabled rules. For manuscript-specific conventions, use [Writing style in Preflight](Preflight.md#act-on-findings).

## Exclude generated LaTeX from syntax checks

Place `%begin novalidate` and `%end novalidate` on separate lines around the generated block. Use `%novalidate` on its own line for a whole file. Compiler errors and citation checks still appear.

[User guide](README.md) · [Keyboard shortcuts](KeyboardShortcuts.md) · [Writing with AI](AICopilot.md) · [Workspace](General.md)
