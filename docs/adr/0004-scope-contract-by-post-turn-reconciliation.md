# 0004 — Reconcile edits after each agent turn

CLI agents can write directly to disk without asking the ACP client for permission. Reject permission requests that clearly cross the chosen boundary, but never rely on those requests to observe every write.

## Decision

Capture the project before starting a turn. When it finishes, compare the working files with the snapshot by change unit. Keep in-scope changes for individual review. Revert changes outside the scope, including units that cross its boundary, when safe. Report unresolved files instead of overwriting concurrent work. The default scope covers the entire project.

A review card lists reversions and lets the author restore individual edits when the files still match. Tell the agent about reverted changes on its next turn. Interrupted turns need [recovery](../agent-edit-scope.md) before another request. [Cloud sync](0007-restore-single-active-cloud-sync.md) pauses during reconciliation.

## Alternatives and consequences

A shadow project would need a merge step for concurrent edits. Advertising ACP file-writing support would still leave agents free to use their own filesystem access.

An intermediate build can see out-of-scope edits. Scope does not restrict reads or reverse the effects of commands. The pre-turn snapshot is temporary. Use checkpoints and Git for durable history.
