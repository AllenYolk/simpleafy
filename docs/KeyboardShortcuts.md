# Keyboard shortcuts

These are the macOS defaults. ⌘ means Command, ⌥ Option, ⇧ Shift and ⌃ Control. Open **Settings → Keyboard Shortcuts** to see or change your bindings.

## Workspace

| Action | Keys |
| --- | --- |
| Compile | ⌘Enter |
| [Find commands, files and sections](General.md#find-commands-and-text) | ⌘K |
| Search all documents | ⇧⌘F |
| Open a folder | ⇧⌘O |
| Open a new window | ⇧⌘N |
| Open Settings | ⌘, |
| Show the shortcut reference | ⌘/ outside the editor |
| Toggle the sidebar | ⌘B outside the editor |
| Toggle PDF preview | ⌥⌘P |
| Toggle Zen mode | ⌃⇧⌘F |
| Leave Zen mode | Esc twice within half a second |
| Zoom in, zoom out, reset app zoom | ⌘=, ⌘−, ⌘0 |
| Focus the next or previous pane | F6, ⇧F6 |
| Copy the file path or relative path | ⌥⌘C, ⇧⌥⌘C |
| Show the file in Finder | ⌥⌘R |

File commands use the focused Explorer row or the active editor tab. Inside the editor, ⌘B applies bold and ⌘/ toggles a comment. In the terminal, ⌘K clears the screen.

## Editor keys

| Action | Keys |
| --- | --- |
| Save | ⌘S |
| Undo, redo | ⌘Z, ⇧⌘Z |
| Bold, italic | ⌘B, ⌘I |
| Show completions | ⌃Space or ⌥Esc |
| Open the LaTeX insert menu | `/` |
| Wrap selection in an environment | ⌥⌘E |
| Close the current environment | ⌥⌘. |
| Continue an `\item`, insert a plain newline | Enter, ⇧Enter |
| Rewrite selected text | ⌘L |
| Suggest changes to a sentence | ⌥⌘L |
| Go to a definition | F12 or ⌘-click |
| Rename a symbol | F2 |
| Next or previous problem | F8, ⇧F8 |
| Go to the matching bracket | ⇧⌘`\` |
| Fold, unfold | ⌥⌘[, ⌥⌘] |
| Fold all, unfold all | ⌃⌥[, ⌃⌥] |

### Lines and selections

| Action | Keys |
| --- | --- |
| Go to a line | ⌃G |
| Select the current line | ⌃L |
| Move a line up or down | ⌥↑, ⌥↓ |
| Copy a line up or down | ⇧⌥↑, ⇧⌥↓ |
| Duplicate a line or selection | ⇧⌘D |
| Delete a line | ⇧⌘K |
| Indent, outdent | ⌘], ⌘[ |
| Reindent selected lines | ⌥⌘`\` |
| Add a cursor | ⌥-click |
| Add a cursor above or below | ⌥⌘↑, ⌥⌘↓ |
| Select a column | ⇧⌥-drag |
| Select the next occurrence | ⌘D |
| Select all occurrences | ⇧⌘L |
| Expand selection | ⌃⇧→ |
| Undo or redo the last cursor change | ⌘U, ⇧⌘U |
| Uppercase, lowercase | ⌃U, ⌃⇧U |

### Find and replace

| Action | Keys |
| --- | --- |
| Show Find, show Replace | ⌘F, ⌥⌘F |
| Use the selection as the search text | ⌘E |
| Next or previous match | ⌘G, ⇧⌘G |
| Toggle case, whole word or regular expression in Find | ⌥⌘C, ⌥⌘W, ⌥⌘R |
| Select all matches in Find | ⌥Enter |
| Replace one match | ⇧⌘1 |
| Replace all from the find bar | ⌥⌘Enter |
| Close Find | Esc |

Use the **Preserve case** button in the replace row to match capitalization.

## PDF preview

Press ⇧⌘J in the editor to show the matching passage in the PDF. Click the passage in the PDF to return to its source. With the preview focused, ⌘F searches the PDF and ⇧⌘R rotates the pages. Esc closes search or the outline.

## Terminal keys

| Action | Keys |
| --- | --- |
| Toggle terminal | ⌃ and the backtick key |
| New terminal | ⌃⇧ and the backtick key |
| Close the active terminal | ⌃⇧W |
| Next or previous terminal | ⌃Page Down, ⌃Page Up |
| Search output | ⌘F |
| Clear the terminal | ⌘K |
| Move by word | ⌥←, ⌥→ |
| Move to line start or end | ⌘←, ⌘→ |
| Delete to line start | ⌘Backspace |

On a US keyboard the backtick key sits left of 1. Other layouts use the same physical key. Set ⇧Enter behavior and **Use Option as Meta** in **Settings → Appearance → Terminal**.

## Keybinding modes

Choose **Default**, **Vim** or **Emacs** under **Settings → Appearance → Editor → Keybindings**. Vim and Emacs take priority for keys they handle. Save with `:w` in Vim or `C-x C-s` in Emacs.

In **Settings → Keyboard Shortcuts**, select a binding and press the new keys. Esc cancels recording. Under **Editor keys**, Backspace clears a binding. Use the row's reset button to restore its default.

## Keyboard and screen reader use

Press Esc then Tab to leave the editor, or use ⌃⇧M to toggle Tab focus mode. ⇧F10 opens the context menu for the focused item outside the terminal. F6 and ⇧F6 move between visible panes.

Screen readers announce the result of a manual compile. For automatic builds, the announcement repeats only when the result changes.

[User guide](README.md) · [Editor](Editor.md) · [PDF preview](PDFPreview.md) · [Terminal](General.md#use-the-terminal)
