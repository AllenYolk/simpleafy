<p align="center">
  <img src="src-tauri/icons/app-icon.png" alt="The Simpleafy app icon" width="112" height="112" />
</p>

# Simpleafy

[![CI](https://github.com/AllenYolk/simpleafy/actions/workflows/ci.yml/badge.svg)](https://github.com/AllenYolk/simpleafy/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![Platform: macOS Apple Silicon](https://img.shields.io/badge/platform-macOS%20Apple%20Silicon-111111.svg)](https://github.com/AllenYolk/simpleafy/releases)

**A local-first LaTeX workspace for research writing, built around scoped AI editing.**

Simpleafy is a focused desktop LaTeX workspace for macOS (Apple Silicon). Your manuscript stays in plain files and Git on your own disk, with no Simpleafy account, no hosted lock-in, and no telemetry. When you bring an AI coding agent into a paper, you declare the **scope** it is allowed to touch. Edits outside that scope are automatically reverted and reported at the end of the turn, and in-scope edits are reviewed per structural LaTeX change unit.

---

## Screenshots

The project library on the home screen, and a project with the editor and the PDF preview:

| Project library | Editor and preview |
| --- | --- |
| ![The project library](docs/screenshots/library.png) | ![A project with the editor and the PDF preview](docs/screenshots/workspace.png) |

---

## Core Design

### 1. The Scope Contract & Frozen-Region Reconciliation

Unbounded file access is why coding agents overwrite prose you did not ask them to touch. Every AI turn in Simpleafy runs under an explicit scope selected from the scope bar:

- **Selection**: only the active editor selection
- **Section**: the current LaTeX section (including nested subsections up to the next peer or parent heading)
- **File**: the active file
- **Project**: the full project (no frozen region; per-unit change review still applies)

Everything outside the declared scope is a **frozen region** (rendered with a subtle hatched backdrop and left rule while a turn is active). Because external CLI agents write directly to disk over ACP, Simpleafy enforces the boundary via **post-turn reconciliation**: it snapshots the project before the turn starts, diffs the result into structural LaTeX **change units** (prose spans, commands, math environments, bibliography entries) when the turn finishes, automatically reverts any unit in the frozen region, and reports every reverted out-of-bounds edit at the top of the turn review card while letting you keep or revert individual units one by one.

### 2. Three-Track Permission Gradient

AI authority decreases as granularity becomes finer, preserving the author's voice where judgment density is highest:

| Track | Granularity | Entry Point | AI Authority | Author Role |
| --- | --- | --- | --- | --- |
| **Structure** | Sections, files, reorganization | CLI Agent panel (`pi`, `codex`, `agy` via ACP) | Edits within declared scope; frozen region auto-reverted | Review & revert per change unit |
| **Paragraph** | Rewrite, expand, condense | Selection Rewrite (`Cmd+L`) | Proposes a single replacement diff; never saved until accepted | Accept or reject inline diff |
| **Sentence** | Diction, cadence, precision | Sentence Suggestions & Annotate-Only | States a 1-line **paraphrase** of the sentence's role first; 2-3 candidates stay folded until confirmed | Edit directly in source |

All three tracks converge into a single flat **turn timeline** in the Agent panel, paired with an **honest turn summary** showing applied units, reverted out-of-bounds units, and whether the current state has been compiled. **Ghost completion** provides low-latency inline continuation over direct model connections.

---

## Key Capabilities

- **Source-First LaTeX Editor**: CodeMirror 6 with project-wide label, citation, and command completion, optional consent-gated **TexLab** language server support, Vim/Emacs keymaps, symbol palette, and automatic `\input` / `\includegraphics` path updates on file move or rename.
- **Bundled Tectonic V1 & V2 Compilation**: Ships checksum-pinned **Tectonic 0.17.0** and **Biber 2.17** sidecars out of the box. Projects with a `Tectonic.toml` manifest build automatically in V2 mode (`-X build`), while classic TeX projects build in V1 mode (`-X compile`), with explicit mode selection in the top toolbar and optional system TeX / TinyTeX support.
- **Bidirectional SyncTeX & Resilient PDF Preview**: Jump from source to PDF and back. The last good PDF stays visible while you diagnose a compile error, accompanied by humanized TeX diagnostics.
- **Academic Proofreading & Submission Preflight**: Local spelling and grammar checks (Harper + Hunspell) with LaTeX prose masking, plus pre-submission **Preflight** audits for broken references, missing figures, unembedded fonts, and double-blind anonymization leaks.
- **Citations & Literature**: Native `.bib` viewer and citation picker, live Zotero integration, and bibliography hygiene checks.
- **Checkpoints & Git**: Content-addressed **Checkpoints** captured automatically after every successful compile, alongside a built-in Git source control panel and integrated terminal.
- **Single-Active Cloud Sync**: Optional incremental multi-Mac sync for library projects (`~/.simpleafy/projects`, supporting up to 16 GiB chunked files, content-hash deduplication, conflict-copy protection, and cross-machine `settings.json` sync) over **S3-compatible storage (AWS S3 / Cloudflare R2 / MinIO)** or **Dropbox (PKCE)**. At most one backend is active at a time, credentials live in macOS Keychain, and 60-second auto-sync automatically suspends while a CLI agent turn or frozen-region reconciliation is running.
- **One-Way Project Import**: Start from a blank LaTeX project, open any local folder in place, or import from a ZIP archive, Git repository, arXiv source bundle, or Overleaf account.
- **`simpleafy` CLI & MCP Server**: Run `simpleafy compile`, `simpleafy check`, `simpleafy lint`, and `simpleafy mcp` from any terminal or coding agent, backed by 5 bundled research-writing skills (`simpleafy-latex-build`, `simpleafy-pre-submission`, `simpleafy-verify-claims`, `simpleafy-review-manuscript`, `simpleafy-literature-sweep`).

---

## Build from Source

Simpleafy targets **macOS on Apple Silicon (`aarch64-apple-darwin`)** with an English-only interface.

### Prerequisites

- **Node.js** 22.13+ (22.22 pinned in `.nvmrc`) and **pnpm** 11.9.0 (via Corepack)
- **Rust** 1.98.1 (pinned in `rust-toolchain.toml`) and `cargo-nextest`
- Xcode Command Line Tools (Tauri v2 macOS prerequisites)

### Quick Start

```bash
git clone https://github.com/AllenYolk/simpleafy.git
cd simpleafy
pnpm install

# Stage checksum-pinned Tectonic 0.17.0 and Biber 2.17 sidecars
./scripts/fetch-tectonic.sh aarch64-apple-darwin
./scripts/fetch-biber.sh aarch64-apple-darwin

# Start in development mode (uses ~/.simpleafy-dev by default)
pnpm tauri dev
```

### Production Bundle & Quality Gate

```bash
# Run the throttled local quality gate (lint, i18n, tsc/vite build, vitest, rustfmt, clippy, nextest)
./scripts/gate.sh

# Build macOS .app and .dmg bundles under src-tauri/target/release/bundle/
pnpm tauri build
```

---

## Documentation

- [Product Specification](SPEC.md) & [Domain Glossary](GLOSSARY.md)
- [Architecture Decision Records](docs/adr/)
- [Documentation Index](docs/README.md)
- [Development & Build Guide](docs/development.md)
- [Architecture Overview](docs/architecture.md)
- [Agent Edit Scopes](docs/agent-edit-scope.md)
- [Command-Line Interface (`simpleafy`)](docs/cli.md) & [MCP Server](docs/mcp.md)
- [Contributing Guide](CONTRIBUTING.md) & [Changelog](CHANGELOG.md)

---

## Cite Simpleafy

```bibtex
@software{simpleafy,
  author  = {Huang, Yifan and {The Simpleafy contributors}},
  title   = {Simpleafy: a local-first LaTeX workspace for research writing},
  year    = {2026},
  version = {0.7.2},
  url     = {https://github.com/AllenYolk/simpleafy},
  license = {AGPL-3.0-or-later}
}
```

---

## License & Acknowledgements

Simpleafy is free and open-source software distributed under the [GNU Affero General Public License v3.0 or later](LICENSE) ([Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Notice](NOTICE) · [Third-Party Licenses](THIRD_PARTY_LICENSES.md)).

Simpleafy is an independent hard fork of [Oleafly](https://github.com/Oleafly/Oleafly) (`AGPL-3.0-or-later`). We gratefully acknowledge Prajwal S. Venkateshmurthy and the Oleafly contributors for creating and open-sourcing the upstream workspace foundation on which Simpleafy builds.
