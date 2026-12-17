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

The line under the scope bar says that the agent writes to disk on its own and that Simpleafy does not block its writes. While a turn runs it also counts the files that turn's tool calls have touched, from the paths they name in their locations and diffs. A tool call that only reads a file counts too, and a change the agent makes without naming the file, such as a shell command, does not. Simpleafy compares the project with the scope when the turn ends.

Simpleafy needs the starting version of the file you scoped. A file elsewhere in the project that it cannot snapshot, such as a symbolic link, an online-only cloud file, a file over 25 MB or an unreadable file, does not stop the request. If the turn changes such a file, it is listed under **Out-of-scope reconciliation issue**.

Queued messages keep their original scope. A change to the captured text pauses the queue. Click **Edit** on the failed message, choose the scope again and send. **Send again** retries the original range.

## Review changes

The editor shades the area outside a narrow scope. A CLI agent writes directly to disk, so a compile during the turn can include temporary changes in that area. Wait for the turn to finish before compiling a submission copy.

When a turn ends, including after cancellation or an error, Simpleafy compares the files with their starting versions. It reverts edits outside the selected scope. If one change crosses the boundary, the entire change is reverted. Insertions at either edge are allowed.

- **Review** shows the edits already on disk. **Accept** keeps a change or reapplies one you rejected. **Reject** reverses it. If you edit the passage again, Simpleafy leaves your version in place.
- **Out-of-scope reverted** lists changes that Simpleafy reversed. Inspect the diff and choose **Restore** to keep a change when the file still matches.
- **Out-of-scope reconciliation issue** lists files Simpleafy could not safely restore. Compare each named file with [Git history](SourceControl.md) or a [checkpoint](Checkpoints.md) before continuing. Concurrent edits can leave changes on disk.

Cloud sync stays paused for the project while such files remain, and the top bar's cloud menu says so. Review the files, then choose **Resume sync** there to upload the project as it is. A later scoped turn that reconciles cleanly lifts the pause on its own.

## Interrupted turns

A turn is on record from the moment it starts until its review has run. If Simpleafy closes, crashes or loses power in between, the next launch finds the record, compares the project with the turn's starting versions and reverts the out-of-scope edits it can prove were the turn's own. You get the usual review card in the agent panel, and a new turn waits, until you close the interrupted turn with **Done**.

Simpleafy cannot revert a file that changed after it last saw the turn write it, or that Simpleafy itself wrote during the turn, because it cannot tell the turn's edits from yours. Such a file is listed in the agent panel with **Restore** and **Keep**:

- **Restore** undoes the turn's own edits to that file and leaves edits made after the interruption in place. A passage you rewrote yourself is left alone.
- **Keep** leaves the file as it is and marks it resolved.

**Restore** is unavailable for a file the turn added, for a file Simpleafy never saw the turn write, for a file Simpleafy wrote during the turn, and for a file the comparison could not read or keep. Compare such a file with [Git history](SourceControl.md) or a [checkpoint](Checkpoints.md) before continuing. If the turn's snapshot is gone, or its changes could not be compared with the project, Simpleafy says so and the turn waits for **Dismiss**.

Cloud sync stays paused for the project, and resuming it is refused, while an interrupted turn has edits Simpleafy could not revert or files it left for you. Once only the review is outstanding, sync runs as it does for any turn you have not reviewed yet.

Recovery restores a frozen bibliography the way a finished turn does. It does not run the automatic reference cleanup for a bibliography that is not frozen: the turn's `.bib` changes stay as the agent left them until you run **Clean reference library** in the Citations sidebar, or until the next finished turn cleans the file.

## Control execution permissions

The agent's mode controls which operations require confirmation. The edit scope controls which source changes Simpleafy keeps. With **Full access**, the agent can run commands, use the network and change files outside the project without asking again. Restoring project files cannot undo those actions.

When you select **Full access** in a trusted project, choose **Allow for this session** or **Remember for this project** in the confirmation dialog. The remembered grant applies to that agent, project and Mac. Switching back to a normal mode clears the grant. Revoking folder trust clears access and disconnects the session.

A permission request waits 30 minutes for an answer. A request that is not answered by then expires: Simpleafy answers it as cancelled, stops the turn and says so in the timeline. The turn's changes still go through reconciliation, so nothing the agent wrote is left unreviewed. Start a new turn to continue.

[User guide](README.md) · [Writing with AI](AICopilot.md) · [Freeze bibliography files](Citations.md#clean-or-freeze-the-bibliography)
