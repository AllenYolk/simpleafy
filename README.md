<p align="center">
  <img src="src-tauri/icons/app-icon.png" alt="" width="88" height="88" />
</p>

# Simpleafy

A local-first LaTeX editor for **Apple silicon Macs**. Open a folder of ordinary `.tex` files, write beside the PDF and jump between a sentence and its source. No Simpleafy account, AI provider or separate TeX installation is required.

**macOS 12+ recommended · English interface · Single author · [AGPL-3.0-or-later](LICENSE)**

Simpleafy is an independent hard fork of [Oleafly](https://github.com/Oleafly/Oleafly) (`AGPL-3.0-or-later`). Thank you to Prajwal S. Venkateshmurthy and all Oleafly contributors for building and sharing the original workspace.

[Install on Mac](#get-started) · [Build from source](#build-from-source) · [First PDF](docs/README.md#compile-your-first-pdf) · [Shortcuts](docs/KeyboardShortcuts.md) · [Privacy](docs/Privacy.md) · [Troubleshooting](docs/features.md)

![An example manuscript with the project outline, LaTeX source and compiled PDF side by side](docs/screenshots/workspace.png)

*An earlier build showing the split view. In the current editor, figures, tables, symbols and citations are under **Insert**.*

## Get started

1. [Download the Simpleafy 0.7.2 preview DMG](https://github.com/AllenYolk/simpleafy/releases/download/v0.7.2/Simpleafy-0.7.2-2d3bd86d3-macOS-arm64.dmg) for **Apple silicon (M series)**.
2. Open the DMG, drag **Simpleafy** to **Applications**, then eject the disk image.
3. Open **Simpleafy** from Applications.

If macOS cannot verify the developer of this unnotarized preview, see [Apple’s guidance on opening apps safely](https://support.apple.com/en-us/102445).

The app targets macOS 11 or later. The bundled Biber bibliography tool requires macOS 12 or later. See the [release notes and SHA-256 checksum](https://github.com/AllenYolk/simpleafy/releases/tag/v0.7.2).

### Build from source

Install Xcode Command Line Tools (`xcode-select --install`), [Node.js](https://nodejs.org/) with [pnpm](https://pnpm.io/installation) and [rustup](https://rustup.rs/). Use [Node 22.22.0](.nvmrc) and [pnpm 11.9.0](package.json). Rustup selects [Rust 1.98.1](rust-toolchain.toml) in the checkout.

```bash
git clone https://github.com/AllenYolk/simpleafy.git
cd simpleafy
pnpm install --frozen-lockfile
./scripts/fetch-tectonic.sh aarch64-apple-darwin
./scripts/fetch-biber.sh aarch64-apple-darwin
pnpm tauri dev
```

The two scripts download and verify the Tectonic compiler and Biber bibliography tool. The first run also builds the Rust dependencies. Leave the terminal open while you use the app. The development library defaults to `~/.simpleafy-dev`. **Opening a folder in place edits the original files**, even in development.

To build an app you can use without a development server, stop the dev process with Control-C and follow [Local ad-hoc release](docs/development.md#local-ad-hoc-release). See [First launch](docs/README.md#first-launch) for macOS trust prompts. If setup fails, check the [toolchain](docs/development.md#local-setup-notes) and [compiler downloads](docs/development.md#first-run).

### Try a paper

1. On the welcome screen, choose **Open folder** for an existing manuscript or **Skip** to [create your first paper](docs/README.md#compile-your-first-pdf). Later, use **⇧⌘O** to open a folder. Keep a backup of important work.
2. Press **⌘Enter**. Tectonic downloads missing TeX resources on first use. Compile once while connected before working offline.
3. In the editor, press **⌘K** and type part of a file or section name. Press **⇧⌘J** to find the passage in the PDF. Click the PDF to return to the source.
4. To share the result, use **Export PDF** in the command palette or either preview window. If the build fails, click **Failed** to find the error. The preview can still show the last successful PDF.

## Working on a manuscript

| Goal | Where to start |
| --- | --- |
| Bring an existing paper | [Open a folder or import a ZIP, Git repository, arXiv or Overleaf project](docs/ProjectLibrary.md). Overleaf imports are local copies. |
| Write and cite | [Insert figures and equations](docs/Editor.md). Type `@` to [cite from BibTeX, a shared library or Zotero](docs/Citations.md). |
| Recover a draft | [Compare checkpoints](docs/Checkpoints.md) saved after successful compiles, or [review Git changes](docs/SourceControl.md) in a marked-up PDF. |
| Prepare a submission | [Run Preflight](docs/Preflight.md) for missing references, layout and anonymity. [Review the PDF or source ZIP](docs/Export.md) before sharing. |
| Move between Macs | [Sync library projects](docs/Integrations.md) with one Dropbox or S3-compatible account. Sync propagates deletions. Keep a separate backup. |
| Use other tools | [Run the CLI](docs/cli.md) or [connect an MCP client](docs/mcp.md). |

## Optional AI and privacy

Select text and press **⌘L** to [compare a rewrite](docs/AICopilot.md) before applying it. The editor flags changes to quantities, citations and formulas locally. Check the meaning yourself.

- Configuring a writing provider enables automatic completions by default. Set **Settings → Writing AI → Instructions → AI completion model → Off** to keep manual rewrites without sending text as you type.
- A [CLI agent](docs/agent-edit-scope.md) writes to disk. Its default edit scope is the entire project. Narrow the scope before sending. Simpleafy checks the edits after the turn and reports changes it cannot safely undo. Scope does not restrict what the agent can read. Reverting edits cannot undo external commands.
- **Settings → General → Disable AI** stops the app's AI features. [Online bibliography checks, downloads and sync](docs/Privacy.md) have separate controls.

## Project links

[User guide](docs/README.md) · [Developer guide](docs/developer/README.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Report a bug](https://github.com/AllenYolk/simpleafy/issues/new/choose) · [Report a security issue privately](SECURITY.md)

The [product scope](SPEC.md), [glossary](GLOSSARY.md) and [design decisions](docs/adr/) are in Chinese. The [architecture overview](docs/architecture.md) is in English.

## Cite Simpleafy

See [CITATION.cff](CITATION.cff) for citation metadata. For work based on `main`, include the commit you used.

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

## License

Simpleafy is free and open-source software distributed under the [GNU Affero General Public License v3.0 or later](LICENSE) ([Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Notice](NOTICE) · [Third-Party Licenses](THIRD_PARTY_LICENSES.md)).
