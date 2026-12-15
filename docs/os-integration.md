# Open papers from Finder

## Open a folder

Drag the paper folder onto Simpleafy in the Dock, or press ⇧⌘O in the app. The files stay in place. Pick the main document when prompted.

To add a Finder shortcut, open **Settings → General → System integration** and click **Install** next to **Finder Quick Actions**. Right-click a folder in Finder and choose **Services → Open in Simpleafy**. To show it under **Quick Actions**, select **Quick Actions → Customize** and turn on **Open in Simpleafy**.

If you move the app and the shortcut stops working, choose **Repair** in System integration.

## Open a LaTeX file

In **System integration**, find **LaTeX files (.tex)**, click **Make default** and confirm in macOS. You can also use **Open With → Simpleafy** in Finder for a single file.

Opening a file opens its enclosing project and selects the file in a tab. To open a multi-file paper from scratch, select the folder containing the root document so the bibliography and figures are in the project.

## Work in two windows

Use ⌘K → **Open folder in new window…** or right-click a library project and choose **Open in new window**. If the project is already open, Simpleafy brings its window forward.

From Terminal, pass a path to the desktop app. For example, run this from the project folder.

```bash
open -a Simpleafy .
```

[User guide](README.md) · [Project library](ProjectLibrary.md) · [Terminal command](cli.md)
