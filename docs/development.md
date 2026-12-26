# Development

Simpleafy uses React, TypeScript and Vite in a Tauri 2 webview. The Rust
backend owns filesystem access, compiler selection and process execution.

## Local setup notes

Simpleafy targets Apple Silicon Macs and an English interface. For the supported
features and scope contract, see the [product specification](../SPEC.md).
For branch ownership, required checks, GitHub write boundaries and delivery,
follow the [agent workflow](agents/workflow.md).

Use `nvm use` to select [the pinned Node version](../.nvmrc) and make sure
pnpm is on that version's PATH. The package manager version lives in
[package.json](../package.json). Rustup reads [rust-toolchain.toml](../rust-toolchain.toml).
Install cargo-nextest for Rust tests.

The fork baseline is `b062026` (see [NOTICE](../NOTICE)). If an upstream
remote is configured, keep it read-only. Bring over individual fixes with
`git cherry-pick -x <sha>` or record the source SHA when porting by hand.
Target `AllenYolk/simpleafy` explicitly for issues and PRs.

### Installation and packaging pitfalls

- If the SheetJS download from `cdn.sheetjs.com` times out on IPv4, try
  `NODE_OPTIONS=--dns-result-order=ipv6first pnpm install --frozen-lockfile`.
  The lockfile pins the archive hash.
- Pass the target triple to both sidecar scripts. Running them without arguments
  can print usage and exit successfully without fetching anything.
- A first desktop build downloads and compiles the Rust dependencies. Allow
  time for linking. `pnpm tauri dev` launches the app after linking.
- The standalone command is `simpleafy`. The helper inside Simpleafy.app is
  `Contents/MacOS/simpleafy-cli`. The compiler sidecars are `tectonic` and
  `tectonic-biber`. The linker's ad-hoc executable signature does not cover
  the whole app bundle.
- The Tauri bundler produces `Contents/MacOS/simpleafy-cli` by itself. It builds
  every binary of the app package and copies each one into `Contents/MacOS/`, and
  `src-tauri/src/bin/simpleafy-cli.rs` is that helper. No script stages it, and a
  file added under `src-tauri/src/bin/` is packaged the same way.

**Local release: bundle-level ad-hoc signing and DMG repack** (verified on `mbp`, 2026-12-11, for 0.7.0)

A local release is `pnpm tauri build` **plus** a manual signing and repack pass; skipping it
ships an unsigned DMG. The 0.5.0, 0.6.0 and 0.7.0 artifacts all went through this:

1. Sign each nested executable under `Contents/MacOS/` (the bundled CLI and both sidecars),
   then the bundle itself with the project entitlements:

   ```bash
   APP=src-tauri/target/release/bundle/macos/Simpleafy.app
   for b in simpleafy-cli tectonic tectonic-biber; do
     codesign --force --sign - "$APP/Contents/MacOS/$b"
   done
   codesign --force --sign - --entitlements src-tauri/entitlements.plist "$APP"
   codesign --verify --deep --strict "$APP"
   ```

   The result matches the previous releases: `Identifier=io.github.allenyolk.simpleafy`,
   `flags=0x2(adhoc)`, `Sealed Resources version=2 rules=13 files=34`, and the
   `allow-jit` / `allow-unsigned-executable-memory` / `disable-library-validation`
   entitlements from `src-tauri/entitlements.plist`.

2. Repack the DMG from the signed app. A read-only mounted image cannot be re-signed in
   place, so stage the app first and keep the volume icon from the Tauri-made DMG:

   ```bash
   STAGE=<staging dir>; mkdir -p "$STAGE"
   ditto "$APP" "$STAGE/Simpleafy.app"
   ln -s /Applications "$STAGE/Applications"
   cp -p <mounted Tauri DMG>/.VolumeIcon.icns "$STAGE/.VolumeIcon.icns"
   hdiutil create -volname Simpleafy -srcfolder "$STAGE" -ov -format UDZO \
     -imagekey zlib-level=9 <out>.dmg
   hdiutil verify <out>.dmg
   ```

3. Re-check the packaged app before handing it over: `codesign --verify --deep --strict`,
   `CFBundleShortVersionString` / `CFBundleVersion` in `Contents/Info.plist`,
   `Contents/MacOS/simpleafy-cli --version`, and the `Contents/Resources/icon.icns` sha256
   against `src-tauri/icons/icon.icns`.

The signature is ad-hoc: no developer certificate, no hardened runtime and no notarization, so
macOS blocks the app on every Mac that receives it. A build for other people needs the
Developer ID pass below. Until then the recipient has to follow
[First launch](README.md#first-launch).

### Distribution: Developer ID and notarization

Handing a build to someone else requires an Apple Developer Program membership and a
**Developer ID Application** certificate. An ad-hoc signature is not enough for any
recipient. Run these steps on the Mac that holds the certificate and check the output of
each command. Simpleafy has not been distributed this way yet.

1. Sign every nested executable under `Contents/MacOS/` with the certificate and the
   hardened runtime, then the bundle itself with the project entitlements:

   ```bash
   APP=src-tauri/target/release/bundle/macos/Simpleafy.app
   ID="Developer ID Application: <Name> (<TEAMID>)"
   for b in simpleafy-cli tectonic tectonic-biber; do
     codesign --force --options runtime --timestamp --sign "$ID" "$APP/Contents/MacOS/$b"
   done
   codesign --force --options runtime --timestamp \
     --entitlements src-tauri/entitlements.plist --sign "$ID" "$APP"
   codesign --verify --deep --strict --verbose=2 "$APP"
   ```

   `src-tauri/entitlements.plist` already carries the `allow-jit`,
   `allow-unsigned-executable-memory` and `disable-library-validation` entitlements the
   hardened runtime needs for the system web view and the separately signed sidecars.

2. Notarize the signed app and staple the ticket to it:

   ```bash
   xcrun notarytool store-credentials simpleafy-notary \
     --apple-id "<Apple ID>" --team-id "<TEAMID>" --password "<app-specific password>"
   ditto -c -k --keepParent "$APP" Simpleafy.zip
   xcrun notarytool submit Simpleafy.zip --keychain-profile simpleafy-notary --wait
   xcrun stapler staple "$APP"
   xcrun stapler validate "$APP"
   ```

3. Repack the DMG from the stapled app as above, then sign, notarize and staple the DMG:

   ```bash
   codesign --force --sign "$ID" Simpleafy.dmg
   xcrun notarytool submit Simpleafy.dmg --keychain-profile simpleafy-notary --wait
   xcrun stapler staple Simpleafy.dmg
   ```

4. Check what the recipient's Mac will see. Both assessments must report an accepted,
   notarized Developer ID source:

   ```bash
   spctl --assess --type execute --verbose=4 "$APP"
   spctl --assess --type open --context context:primary-signature --verbose=4 Simpleafy.dmg
   ```

A signed and notarized build opens without the first-launch steps.

### Before removing inherited code

Check the current call sites, tests and [design decisions](adr/). Static searches
miss computed translation keys, backend error codes, preflight messages and
Settings search entries. The research seeds under `fixtures/research-seeds/`
also serve LaTeX tests. Some library modules remain after their commands were
removed, as documented in [ADR-0006](adr/0006-keep-cli-daemon-and-install-as-libraries.md).

The original M1 inventory and machine timings are historical. Retrieve them
with `git show 20b892036:docs/development.md` when investigating that revision.

## Repo layout

```
simpleafy/
├── crates/                 Rust workspace crates
│   ├── simpleafy-core/       shared Rust project, path, and build-directory policy
│   ├── simpleafy-cli/        CLI, compiler adapter, bibliography verification and MCP server
│   ├── simpleafy-agent/      one-shot writing-AI channel (ADR-0003)
│   ├── simpleafy-acp/        ACP CLI-agent protocol bridge
│   ├── simpleafy-history/    content-addressed compile checkpoints
│   ├── simpleafy-preflight/  submission & manuscript preflight rules
│   ├── simpleafy-lint/       LaTeX lint & proofreading
│   ├── simpleafy-s3/         S3-compatible cloud storage
│   ├── simpleafy-online/     trimmed Overleaf import client (ADR-0005)
│   └── simpleafy-{doctools,downloads,sandbox,secrets,synctex}/
├── src/                    React app shell (stores, Tauri client, UI kit, port adapters)
│   ├── components/         ui (shadcn-style), layout, editor glue, preview panes, ai
│   ├── contributions/      registers rail tabs / commands / AI toolsets into the registry
│   ├── features/           project import, SyncTeX, citations and other actions
│   ├── lib/                tauri wrappers, spellcheck, utils, package shims
│   └── store/              zustand stores
├── packages/               @simpleafy/* engine packages (consumed as TS source, 16 total)
│   ├── latex/  latex-intelligence/  ai-core/  ai-tools/  registry/  preflight/
│   ├── editor/  preview/  templates/  search-query/  workspace/
│   └── backend-port/  compile-port/  conversion-registry/  i18n-contract/  snippets/
├── src-tauri/
│   ├── src/                rust: commands, DocumentEngine, config, git, paths, project, synctex
│   ├── binaries/           target-suffixed compiler sidecars
│   ├── resources/          licenses, dictionaries, font packs, and pinned runtime archives
│   └── tauri.conf.json
├── scripts/fetch-tectonic.sh
├── scripts/fetch-biber.sh
├── scripts/fetch-language-servers.mjs
└── docs/
```

The frontend is a pnpm workspace: feature engines live in `packages/*` behind
injected ports, and the app shell wires them together. Read
[Architecture](architecture.md) before touching `packages/`: it
covers the port pattern, the contribution registry, and the alias wiring.

## First run

Install the [Tauri prerequisites for macOS](https://v2.tauri.app/start/prerequisites/)
and the toolchains above. For frontend-only development, install the locked
dependencies and run `pnpm dev`. A full desktop checkout also needs the sidecars.

```bash
pnpm install --frozen-lockfile
./scripts/fetch-tectonic.sh aarch64-apple-darwin
./scripts/fetch-biber.sh aarch64-apple-darwin
pnpm tauri dev
```

The scripts stage the pinned Tectonic and Biber binaries. A system TeX
distribution is optional.

TexLab uses the separate checksum-pinned language-server fetcher.
Run `pnpm language-servers:fetch` when you need that optional editor
intelligence. Its default installs TexLab under the current user's app-data directory as an
explicit development setup action. TexLab is not an `externalBin`: its
GPL object-distribution checklist awaits a
separate maintainer decision, and normal Tauri release builds neither require
nor package it. The app's first-run path must display the pinned license/source
and wait for user consent before downloading. See
[Language-server toolchain](language-server-toolchain.md). `pnpm build` does
not fetch or require any sidecar.

## Day-to-day

```bash
pnpm tauri dev          # run the app with hot reload (frontend) + cargo incremental (backend)
pnpm build              # typecheck + build the frontend (tsc -b && vite build)
pnpm tauri build        # build the unsigned local bundle
```

### Checking incremental builds

Vite handles React edits without invoking TypeScript or restarting Rust.
For a type check, run `pnpm exec tsc -b --verbose` twice. The second run
should report the project up to date. Change a component, introduce a type
error, then correct it and rerun after each edit. Use `--force` for a full
check. The ignored `tsconfig.tsbuildinfo` stays local to each checkout.

Use `pnpm tauri dev -- -v --timings` to trace native rebuilds. Check
`boot-telemetry` in the development data directory's `app.log` for the
WebView milestone. To time just Cargo, run
`cargo build -p simpleafy-desktop --bin simpleafy-desktop --no-default-features --timings -v`.
The desktop executable consumes the Rust library directly. It needs no C
archive or dynamic library. The CLI helper is a separate binary.

<details>
<summary>Local measurements for #348</summary>

On an 8-core M2 mini on AC power at `8675b0041`, Node 24.12.0, pnpm 11.9.0
and Rust 1.98.1, warm each variant once. Alternate the original and changed
configurations five times with separate TypeScript build info files and one
shared Cargo target. In each pair change the button corner radius in
`src/components/ui/button.tsx` or the same startup log literal in
`src-tauri/src/lib.rs`. Use the commands above under the shared build lock
with Cargo jobs 2, Rayon, Tokio, Go, libuv and V8 pool sizes 1 and niceness 10.

| Stage | Original median (range), s | Changed median (range), s |
| --- | --- | --- |
| Type check | 29.363 (29.122–29.780) | 5.191 (5.164–19.517) |
| Cargo build | 16.064 (15.903–16.342) | 15.333 (14.861–15.513) |
| Desktop library | 13.97 (13.80–14.22) | 13.15 (12.67–13.32) |
| Desktop binary including link | 1.15 (1.14–1.17) | 1.18 (1.16–1.19) |

Each sample gives wall seconds, child user plus system CPU seconds, peak
CPU percent (one core = 100%) and peak summed RSS in MiB. Sample the
process tree with `ps -axo pid=,ppid=,time=,rss=,comm=` every 240 ms,
comparing cumulative CPU about once a second. Short-lived children can
fall between samples. Stop above 400%.

```text
TS old  29.322/36.603/169.5/3949 29.780/37.099/169.5/3947 29.363/36.659/171.2/3957 29.378/36.737/171.6/3966 29.122/36.399/171.4/3964
TS new  19.517/25.346/169.2/2816 5.579/7.488/148.4/1733 5.191/7.212/153.8/1746 5.164/7.114/152.4/1738 5.187/7.384/161.3/1766
Rust old 16.342/17.687/145.3/3221 16.064/17.687/223.8/3224 15.903/17.714/266.5/3243 16.179/17.815/191.8/3213 15.919/17.813/283.5/3206
Rust new 15.333/15.026/100.0/3244 14.861/14.926/250.9/3218 15.056/14.962/175.6/3219 15.342/14.974/100.0/3207 15.513/14.940/100.0/3211
```

One unchanged type check took 30.024 s before and 0.396 s after. The
original build expected an absent `App.js` despite `noEmit`. A fresh check
took 30.137 s with incremental enabled. TS2322 surfaced and cleared after
repair. A separate dev run per variant reached the first WebView project
log at 32.704/42.496 s, a React edit log after 0.639/0.739 s and the next
project log after a Rust edit in 40.693/32.436 s. Startup varied with
Cargo invalidation. The screen was locked, so foreground responsiveness
and time to visible UI remain unmeasured.

An offline build with a fresh temporary Cargo target took 273.409 s
(428.258 CPU s, 201.7% peak, 3925 MiB). Building a separate source snapshot
with a changed core dependency, window title and font catalog took 80.308 s.
Returning to the checkout took 80.632 s and repeating took 1.171 s. The
temporary binary contained both code and title markers, the staged catalog
matched its source and all three changes disappeared on return.

</details>

The desktop app ships a CLI helper named `simpleafy-cli`. Settings can link it
as `simpleafy`. From a checkout, run `cargo run -p simpleafy-cli --bin simpleafy -- --help`.
Use `-C <path>` to select a project and `--json` for structured output.
See the [CLI reference](cli.md) for commands, timeouts and exit codes.
The CLI never enables TeX shell escape. The system TeX option in the desktop
app requires local trust.

### Checks before opening a PR

Follow the [agent workflow](agents/workflow.md). Start with focused tests
and keep the pre-commit hook enabled. [The local gate](../scripts/gate.sh)
runs the frontend suite with `--frontend`, the Rust suite with `--rust`, or both
when no flag is given. Cloud CI is manual. The local gate limits concurrency
and lowers process priority for heavy steps.

- For editor performance, run `pnpm test:editor:performance`. After a production
  build, `pnpm check:performance` checks bundle and asset budgets.
- For language-server changes, run `pnpm language-servers:test`.
- Coverage (`pnpm test:coverage`) is separate from the normal Vitest run.
- Optional registry checks require network access. Use `pnpm audit --prod --audit-level high`
  or `cargo deny --workspace --all-features --config src-tauri/deny.toml check` as applicable.

### Shared target directory and stale worktree test binaries

Cargo defaults to `src-tauri/target`. When sharing `CARGO_TARGET_DIR` between
worktrees, a test binary can still embed a deleted checkout path through
`CARGO_MANIFEST_DIR`. Missing fixtures in a workspace run that pass in a
narrower run are a common symptom.

The Rust gate uses [run-nextest.py](../scripts/run-nextest.py) to identify stale
binaries. Check the paths it reports against the sibling `.d` dep-info file or
non-debug binary strings. Entries containing `/@/` alone are harmless debug
mappings. Remove only a confirmed stale binary and its dep-info file, then
rerun the gate. Keep the shared dependency cache.

For desktop builds, also inspect `debug/simpleafy-desktop.d` under the target
directory. When switching back to older source timestamps while both trees
exist, Cargo reused absolute paths to the other tree's embedded English
catalogs. If this occurs, touch the owning sources in the current checkout
(`crates/simpleafy-{lint,preflight}/src/messages.rs`) and the roots of any
changed local dependencies, then rebuild and check the paths again.

### The Rust toolchain pin

Set `channel` in `rust-toolchain.toml` to an exact version. Run
`scripts/gate.sh --rust` and address any new clippy findings in the same PR.

Spelling and grammar in `simpleafy lint` use
harper-core behind the CLI's `proofread` feature, which release builds and the
app turn on. When changing preflight, lint or prose masking, first compare the shared fixtures with
`pnpm exec vitest run src/lib/cli-goldens`. For intentional output changes regenerate them with
`SIMPLEAFY_WRITE_GOLDENS=1 pnpm vitest run src/lib/cli-goldens`.

The Playwright end-to-end suite (`pnpm test:e2e:app`, see
[e2e/README.md](../e2e/README.md)) is **optional and outside the completion gate**.

## How a compile works

1. The frontend reads the backend's `project_engine` descriptor and capabilities.
   Keep controls tied to that descriptor. A filename alone cannot determine
   offline, isolated compile or SyncTeX support.
2. [The compile store](../src/store/compile.ts) calls `compileProject` through
   [the Tauri client](../src/lib/tauri.ts). The desktop adapter dispatches
   through [DocumentEngine](../src-tauri/src/document_engine.rs).
3. Desktop and CLI builds share project path validation, isolated build
   directories and lock policy in `simpleafy-core`. The selected compiler and
   invocation depend on the [engine and project manifest](CompilationEngines.md).
4. The app streams logs and returns compile metadata through JSON IPC. PDF
   bytes travel separately over binary IPC. The frontend uses pdf.js for the
   preview and shows diagnostics in CodeMirror.

## Where state lives

Simpleafy stores app-managed state beneath the user's `~/.simpleafy/` directory.
The application keeps preferences separate from owner-only encrypted
credentials. Do not copy, publish, or commit files from this directory. The
directory also contains project folders (each with its own `.git` repository)
and the application log. Exact credential filenames and key material are
intentionally omitted from public documentation.

## Key extension points

- Add an AI provider → `crates/simpleafy-agent/src/provider.rs` (`CATALOG` + `wire_for`), and mirror the display entry in `packages/ai-core/src/providers.ts` (`PROVIDERS`). OpenAI-compatible providers just need a `base_url`, since routing collapses to four wire formats.
- Add a Tauri command → declare in `src-tauri/src/*.rs`, register in `src-tauri/src/lib.rs`, wrap in `src/lib/tauri.ts`.
- Add a document engine → implement `DocumentEngine` in `src-tauri/src/document_engine.rs`, expose truthful capabilities, add a checksum-pinned sidecar fetch/smoke path, then consume the descriptor in UI controls.
- Add a tool for the AI → `packages/ai-tools/src/tools.ts`. App services it needs go through `AiToolsHost` (adapter in `src/lib/ai-tools.ts`).
- Add a rail tab / palette or omnibar command / AI toolset → register it in `src/contributions/` (see [Architecture](architecture.md#extension-model)).

## Coding style

- TypeScript: follow what's already there. No comments unless asked. Respect `noUnusedLocals`/`noUnusedParameters`.
- Rust: idiomatic, small commands, friendly error strings.
- UI: Tailwind v4 + Geist tokens. Reuse the `Button`/`Tooltip`/`Select` primitives.
- Agent requests can capture Selection, Section or File scope, with Project as the default. Queued and restored requests keep their original scope. Inline rewrites require a selection. Scoped ACP turns validate their baseline and automatically revert frozen-region changes before reporting completion, including errors and cancellation. See [Agent edit scopes](agent-edit-scope.md) for snapshot limits and concurrent-edit handling.
- Arrange panes by dragging their header grips. The Layout menu keeps saved layouts, Zen Mode and reset. Settings > Appearance > Files chooses the panels shown on project open, with at least one selected. Existing default-layout values and saved arrangements keep their formats.
- Settings separates Writing AI (providers, writing and completion models, instructions) from CLI Agents (agent setup, skills, MCP servers and tool access). Their reset actions affect only their own preferences. Retired persona and reasoning preferences are accepted but ignored in old settings exports, and existing backend config data is preserved.
- Keep the single source header and word-count bar consistent with [the editor layout tests](../src/components/editor/Editor.chrome.test.tsx).
- PDF toolbars keep Search, the zoom menu and page navigation visible, with page arrows hidden for one-page documents. More preview controls contains the remaining actions, including annotations and reader view. Zoom in and out live in the zoom menu, and PDF preferences remain in Settings > Appearance > PDF.
- User-facing copy: prefer short sentences. Do not use em dashes or semicolons
  in labels, status text, errors, accessibility text, tool descriptions, or AI
  prompts. Syntax examples and source-language snippets are exempt.

## Releasing

Build locally on Apple Silicon. There is no release pipeline or in-app updater
(ADR-0002). For an intentional release, set the new version before building.

```bash
./scripts/bump-version.sh "$NEW_VERSION"
pnpm tauri build
```

The installers land in `src-tauri/target/release/bundle/`. The build is
unsigned. Each local macOS Apple Silicon build needs matching Tectonic and Biber
sidecars, fetched with `./scripts/fetch-{tectonic,biber}.sh aarch64-apple-darwin`
before it.

`bundle.macOS.minimumSystemVersion` in `src-tauri/tauri.conf.json` is `11.0`, the
first macOS on Apple silicon. The app checks the architecture and the macOS
version before it opens a window and shows an alert on a Mac it cannot run on.

`bundle.resources` maps `LICENSE`, `NOTICE`, `THIRD_PARTY_LICENSES.md` and
`scripts/biber/harden-biber.mjs` into `Contents/Resources/resources/licenses/`,
beside the licences of the bundled latexdiff, skills and Biber. Keep them in
every build you hand over: they are what the recipient needs to see the
AGPL-3.0-or-later terms and the notice of the modified Biber sidecar. The
repository URL in `NOTICE` has to serve the source of the version you ship
(AGPL-3.0-or-later, section 6), so publish the source before you distribute a
build that points at it.

### Moving the TinyTeX pin

`TINYTEX_TAG` in `src-tauri/src/latex_engine.rs` pins the TinyTeX release the
app installs. Move it after each TeX Live release. Once TeX Live moves to a new
year, a TinyTeX from the old year can only install packages from that year's
archive, and the error tells people to update.

1. Pick a release from
   [rstudio/tinytex-releases](https://github.com/rstudio/tinytex-releases/releases)
   built on the new TeX Live, and set `TINYTEX_TAG` to its tag.
2. Download its four archives into one folder: `TinyTeX-<tag>.zip` for Windows,
   `TinyTeX-<tag>.tgz` for macOS, `TinyTeX-<tag>.tar.gz` for Linux x64, and
   `TinyTeX-linux-arm64-<tag>.tar.xz` for Linux ARM64. Outside Linux the test
   below can't read xz, so put the decompressed `.tar` next to that archive.
3. Update all four assets in `tinytex_asset_for`: the byte count, SHA-256,
   member count, expanded size and manifest hash. Set the member count and
   expanded size above the real values first (`u64::MAX` works), because the
   test below stops with no values at the first member over either limit. Then
   run it to get the last three: a mismatch prints the values it found. It stops
   at the first asset that fails, so run it once per asset.
4. Run the test against the four local archives.

   ```sh
   TINYTEX_ARCHIVE_DIR=/path/to/archives cargo test -p simpleafy-desktop --lib pinned_release_archives_pass_reviewed_policies -- --ignored
   ```

After the update, a managed TinyTeX from an older tag shows an Update button in
Settings → Engines → TeX environment → Manage distributions.

