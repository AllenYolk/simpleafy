# Simpleafy user guide

Simpleafy is an English-language LaTeX editor for Apple silicon Macs running macOS 11 or later. [Build from source](../README.md#build-from-source) to try the current version. The project has no published installer yet.

## First launch

If you started the app with `pnpm tauri dev`, keep the terminal running and skip to [your first PDF](#compile-your-first-pdf). In that mode, the data directory defaults to `~/.simpleafy-dev`. The paths below describe the installed app with default settings.

If you made a [local disk image](development.md#local-ad-hoc-release), open it and drag **Simpleafy** to **Applications**. The local build is not notarized. If macOS cannot verify the developer, only proceed if you trust the source and can verify the build. Follow [Apple's guidance on opening apps](https://support.apple.com/en-us/102445). Stop if macOS reports malware or a damaged app.

You can skip AI setup and cloud sync. For a confidential paper, read [Privacy](Privacy.md) first. When you open an existing folder, autosave writes to the original files.

## Compile your first PDF

If **Welcome to Simpleafy** appears, press Esc or click **Skip** to reach the library. **Show me around** starts a tour. **Open folder** opens an existing manuscript in place.

1. In the library, click **New project** on the empty screen or use the **+** button. Choose **New project** in the dialog, name it `First draft`, then click **Create project**.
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
4. Change `8\%` to `7\%` and press ⌘Enter again. Check that the PDF shows 7%. If the build fails, click **Failed** in the preview to jump to the first error or open **Logs**.
5. Press ⌘K, choose **Export PDF with history…** and pick a destination outside the project.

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
| Check when data leaves your Mac | [Privacy](Privacy.md) |

## Updates, your data and backups

Simpleafy has no automatic updater. For a source checkout, update your branch, reinstall the locked dependencies and refresh both [compiler tools](../README.md#build-from-source) before rebuilding. To replace an installed copy, quit the app first. Back up your data before updating.

Library projects live in `~/.simpleafy/projects`, and the checkpoints of every project live in `~/.simpleafy/checkpoints`. A folder opened in place stays at its original path. Changes are written there.

Local [checkpoints](Checkpoints.md) help undo edits, but they share your Mac with the original files. Keep a separate backup.

- [Cloud sync](Integrations.md) copies library projects to storage you choose. It mirrors changes, including deletions, so it is not a backup.
- [Export a source ZIP](Export.md#send-the-latex-source) or a [checkpoint archive](Checkpoints.md#back-up-the-history) to keep a copy somewhere else.

Back up the data directory and any folders opened in place. For a manual copy, quit Simpleafy first and protect the backup like the original. The data directory includes [encrypted credentials and their key](Privacy.md#local-data-and-credentials). Backing it up alone misses external projects, Keychain entries and some interface preferences.

## Reset and uninstall

Simpleafy keeps projects, settings and saved credentials outside the app, so moving the app to the Trash leaves them on your Mac.

To reset preferences, use **Reset to defaults** in the relevant settings section. Deleted library projects stay in **Settings → Data Storage → Recycle Bin** until permanently removed. Emptying the bin also deletes their checkpoints.

Before deleting anything, back up the projects and checkpoints you want to keep. Remove the optional command and Finder action in Settings while the app is still installed. Then quit Simpleafy and drag it to the Trash. Only remove the data below if you want to erase it.

| What stays behind | Where | How to remove it |
| --- | --- | --- |
| Library projects with their Git history and checkpoints, settings, the app log and encrypted credentials | `~/.simpleafy` | Delete the folder. This cannot be undone. |
| Interface preferences and tour progress | `~/Library/WebKit/io.github.allenyolk.simpleafy` | Delete the folder. Simpleafy stores these in the web view, not in `~/.simpleafy`. |
| Cloud sync tokens that Simpleafy saved in the keychain | Keychain Access, service `io.github.allenyolk.simpleafy` | Delete the entries. |
| Optional TexLab download | `~/Library/Application Support/io.github.allenyolk.simpleafy/language-servers` | Delete the folder. |
| Optional terminal command | `/usr/local/bin/simpleafy`, or `~/.local/bin/simpleafy` when `/usr/local/bin` is not writable | Choose **Remove** next to **Terminal command** in **Settings → General → System integration** before you delete the app, or delete the file. |
| Optional Finder Quick Action | `~/Library/Services/Open in Simpleafy.workflow` | Choose **Remove** next to **Finder Quick Actions** in **Settings → General → System integration**, or delete the workflow. |

If you ran `pnpm tauri dev`, quit it and check `~/.simpleafy-dev` (or your custom `SIMPLEAFY_DATA_DIR`) and `~/Library/WebKit/simpleafy-desktop` separately. Back up any projects there. Removing the checkout alone leaves this data in place.

Folders you opened in place stay where they are. Removing one from the library only disconnects it.

## Licences

Simpleafy is free software under the [GNU Affero General Public License v3 or later](../LICENSE). The app carries that licence text and the notices of the third-party software it bundles, including the modified Biber sidecar. To read them, right-click **Simpleafy** in **Applications**, choose **Show Package Contents**, and open `Contents/Resources/resources/licenses/`.

## Get help

Open **Settings → Help & About → Learn** to return to this guide. See [Troubleshooting](features.md) for missing packages, stale PDFs, unresolved citations and file recovery, and [Privacy](Privacy.md) for what can leave your Mac. The [developer index](developer/README.md) covers builds and architecture.
