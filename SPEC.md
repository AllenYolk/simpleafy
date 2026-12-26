# Simpleafy product scope

Simpleafy is a desktop LaTeX workspace for a single author on an Apple silicon Mac. A manuscript is a set of local files. Editing a folder opened in place changes those files directly. The app works without an account, an AI provider or a sync service. The first build can download missing TeX resources.

For implementation work, start with the [glossary](GLOSSARY.md) and [architecture](docs/architecture.md). The current [architecture decisions](docs/adr/) take precedence over this overview.

## Writing and review

| Task | Entry point | What changes |
| --- | --- | --- |
| Revise a sentence | Sentence suggestions or annotation only | Review the restatement first. Suggestions require a choice. Annotations identify problems without proposing replacements. |
| Rewrite a passage | Select text and press ⌘L | Compare a replacement in place. Accepting it changes the source. The local comparison flags changes to numbers, units, citations, references and formulas. |
| Edit across files | CLI agent in the Agent panel | The agent writes to disk. Simpleafy reconciles changes at the end of the turn and lets the author review individual changes. |

The timeline groups these operations by turn. Opening an older suggestion checks its source anchor. If the text has changed, the app warns and opens the file without applying the old suggestion. [Writing AI](docs/AICopilot.md) uses a single text request. Inline completion and the manual, read-only consistency check require a direct provider. See [ADR-0003](docs/adr/0003-cli-agents-plus-thin-writing-channel.md).

### Edit scope

A turn defaults to the whole project. A narrower scope captures the selection, section or file at the time of the request. A section includes its heading and subsections in the same file. It does not follow `\input`. A stale range must be selected again. The author's stated intent guides the agent but does not change the scope.

Simpleafy rejects identifiable out-of-scope permission requests where possible. It snapshots the project before the turn and reconciles changes after success, cancellation or failure. A change that crosses the boundary is reverted as a unit when safe. The review card lists reversions and unresolved files, including conflicts with concurrent edits. In-scope edits remain on disk unless the author rejects them.

An agent can write before reconciliation. A concurrent build can see those writes. Scope does not limit reads or command execution, and restoring a file cannot undo external side effects. See [permissions and recovery](docs/agent-edit-scope.md) and [ADR-0004](docs/adr/0004-scope-contract-by-post-turn-reconciliation.md).

## Product boundaries

- **Editor and compiler.** CodeMirror source editing, file and section search, outline, proofreading, optional TexLab, path updates on move, terminal and Git. Use bundled Tectonic and Biber or a local TeX installation. Builds feed diagnostics, PDF preview, bidirectional SyncTeX and latexdiff.
- **Bibliography and submission.** Cite from project bibliographies, the shared library or Zotero. Freezing bibliographies blocks edits while allowing verification. After agent changes, cleanup precedes verification. Existing entries keep their keys. Out-of-scope citation rewrites are reported and skipped. See [ADR-0009](docs/adr/0009-citation-write-path-contract.md). [Preflight](docs/Preflight.md) covers references, assets, fonts, anonymity and venue requirements.
- **Projects and recovery.** Start a blank project, open a folder or import a copy. Overleaf is [import only](docs/adr/0005-keep-a-trimmed-simpleafy-online.md). [Checkpoints](docs/Checkpoints.md) and Git provide long-term history. The pre-turn snapshot serves review and reconciliation.
- **Personal sync.** Use one Dropbox or S3-compatible backend for library projects, the shared bibliography and settings. Linked folders stay local. File conflicts produce copies. Settings conflicts require a choice. Sync propagates deletions. See [ADR-0007](docs/adr/0007-restore-single-active-cloud-sync.md).
- **External tools.** The [CLI](docs/cli.md) exposes `compile`, `check`, `lint`, `verify-bib` and `mcp`. Some [internal helper modules](docs/adr/0006-keep-cli-daemon-and-install-as-libraries.md) remain library-only. The [bundled skills](src-tauri/resources/skills/) cover literature, bibliography, compilation, verification, review and submission.

The supported build is [macOS arm64 with an English interface](docs/adr/0002-macos-arm64-english-only.md). Real-time collaboration, hosting a server, browser editing, other document engines, visual editing, a built-in chat agent, scheduled backups and automatic updates are outside the current scope.

## Origin

Simpleafy is an independent hard fork of [Oleafly at `b062026`](https://github.com/Oleafly/Oleafly/tree/b062026). Keep the [AGPL-3.0-or-later license](LICENSE) and [NOTICE](NOTICE). For naming conventions see [ADR-0008](docs/adr/0008-complete-simpleafy-rebrand.md). For development and review see [Contributing](CONTRIBUTING.md).
