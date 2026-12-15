# Limit an agent's edits

Open the [agent panel](AICopilot.md#connect-a-cli-agent) in a project. Choose a scope above the message box before sending. **Project** is the default.

## Choose the text

| Scope | Which edits Simpleafy keeps |
| --- | --- |
| Selection | The highlighted source. Select more than whitespace. |
| Section | The current heading, its text and its subsections, up to the next heading at the same or a higher level, `\end{document}` or the end of the file. |
| File | The open project file, including an empty file. |
| Project | Files across the project, subject to project permissions and bibliography locks. |

**Section** uses the cursor or the start of the selection. If it is unavailable, place the cursor inside the section and wait for the outline to update. A scope inside one file excludes files it includes with `\input` or `\include`.

Click the file and line label to see the captured range. Moving the cursor keeps that range. Click the same scope again to capture a new one. **Project** clears the restriction.

If the text changes before you send, capture the scope again.

Queued messages keep their original scope. A change to the captured text pauses the queue. Click **Edit** on the failed message, choose the scope again and send. **Send again** retries the original range.

## Review changes

The editor shades the area outside a narrow scope. A CLI agent writes directly to disk, so a compile during the turn can include temporary changes in that area. Wait for the turn to finish before compiling a submission copy.

When a turn ends, including after cancellation or an error, Simpleafy compares the files with their starting versions. It reverts edits outside the selected scope. If one change crosses the boundary, the entire change is reverted. Insertions at either edge are allowed.

- **Review** shows the edits already on disk. **Accept** keeps a change or reapplies one you rejected. **Reject** reverses it. If you edit the passage again, Simpleafy leaves your version in place.
- **Out-of-scope reverted** lists changes that Simpleafy reversed. Inspect the diff and choose **Restore** to keep a change when the file still matches.
- **Out-of-scope reconciliation issue** lists files Simpleafy could not safely restore. Compare each named file with [Git history](SourceControl.md) or a [checkpoint](Checkpoints.md) before continuing. Concurrent edits can leave changes on disk.

## Control execution permissions

The agent's mode controls which operations require confirmation. The edit scope controls which source changes Simpleafy keeps. With **Full access**, the agent can run commands, use the network and change files outside the project without asking again. Restoring project files cannot undo those actions.

When you select **Full access** in a trusted project, choose **Allow for this session** or **Remember for this project** in the confirmation dialog. The remembered grant applies to that agent, project and Mac. Switching back to a normal mode clears the grant. Revoking folder trust clears access and disconnects the session.

[User guide](README.md) · [Writing with AI](AICopilot.md) · [Freeze bibliography files](Citations.md#clean-or-freeze-the-bibliography)
