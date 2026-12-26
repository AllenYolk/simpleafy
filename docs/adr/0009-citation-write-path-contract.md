# 0009 — Clean and verify bibliography changes separately

After an agent edits a bibliography, finish [scope reconciliation](0004-scope-contract-by-post-turn-reconciliation.md) first. Run cleanup on the reconciled files, then verify the resulting records. Verification is read-only. The author can review and undo individual cleanup edits and choose whether to apply a suggested metadata correction.

## Cleanup and freezing

Preserve existing citation keys during automatic cleanup. For a new entry, prefer a Better BibTeX key, a Zotero citation key, then a key from Extra before generating one. When merging duplicates, keep one entry and update references to the removed key. Skip and report citation rewrites in frozen source regions. Cleanup runs after the agent turn and must still respect its scope.

A bibliography freeze persists until the user lifts it. Enforce it in the backend for agent edits and cleanup. An editor-only lock cannot control a process that writes directly to disk. Read-only verification remains available. See the [user guide](../Citations.md#clean-or-freeze-the-bibliography).

## Verification

Try DOI, arXiv ID and then title matching with author information. Compare title, author, year, venue and DOI. Keep evidence about the source, returned fields and disagreements. Cache by entry content hash and source so changing either invalidates the result.

| CLI tier | Meaning |
| --- | --- |
| `consistent` | A record matches without a conflict in the verified fields. The match alone cannot prove identity. |
| `fieldMismatch` | The title matches the work but another verified field differs. |
| `notFound` | An explicit identifier failed to resolve or pointed to a different title, and the title search found no match. |
| `unverified` | Evidence is inconclusive. Report the reason, including network errors, rate limits, incomplete coverage, an unreadable title or ambiguous versions. |

An empty search result alone cannot establish that a work is fictitious. Providers have different coverage and may index a preprint and its published version separately.

The Rust [citation contract](../../crates/simpleafy-core/src/citation_contract.rs) owns the fields and thresholds. Verification uses 0.92 title similarity. Deduplication uses 0.90 and a one-year window. The two decisions have different costs. The frontend consumes the CLI's `tier` field.

Online verification sends identifiers or titles to the lookup services. Keep manuscript files local. When the option is off, report how many entries changed without making verification requests. Do not add a separate search interface or permanent per-entry verification flag.
