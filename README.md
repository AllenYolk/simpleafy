<p align="center">
  <img src="src-tauri/icons/app-icon.png" alt="The Simpleafy app icon" width="112" height="112" />
</p>

# Simpleafy

[![CI](https://github.com/AllenYolk/simpleafy/actions/workflows/ci.yml/badge.svg)](https://github.com/AllenYolk/simpleafy/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![Platform: macOS Apple Silicon](https://img.shields.io/badge/platform-macOS%20Apple%20Silicon-111111.svg)](https://github.com/AllenYolk/simpleafy/releases)

Simpleafy is a LaTeX editor for Apple Silicon Macs with macOS 11 or later. Open a folder of `.tex` files, compile with the bundled Tectonic engine and review the PDF alongside the source. The interface is in English.

[**Compile your first PDF**](docs/README.md#compile-your-first-pdf) · [Keyboard shortcuts](docs/KeyboardShortcuts.md) · [Troubleshooting](docs/features.md)

## Working on a paper

- [Open a folder or import a project](docs/ProjectLibrary.md). Importing from Overleaf gives you a local copy. Changes stay in that copy.
- [Insert a citation](docs/Citations.md) from a project bibliography, your shared library or Zotero.
- [Review AI edits](docs/AICopilot.md). Select text and press ⌘L to compare a rewrite before applying it. For a CLI agent, choose a [scope](docs/agent-edit-scope.md) before sending. The default is the whole project.
- [Restore a checkpoint](docs/Checkpoints.md), [compare Git revisions](docs/SourceControl.md) or [sync across Macs](docs/Integrations.md).
- [Check a submission](docs/Preflight.md) and [export the PDF or source archive](docs/Export.md).

## Build from source

Install Xcode Command Line Tools, Node.js, pnpm and Rust. See the [development guide](docs/development.md) for the pinned versions and local packaging steps.

```bash
git clone https://github.com/AllenYolk/simpleafy.git
cd simpleafy
pnpm install --frozen-lockfile
./scripts/fetch-tectonic.sh aarch64-apple-darwin
./scripts/fetch-biber.sh aarch64-apple-darwin
pnpm tauri dev
```

`pnpm tauri build` creates an unsigned bundle under `src-tauri/target/release/bundle/`. Follow the [signing and packaging steps](docs/development.md) before distributing the app.

## Documentation

[User guide](docs/README.md) · [CLI](docs/cli.md) · [MCP](docs/mcp.md) · [Developer references](docs/developer/README.md)

[Product scope](SPEC.md) · [Glossary](GLOSSARY.md) · [Architecture](docs/architecture.md) · [Decisions](docs/adr/) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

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

Simpleafy is an independent hard fork of [Oleafly](https://github.com/Oleafly/Oleafly) (`AGPL-3.0-or-later`). The original workspace was created by Prajwal S. Venkateshmurthy and the Oleafly contributors.
