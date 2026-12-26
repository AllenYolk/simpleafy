# Workspace

## Find commands and text

Press ⌘K in the editor to open the command palette. Leave the field empty to browse commands, or type part of a command, project file path, or section title. Once the outline is ready, **Sections** lists headings across the current document, including its subfiles. Use the path and line number to tell repeated headings apart. Press ↑ or ↓ to select a result, Return to open it, or Esc to go back without moving. Press ⌘, to open Settings.

Use ⌘F for the current file. Press ⇧⌘F to search across files. In the Search panel, try `"loss curve" path:sections ext:tex -draft` to find the phrase in LaTeX files under `sections` and exclude matches for `draft`.

Choose **Best match** to rank results or **Exact text** to match a literal phrase. A capital letter makes an exact search case-sensitive. Use **Regular expression** for a pattern and **Fuzzy** for file paths. For a title or folder name, use the [project library search](ProjectLibrary.md#find-a-manuscript).

A file that is a symbolic link is listed in the Explorer with a link mark, and its tooltip names what it points to. Simpleafy searches a link whose target is inside the project and marks the hits as **Symbolic link**. It does not search a link that points outside the project or to a file that does not exist.

## Symbolic links

Simpleafy never replaces a symbolic link with a regular file, and never saves through a link to a file. A link is shown as a read-only row: you can open a link to a file to read it, and the editor says which file it points to. Saving is refused with a message that names the link and its target, so the link and the file it points to stay as they are. Edit the file the link points to instead.

A file inside a folder that is a symbolic link to another folder in the project is saved in the folder it points to, and the link stays.

Simpleafy also leaves links out of [checkpoints](Checkpoints.md), [ZIP exports](Export.md) and [cloud sync](Integrations.md), and each of those says so.

## Arrange the workspace

- Drag a pane by its grip or an empty part of its header. Press ⌥⌘P to hide or show the PDF preview.
- To keep an arrangement, run **Save current layout** from the command palette and give it a name. Search the palette for that name to apply it.
- To leave Zen mode, press Esc twice in quick succession.
- The bottom of the sidebar shows the language service name when it is ready. Open **More actions → Project info** for setup prompts or startup errors.
- Choose the app theme in **Settings → Appearance**. **System** follows macOS. The PDF preview has its own color controls.

## Save and resolve outside edits

Simpleafy saves your edits automatically. If another program changes a file while you have unsaved edits, click **Compare** in the banner. **Keep mine** keeps the editor version. **Reload** discards the unsaved edits and reads the file from disk.

If a save fails, a notice names the file and the reason, and Simpleafy keeps trying. While your edits are unsaved because a save failed, Simpleafy stays open and asks before it quits.

To recover an earlier draft, open [Checkpoints](Checkpoints.md) or [Git history](SourceControl.md). The total word count appears below the source editor. Select a passage to see its count alongside the total, or click the count for a quick breakdown by file. Open **More actions → Project info** or run **Word count** from the command palette for the full document statistics and language tools. Compare manuscripts in the [project library](ProjectLibrary.md).

## Use the terminal

Press Control and the backtick key to toggle the terminal. Right-click a folder in the Explorer and choose **Open in terminal** to start a shell there. Drag files into the terminal to insert their paths.

Double-click a tab to rename it. Right-click for color and close actions. Hiding the terminal panel keeps its programs running. ⌘F searches its output and ⌘K clears it. Click back in the editor before using ⌘K for commands.

Choose a shell in **Settings → Appearance → Terminal**. Open a new terminal to use the new shell. A terminal opened before you trusted a folder keeps its restrictions until you reopen it.

[User guide](README.md) · [Editor](Editor.md) · [Keyboard shortcuts](KeyboardShortcuts.md) · [CLI](cli.md)
