# Development

Simpleafy uses React, TypeScript and Vite in a Tauri 2 webview. The Rust
backend owns filesystem access, compiler selection and process execution.

## Local setup notes

Simpleafy targets Apple Silicon Macs and an English interface. For the supported
features and scope contract, see the [product specification](../SPEC.md).
Start with [Build from source](../README.md#build-from-source) and [Contributing](../CONTRIBUTING.md).

If you use nvm, run `nvm install` in the checkout, then `nvm use` to select [the pinned Node version](../.nvmrc) and make sure
pnpm is on that version's PATH. The package manager version lives in
[package.json](../package.json). Rustup reads [rust-toolchain.toml](../rust-toolchain.toml).
For Rust tests, install `cargo-nextest` and make `python3` available on PATH.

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
- On a cache miss, the Biber script can print `mirror download failed` even when no mirror is set. It tries SourceForge next. Check the final exit status and output path. Stop if the checksum fails.
- Vite can reach the Node heap limit during production builds. The local gate allows 6 GiB. For a manual build, use `NODE_OPTIONS=--max-old-space-size=6144 pnpm build` or set the same option for `pnpm tauri build` if your Mac has enough memory.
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

### Local ad-hoc release

For a signed local image, ask Tauri for just the app. The volume icon is
byte-identical to the app's icon. This avoids creating and mounting a
throwaway DMG. Run the block from the repository root in Bash. Keep any
earlier releases outside Cargo's generated bundle directory.

```bash
(
  set -eu
  NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=6144}" pnpm tauri build --bundles app --no-sign
  APP="${CARGO_TARGET_DIR:-src-tauri/target}/release/bundle/macos/Simpleafy.app"
  OUT=$(mktemp -d)
  STAGE="$OUT/stage"
  mkdir "$STAGE"
  for b in simpleafy-cli tectonic tectonic-biber; do
    codesign --force --sign - "$APP/Contents/MacOS/$b"
  done
  codesign --force --sign - --entitlements src-tauri/entitlements.plist "$APP"
  codesign --verify --deep --strict "$APP"
  ditto "$APP" "$STAGE/Simpleafy.app"
  ln -s /Applications "$STAGE/Applications"
  cp -p "$APP/Contents/Resources/icon.icns" "$STAGE/.VolumeIcon.icns"
  cmp "$STAGE/.VolumeIcon.icns" src-tauri/icons/icon.icns
  taskpolicy -b hdiutil create -volname Simpleafy -srcfolder "$STAGE" -format UDRW "$OUT/staging.dmg"
  taskpolicy -b hdiutil convert "$OUT/staging.dmg" -tasks 1 -format UDZO \
    -imagekey zlib-level=9 -o "$OUT/Simpleafy.dmg"
  taskpolicy -b hdiutil verify "$OUT/Simpleafy.dmg"
  echo "$OUT/Simpleafy.dmg"
)
```

Mount the verified image read-only. Recheck the bundle with
`codesign --verify --deep --strict`, compare the entitlements with
`src-tauri/entitlements.plist`, check both version fields, the icon and
licenses, then run `Contents/MacOS/simpleafy-cli --version` and compile
a local bibliography project offline. Only use the output of a successful
run. Move the verified image out of the temporary directory before cleanup.

`pnpm tauri build` still produces both unsigned bundles. To repeat the
older signing workflow, use that command and take `.VolumeIcon.icns` from
the mounted unsigned image. For a full frontend rewrite, run `pnpm build`
before Tauri. The Tauri hook always runs the same type check and Vite
build, then compares the whole generated tree with `dist`. Equal output
keeps its timestamps so Cargo can reuse the embedded WebView.

<details>
<summary>Release measurements for #349</summary>

Use the #348 machine and sampler settings. With the same 0.7.2 arm64
Release binaries at `2e2aa2ee4`, alternate `pnpm tauri bundle --ci --no-sign`
and the same command with `--bundles app`. Warm each once, then include
signing, staging, final compression and verification in every timed run.
Run both workflows under `taskpolicy -b` and pass `-tasks 1` to every
`hdiutil convert`, including the bundler's via a temporary PATH shim.
Unrestricted compression exceeded 400% and those trials were stopped.

| Median, five pairs | Two images | One image |
| --- | ---: | ---: |
| Tauri bundle (s) | 22.44 | 2.73 |
| Sign and verify app (s) | 0.91 | 1.52 |
| Stage including icon (s) | 2.98 | 0.28 |
| Create and compress final image (s) | 17.91 | 18.94 |
| Verify image (s) | 3.78 | 3.86 |
| Total (s) | 49.92 | 27.09 |
| Final image (bytes) | 118,152,000 | 118,151,956 |

Raw samples use wall seconds / CPU seconds / peak CPU percent / peak RSS MiB.
Phase boundaries use log timestamps sampled roughly every 0.3 s.

```text
Two 49.921/85.707/382.1/307 47.822/86.851/380.4/307 54.904/87.129/295.8/307 53.070/88.074/380.8/306 46.820/86.299/380.4/307
One 26.960/45.030/377.7/273 31.101/45.185/283.5/298 31.811/46.722/338.5/282 26.003/45.672/381.2/298 27.087/45.431/380.5/298
```

Full Release runs below are single observations in seconds. Use
`pnpm tauri build --ci --no-sign --bundles app -- --timings -v`, then
sign and make the final DMG as above. The original command omitted
`--bundles app`. Use background scheduling for Vite and image tools.
An unrestricted Vite sample exceeded the CPU budget and was discarded.
Time Terser calls inside Vite (their sum can overlap other work).
Cargo timings include LTO and linking in the binary rows. The CLI and
desktop links can overlap. The last column runs through image verification.

| Warm input | tsc | Vite (Terser) | Cargo (desktop / CLI binary) | Build CPU s / peak % / MiB | Total s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original repeat | 0.07 | 498 (391) | 387 (197 / 66) | 1204 / 378 / 6207 | ~947 |
| CLI and build config change | 0.08 | 458 (362) | 404 (200 / 69) | 1120 / 367 / 5742 | 890 |
| Repeat with identical assets | 0.09 | 440 (352) | 1.16 (0 / 0) | 633 / 356 / 4921 | 472 |
| Frontend only, enable test hooks | 0.08 | 487 (385) | 441 (232 / 78) | 1184 / 345 / 5066 | 956 |
| Rust only, startup log edit | 0.08 | 441 (350) | 408 (194 / 66) | 1084 / 354 / 6191 | 883 |

For the frontend-only row set `VITE_E2E_HOOKS=1`. For the Rust-only
row warm the [isolated E2E build](../e2e/README.md) in Release mode,
then change only `src-tauri/src/main.rs`. The changed startup literal
appeared in the executable. Cargo also rebuilt the library on that run
because the first E2E build had just generated new embedded assets.

The original repeat followed an offline empty-target build (650 s for
Cargo, image creation stopped at the CPU limit). Cargo reported a generated
Tauri asset as newer on that first repeat. Later it reported a changed
`dist` input when the frontend changed. Inspect the `Dirty` lines when
reproducing this. The first build after generating new assets may still
rebuild once. Only the packaging comparison above has five pairs.

Both production apps contained 182,985,193 bytes of files and passed
`pnpm check:performance` on the corresponding frontend (15,141,525 JS
bytes). In separate empty data directories the old and new apps registered
the test project at 2.75 and 1.90 s. The locked screen precluded a
foreground latency measurement. Keep test-hook builds out of releases.

</details>

The signature is ad-hoc: no developer certificate, no hardened runtime and no notarization, so
macOS blocks the app on every Mac that receives it. A build for other people needs the
Developer ID pass below. Until then the recipient has to follow
[First launch](README.md#first-launch).

<details>
<summary>Cold Release measurements for #365</summary>

Keep four Terser passes and full LTO. The signed app must fit within
181,572,993 bytes at `7ff98ad9f`. One pass added 16,416 bytes. Thin LTO
saved 54–69 s in Cargo but added 17,640,704 bytes at either pass count.
Measure the signed app with `find "$APP" -type f -exec stat -f %z {} + |
awk '{n+=$1} END {print n}'`. Measure the DMG separately.

Use the #348 machine, serial lock, thread limits and sampler below. For
each row extract a fresh `git archive`, copy the pinned arm64 sidecars and
run `pnpm install --offline --frozen-lockfile --ignore-scripts` (20.8–23.9 s
separately, no downloads). Use an empty `CARGO_TARGET_DIR`, no compiler
wrappers, `CARGO_NET_OFFLINE=true`, `CARGO_INCREMENTAL=0` and
`SIMPLEAFY_COMMIT=7ff98ad9f87f`. Start without dist, Vite cache or TS
build info. Time `pnpm tauri build --ci --bundles app --no-sign -- --timings`
through local signing and image verification above. Background Vite and
image tools, serialize Terser across workers and stop above 400% CPU.

| Passes / LTO | tsc / Vite / Cargo s | Wall s | CPU s | Peak % | RSS MiB | App bytes | DMG bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 full | 29 / 485 / 694 | 1236.262 | 1669.287 | 358.6 | 5148 | 181572993 | 116747245 |
| 4 thin | 30 / 437 / 640 | 1133.333 | 1590.613 | 354.9 | 5690 | 199213697 | 118572869 |
| 1 full | 30 / 307 / 659 | 1018.251 | 1418.748 | 377.0 | 5956 | 181589409 | 116754905 |
| 1 thin | 29 / 340 / 590 | 989.052 | 1476.856 | 369.8 | 6463 | 199230113 | 118586262 |
| 4 full | 29 / 525 / 647 | 1231.124 | 1696.150 | 371.6 | 6682 | 181572993 | 116747242 |
| 1 full | 29 / 328 / 670 | 1050.263 | 1458.833 | 352.7 | 5894 | 181589409 | 116754948 |
| 1 full, optimized tauri-codegen | 31 / 311 / 693 | 1061.069 | 1439.321 | 285.6 | 5211 | 181589409 | 116754173 |

Replaying 231 Terser inputs alone (4/2/1, 2/1/4, 1/4/2) took median
55.7/39.9/30.2 s for four/two/one passes. The two-pass build stopped
before packaging. Optimizing only `tauri-codegen` at level 1 with one
codegen unit saved 2.2 s in a three-pair Release library check including
the macro rebuild. The single full run showed no clear Cargo gain.
Peak RSS varied by 1,534 MiB even at baseline. Foreground latency was
unmeasured. All completed images passed strict signature and offline
bibliography checks.

</details>

### Checking the Apple Silicon resource inventory (#332)

Use the local ad-hoc workflow above at `fd5298e0e` and with the packaging
change. Inspect `dist` immediately after Tauri's build. Standalone Vite
still serves the original public tree. Tauri embeds its staged WebView
assets in the desktop executable, separately from `Contents/Resources`.

```bash
RELEASE="${CARGO_TARGET_DIR:-src-tauri/target}/release"
APP="$RELEASE/bundle/macos/Simpleafy.app"
find "$APP/Contents" dist -type f -exec stat -f '%z %N' {} + | sort -rn
find "$APP/Contents" dist -type f -exec shasum -a 256 {} + | sort
plutil -p "$APP/Contents/Info.plist"
pnpm check:performance
```

Check the original `dist` paths in `simpleafy-desktop.d` and the executable
against the built JS, CSS and HTML references. The removed tools library
and research task used 47 tool images and one project image (`02de64483`).
Four other import illustrations left the chooser in `7ed0a55bb`. The last
emoji grid import disappeared in `bdd8d29d3`, yet Vite emitted 38 data
files. The 90 unused inputs totalled 7,266,452 bytes. The 63-byte localized
plist repeated both Simpleafy names from the base plist. If restoring a
consumer, revisit the exclusions in `scripts/build-webview.mjs`.

| Signed arm64 artifact, bytes | Original | Trimmed |
| --- | ---: | ---: |
| App, sum of files | 182,985,209 | 181,572,993 |
| Desktop executable | 53,371,808 | 51,960,032 |
| CLI | 15,259,072 | 15,259,072 |
| Tectonic | 53,703,104 | 53,703,104 |
| Biber | 59,855,280 | 59,855,280 |
| Final DMG | 118,146,761 | 116,747,202 |

Only the desktop executable and code signature manifest changed among
retained files. Licenses (100,624 bytes), skills (127,468), latexdiff
(285,315), all 12 active chooser images and the optional language server
resource directory remain. Both builds passed the JS and PDF asset budgets.
Three repeats per build of the #349 single-image workflow from compiled
binaries took 28.582/23.921/24.987 vs 20.302/31.000/24.929 s on the mini.
The ranges overlap. Report the size reduction only.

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

Install the [Tauri prerequisites for macOS](https://v2.tauri.app/start/prerequisites/) and the toolchains above. Check that `rustc -vV` reports `host: aarch64-apple-darwin`. Use a native arm64 terminal. For frontend-only work, `pnpm dev` runs Vite without the desktop backend. To run the desktop app, use the following commands from the checkout.

```bash
pnpm install --frozen-lockfile
./scripts/fetch-tectonic.sh aarch64-apple-darwin
./scripts/fetch-biber.sh aarch64-apple-darwin
pnpm tauri dev
```

The scripts stage the pinned Tectonic and Biber binaries in `src-tauri/binaries/`. A system TeX distribution is optional. If a checksum fails, stop and check the download source. Do not disable verification. A failure to find a sidecar at build time usually means a fetch failed or the architecture differs.

`pnpm tauri dev` sets `SIMPLEAFY_DATA_DIR` to `~/.simpleafy-dev` unless you override it. Opening an existing project in place still edits its original files. Use a scratch project for tests. To verify your setup, [compile a short document](README.md#compile-your-first-pdf).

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
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=6144}"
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

Follow [Contributing](../CONTRIBUTING.md). Start with focused tests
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

### Workspace measurements

#### Project word counts (#329)

From the repository root run
`cargo test --release -p simpleafy-doctools --lib document_stats_benchmark -- --ignored --nocapture`.
The fixture walks 259 files (1,680,606 bytes, 159,195 words). On the M2 mini
at `ccf5955b9`, listing took 0.72 ms, reading 10.30 ms and counting 33.70 ms
(medians). Three alternating pairs of ten warm runs gave the following
end-to-end native medians in ms, excluding IPC.

| Run | Original (range) | Reuse counts by content (range) |
| --- | --- | --- |
| 1 | 59.60 (56.85–61.47) | 29.16 (26.85–32.13) |
| 2 | 62.11 (56.73–63.75) | 24.42 (24.22–25.11) |
| 3 | 57.70 (56.43–60.23) | 28.06 (24.94–30.46) |

For the editor replay use the [isolated debug app](../e2e/README.md),
unminified Vite output and a local 55,512-word project with 24 included
chapters. Open each of the first two chapters, append ` word` ten times
35 ms after each frame with a 180 ms pause halfway, wait 1,150 ms, select
the last five words for 200 ms and clear. Repeat three times. Time
`document_stats` from the WebView fetch to response and count UTF-8
payload bytes. Each row had four requests and 20,252 response bytes.

| Round | Original ms | Changed ms | Request bytes, old / new |
| --- | --- | --- | --- |
| 1 | 124,118,123,131 | 38,44,35,38 | 57,100 / 57,092 |
| 2 | 125,129,125,117 | 35,48,40,46 | 76,166 / 76,158 |
| 3 | 125,136,127,118 | 33,44,30,50 | 76,366 / 76,358 |

The project IDs differed by two bytes. All response fields, selection
labels and library counts matched. Median request latency fell from 125 to
39 ms. Across 60 edits per build, median dispatch stayed at 3 ms (ranges
2–11 and 2–12), and the next frame at 4 ms (3–17 and 3–18). Reads and
include resolution still run for every request. The process keeps up to
1,024 digests and counts, without manuscript text or paths.

#### Opening a large project (#330)

At `af498ebaf` on the same mini, use two copies of the #329 manuscript,
one in the library (A), one opened in place (B). Give each 24 separate
BibTeX files, a PNG, distinct section names, citation keys and first-page
text. In each fresh isolated debug process open A, close it, inject B's
folder request, then switch A/B twice. Neither project initially has a PDF.
Time from the open request, insert a unique comment as soon as the loaded
main document is editable and switch to split view. Check the last chapter
and citation in the index, the rendered first page's text and all saved
comments after close. Every open issued two compile requests, four source
batches and 24 bibliography reads. B retained the trust prompt.

Three alternating pairs ran offscreen with a timer standing in for suspended
animation frames. Values are ms to first edit plus frame / queryable index /
rendered PDF / span of bibliography reads. Columns follow A B A B A B.

```text
old 221/644/4643/34 241/838/3837/22 148/871/2870/29 161/896/2895/31 164/891/2892/27 404/836/3835/65
new 214/434/4432/27 234/823/3823/20 137/896/2897/20 157/885/2885/22 150/874/2875/24 394/780/3783/61
old 216/1409/4408/37 230/839/3838/24 241/894/2894/32 174/886/2887/27 177/889/2890/26 411/885/3885/60
new 212/545/4544/33 246/814/3814/21 153/897/2897/20 161/887/2886/20 150/893/2893/20 548/892/3910/59
old 214/1078/4076/39 238/797/3796/23 147/873/2872/30 157/891/2891/30 175/892/2893/31 403/837/3836/52
new 210/1109/4108/32 231/659/3670/21 143/887/2887/21 164/889/2889/21 148/873/2871/23 215/838/3839/62
```

Publishing bibliographies once cut their median span from 30.5 to 21.5 ms.
Median editable time on first library open fell from 149 to 144 ms and
across 12 reopens from 151.5 to 133 ms. First-edit dispatch stayed at
3 ms on cold opens and 1 ms on reopens. Linked reopens varied widely
(134–394 vs 132–531 ms). Process launch through fixture setup before the
first request took 1857/1576/1563 vs 6202/1593/1575 ms. These observations
cannot establish a foreground startup, index or PDF speedup.

#### Project lifetime and memory (#331)

Use the isolated debug app at `a612eba02` with offline compilation. Repeat
the following with two library projects, eight chapters of 100 paragraphs,
a PNG, bibliography and a separate 2,000-line review file per project.

1. Sample two seconds after creating the projects. Alternate projects,
   append a numbered comment in CodeMirror and wait for a successful
   compile and the correct chapter in the first PDF page's text layer.
2. Call `agent_turn_begin`, append a marker to the review file on disk,
   call `agent_turn_finish`, then read the changed file via
   `agent_turn_preview`. Check the marker in the returned text. This
   exercises the local review store without sending a prompt or manuscript.
3. After compilation settles, idle two seconds and sample. Type another
   marker immediately before the next switch. After the final edit close
   the project, sample at 5 s and again at 30 s for long runs. Verify the
   pending edits on disk, re-read the first preview and list checkpoints.

Use the `snapshot()` sampler in [measure-compile.py](../scripts/measure-compile.py)
at roughly 0.3 s intervals. Each cell is desktop / WebKit / other child RSS
in MiB, using the last live sample before the marker. Peaks are independent.
WebKit sums the new WebContent, GPU and networking processes. Other children
include Tectonic and the terminal. The driver is excluded. These are
offscreen measurements on the same mini, without forced garbage collection.

| Cycles | Start | Peak | Last cycle | Closed +5 s | Closed +30 s |
| --- | --- | --- | --- | --- | --- |
| 12 | 163.5/334.5/0 | 179.2/671.5/246.5 | 171.7/671.3/7.3 | 171.7/671.5/0 | — |
| 12 | 162.6/335.0/0 | 179.5/596.2/251.7 | 179.5/596.1/7.3 | 170.7/596.1/0 | — |
| 12 | 162.6/327.3/0 | 178.1/570.4/243.0 | 158.5/570.4/7.4 | 158.5/568.3/0 | — |
| 36 | 161.7/327.8/0 | 178.9/803.3/245.3 | 159.9/465.5/7.3 | 160.0/463.3/0 | 159.0/494.3/0 |
| 36 | 161.9/335.9/0 | 177.4/737.3/248.0 | 170.2/737.2/7.4 | 170.2/734.8/0 | 158.9/516.6/0 |

Keep the existing cleanup. WebKit RSS rose during editing but fell from
802.7 to 381.4 MiB between cycles 34 and 35 without a process restart in
the first long run. In the second it fell during idle. Closing cleared
the file and index stores, active editor and compile PDF. Weak references
still reached one editor and zero or two PDF buffers at 30 s. No growing
chain of former views or buffers was reproduced. RSS alone cannot assign
the remaining memory to a particular owner. All pending edits, the first
review and 18 checkpoints for the first project survived both long runs.
Separately, a failed open, a cancelled open and a stopped compile left the
next project's index and rendered PDF on the correct project.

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
NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=6144}" pnpm tauri build
```

The default output is `src-tauri/target/release/bundle/` (or `$CARGO_TARGET_DIR/release/bundle/`). Fetch both [compiler tools](#first-run) before building. The unsigned bundle is an intermediate output. For personal testing follow [Local ad-hoc release](#local-ad-hoc-release). For distribution follow [Developer ID and notarization](#distribution-developer-id-and-notarization). Verify the exact package you intend to share.

Check the packaged executables for local build paths before sharing a disk image.
Rust can embed absolute source paths even in optimized builds. The following
command prints only the names of matching files. If it finds a personal path,
remap the source prefix at build time and check the rebuilt binaries before signing.

```bash
APP="${CARGO_TARGET_DIR:-src-tauri/target}/release/bundle/macos/Simpleafy.app"
LC_ALL=C grep -alF -e "$HOME/" -e "$PWD/" "$APP"/Contents/MacOS/*
```

`bundle.macOS.minimumSystemVersion` in `src-tauri/tauri.conf.json` is `11.0`, the
first macOS on Apple silicon. The app checks the architecture and the macOS
version before it opens a window and shows an alert on a Mac it cannot run on.
Check the deployment target of each sidecar separately. The Biber binary in
the 0.7.2 preview targets macOS 12.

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
