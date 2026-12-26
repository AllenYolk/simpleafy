# Changelog

All notable changes to Simpleafy are documented in this file.

## [0.7.2 Apple silicon preview](https://github.com/AllenYolk/simpleafy/releases/tag/v0.7.2) - 2026-12-27

The preview includes the following changes since the 0.7.2 version bump.

### Added
- Search project files and document sections with ⌘K. Repeated headings show their source path and line (#359).
- Click **Failed** in either preview window to locate the first actionable error or open the log (#350).
- Set **AI completion model** to **Off** while keeping manual rewrites available. Selection rewrites now flag changed numbers, units, references and formulas locally (#361, #362).
- **Bibliography verification after agent turns**: changed entries are verified against authoritative records, and the findings can be reviewed and applied (#266, #267).
- **Bibliography freeze**: project bibliography files can be frozen and unfrozen, so a turn cannot rewrite them (#270).
- **latexdiff Diff PDF**: a marked-up PDF of two versions, compiled in isolation and shown in a preview mode (#271).
- **Shared bibliography**: entries shared across projects, synced through cloud sync with conflict copies (#272, #273).
- **MiniMax China** as a writing AI provider through the Anthropic Messages API (#292).
- **Engine settings hierarchy**: engine defaults are separate from TeX and latexdiff details, package search is scoped to the active TeX environment, and latexdiff styles and advanced options appear on search or errors (#293).
- **CLI agent access**: Full access can be authorized per session or for a trusted project, and offered from the permission picker (#298).
- **Disable AI master switch**: one switch in **Settings → General** turns every AI feature off (#311).
- **First run**: the welcome screen can be dismissed and leads to the writing paths, and the settings tours start on request (#313).
- **Agent panel tour**: the first time the Agent panel opens, a short tour points out the panel, its CLI agent, the three-track timeline, the scope bar and the instruction box. It sends nothing, stops when the panel closes, and does not run while **Disable AI** is on.
- **Licences in the app bundle**: `LICENSE`, `NOTICE`, `THIRD_PARTY_LICENSES.md` and the notice, licence text and hardening script of the modified Biber sidecar ship in `Contents/Resources/resources/licenses/`.

### Changed
- Use **Export PDF** in the command palette or either preview window. Simpleafy asks before exporting an older PDF (#351). It no longer records or displays export history. Existing records remain in local project metadata.
- The editor keeps one word count. **More actions** now opens project details and LaTeX packages. The outline, citations and Agent panel show fewer empty prompts (#352, #355–358).
- Repeated builds with identical PDFs reuse the displayed document after verifying the bytes. SyncTeX and checkpoints still advance (#347).
- Reuse word counts for unchanged text and publish bibliography updates together when opening a project (#363, #364).
- Development builds reuse TypeScript checks. Local packaging avoids relinking identical frontend output and creating a disposable image. The Mac bundle omits retired assets (#353, #354, #367).
- Symbolic links are listed in the Explorer as read-only rows that name what they point to, and project search reads a link whose target is inside the project and marks its hits.
- The bibliography is tidied after a turn is reconciled (#269).
- The Diff view wraps lines, reverts single hunks and compares several versions and files (#268).
- The citations sidebar opens the bibliography directly (#294).
- Appearance keeps only the Simpleafy light and dark palettes (#286).
- A checkpoint restore first saves a **Before restore** checkpoint, and a failed save keeps Simpleafy open and asks before it quits (#310).
- A turn interrupted by a crash is reconciled on the next launch and kept out of cloud sync until it is settled (#312).
- An unanswered permission card expires and stops its own turn, **Settings → CLI Agents** has the silent-agent cap and two experimental toggles, and the top bar shows why sync is held with a way to resume it (#315).
- The minimum macOS version is 11.0. An Intel Mac or an older macOS gets an alert that names the requirement instead of a system error.
- **Settings → Help & About** says that Simpleafy does not update itself, where projects and checkpoints live, and that nothing backs them up automatically.
- The user guide explains the first launch on a Mac that has not seen Simpleafy before, and the release notes state which Developer ID and notarization steps a distributed build needs.

### Fixed
- The bundled CLI can find the compiler next to the desktop executable (#354).
- The editor no longer indents wrapped lines (#274).
- Reference tab tooltips show view names and counts (#277).
- The welcome card is sized to its content and the stale preview status is simpler (#278).
- Explorer icons for sibling files and folders are aligned (#283).
- Failed commands stay out of collapsed step summaries (#298).
- A scoped turn is no longer blocked by an unrelated skipped file, a retargeted symbolic link is reported, and CLI agent setup says where to install each agent (#314).
- Saving through a symbolic link is refused with a message that names the link and its target, instead of replacing the link with a regular file.
- Returning to an unchanged source keeps the mapped scope, and the editor and preview do less redundant work (#307).

### Removed
- Obsolete editing commands and unused built-in chat entry points. Searching for `chat` still finds the Agent panel (#360).
- Inert collaboration controls in single-user views and the disconnected built-in chat rollout storage (#304, #306).
- Custom provider suggestions in settings (#287).

## [0.7.2] - 2026-12-12

### Added
- **Bibliography verification**: BibTeX entries are verified against authoritative records, resolving an exact Crossref DOI before a title search (#249).
- **Project source export**: a `.zip` of the project's source from the backend and the UI (#250).
- **Agent bibliography workflow**: the bibliography skill requires resolved records (#251).
- **Word-count bar**: a persistent bar under the editor with a statistics popover (#252).
- **Library surfaces**: floating card surfaces with a centred search (#255).

### Changed
- Input focus rings are unified and composite inputs show an outer focus ring (#257, #258, #261).
- The editor offers the classic high-contrast system syntax palette and a Studio Muted theme (#259).
- Preflight run chips, batch action, cards and signal checkboxes are calmer (#260).
- Sidebar section headers and parent-child indents are clearer (#263).

### Fixed
- Collinear pane splits are flattened, so a divider resizes only the adjacent panes (#248).
- The library header keeps room for the window controls and bulk delete at 900 px (#256).
- Source Control no longer shows the sidebar background (#262).
- Baseline frontend tests and the rem-scalable text and tooltip guards were repaired (#264).

### Removed
- **Conference deadlines**: the module, its seed data and the library's DEADLINE column are gone (#254). The countdown listed under 0.5.0 no longer exists.

## [0.7.1] - 2026-12-11 and [0.7.0] - 2026-12-10

These two versions were built before the first Simpleafy commit in this repository, so their changes are not listed here.

## [0.6.0] - 2026-12-09

### Added
- **Single-active cloud sync** (ADR-0007): restored incremental, content-addressed project sync for `~/.simpleafy/projects` (up to 16 GiB chunked uploads, conflict-copy protection, sensitive-file exclusion) and cross-machine `settings.json` sync supporting S3-compatible object storage (S3 / Cloudflare R2 / MinIO) and Dropbox (PKCE), with at most one active backend at a time.
- **Agent-aware sync scheduling**: 60-second debounced auto-sync with exponential backoff and per-project `ProjectGate` coordination that automatically suspends cloud uploads during active CLI agent turns and unsettled frozen-region reconciliation.
- **Cloud sync UI surfaces**: `Settings > Integrations > Cloud Sync` configuration and project ledger, plus monochrome sync status indicators in the manuscript library list, project top toolbar, and command palette.
- **Bundled Tectonic V1 & V2 modes**: unified desktop and CLI compilation around the bundled Tectonic 0.17.0 sidecar, automatically selecting V2 (`-X build`) when `Tectonic.toml` is present and V1 (`-X compile`) otherwise, with explicit generation switching in the top compile menu.

## [0.5.0] - 2026-12-09

### Added
- **Scope contract & frozen-region reconciliation** (M2, ADR-0004): `Selection`, `Section`, `File`, and `Project` edit scopes for CLI agent turns, hatched frozen-region editor styling, automatic post-turn reversion of out-of-bounds change units, and dedicated out-of-bounds reversion badges.
- **Three-track writing workflow** (M3, ADR-0003): Structure track (CLI agent + per-unit review), Paragraph track (inline selection rewrite diff), and Sentence track (paraphrase-gated candidates and annotate-only mode), unified into a single per-turn timeline with an honest turn summary.
- **Minimalist workspace surfaces**: manuscript list home view with status, word count, and conference deadline countdown (removed in 0.7.2); monochrome single-accent design language; command-palette-first keyboard navigation across scopes, compilation, preflight, and sync.

### Removed
- **M1 focused subtraction**: removed real-time multi-user collaboration, self-hosted server and browser app, Notes, Research Tasks, WYSIWYG visual editor, Typst/Quarto/Markdown engines, template marketplace, non-PDF export formats, updater/release matrices, and 21 non-English UI locales (ADR-0002).

---

Simpleafy is an independent hard fork of [Oleafly](https://github.com/Oleafly/Oleafly) (baseline commit `b062026`, 2026-12-06, licensed under `AGPL-3.0-or-later`).
