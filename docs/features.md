# Troubleshooting

## The PDF still shows my old text

1. Press ⌘Enter. If the preview says **Recompile to update PDF**, the displayed file is from an earlier build.
2. Click **Failed** to open the first error location, or inspect **Logs**. Fix the error and compile again. If the build succeeded but the PDF failed to load, click **Retry viewer**.
3. If a different paper appears, check **Compile options → Compile target** and the `% !TEX root` line in the file you're editing. See [Choose the main document](CompilationEngines.md#choose-the-main-document).

If the preview is out of date, **Export PDF** asks before saving the older copy. Wait for the updated preview before [exporting a submission](Export.md#save-a-submission-pdf).

## A package or class is missing

Find the filename in **Logs**. For a publisher's `.cls` or `.sty` file, check that the file is in the project and the capitalization matches.

For Tectonic, turn off **Settings → General → Offline mode** and compile while connected. For latexmk, install the package in the [selected TeX distribution](CompilationEngines.md#use-a-local-tex-distribution). Changing [download sources](download-sources.md) can help when the package server is unreachable.

## A citation shows a question mark

Check that the key in `\cite{key}` matches the entry in the project's `.bib` file. A reference in Zotero or the shared library still needs to be [added to this project](Citations.md#cite-a-source).

Check which bibliography the main document loads. For BibTeX, compare it with the [working example](Citations.md#try-a-complete-bibtex-example). After changing bibliography styles, run **Compile options → Recompile from scratch**.

## My file changed outside Simpleafy

Click **Compare** in the banner. Save any passages you need from both versions before choosing **Keep mine** or **Reload**. Reload discards unsaved editor changes.

| What happened | Where to recover it |
| --- | --- |
| I overwrote or deleted a file | Open [Checkpoints](Checkpoints.md#compare-and-restore) and check **Show files** before restoring. |
| I discarded a tracked Git change | Look for the text in [Git history](SourceControl.md#compare-revisions) or a checkpoint saved before the discard. |
| I deleted a library project | Go to **Settings → Data Storage → Recycle Bin** and click **Restore**. |
| I moved a folder in Finder | In the [project library](ProjectLibrary.md#remove-or-recover-a-project), choose **Locate** and select the moved folder. |
| Another Mac edited the same file | Open **Cloud Sync** and [review the conflict copy](Integrations.md#resolve-conflicts). |

## A rewrite or agent request won't start

- **⌘L asks for a selection**. Highlight the passage first. For the sentence at the cursor, use ⌥⌘L.
- **AI is turned off**. Turn it back on in **Settings → General → Disable AI**; see [Turn AI off](AICopilot.md#turn-ai-off).
- **No writing model**. Open [Providers and keys](ai-model-catalog.md#connect-a-provider). Check your key or start Ollama and select an installed model.
- **The agent asks for sign-in**. Finish signing in with the [CLI agent](AICopilot.md#connect-a-cli-agent), then click **Reconnect after sign-in**.
- **The scoped text changed**. For a queued message, click **Edit** first. Choose the [scope](agent-edit-scope.md#choose-the-text) again to capture the current text and resend.

## The app crashed

Open **Settings → Help & About**. **Copy Info** copies the app and macOS versions. **Report a crash (attach logs)** opens a GitHub issue draft with your system details, the error message and the end of `app.log` in the URL, with home folder paths, URL credentials and registered secrets replaced. Opening the page sends that text to github.com before you submit. Review the draft, remove anything else private and add the steps that led to the crash before submitting. **Settings → Logs** shows the same log and exports a redacted copy as a zip file.

[User guide](README.md) · [Keyboard shortcuts](KeyboardShortcuts.md) · [MCP connection problems](mcp.md#fix-a-connection)
