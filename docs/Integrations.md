# Sync between Macs

Open **Settings → Integrations → Cloud Sync** on both Macs. Use the same Dropbox account or the same S3 bucket and key prefix on both.

## Connect storage

1. Choose a provider.
   - **Dropbox** opens a browser for authorization. If the browser does not return to Simpleafy, click **Paste an authorization code instead** and enter the one-time code.
   - **S3-compatible storage** needs an endpoint URL, region, bucket, access key ID and secret access key. The bucket must support conditional writes. Use the same **Key prefix** on both Macs. The default is `simpleafy`. **Use path-style addressing** is on by default. Turn it off if your server expects the bucket name in the hostname.
2. Give each Mac a different **Device name** so you can tell its conflict copies apart.
3. On the Mac with the paper, turn on **Sync on this computer**. Turn on the project's switch, then click **Sync now** under **Sync preferences**. Wait for **Synced**.
4. On the other Mac, find the project under **Projects** and download it to the library. **Download all** copies cloud-only projects and skips the Recycle Bin.

**Sync automatically** queues changes for about a minute. Before switching Macs, finish any active agent turn and click **Sync now**. The project pauses uploads while the agent writes files and Simpleafy checks its edits. The cloud icon in the project toolbar shows pending transfers and conflicts.

## What travels with the paper

- Library projects, the [shared bibliography](Citations.md#share-references-between-projects) and portable settings sync. To include an external folder, choose **Copy into library** from its library row.
- Git history, build output, local checkpoints, the terminal shell and the default LaTeX engine stay on each Mac. Use a [Git remote](SourceControl.md) for commits and a [checkpoint archive](Checkpoints.md) for saved revisions.
- Check **Skipped files** for links, unsupported names, private files or files larger than 16 GiB. If a figure is missing on the second Mac, check this list on the first one.

## Resolve conflicts

| Message | Action |
| --- | --- |
| Conflict copy | Click **Review**. Compare the versions, then choose **Keep local version** or **Use other device's version**. Save any passages you want from both before choosing. |
| Held to protect deleted files | If you deleted files by mistake on this Mac, choose **Restore local files**. If they vanished from storage, choose the re-upload option for your provider. Confirm deletion only to propagate it to the other copy. |
| Settings differ | Choose the provider's settings, **Keep local settings** or **Decide later**. |
| Access ended | Reconnect the account in **Cloud Sync**. |

## Pause, disconnect or remove

Pause one project with its switch, or turn off **Sync on this computer** to pause this Mac. **Disconnect** removes the saved credentials from the Mac's Keychain and leaves the local and remote files in place. Disconnect before changing providers.

Removing a project from cloud storage deletes the remote copy. If you have a local copy, Simpleafy keeps it and pauses syncing that project. Download a cloud-only project before removing it if you want to keep it.

## Other integrations

- **Overleaf** imports a local copy. To bring in a newer version, [import it again](ProjectLibrary.md#import-a-project).
- **Zotero** supplies references. **Bibliography** controls [online verification](Citations.md#verify-an-entry).
- **Simpleafy MCP** connects [external AI clients](mcp.md) to the open project. The tab is hidden while [Disable AI](AICopilot.md#turn-ai-off) is on.
- Configure [Writing AI and CLI agents](AICopilot.md) in their own Settings sections.

[User guide](README.md) · [Project library](ProjectLibrary.md)
