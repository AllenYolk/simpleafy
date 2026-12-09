# Changelog

All notable changes to Simpleafy are documented in this file.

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
- **Minimalist workspace surfaces**: manuscript list home view with status, word count, and conference deadline countdown; monochrome single-accent design language; command-palette-first keyboard navigation across scopes, compilation, preflight, and sync.

### Removed
- **M1 focused subtraction**: removed real-time multi-user collaboration, self-hosted server and browser app, Notes, Research Tasks, WYSIWYG visual editor, Typst/Quarto/Markdown engines, template marketplace, non-PDF export formats, updater/release matrices, and 21 non-English UI locales (ADR-0002).

---

Simpleafy is an independent hard fork of [Oleafly](https://github.com/Oleafly/Oleafly) (baseline commit `b062026`, 2026-12-06, licensed under `AGPL-3.0-or-later`).
