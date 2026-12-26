# Read and annotate a PDF

Press ⌘Enter to compile. Press ⌥⌘P to show or hide the preview. In a narrow pane, look under **More preview controls** for buttons that no longer fit.

## Jump between the source and PDF

- **Source to PDF**. Put the cursor in your source and press ⇧⌘J or choose **Go to PDF (SyncTeX)** from the command palette. The preview highlights the matching passage.
- **PDF to source**. Click a passage once to open the corresponding file and line. Drag to select text. Links and annotation badges keep their own actions.

SyncTeX uses the last successful build. Simpleafy adjusts jumps for nearby edits. If a jump lands in the wrong paragraph after a large change, compile again.

When a jump cannot be made, Simpleafy says why and what to do instead: compile again after a large change, click on typeset text, or open a source file first.

## Read and search

| Task | Action |
| --- | --- |
| Find a passage | Focus the preview, press ⌘F and type the text. Esc closes search. |
| Go to a page or section | Enter a page number or choose a heading in **Document outline**. |
| Compare facing pages | Select **Two-page view**. |
| Resize a page | Pinch on the trackpad or choose **Fit to width**, **Fit to height** or a zoom percentage. |
| Rotate pages | Press ⇧⌘R with the preview focused. |
| Read on a second display | Choose **Open preview in a new window**. |

**Invert PDF preview colors** changes how the page looks on screen. Choose colors and theme behavior in **Settings → Appearance → PDF Preview**. Exported PDFs keep their original colors.

## Mark a passage or figure

In the main window of a document project, drag over PDF text and choose **Comment**, **Delete**, **Replace** or **Insert**. For an equation or figure, turn on **Annotate a region** and drag a box around it. These actions create annotations and leave the LaTeX source unchanged.

Open **Annotations** to edit a note or mark it resolved. If a paragraph moved after a build, choose **Place again**, select the new passage and click **Place here**.

**Send to assistant** attaches the annotations to a draft message. Add instructions, send the message and [review the resulting edits](AICopilot.md). The annotation tools are in the main document preview. Detached windows and figure projects omit them.

## Check which version you see

After a successful build, the time beside **Logs** shows how long compilation took. A warning triangle means the build has warnings. Select **Failed** to find the first error, or the clock icon to update an older preview.

The preview can keep the last good PDF while you edit or after a failed build. **Recompile to update PDF** and **Stale · non-current preview** mean the displayed file is out of date. Press ⌘Enter and check **Logs** before [exporting](Export.md).

If the preview is blank after a target change, compile the [selected document](CompilationEngines.md#choose-the-main-document). If the build succeeded and the viewer failed to load the file, click **Retry viewer**.

[User guide](README.md) · [Keyboard shortcuts](KeyboardShortcuts.md) · [Troubleshooting](features.md)
