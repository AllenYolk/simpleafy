# Export a paper

## Save a submission PDF

1. Press ⌘Enter and wait for the build to finish. Check the title, page count and final edits in the preview.
2. If you see **Recompile to update PDF**, open **Logs** and fix the first error. A failed build can leave the previous PDF on screen.
3. Press ⌘K, choose **Export PDF with history…** and save outside the project folder.

**Export PDF with history…** saves the compiled PDF and records the export in project history. If a new build replaces the PDF while you choose a location, check the preview and try again.

In either preview window, **Save preview PDF (no history)…** saves a copy of the PDF on screen. For an older copy, choose **Save older PDF (no history)…**. Use **Copy output path** to open the build output in another tool.

Both actions ask before writing an older PDF or saving after a failed build. Neither starts a compile.

## Send the LaTeX source

Run **Export source (.zip)…** from the command palette, **More actions** in the top toolbar or the project's library menu. Save the ZIP outside the project folder.

Simpleafy saves pending edits before creating the ZIP. For a read-only folder, the ZIP contains the files on disk. Copy the project into the library first if you need to edit it.

The ZIP includes `.bib`, `.bbl`, styles and figures in the project. It skips `.simpleafy/`, `.git/`, `.DS_Store`, the root `project.json`, symbolic links and build files such as `.aux`, `.log` and `.synctex.gz`. When it leaves out symbolic links, the warning names them.

Check the ZIP for notes, unused figures and old drafts before sharing. For blind review, run [Preflight](Preflight.md).

## Save a figure or an earlier version

| Output | Action |
| --- | --- |
| Figure PNG | In a figure project, click **Download image** in the main preview. This saves page 1 as a PNG at 3× scale. A detached preview saves the PDF. |
| Earlier PDF | Open [Checkpoints](Checkpoints.md) and click **Save PDF** on a checkpoint with a stored PDF. |
| Revision comparison | In [Diff PDF](SourceControl.md), choose **Export Diff PDF**. Use **Export diff.tex** to inspect the generated source when compilation fails. |

[User guide](README.md) · [PDF preview](PDFPreview.md) · [Project library](ProjectLibrary.md)
