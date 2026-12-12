# Development

What you need to work on Simpleafy. The app is a [Tauri 2](https://tauri.app) project: a React + TypeScript + Vite frontend that talks over IPC to a Rust backend. Rust selects a compiler through the `DocumentEngine` interface. LaTeX compiles through the bundled Tectonic sidecar, or through latexmk with a system TeX distribution.

## simpleafy setup notes (post-M1, verified on `mbp`, 2026-12-08)

M1 subtraction and cleanup are complete (#29 exit): Simpleafy is a single-user,
English-only (`en`), LaTeX-only desktop workspace built for macOS Apple Silicon
(ADR-0002) with bundled Tectonic/Biber sidecars, CLI subcommands narrowed to
`compile`/`check`/`lint`/`mcp`, Overleaf import-only, CLI agents (pi-first) plus
the thin writing-AI channel (ADR-0003), and the collaboration/web/Notes/Research
Tasks/WYSIWYG/templates/updater surfaces removed.

Completion is gated strictly by code merged to `main` and passing automated checks
(local lint, i18n, typecheck, unit/integration tests, and build)—hands-on GUI
testing, live Playwright runs, and separate `mini` reproduction runs are not
completion gates (see [Agent delivery workflow](agents/workflow.md)). The notes below
record what actually bit on `mbp`; add `mini`-specific quirks here only if you run
into them later.

**Toolchain as installed**

- Node 22.22.0 through nvm (matches `.nvmrc`). `pnpm` exists only inside that Node
  version's `bin/`: Corepack created a shim there after `corepack enable`, so run
  `nvm use` first in every new shell. pnpm 11.9.0 comes from `packageManager`.
- Rust 1.98.1 through rustup (pinned by `rust-toolchain.toml`), with clippy, rustfmt and
  `cargo-nextest` 0.9.152. No `wasm32-unknown-unknown` target: it only serves the browser
  build, which simpleafy deletes.

**Upstream (read-only remote)**

`upstream` points at the read-only upstream baseline repository (see `NOTICE`) and is fetched with tags: we never merge back and never open PRs upstream. Fixes come across only as needed, with

```bash
git fetch upstream --tags
git cherry-pick -x <upstream-sha>     # keep the "(cherry picked from commit …)" line
```

Always keep `-x`: it is the only trace of where a change came from. The fork baseline is
upstream `b062026` (2026-12-06). Because M1 deletes a large part of upstream's surface, expect
cherry-picks to conflict whenever they touch a deleted module; when that happens, port the fix
by hand and note the upstream sha in the commit message.

`gh` resolves `upstream` before `origin`, so with that remote in place every `gh issue` / `gh pr`
call without `-R` reads the `upstream` repository. Run this once per clone:

```bash
gh repo set-default AllenYolk/simpleafy
```

The scripts in `scripts/` do not rely on it: they check `origin`'s URL and pass `-R` explicitly.

**Quality gate**

`scripts/gate.sh` is the gate: lint, the i18n checks, typecheck + build, vitest, then
`cargo fmt`, clippy and nextest over the whole workspace (`--frontend` and `--rust` run
half of it). Automatic cloud CI is paused to conserve Actions minutes. The existing
Ubuntu frontend job is available only on manual dispatch; tests and Rust checks stay local.

The gate is deliberately throttled so a full run does not cook the machine: cargo builds
with 3 jobs, vitest with 2 workers, nextest with 3 test threads, and the heavy steps run
`nice -n 10`. The rule here is "slow is fine, hot is not". The cargo cap lives in the
committed `.cargo/config.toml` (`[build] jobs = 3`), so it covers every cargo invocation —
the gate, an ad-hoc `cargo check`, rust-analyzer — and both machines. Raise them only when
you accept the heat:

```bash
CARGO_BUILD_JOBS=6 VITEST_WORKERS=3 SIMPLEAFY_TEST_THREADS=6 scripts/gate.sh
```

Commits during a cleanup pass use `git commit --no-verify`: the upstream pre-commit hook runs
the whole gate on every commit, which is both slow and hot when you are committing often.

**`pnpm install` fails on xlsx unless Node prefers IPv6**

`xlsx` is fetched from `https://cdn.sheetjs.com`, not from the npm registry. On this
network that host's IPv4 address blackholes (curl times out, http 000) while IPv6 answers.
pnpm retries and then aborts with `[23] The operation was aborted due to timeout`. Install with:

```bash
NODE_OPTIONS=--dns-result-order=ipv6first pnpm install --frozen-lockfile
```

The tarball is checked against the sha512 in `pnpm-lock.yaml`, so the network path does not
affect what gets installed.

**Sidecar scripts need a target triple**

`scripts/fetch-{tectonic,biber}.sh` print usage and exit 0 when called with no
argument, so a silent "success" means nothing was fetched. Pass `aarch64-apple-darwin`.

**Cold start cost on an M4 Pro**

- `pnpm install`: about 6 minutes once the store is warm (1,133 packages, 1.4 GB in `node_modules`).
- First `pnpm tauri dev`: 13m39s from start to a linked binary (22:32:11 to 22:45:50 on an M4 Pro), 965 units. Fetching the 730 MB of crates happens inside that window, not before it, and the app window opens as soon as linking finishes.
- `pnpm tauri dev` compiles and then **launches the app window** (title `Simpleafy`). The build
  emits one linker warning, `__eh_frame section too large`, which only affects exception-handling
  performance.

**Release bundle** (verified on `mbp`, 2026-12-07, after M1)

`pnpm tauri build` finishes clean: the `beforeBuildCommand` frontend build, a
`release` profile compile in 9m38s at the committed 3-job cap, then both bundles.

- `src-tauri/target/release/bundle/macos/Simpleafy.app` and
  `src-tauri/target/release/bundle/dmg/Simpleafy_0.4.14_aarch64.dmg` (113 MB).
- The bundle carries the user-visible identity: `CFBundleName` is `Simpleafy` and the
  identifier is `io.github.allenyolk.simpleafy`. The executable inside is still named
  `simpleafy`, and the bundled CLI helper `Contents/MacOS/simpleafy-cli`
  (`src-tauri/src/bin/simpleafy-cli.rs`) keeps its internal name, per ADR-0001. The
  standalone CLI the user runs is `simpleafy`.
- Only the two live sidecars ship: `tectonic` and `tectonic-biber`. Pandoc and Typst
  are gone from `externalBin`.
- `pnpm tauri build` does **not** sign the bundle: the `.app` it writes carries only the
  main executable's linker ad-hoc signature, has no `Contents/_CodeSignature`, and
  `codesign --verify --deep --strict` fails with `code has no resources but signature
  indicates they must be present`. That is the unsigned `.app` ADR-0002 refers to; a
  distributable DMG needs the manual signing pass below.
- The built app was **not launched**: hands-on GUI launching is not a development
  completion gate (see [Agent delivery workflow](agents/workflow.md)); user feedback
  from later manual testing opens new issues.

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

The signature is ad-hoc, without hardened runtime and without a developer certificate, so
Gatekeeper still rejects it for distribution; a public release needs a Developer ID signature
and notarisation.

**Known M1 residuals**

M1 removes the engine, agent and collaboration surface, not every string that
mentioned them. These are known and deliberately left:

- **About 1,500 of 9,199 English leaf keys (16%) still have no consumer a static
  scan can find.** The second M1 sweep deleted what belongs to features that are gone:
  the whole `catalog`, `diagram`, `collab` and `cloud` namespaces (nothing loads them
  any more, so `LAZY_NAMESPACES` and vite's `LAZY_LOCALE_NAMESPACES` are down to
  `annotations` and `settingsFile`), `researchTools` from 1,615 keys to 23, and the
  orphan keys left by the engine, collaboration, language-switcher and research-task
  cuts. The rest was not swept on purpose: a static scan cannot see computed access.
  `src/lib/app-error.ts` builds `errors.<code>` from a backend error code at runtime,
  several call sites index a catalog by a computed key
  (`$.shell.snippets.languages[language]`, `$.editor.hotkeys.categories[category]`,
  `$.editor.typstSettings.fields[key]`), `src/i18n/locales/en/preflight.json` is
  declared by the contract in `packages/preflight/src/messages.ts`, and the settings
  search index reads keys by path. Deleting on the scan's word would remove keys that
  are still reachable, and neither tsc nor vitest would notice. What is left sits in
  `ai` (339), `settings` (273), `editor` (228), `library` (207) and `shell` (155).
- **Help & About no longer shows GitHub stars and forks.** The block read
  `gh_public_repo_stats`, whose backend command went with the collaboration cut, so
  the block and the `shell.settings.help.{stars,forks}*` keys were removed with it.
- **`src/lib/compile-error-codes.ts` still maps 12 `notebook.*` codes** whose backend
  emitters are gone.
- **`src-tauri/src/overleaf/errors.rs` pins every `overleaf.*` key** through
  `legacy_code`, and a test asserts each `OnlineErrorKind` resolves to an existing
  English key, so those keys stay even where the feature does not.
- **Overleaf sign-out reports an unsent list that Rust never returns.**
  `src/store/overleaf-import.ts` reads `unsent` from `overleafSignOut`, but the Rust
  `OverleafSignOut` command answers with `status` only, so that branch never runs.
  `OverleafUnsentProject` is a local type in `src/lib/overleaf.ts` now that the
  collaboration contract is gone; the branch stays until the command's shape is
  decided.
- **The MCP `read_file` PDF fallback is dead.** `src-tauri/src/pdf_text.rs` asks the
  window for a PDF's text over the `research-pdf-text-request` event, and no frontend
  listener is left. `paper::pdf_pages` reads locally with pdf-extract first, so only a
  PDF pdf-extract cannot read falls through to the missing responder and times out
  after 60 seconds.
- **Research seed tooling survives.** `scripts/{research-seed-catalog,sync-research-seeds,validate-research-seeds}.mjs`
  and `src/developer/{research-seed-catalog,seed-research-projects}.ts` stay because
  `fixtures/research-seeds/` is load-bearing test data for the LaTeX features.
- **`scripts/bump-version.sh` stays.** A release is a local `pnpm tauri build`
  (ADR-0002); the script is how the version moves.
- **`src-tauri/src/program_locator.rs` keeps `HERMES_HOME` and `hermes\bin`** in its
  program lookup table.
- **The Playwright suite is outside the gate and was narrowed statically, not run.**
  `pnpm test:e2e` builds and drives the app, so `scripts/gate.sh` never runs it:
  biome, `tsconfig.json`, vitest and the three cargo steps all stop at `src/`,
  `packages/` and `src-tauri/`. Issue #39 cut the suite down to what the tree still
  has. Eleven specs are gone (the AI panel and chat, WYSIWYG, the export artifacts,
  the zh-Hans and interface-language suites, the mixed-format projects, the AI figure
  and AI mock specs, agent steering and the Mermaid export),
  `104-open-folder-engines` became `104-open-folder-tex-root`, 27 specs were trimmed,
  and the dead helpers went with them (`overleaf-stack.ts`, `windowed-list.ts`,
  `gen-fixtures.mjs` with its two fixtures, the Mermaid export harness).
  `mock-zotero-server.ts` stays as the manual tool `docs/Citations.md` documents.
  The cut is verified statically only: the dead test-id audit went from 36 hits to 0,
  and a standalone `tsc` over `e2e/` went from 317 errors in 38 files to 270 in 33
  with no new error identity, so the 270 left are pre-existing and untouched. Live
  GUI Playwright execution is not a completion gate (see
  [Agent delivery workflow](agents/workflow.md)), so #39 is complete on the merged
  static narrowing.
- **Legacy visual-mode translation labels remain.** The removed controller mocks,
  unused `.wysiwyg-content` styles and missing workspace-tour target have been
  cleared. `editor.json` still retains legacy labels and the package translation
  namespace. Native e2e execution is optional and outside the automated completion
  gate (see #39 and [Agent delivery workflow](agents/workflow.md)).
- **`e2e/fixtures.ts` runs a script that does not exist.** It calls
  `scripts/ci/e2e-freeze-diagnostics.sh` and there is no `scripts/ci/` directory. The
  call is guarded to Linux CI and wrapped in a try/catch that returns, so it silently
  does nothing.
- **Known dead links**: `DISCORD_URL` in `src/lib/community.ts` and `X_URL` in
  `src/components/layout/AboutModal.tsx` and `SettingsModal.tsx`.

## Repo layout

```
simpleafy-desktop/
├── crates/                 retained post-M1 Rust workspace crates (13 total)
│   ├── simpleafy-core/       shared Rust project, path, and build-directory policy
│   ├── simpleafy-cli/        simpleafy CLI (compile / check / lint / mcp) and compiler adapter
│   ├── simpleafy-agent/      one-shot writing-AI channel (ADR-0003)
│   ├── simpleafy-acp/        ACP CLI-agent protocol bridge
│   ├── simpleafy-history/    content-addressed compile checkpoints
│   ├── simpleafy-preflight/  submission & manuscript preflight rules
│   ├── simpleafy-lint/       LaTeX lint & proofreading
│   ├── simpleafy-online/     trimmed Overleaf import client (ADR-0005)
│   └── simpleafy-{doctools,downloads,sandbox,secrets,synctex}/
├── src/                    React app shell (stores, Tauri client, UI kit, port adapters)
│   ├── components/         ui (shadcn-style), layout, editor glue, preview panes, ai
│   ├── contributions/      registers rail tabs / commands / AI toolsets into the registry
│   ├── features/           export, import, synctex, citations, converters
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

## Prerequisites

- Node.js 22.13+ and pnpm 11.9+ (the exact pnpm version is declared in
  `package.json`)
- Rust via [rustup](https://rustup.rs). The version is pinned in
  `rust-toolchain.toml`, and rustup installs it the first time you run `cargo`
  inside the repo.
- [Tauri 2 system dependencies](https://v2.tauri.app/start/prerequisites/) for your OS
- No system TeX distribution is required. The setup scripts stage the same pinned Tectonic and Biber binaries shipped with Simpleafy.

## First run

```bash
pnpm install
host_target="$(rustc -vV | sed -n 's/^host: //p')"
./scripts/fetch-tectonic.sh "$host_target"
./scripts/fetch-biber.sh "$host_target" # pinned Biber 2.17
node scripts/stage-windows-vcruntime.mjs # Windows only
pnpm tauri dev
```

On Windows, `stage-windows-vcruntime.mjs` copies Microsoft's
`vcruntime140.dll` into `src-tauri/binaries/`. TexLab needs it and
Windows doesn't include it, so Simpleafy installs it next to `Simpleafy.exe`. The
script takes the copy from Visual Studio Build Tools, or from `System32` when
that's the only one, and refuses any file Microsoft didn't sign. Windows builds
fail until it has run.

The sidecar scripts fetch only the current host for day-to-day development.
Pass `all` only when preparing every supported target for CI or release work.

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
pnpm tauri build        # produce a distributable bundle
```

The command-line adapter ships inside the desktop app but has no standalone
package yet. Run it from the workspace. Cargo builds it as `simpleafy`, because the desktop package already owns the
name `simpleafy` in this workspace. Help and release archives call it `simpleafy`:

```bash
cargo run -p simpleafy-cli --bin simpleafy -- --help
cargo run -p simpleafy-cli --bin simpleafy -- compile
cargo run -p simpleafy-cli --bin simpleafy -- check --json
cargo run -p simpleafy-cli --bin simpleafy -- lint
```

`simpleafy` works on the current directory unless you pass `-C <path>`. It has
five subcommands: `compile`, `check`, `lint`, `mcp` and `verify-bib`. Output is
human-readable by default; `--json` switches to structured output. A compile
kills its compiler after 300 seconds unless you pass `--timeout <seconds>`.
While TeX packages download, that time counts from the last download line, up
to 30 minutes or the `--timeout` value if that's larger.
The CLI never turns on TeX shell escape. Only the
desktop can, and only through its device-local trust prompt for the system TeX
engine.

Opening a folder in the desktop app is the app's own job now: the CLI has no
`open` command.

The .deb and .rpm packages also install `/usr/bin/simpleafy`. It's a short
script: with arguments it runs `simpleafy-cli`, and with none it starts the app.
Older packages put the app itself at that path, and an older copy that installs
an update restarts through it, so the script has to stay.

The desktop app carries the CLI as a second binary, `simpleafy-cli`, next to its
own executable. Settings can link it into `~/.local/bin` as `simpleafy`, or into
`/usr/local/bin` on a Mac where you can write to that folder. An AppImage gets
a copy instead of a link, because its files vanish when it quits.

The CLI does not bundle compilers. `doctor` lists the ones the project's
engine needs, and when one is missing it prints an install command for the
current platform. If you add an engine tool, give it an entry in
`install_source` next to the others. A test fails when a tool has no hint.

`completions <shell>` prints a shell completion script and `man` prints a
roff manual page. Both are generated from the clap parser, so new flags show
up in them without anyone editing them by hand. Packagers can take them
straight from the built binary.

The interface is not stable before 1.0.0. Any release may add, rename or
remove JSON fields and change exit codes. `--help` says this too, since the
people who depend on the output are usually scripting against it.

### Checks before opening a PR

Make sure these pass:

```bash
pnpm lint                                 # Biome lint over src/ and packages/
pnpm build                                # frontend typecheck (noUnusedLocals/Parameters on)
pnpm test                                 # vitest across src/ and packages/
pnpm language-servers:test                # manifest, checksum, target, URL, and license policy
pnpm audit --prod --audit-level high      # registry-backed npm advisory check
cargo check --workspace                   # all Rust crates compile
cargo fmt --all -- --check                # Rust formatting
cargo clippy --workspace --all-targets -- -D warnings  # Rust lints, as CI runs them
python3 scripts/run-nextest.py shared  # shared core and CLI
cargo deny --workspace --all-features --config src-tauri/deny.toml check  # Rust advisories, licenses, and sources
```

The two audit commands (`pnpm audit` and `cargo deny`) are optional manual
dependency checks that require registry/network access; cloud CI does not run them.

Cloud CI (`.github/workflows/ci.yml`) is manual-only: push and PR events do not
start runners. For an explicit cloud check, run
`gh workflow run ci.yml -R AllenYolk/simpleafy`; it runs `pnpm lint`,
`pnpm i18n:types:check && pnpm i18n:validate`, and `pnpm build` on Ubuntu.
Completion is judged strictly by code merged to `main` and passing local
automated checks (targeted tests / `scripts/gate.sh`)—hands-on
GUI verification is not a gate (see [Agent delivery workflow](agents/workflow.md)). The full gate (tests, clippy, nextest) is
`scripts/gate.sh`, run on a Mac before pushing, so the coverage thresholds in
`vitest.config.ts` (98% of lines, 92% of branches, 96% of functions and
statements) are checked locally with `pnpm test:coverage` rather than in CI.
New code needs tests that keep them there.

`scripts/gate.sh` prints the elapsed time of every step. Measured on `mbp`
(M4 Pro) with the committed `.cargo/config.toml` capping cargo at 3 jobs,
vitest at 2 workers, nextest at 3 threads, and the heavy steps under
`nice -n 10`:

| Step | Time |
|---|---|
| `pnpm lint` | 2 s |
| i18n types | under 1 s |
| i18n catalogs | under 1 s |
| typecheck + build | 77 s |
| vitest (1,239 files, 16,900 tests) | 392 s |
| `cargo fmt` | 2 s |
| `cargo clippy` | 9 s |
| nextest (5,620 tests) | 237 s |

A warm run is about twelve minutes. The first Rust build after a dependency
change is far longer, and that cost is paid once per target directory.

### Shared target directory and stale worktree test binaries

`.cargo/config.toml` sets `target-dir = "src-tauri/target"`. When worktrees
reuse that shared target directory through `CARGO_TARGET_DIR`, test binaries
compiled inside a worktree stay in `src-tauri/target/debug/deps/` after the
worktree is deleted.

Each test binary built from a crate that evaluates `env!("CARGO_MANIFEST_DIR")`
embeds the absolute path of the worktree where it was compiled (for example
`.worktrees/<name>/crates/simpleafy-core`). After that worktree is removed,
Cargo can still consider the binary fresh and `cargo nextest run --workspace
--all-targets` will keep running it. Because the fixture-loading failure does
not print the missing path—for example,
`simpleafy-core::compile_log matches_the_typescript_parser_on_golden_logs`
fails with `no golden fixtures found` while a narrower
`cargo nextest run -p simpleafy-core --test compile_log` selects a different
hash and passes—it is easy to misdiagnose as a code regression.

`scripts/run-nextest.py` runs an automatic pre-check before launching nextest:
it lists the active test binaries for the selected run, inspects their sibling
`.d` dep-info files (`# env-dep:CARGO_MANIFEST_DIR=...`) and non-debug binary
strings for missing `.worktrees/` directories, and aborts with the exact
cleanup command if any are stale.

To inspect and clean manually when running bare `cargo nextest`:

```bash
# List the test binaries nextest will run and check them for .worktrees/ paths
cargo nextest list --workspace --all-targets --message-format json \
  | jq -r '.["rust-suites"][]["binary-path"]' \
  | while read -r bin; do
      if grep -q '.worktrees/' "${bin}.d" 2>/dev/null \
        || strings -a "$bin" | grep -F '.worktrees/' | grep -vq '/@/'; then
        echo "$bin"
        grep 'CARGO_MANIFEST_DIR' "${bin}.d" 2>/dev/null || true
      fi
    done

# Remove any binary whose .worktrees/<name> directory no longer exists,
# together with its .d dep-info file, then re-run nextest
rm -f <stale-binary> <stale-binary>.d
cargo nextest run --workspace --all-targets --test-threads 3
```

Note that freshly rebuilt binaries linked against an `.rlib` built in a deleted
worktree can still carry `.worktrees/.../@/` debug-map entries in `strings -a`
output; those are harmless. Check `<binary>.d` (`# env-dep:CARGO_MANIFEST_DIR=`)
or non-`/@/` strings to confirm whether the binary itself embeds a deleted
worktree path.

### The Rust toolchain pin

`rust-toolchain.toml` names one Rust version. rustup applies it to every plain
`cargo` call in the repo, so the pre-commit hook, CI, the e2e builds, and the
release workflow all compile and lint with the same compiler. Before the pin,
CI floated on the latest stable while local machines stayed wherever they
were, and a commit could pass clippy locally and then fail it on CI with no
code change behind the break.

To move to a newer Rust:

1. Change `channel` in `rust-toolchain.toml` to an exact version, for example
   `1.99.0`. CI rejects `stable` and version ranges on purpose.
2. Run `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`, and
   `python3 scripts/run-nextest.py workspace`. rustup downloads the new version on
   the first call.
3. Fix what the newer clippy reports in the same pull request, so the bump
   lands green.

After M1 removed the collaboration crates (`simpleafy-forge`, `simpleafy-live`,
`simpleafy-research`, `simpleafy-server`, etc.) and upstream's multi-MSRV CI matrix,
Simpleafy builds locally against the single pinned toolchain in
`rust-toolchain.toml` (1.98.1). Spelling and grammar in `simpleafy lint` use
harper-core behind the CLI's `proofread` feature, which release builds and the
app turn on. After changing a preflight rule, a linter or a prose mask,
regenerate the CLI golden files with
`SIMPLEAFY_WRITE_GOLDENS=1 pnpm vitest run src/lib/cli-goldens`.

The Playwright end-to-end suite (`pnpm test:e2e:app`, see
[e2e/README.md](../e2e/README.md)) is **optional and outside the completion gate**.
Under [Agent delivery workflow](agents/workflow.md), live GUI/Playwright runs do not
gate PR merge or ticket completion.

## How a compile works

1. The frontend loads the backend `project_engine` descriptor and its capability flags, then calls `compileProject(projectId, mainDoc, offline)` through Tauri IPC.
2. `simpleafy-core` validates the workspace, resolves the source inside the project root, and prepares the isolated build directory.
3. The desktop adapter dispatches through `DocumentEngine`. UI code must not infer engine behavior from a filename. The `simpleafy` adapter invokes its native compiler runner through the same shared workspace policy.
4. The desktop LaTeX adapter writes `_simpleafy_entry.tex` and invokes Tectonic with `--synctex --keep-logs --print` and, when requested, `--only-cached`. The CLI invokes the selected source directly and normalizes its PDF output to `_simpleafy_entry.pdf`.
Tauri's [sidecar documentation](https://v2.tauri.app/develop/sidecar/) defines
`bundle.externalBin` inputs with target-triple suffixes and exposes the packaged
sidecar under its unsuffixed name at runtime. Simpleafy resolves Tectonic beside
the application executable, matching Tauri's desktop bundle layout. Unit tests
cover macOS app-bundle and Cargo debug/release candidates.

Linux is the exception. `src-tauri/build.rs` stages Tectonic for
`/usr/libexec/simpleafy` in all three package types, and looks there first at
runtime. In `/usr/bin` they would collide with distribution packages, and
linuxdeploy would rewrite them for the AppImage, which crashes a static-pie
binary. Biber stays in `/usr/bin` because linuxdeploy has to see it to bundle
the libraries it needs. `scripts/check-linux-packages.sh` checks the finished
packages.

Tectonic 0.17.0 release archives are checksum-pinned from the official GitHub
Releases API `digest` fields. `scripts/fetch-tectonic.sh` verifies SHA256 before
extracting exactly the root `tectonic`/`tectonic.exe` regular-file member. The
same script is used by CI and every release target, including Windows.

TexLab 5.26.0 has a separate machine-readable manifest, a secure Node
fetcher, and a distribution policy. It is not a Tauri `externalBin`; it
resolves from its consent-gated, checksum-pinned app-local-data installation.
See [Language-server toolchain](language-server-toolchain.md) for the target
matrix, integrity checks, CLI modes, and license obligations.
7. All engines stream normalized log/error events. Rust returns compile metadata through JSON IPC. The PDF itself is fetched separately as raw binary IPC rather than embedded as base64 in the result.
8. The frontend renders PDF bytes with pdf.js and publishes normalized diagnostics to CodeMirror.

Engine descriptors model compilation policy plus formatting/source-preflight
profiles and feature/template-kind sets. Frontend consumers use the
fail-closed files-store descriptor rather than guessing from extensions. See
[Compilation engines](CompilationEngines.md) for what each engine reports.

Both LaTeX engines report `supports_synctex=true`, `supports_offline=true` and
`supports_isolated_compile=true`, so source and PDF sync, the offline compiler
toggle and the isolated figure compile all work. Add engine-specific behaviour
only once the backend capability says so. Do not add extension-based UI
exceptions.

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
- The editor toolbar keeps Undo, Redo, Cite, Figure, Table and Symbols visible. Formatting, math, code navigation, document panels, project info and Find live in More formatting options. Go to PDF and the writable bibliography citation action stay on the right.
- PDF toolbars keep Search, the zoom menu and page navigation visible, with page arrows hidden for one-page documents. More preview controls contains the remaining actions, including annotations and reader view. Zoom in and out live in the zoom menu, and PDF preferences remain in Settings > Appearance > PDF.
- User-facing copy: prefer short sentences. Do not use em dashes or semicolons
  in labels, status text, errors, accessibility text, tool descriptions, or AI
  prompts. Syntax examples and source-language snippets are exempt.

## Releasing

The app is built and run on one machine: macOS on Apple Silicon. There is no
release pipeline and no in-app updater (ADR-0002). A release is a local build:

```bash
./scripts/bump-version.sh 0.2.0
pnpm tauri build
```

The installers land in `src-tauri/target/release/bundle/`. The build is
unsigned. Each local macOS Apple Silicon build needs matching Tectonic and Biber
sidecars, fetched with `./scripts/fetch-{tectonic,biber}.sh aarch64-apple-darwin`
before it.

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
4. Copy the four archives to
   `https://mirror.example.edu/simpleafy/binaries/tinytex/<tag>/`. The app tries that
   folder when GitHub fails.
5. Run the test against the archives. It covers all four assets:

   ```sh
   TINYTEX_ARCHIVE_DIR=/path/to/archives cargo test -p simpleafy pinned_release_archives_pass_reviewed_policies -- --ignored
   ```

After the update, a managed TinyTeX from an older tag shows an Update button in
Settings → Engines → TeX environment → Manage distributions.

