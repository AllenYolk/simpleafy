<div align="center">

<img src="src-tauri/icons/app-icon.png" alt="Simpleafy icon" width="88" height="88" />

# Simpleafy

A local-first LaTeX workspace for one author on an Apple silicon Mac.<br />
Open a folder of ordinary `.tex` files, write beside the compiled PDF, and review edits before keeping them.

**[Download Simpleafy 0.7.2 Preview for Apple silicon (DMG, 111 MiB)](https://github.com/AllenYolk/simpleafy/releases/download/v0.7.2/Simpleafy-0.7.2-2d3bd86d3-macOS-arm64.dmg)**

[Install](#get-started) · [Build from source](#build-from-source) · [User guide](docs/README.md) · [Privacy](docs/Privacy.md) · [Troubleshooting](docs/features.md)

`Preview 0.7.2` · `Apple silicon` · `macOS 12+ recommended` · `English interface` · [AGPL-3.0-or-later](LICENSE)

</div>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/workspace-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/workspace.png" />
  <img src="docs/screenshots/workspace.png" alt="Simpleafy split workspace showing a fictional LaTeX manuscript beside its compiled PDF" width="100%" />
</picture>

<p align="center">
  <sub>Explorer, outline, LaTeX source, and compiled PDF side by side. The sample paper and its results are fictional.</sub>
</p>

## Built for one author, with reviewable edits

Simpleafy forks [Oleafly](https://github.com/Oleafly/Oleafly) and narrows it to solo LaTeX writing on Apple silicon Macs. It trims multi-user features, extra engines, and interface clutter in favor of plain files on disk, bundled Tectonic and Biber compilation, and reviewable AI edits. No Simpleafy account is required.

![Simpleafy editor with lines 19 to 23 selected beside the scoped CLI agent panel](docs/screenshots/scope.png)

<p align="center">
  <sub>The author has scoped a draft request to lines 19–23 of method.tex. The request has not been sent.</sub>
</p>

| Area | How Simpleafy behaves | Guide |
| --- | --- | --- |
| Scoped CLI agents | The default scope is the whole project. Narrow it to a selection, section, or file before sending. The agent writes directly to disk, and after the turn Simpleafy reverts out-of-scope file edits it can safely restore and reports any it cannot. | [Edit scope](docs/agent-edit-scope.md) |
| Inline rewrites | Select text and press **⌘L** to inspect a diff before applying. Local checks flag changed numbers, units, citations, and formulas. | [Writing with AI](docs/AICopilot.md) |
| Bibliography controls | Freeze `.bib` files to block writes before submission. Optional read-only checks compare entries against DOI, arXiv, and Crossref records after normalization. | [Citations](docs/Citations.md) |
| Autocomplete privacy | Configuring a writing provider enables automatic completions, which send surrounding context as you type. Set **Settings → Writing AI → Instructions → AI completion model → Off** to stop automatic requests while keeping manual rewrites, sentence suggestions, and CLI agents available. | [Privacy](docs/Privacy.md) |
| Working without AI | Enable **Settings → General → Disable AI** to turn off AI features while keeping the editor, bundled compiler, citations, and local preflight active. | [Privacy](docs/Privacy.md) |

> Edit scope determines which changes Simpleafy keeps after a turn. It does not restrict what a CLI agent can read or run, and Simpleafy cannot undo external commands.

<details>
<summary>What Simpleafy leaves out compared with Oleafly</summary>

<br />

Simpleafy omits realtime collaboration, self-hosted servers, browser editions, non-LaTeX engines, template galleries, and automatic updates. Coauthors work through Git or shared folders, and Overleaf projects are imported as local copies. Optional sync between your Macs uses one Dropbox or S3-compatible backend at a time and mirrors deletions, so keep a separate backup.

</details>

## Keyboard navigation and preflight checks

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/command-palette.png" alt="Simpleafy command palette filtering files, export actions, and sections" width="100%" />
      <p><strong>One palette for files, sections, and export</strong><br />
      Press <strong>⌘K</strong> to open files or headings, jump to the PDF (<strong>⇧⌘J</strong>), recompile (<strong>⌘Enter</strong>), or export a PDF and source ZIP.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/preflight.png" alt="Simpleafy preflight check results alongside Page 2 of the fictional example" width="100%" />
      <p><strong>Manual preflight before submission</strong><br />
      Run local build and publication checks for unresolved references, missing glyphs, page limits, fonts, and packaging. Shown with check results on the fictional example.</p>
    </td>
  </tr>
</table>

## Get started

1. [Download the Simpleafy 0.7.2 preview DMG](https://github.com/AllenYolk/simpleafy/releases/download/v0.7.2/Simpleafy-0.7.2-2d3bd86d3-macOS-arm64.dmg) for **Apple silicon (M series)** (111 MiB).
2. Open the DMG, drag **Simpleafy** to **Applications**, then eject the disk image.
3. Open **Simpleafy** from Applications.

Because this preview is not notarized, macOS may show a verification prompt on first launch, covered in [Apple’s guidance on opening apps safely](https://support.apple.com/en-us/102445).

The app targets macOS 11 or later, and the bundled Biber tool requires macOS 12 or later. See the [v0.7.2 release page](https://github.com/AllenYolk/simpleafy/releases/tag/v0.7.2) for release notes and the SHA-256 checksum.

<details>
<summary>Verify the download with SHA-256</summary>

<br />

Save both the DMG and its [checksum file](https://github.com/AllenYolk/simpleafy/releases/download/v0.7.2/Simpleafy-0.7.2-2d3bd86d3-macOS-arm64.dmg.sha256) in Downloads, then run this check in Terminal.

```bash
cd ~/Downloads
shasum -a 256 -c Simpleafy-0.7.2-2d3bd86d3-macOS-arm64.dmg.sha256
```

Expect `OK`. The checksum verifies file integrity. It cannot establish who published the file.

</details>

### Build from source

Install Xcode Command Line Tools (`xcode-select --install`), [Node.js](https://nodejs.org/) with [pnpm](https://pnpm.io/installation), and [rustup](https://rustup.rs/). The checkout pins [Node 22.22.0](.nvmrc), [pnpm 11.9.0](package.json), and [Rust 1.98.1](rust-toolchain.toml).

```bash
git clone https://github.com/AllenYolk/simpleafy.git
cd simpleafy
pnpm install --frozen-lockfile
./scripts/fetch-tectonic.sh aarch64-apple-darwin
./scripts/fetch-biber.sh aarch64-apple-darwin
pnpm tauri dev
```

The fetch scripts download and verify Tectonic and Biber, and the first run builds the Rust dependencies. Keep the terminal open while running the dev build, which stores its library in `~/.simpleafy-dev` and edits opened folders in place.

To package an app without a dev server, stop the process with Control-C and follow [Local ad-hoc release](docs/development.md#local-ad-hoc-release). See [First launch](docs/README.md#first-launch) for macOS prompts, and [toolchain notes](docs/development.md#local-setup-notes) or [first run](docs/development.md#first-run) if setup fails.

### Try a paper

1. Choose **Open folder** on the welcome screen for an existing manuscript, or **Skip** to [create your first paper](docs/README.md#compile-your-first-pdf). Later, press **⇧⌘O** to open a folder. Autosave writes to the original files, so keep a backup of important work.
2. Press **⌘Enter** to compile. Tectonic downloads missing TeX resources on first use, so compile once while online before working offline.
3. Press **⌘K** to jump to a file or section, **⇧⌘J** to find the passage in the PDF, and click the PDF to return to the source.
4. Run **Export PDF** from the command palette to share a build. If compilation fails, the preview may keep the previous PDF, and clicking **Failed** jumps to the first error or opens the log when no location is available.

## Guides and reference

| Goal | Where to start |
| --- | --- |
| Bring an existing paper | [Open a folder or import a ZIP, Git repository, arXiv paper, or Overleaf project](docs/ProjectLibrary.md) |
| Write and cite | [Editor](docs/Editor.md) · [Citations and Zotero](docs/Citations.md) · [Keyboard shortcuts](docs/KeyboardShortcuts.md) |
| Recover a draft | [Checkpoints](docs/Checkpoints.md) · [Git and Diff PDF](docs/SourceControl.md) |
| Prepare a submission | [Preflight](docs/Preflight.md) · [Export](docs/Export.md) |
| Sync across Macs | [Cloud sync](docs/Integrations.md) |
| Automate and integrate | [CLI](docs/cli.md) · [MCP](docs/mcp.md) · [Skills](docs/Skills.md) |

[Privacy](docs/Privacy.md) lists what can contact the network and the control for each feature.

[User guide](docs/README.md) · [Developer guide](docs/developer/README.md) · [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Report a bug](https://github.com/AllenYolk/simpleafy/issues/new/choose) · [Security policy](SECURITY.md)

## Acknowledgements

Simpleafy is an independent hard fork of [Oleafly](https://github.com/Oleafly/Oleafly), branched from commit `b062026` on 2026-12-06 under [AGPL-3.0-or-later](LICENSE). The editor, Tectonic and Biber pipeline, PDF preview with SyncTeX, citations, checkpoints, Git integration, and preflight foundation come from upstream Oleafly.

Thank you to Prajwal S. Venkateshmurthy and every Oleafly contributor for building and sharing the original workspace.

## Cite Simpleafy

See [CITATION.cff](CITATION.cff) for citation metadata. For work based on `main`, include the commit hash you used.

<details>
<summary>BibTeX</summary>

```bibtex
@software{simpleafy,
  author  = {{The Simpleafy contributors}},
  title   = {Simpleafy},
  year    = {2026},
  version = {0.7.2},
  url     = {https://github.com/AllenYolk/simpleafy},
  license = {AGPL-3.0-or-later}
}
```

</details>

---

## License

Simpleafy is free and open-source software distributed under the [GNU Affero General Public License v3.0 or later](LICENSE) ([Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Notice](NOTICE) · [Third-Party Licenses](THIRD_PARTY_LICENSES.md)).
