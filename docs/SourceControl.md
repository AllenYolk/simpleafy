# Git and revision history

Open **Source Control** in the sidebar to review files, commit changes or share a branch. For automatic snapshots after a successful compile, see [Checkpoints](Checkpoints.md).

## Commit your changes

1. Click a file under **Changes** to inspect the diff. Use the plus button to stage it, or choose **Stage all**.
2. Check **Staged Changes**. Unstage anything you want to keep editing.
3. Enter a commit title and an optional description. Click **Commit** to record the staged changes.

**More commit actions** includes **Amend last commit**, **Commit & Push** and **Commit & Sync**. Amend rewrites the most recent commit.

**Discard changes** removes unstaged edits. For a tracked file it restores the staged version, or the last commit if nothing is staged. For an untracked file it deletes the file. Check the paths before you confirm **Discard all changes**.

### Start a repository

If the panel says **Source Control is not initialized**, click **Initialize Repository**. If Git is missing, run `xcode-select --install` in Terminal, finish installing Apple's command line tools and click **Refresh**.

Simpleafy normally creates a local repository for a new library project. It skips the first **Create project** commit when the files exceed 100 MiB, a filename suggests credentials or Git fails. Review untracked files before staging them. A folder opened in place keeps its existing Git setup.

## Compare revisions

Run ⌘K → **Git history**. In **Graph**, hover over a commit.

- **View commit changes** compares the commit with its parent.
- **Compare with working tree** compares the commit with your current files.
- **Generate Diff PDF** uses `latexdiff` to mark changes in a PDF. If it is missing, install it in your TeX distribution. For a macro conflict, try **Retry in Safe Mode** or **Export diff.tex** to inspect the generated source.
- With **Expand included files** on, a chapter that cannot be read (for example it is not UTF-8) stops the Diff PDF and names the file, instead of showing the chapter as added or deleted. Save the file as UTF-8, or turn the option off to compare the main document only.

Use **Regenerate** after editing the paper. **Export Diff PDF** saves the comparison. **Back to normal preview** returns to the manuscript.

## Restore a Git version

Commit or stash edits you want to keep. Finish any merge and resolve conflicts. In **Graph**, choose **Restore version** on the commit and confirm.

This replaces the tracked files and staging area with the selected version. It removes tracked files added since that commit. The branch stays at its current commit. Review the staged changes and commit them to record the restoration.

## Publish to a remote

1. Create a repository on your Git host or use an existing one. Copy its HTTPS or SSH address without credentials.
2. Open **More Source Control actions → Publish…**. For an existing connection, choose **Change repo**.
3. Enter the **Remote address**. Check your working files and history before clicking **Link and push**.

Publishing stages and commits eligible changes before pushing the branch. It can include files outside your staged selection. Simpleafy skips new files with names such as `.env` or `id_rsa` and flags matching paths in earlier commits. If the warning lists a credential, cancel the push. Deleting it from the latest draft leaves it in earlier commits.

For authentication errors, check the SSH key or Git credential helper for that host. **Unlink** removes the connection to the remote. To bring an existing repository into the library, [clone it](ProjectLibrary.md#import-a-project).

## Work on a branch

Click the branch name to switch branches or choose **Create branch…**. Under **More Source Control actions**, use **Stash changes** to set aside local edits and **Apply latest stash** to bring them back.

Use **Fetch** to update remote history, **Pull** to bring in changes and **Push** to upload commits. For each merge conflict, choose **Use current**, **Use incoming** or edit the file and select **Mark resolved**. Finish with **Complete merge** or cancel with **Abort merge**.

[User guide](README.md) · [Checkpoints](Checkpoints.md) · [Export](Export.md)
