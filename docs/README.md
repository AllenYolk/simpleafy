# Simpleafy user guide

Simpleafy runs on Macs with Apple silicon with macOS 11 or later. Open the disk image, drag **Simpleafy** to **Applications**, then launch it from there. For a source checkout, follow [Build from source](../README.md#build-from-source).

## First launch

Simpleafy is not notarized by Apple yet, so macOS asks you to confirm that you trust it the first time you open it. The alert says that the developer cannot be verified, or that Apple could not check the app for malicious software. The exact wording depends on your macOS version.

1. Click **Cancel** in the alert. Keep the app in **Applications**.
2. Open **System Settings → Privacy & Security** and scroll down to **Security**. On macOS 11 or 12, open **System Preferences → Security & Privacy → General** instead.
3. Click **Open Anyway** next to Simpleafy, then click **Open** in the alert that returns.

macOS remembers the choice, so later launches open Simpleafy directly. **Open Anyway** appears only after you have tried to open the app, so launch it once more if you do not see the button. [Apple's guide to opening apps](https://support.apple.com/en-us/102445) describes the same steps.

When Simpleafy is signed with a Developer ID and notarized, this alert no longer appears.

If Simpleafy starts on a Mac it cannot run on, for example an Intel build or a Mac older than macOS 11, it shows an alert that names the requirement. A Mac that cannot run an Apple silicon app at all is stopped by macOS before Simpleafy starts.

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
| See what can leave your Mac and what never does | [Privacy](Privacy.md) |

## Updates, your data and backups

Simpleafy does not update itself. There is no updater and no background download. To update, install a newer build over the one in **Applications**. Your projects, settings and checkpoints stay where they are.

Library projects live in `~/.simpleafy/projects`, and the checkpoints of every project live in `~/.simpleafy/checkpoints`. A folder you opened in place stays where it is. Simpleafy only remembers it.

Nothing is backed up automatically. Simpleafy does not copy a project anywhere unless you ask it to:

- [Cloud sync](Integrations.md) copies library projects to storage you choose. It mirrors changes, including deletions, so it is not a backup.
- [Export a source ZIP](Export.md#send-the-latex-source) or a [checkpoint archive](Checkpoints.md#back-up-the-history) to keep a copy somewhere else.

Use Time Machine, or copy `~/.simpleafy` yourself, if you want a backup of everything Simpleafy keeps. Back up every folder you opened in place as well. Those files live outside `~/.simpleafy`, and checkpoints skip some of them.

## Reset and uninstall

Simpleafy keeps projects, settings and saved credentials outside the app, so moving the app to the Trash leaves them on your Mac.

To start over while keeping the app, open **Settings → Data Storage** and empty the **Recycle Bin**, then use **Reset to defaults** in each settings section you want to clear. Deleting a library project only moves it to the Recycle Bin until you empty it.

To remove Simpleafy completely, quit the app, drag it to the Trash, then delete what it left behind:

| What stays behind | Where | How to remove it |
| --- | --- | --- |
| Library projects with their Git history and checkpoints, settings, the app log and encrypted credentials | `~/.simpleafy` | Delete the folder. This cannot be undone. |
| Interface preferences and tour progress | `~/Library/WebKit/io.github.allenyolk.simpleafy` | Delete the folder. Simpleafy stores these in the web view, not in `~/.simpleafy`. |
| Cloud sync tokens that Simpleafy saved in the keychain | Keychain Access, service `io.github.allenyolk.simpleafy` | Delete the entries. |
| Optional TexLab download | `~/Library/Application Support/io.github.allenyolk.simpleafy/language-servers` | Delete the folder. |
| Optional terminal command | `/usr/local/bin/simpleafy`, or `~/.local/bin/simpleafy` when `/usr/local/bin` is not writable | Choose **Remove** next to **Terminal command** in **Settings → General → System integration** before you delete the app, or delete the file. |
| Optional Finder Quick Action | `~/Library/Services/Open in Simpleafy.workflow` | Choose **Remove** next to **Finder Quick Actions** in **Settings → General → System integration**, or delete the workflow. |

Folders you opened in place stay where they are. Removing one from the library only disconnects it.

## Licences

Simpleafy is free software under the [GNU Affero General Public License v3 or later](../LICENSE). The app carries that licence text and the notices of the third-party software it bundles, including the modified Biber sidecar. To read them, right-click **Simpleafy** in **Applications**, choose **Show Package Contents**, and open `Contents/Resources/resources/licenses/`.

## Get help

Open **Settings → Help & About → Learn** to return to this guide. See [Troubleshooting](features.md) for missing packages, stale PDFs, unresolved citations and file recovery, and [Privacy](Privacy.md) for what can leave your Mac. The [developer index](developer/README.md) covers builds and architecture.
