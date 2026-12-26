# 0007 — Sync one library with one cloud backend

Large figures and experiment data can be expensive to version in Git. Use optional incremental sync to move a library between Macs while keeping Git and checkpoints for history. This decision supersedes the original exclusion of cloud sync.

## Storage boundaries

- Connect either Dropbox using PKCE or an S3-compatible service such as R2 or MinIO. Disconnect before switching. One backend avoids conflicting remote versions of the same library. Keep credentials and refresh tokens in the system Keychain through `simpleafy-secrets`.
- Sync library projects, shared bibliography and settings. Explicitly copying a linked folder into the library makes it eligible for sync. Opening it in place leaves it out. Exclude build output, internal project state and sensitive credentials.
- Use content hashes and multipart transfers for files up to 16 GiB. Preserve conflicting files as copies and pause large deletions. For conflicting settings, ask the user to keep the local version, take the remote one or decide later. Sync can propagate deletions and cannot replace backups.
- Store shared `library.bib` under `/bibliography/`. The Dropbox cursor covers the backend root. Record the cursor path and rescan when upgrading from a projects-only cursor. Backends without cursors check remote metadata. Reset bibliography hashes and remote versions with the rest of the account state on account changes.

Automatic sync waits at least a minute between cycles and backs off on network errors and rate limits. Manual sync can run immediately. Keep sync controls under **Settings → Integrations → Cloud Sync**. Disconnected accounts should leave the writing workspace quiet.

## Agent turns and local I/O

Suspend a project's sync while a CLI agent is working and until [reconciliation](0004-scope-contract-by-post-turn-reconciliation.md) finishes. If reconciliation fails, times out or leaves an unresolved interruption, keep sync suspended until a clean reconciliation or explicit user action.

1. Take an `IoGuard` through `SyncLease::try_enter_io` for local disk operations only. Never hold it across a network request.
2. On turn entry, `cloud::gate::enter_agent_turn` increments the active count and epoch, invalidating outstanding leases. Wait for `in_flight_io` to drain before taking the baseline snapshot and starting the agent.
3. Recheck the lease before network attempts, retries, multipart completion, manifest publication, remote deletion and timestamp updates.

There is a window between the last active-lease check and sending an HTTP request. A turn can start in that interval. The request can contain only bytes read under the previous guard, before the turn snapshot. Later operations on the invalidated lease stop with `StoreError::Suspended`. Holding the guard during network I/O would make agent startup depend on network latency.

## Alternatives

Git LFS would add storage and quota requirements to ordinary draft transfers. Google Drive would require a separate OAuth configuration. Scheduled archive backups would add another copy without solving sync conflicts. Live collaboration, a hosted account service and notes sync remain outside this decision. Record any change to the backend set in a new decision.
