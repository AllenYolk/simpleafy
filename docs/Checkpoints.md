# Recover a draft with checkpoints

Press ⌘K and choose **Checkpoints**, or open **More actions → Versioning** in the toolbar. The timeline shows the newest checkpoint first. **Current** marks the last version saved or restored. You can have newer edits in the editor.

## Compare and restore

1. Choose a checkpoint by its date, label or version number. Use **Show files** to check that it contains the files you need.
2. Click **Compare** to see what changed since that version. To compare two saved drafts, choose **Compare with another checkpoint**. **Diff PDF** shows the changes against your working copy in a [marked-up PDF](SourceControl.md#compare-revisions).
3. Click **Restore** and confirm. Then compile to check the result.

**Restore** overwrites your copies of the saved files and brings back any you deleted. Files marked **Not stored** stay as they are. Unsaved edits and every change made since the checkpoint are discarded from your files, and the confirmation says so before you restore.

Before it overwrites anything, Simpleafy saves a checkpoint of your current files, labelled **Before restore**, so you can get them back by restoring that checkpoint. When your files already match a checkpoint, no extra one is saved. If the checkpoint of your current files cannot be saved, Simpleafy does not restore and leaves your files untouched.

If you added `figures/plot.pdf` after the checkpoint, restoring the checkpoint keeps that file. [Git's Restore version](SourceControl.md#restore-a-git-version) removes tracked files added later.

To recover a PDF that appears in **Show files**, click **Save PDF**. Build output under `.simpleafy/` is excluded. To recreate an old build, restore its sources and compile them.

## Save a version

By default, Simpleafy saves a checkpoint after a successful compile when the files change. Returning to an existing version marks that checkpoint current again. Use the pencil to label a milestone such as `Submitted draft`.

**Settings → Data Storage** has separate switches for **Save a checkpoint after each successful compile** and **Show a notice when a checkpoint cannot be saved**. A PDF can build successfully even if the checkpoint fails.

Checkpoints include project files beyond those the paper uses. They skip Git history, Simpleafy's internal files, dependency folders and generated caches.

For a folder opened in place, Simpleafy also skips hidden folders, build directories, symbolic links, cloud-only files and files over 25 MiB. The main document and recorded latexmk inputs can exceed the size cutoff. Capture pauses above 5,000 files or 512 MiB. Check the notice for skipped paths, available space or names that collide, then compile again after fixing the problem.

## Back up the history

Checkpoints stay on this Mac. A [source ZIP](Export.md#send-the-latex-source) contains the paper's files. To keep the revision history too, export a checkpoint archive.

1. Open **Advanced → Archive** and enter a password of at least eight characters. Keep the password separately. Simpleafy does not save it.
2. Choose **Export** to save a `.simpleafy-checkpoints` file.
3. To recover this project's history, enter the password and choose **Import**. Archives belong to the project that created them. Import adds checkpoints to the timeline. Use **Restore** to apply one.

## Free space

Open **Advanced → Maintenance**. **Keep latest** deletes every checkpoint except the newest and the one marked **Current**. **Reset** permanently deletes all checkpoints and leaves your working files unchanged.

Moving a project to the [Recycle Bin](ProjectLibrary.md#remove-or-recover-a-project) keeps its checkpoints. Permanently deleting it removes them. A fork starts with an empty checkpoint history.

[User guide](README.md) · [Git](SourceControl.md) · [Cloud sync](Integrations.md)
