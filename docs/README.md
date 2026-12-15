# Simpleafy user guide

Simpleafy runs on Macs with Apple silicon. Open the disk image, drag **Simpleafy** to **Applications**, then launch it from there. For a source checkout, follow [Build from source](../README.md#build-from-source).

## Compile your first PDF

1. In the library, click **New project** (the **+** button). Choose **New project** in the dialog, name it `First draft`, then click **Create project**.
2. Open `main.tex` and replace the starter text with this example.

   ```tex
   \documentclass{article}
   \begin{document}
   \section{Results}\label{sec:results}
   The error fell from 12\% to 8\%.
   See Section~\ref{sec:results}.
   \end{document}
   ```

3. Press ⌘Enter to compile. The bundled compiler downloads missing packages on first use. Look for **1 Results** and **See Section 1.** in the PDF.
4. Change `8\%` to `7\%` and press ⌘Enter again. Check that the PDF shows 7%. If the build fails, open **Logs** in the preview and fix the first error.
5. Press ⌘K, choose **Export PDF…** and pick a destination outside the project.

For an existing paper, press ⇧⌘O and choose the folder containing the root file, bibliography and figures. If the wrong file compiles, right-click the root `.tex` file in the Explorer and choose **Set as main document**. See [compile targets](CompilationEngines.md) for projects with several documents.

## Work on your manuscript

| Task | Guide |
| --- | --- |
| Import a ZIP, Git repository, arXiv paper or Overleaf project | [Project library](ProjectLibrary.md) |
| Open files from Finder, arrange panes or search across files | [Finder](os-integration.md) · [Workspace](General.md) |
| Edit equations, insert figures, proofread or use snippets | [Editor](Editor.md) · [Keyboard shortcuts](KeyboardShortcuts.md) |
| Add references, check metadata or freeze a bibliography | [Citations and Zotero](Citations.md) |
| Rewrite a selection or ask an agent to edit a section | [Writing with AI](AICopilot.md) · [Edit scope and permissions](agent-edit-scope.md) |
| Choose a model or use a research skill | [Models](ai-model-catalog.md) · [Skills](Skills.md) |
| Select a compiler, install packages or jump between source and PDF | [Compilation](CompilationEngines.md) · [Downloads](download-sources.md) · [PDF preview](PDFPreview.md) |
| Restore a draft or compare two versions | [Checkpoints](Checkpoints.md) · [Git and Diff PDF](SourceControl.md) |
| Continue on a second Mac | [Cloud sync and integrations](Integrations.md) |
| Check anonymity, page limits and files for submission | [Preflight](Preflight.md) · [Export](Export.md) |
| Run commands or connect an external AI client | [CLI](cli.md) · [MCP](mcp.md) |

## Get help

Open **Settings → Help & About → Learn** to return to this guide. See [Troubleshooting](features.md) for missing packages, stale PDFs, unresolved citations and file recovery. The [developer index](developer/README.md) covers builds and architecture.
