# End-to-end tests

Real user journeys against the real app: real WKWebView/WebKitGTK webview,
real Rust backend, real Tectonic compiles, real PDF rendering. Nothing is
mocked. If a test says the PDF compiled with zero errors, a user clicking the
same buttons gets a PDF with zero errors.

## How it works

- `tauri-plugin-playwright` (Rust) is compiled into the app **only** with
  `--features e2e-testing` and exposes a socket bridge to the webview.
  Its result channel is a plugin IPC command, allowed by a runtime capability
  granted only in e2e builds (see `lib.rs`).
- `@srsholmes/tauri-playwright` (npm) gives Playwright's test API
  (`test`, `expect`, locators, auto-waiting) over that bridge.
- `SIMPLEAFY_DATA_DIR` points the app at a throwaway directory, so runs never
  touch `~/.simpleafy`. The webview keeps its storage somewhere else, covered in
  [Isolated web storage](#isolated-web-storage).

## Running

One command (builds, launches, tests, tears down):

```bash
pnpm test:e2e:app
```

### Native compile measurements

On an otherwise idle Apple Silicon Mac, stage the [pinned sidecars](../docs/development.md)
and build the isolated app described below. Keep AC power, low-power mode, viewport,
toolchain, bundle cache and thread limits fixed. Use one worktree at a time. On a
shared machine take the same lock around builds, gates and the entire comparison.
Run the following from the repository root.

```sh
export CARGO_BUILD_JOBS=3 RAYON_NUM_THREADS=2 TOKIO_WORKER_THREADS=2 GOMAXPROCS=2
VITE_E2E_HOOKS=1 NODE_OPTIONS=--max-old-space-size=6144 pnpm tauri build \
  --debug --features e2e-testing --bundles app --config src-tauri/tauri.e2e.conf.json
uv run --no-project scripts/measure-compile.py \
  "${CARGO_TARGET_DIR:-src-tauri/target}/debug/bundle/macos/Simpleafy.app"
```

The runner prints a private temporary directory containing the synthetic projects,
native log, IPC counts in `rows.jsonl` and per-build `samples.csv`. Keep manuscripts
and logs local. The [fixture](tests/performance/compile.spec.ts) runs a short
article and a longer one sequentially. Both use a separate body and one cited
BibTeX entry on page one. Normal mode, offline, split view and checkpoints are
enabled. The E2E boot seed disables Harper and spelling, and the runner uses
nice +10 and one worker each for Tokio, Rayon and Go. Populate the Tectonic
package cache before measuring. Time any first-use
downloads separately. Round 0 records the first clean fixture build and warm-up. Use rounds
1–5 for medians and ranges. Each round clears the build directory, recompiles
unchanged, edits a sentence, changes only the cited entry, then types at 80 ms
intervals with automatic compilation enabled. Compare identical rows. For an A/B
change, keep both bundles and alternate their order across repeated runs.

All milestones are milliseconds since manual dispatch or the final input. Request
is the compile IPC call after debounce, saves and source capture. See the native
debug log for the app lock wait. Spawn is the first observed engine sample, including
input preparation and lock waits. TeX is the span between the first and last
engine samples. Engine is the existing internal clock including output checks and
diagnostics. These intervals overlap. Ready is the request to read the resulting
PDF. Applied is the verified store update. Canvas requires a rendered first page,
the expected text and citation, a replaced canvas or identical output, then a
frame. Interactive includes a CodeMirror caret move and the next frame. Edit is
a separate caret-to-frame probe during compilation. End waits for checkpoint
publication and for project analysis to leave the running state. This is an
observable background-work boundary. Detached metadata writes have no completion event.

Keep the display awake and the window visible for on-screen timing. When macOS
locks, WebKit suspends animation frames. In a hidden test window only, a message
channel and 16 ms timers drive the real page renderer. Rows labelled `hidden`
measure offscreen canvas and editor work. They cannot establish physical display
latency. Discard runs where the window changes visibility or another app opens a
WebKit process.

CPU and summed RSS cover first input or manual dispatch through end. The sampler
polls `ps` with a 50 ms sleep, sums CPU time deltas (100% per core), and stops on
a sample over half the physical cores rounded down, clamped to 1–4. The tree
includes the native app, descendants and new WebKit processes since launch.
Avoid opening other WebKit apps during a run. Shared pages can inflate summed
RSS. Short-lived processes and the last fraction of a CPU interval may be missed.
BibTeX runs inside Tectonic and is counted from its log. Biber is a separate PID.
The E2E hooks and polling add overhead. Treat changes below sampling precision
or within run-to-run variation as inconclusive.

#### Local baseline for #325

[60 samples](compile-baseline.csv) on commit `2c6abdbc2`, Simpleafy 0.7.2 debug
with the production frontend and E2E hooks, macOS 26.7.3, Apple M2 mini, eight
physical cores, AC, low power off, bundled Tectonic 0.17.0. No latexmk was
installed. The existing cache was used offline. No downloads were timed. The two
blank template auto-builds failed offline before fixture setup. All 60 fixture
builds succeeded. The first clean builds took 924 and 892 ms to canvas (1 and
11 pages). The screen was locked throughout, so these are **offscreen** results.
Rerun unlocked to measure visible frames.

Five warm runs per cell. Times in ms are medians with the canvas min–max.
Average CPU is the median per-run average. Peak CPU and RSS are maxima.

| Article | Input | Request | Engine | Canvas (range) | Interactive | End | Caret | CPU ms | Avg / peak % | RSS MiB |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| short | clean | 35 | 221 | 636 (358–655) | 657 | 1850 | 19 | 1050 | 56 / 225 | 870 |
| short | same | 23 | 209 | 620 (336–657) | 641 | 1808 | 19 | 1010 | 56 / 221 | 871 |
| short | sentence | 66 | 204 | 647 (355–674) | 668 | 1948 | 23 | 1080 | 57 / 252 | 874 |
| short | bibliography | 23 | 203 | 618 (327–639) | 637 | 1848 | 20 | 1030 | 53 / 202 | 874 |
| short | typing | 2644 | 205 | 3183 (2893–3304) | 3203 | 4459 | 22 | 1300 | 26 / 185 | 878 |
| long | clean | 47 | 361 | 1110 (998–1257) | 1141 | 2038 | 26 | 2250 | 105 / 279 | 1211 |
| long | same | 29 | 307 | 1151 (1010–1192) | 1182 | 1932 | 23 | 2410 | 126 / 331 | 1220 |
| long | sentence | 96 | 313 | 1215 (1127–1259) | 1251 | 2090 | 27 | 2440 | 115 / 295 | 1238 |
| long | bibliography | 31 | 308 | 1130 (1020–1181) | 1158 | 2000 | 162 | 2130 | 107 / 257 | 1234 |
| long | typing | 2634 | 314 | 3553 (3382–3712) | 3584 | 4655 | 22 | 2430 | 47 / 278 | 1250 |

Each sample had one request, one observed Tectonic PID, one BibTeX pass,
no external Biber, and one preview PDF read. Clean builds ran three TeX
passes, the rest two. The native lock took 0–1 ms. A short TeX span of zero
means only one process sample landed within that build. Initial setup attempts
hit 450% and 525% and were aborted. WebKit content accounted for 390 ms CPU
in the second spike. No build or gate ran alongside the retained samples.

Typing includes the existing 2500 ms debounce. After a sentence edit, median
read request to canvas took 350 and 779 ms, including only 6 and 7 ms to
apply the bytes. Offscreen frame scheduling and occasional long caret delays
limit what this says about interactive use. Checkpoint publication includes
the fixed 1500 ms delay and overlaps rendering. The unchanged builds reused the
checkpoint. Every changed input published one.

#### Automatic compilation for #326

The long article now includes two additional scenarios. With auto compilation
on, `manual` requests a build 150 ms after an edit and observes for at least
3600 ms to catch a delayed rerun. In `during`, a new edit follows the first
build IPC. Latencies start at the final edit and refer to the final build.
Counters and CPU include both builds. The harness also reopens the short
article in a second window and sends overlapping requests to the two projects.

[Scheduling samples](compile-scheduling.csv) use the same app and offscreen
conditions as #325, five warm runs per case. Each had one source write. Times
are medians with min–max for canvas and CPU. Peak CPU and RSS are maxima.

| Action | Requests / starts | Canvas ms | Interactive ms | Caret ms | CPU ms | Avg / peak % | RSS MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Typing with autosave | 1 / 1 | 3533 (3114–3620) | 3566 | 22 | 2540 (1470–2750) | 47 / 239 | 1432 |
| Manual after edit | 1 / 1 | 1306 (1095–1369) | 1338 | 24 | 2740 (2460–3020) | 74 / 270 | 1441 |
| Edit during build | 2 / 2 | 3448 (3417–3568) | 3483 | 26 | 4090 (2940–4150) | 91 / 285 | 1444 |

Both windows completed in 786 ms in the contention check. The second waited
266 ms on the app lock. Two engine PIDs were observed, never concurrently
(1450 CPU ms, 184% average, 288% peak, 1747 MiB). The smaller pilot also
serialized both requests, peaking at 382%. Only the edit during compilation
needed another build, and the final canvas matched that edit. No redundant
automatic start was reproduced. Keep the existing debounce, request coalescing
and global lock. There is no production change or speedup claim.

#### Incremental builds for #327

The [stage samples](compile-incremental.csv) use the same isolated bundle,
inputs and single-worker settings as #326. Each timed build reports the final
request. Stage durations use receipt of the first Tectonic log messages for
TeX, BibTeX, the first rerun, xdvipdfmx and writing artifacts. Preparation
starts at IPC and includes process startup. Rerun includes all subsequent TeX
passes. Finish includes writes, output checks, diagnostics and IPC delivery up
to the PDF read. Batched delivery can put adjacent messages in one millisecond.
The resource columns cover the whole observation through checkpoint settlement.

Five warm samples per row. Durations are medians in ms. Ready and total CPU
include min–max. Peak CPU and RSS are maxima. The timing columns are separate
medians and may not add up.

| Article and input | Request | Prep | TeX | Bib | Rerun | PDF | Finish | Ready | CPU ms | Avg / peak % | RSS MiB | Caret | Canvas |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| short clean | 26 | 70 | 28 | 0 | 43 | 79 | 24 | 272 (237–276) | 1010 (490–1020) | 50 / 201 | 924 | 20 | 627 |
| short same | 18 | 78 | 28 | 1 | 23 | 79 | 25 | 258 (214–278) | 1050 (410–1140) | 53 / 256 | 934 | 20 | 611 |
| short sentence | 62 | 79 | 28 | 0 | 22 | 80 | 23 | 289 (232–301) | 1120 (520–1270) | 56 / 268 | 934 | 21 | 664 |
| short bibliography | 25 | 76 | 28 | 1 | 22 | 79 | 24 | 256 (215–282) | 1000 (550–1390) | 53 / 290 | 931 | 20 | 618 |
| long clean | 31 | 133 | 43 | 0 | 75 | 84 | 26 | 361 (349–419) | 2190 (2050–2340) | 109 / 285 | 1367 | 23 | 1130 |
| long same | 25 | 175 | 4 | 0 | 3 | 79 | 20 | 318 (308–377) | 2150 (1940–2360) | 114 / 283 | 1376 | 33 | 1093 |
| long sentence | 76 | 125 | 54 | 0 | 3 | 78 | 23 | 356 (347–422) | 2510 (2370–2680) | 127 / 339 | 1381 | 170 | 1175 |
| long bibliography | 27 | 120 | 50 | 0 | 40 | 82 | 28 | 314 (311–321) | 2050 (1600–2460) | 105 / 263 | 1389 | 20 | 1079 |

One Tectonic process ran in each case, with one built-in BibTeX pass and no
external Biber. After a sentence edit the internal engine median was 206 ms
(short) and 259 ms (long), compared with 221 and 299 ms from scratch. The
median request-to-read time outside that clock was 25 and 26 ms for the edit.
A long-article log can arrive after the sampled engine start. This inflates
Prep and compresses the TeX intervals, particularly on slow editor frames.
Use the internal clock for attribution. The PDF conversion interval alone was
around 80 ms on the short article.

The second TeX run consumes the freshly generated bibliography. A clean build
also reruns after the auxiliary file changes. No second tool launch or safely
removable pass was found. Keep dependency checks, engine flags and build locks
unchanged. No before/after speedup is claimed.

After timing, the test breaks the included file, checks for diagnostics, fixes
the file and compares incremental recovery with a clean build. Both articles
matched on page count, full text including the revised reference, diagnostics
and forward/inverse SyncTeX. Both exports matched the preview bytes for their
respective builds. Native E2E and the focused 147 nextest cases plus the
offline Tectonic project publication case passed. Running the Rust tests
together under libtest had exposed a shared login-environment fixture in
the argument test. Use nextest for per-test process isolation.

#### Result handling for #328

Build the app at `2726eb3b4` and at the change under test. Save each bundle
before building the next one. Run the current harness against both, under one
lock and the same limits as above.

```sh
for app in Before After After Before Before After After Before Before After; do
  COMPILE_POST_ONLY=1 uv run --no-project scripts/measure-compile.py "e2e-artifacts/$app.app" || break
done
```

Each launch warms the long article with a clean build, then recompiles unchanged,
changes one sentence and makes two consecutive manual requests. The pair starts
early in a wall-clock second because the engine stamps metadata at second
resolution. Check `distinctOutputs` when comparing runs. An unchanged source
can yield different PDF bytes. The [30 measured rows](compile-post.csv) are
in run order. Each launch has its own round zero. All windows were offscreen.

Median ms (min–max), five runs per cell. Post and settled start at the final
result's PDF read request and end at canvas confirmation and background
completion respectively. Canvas and interactive start at the first trigger.
Loads count renderer transitions to ready. Peak CPU and RSS are maxima.

| Case | Post | Canvas | Interactive | Settled | CPU ms | Avg / peak % | RSS MiB | Caret | Loads |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| same Before | 202 (183–208) | 488 | 508 | 1700 (1543–1702) | 910 (840–930) | 46 / 249 | 836 | 21 (18–22) | 1 |
| same After | 184 (180–214) | 466 | 484 | 1575 (1543–1658) | 880 (820–920) | 47 / 250 | 828 | 22 (21–22) | 1 |
| sentence Before | 189 (183–207) | 495 | 514 | 1593 (1558–1680) | 940 (910–1000) | 48 / 249 | 852 | 34 (32–35) | 1 |
| sentence After | 191 (182–201) | 503 | 522 | 1573 (1569–1717) | 970 (900–1000) | 49 / 254 | 850 | 34 (33–38) | 1 |
| pair Before | 157 (154–204) | 808 | 836 | 1607 (1552–1689) | 1760 (1660–1830) | 76 / 354 | 889 | 21 (18–24) | 2 |
| pair After | 10 (9–30) | 656 | 678 | 1605 (1553–1716) | 1380 (1280–1460) | 60 / 367 | 891 | 22 (17–23) | 1 |

Each pair produced the same bytes twice. Each still transferred two 23,036-byte
PDFs for independent verification. Reusing the verified buffer and already
loaded document removed one PDF.js load. The median CPU time for the pair
fell by 380 ms. Peak CPU rose by 13 percentage points and stayed below 400%.
Checkpoint settlement was effectively unchanged. Single-build ranges overlap.

Each pair read one auxiliary file, had zero index transitions to running and
finished two publication attempts. The second request cancelled the pending
first one and reused the existing checkpoint. A sentence change triggered one
index update and a new checkpoint. The test checks indexed source, preview and
diagnostics, compares recovery with a clean build, and verifies that turning off
checkpoints leaves the list unchanged after another edit. SyncTeX, annotations
and checkpoint publication follow the new build even when the canvas is reused.

### Editor performance

Run the book-scale editor performance gate independently:

```bash
pnpm test:editor:performance
```

The fixture is a deterministic, compilable manuscript rather than one copied
line repeated thousands of times. Its 6,200 lines contain 99% distinct
nonempty lines, more than 450,000 characters, 16+ chapters, 70+ sections, ten
formula families, theorems and proofs, tables, lists, quotations, footnotes,
citations, cross-references, prose, and deliberately detectable proofreading
findings. A surrounding project tree adds front matter, an appendix, editorial
notes, and a bibliography.

The deterministic performance gate uses three warm-up runs followed by 20
measured runs and enforces p95 budgets for that manuscript, a 200-file project
near 500,000 characters, project-backed citation completion, syntax
diagnostics, proofreading extraction, inline-math scanning, and completion at
the end of the book.

The native companion in `58-editor-core-stability.spec.ts` opens the Source
Tree and split workspace, compiles the real book with Tectonic, renders its PDF
beside CodeMirror, and keeps project intelligence, Harper, Hunspell, and inline
math active. It then measures repeated distant scrolling and 252 mixed
navigation, slow character-typing, multiline-paste, delete, undo, and redo
actions. Aggregate and per-action p95 ceilings are enforced, the source must be
restored byte-for-byte, and the run allows no blank viewport frames,
line-number drift, missing tree/editor/PDF surfaces, or browser-document scroll
leaks. The same spec also verifies completion stability, feature-surface
agreement, PDF controls, and current/stale SyncTeX behavior.

Or manually, keeping the app open between runs while writing tests:

```bash
# Terminal 1
SIMPLEAFY_DATA_DIR=$(mktemp -d) pnpm tauri dev --features e2e-testing \
  --config src-tauri/tauri.e2e.conf.json
# Terminal 2
pnpm test:e2e
```

The suite is sequential (one worker, one app instance) and assumes a fresh
data dir: specs build on each other (02 creates the `E2E Doc` project that the
later specs open).
Rerunning against an already-used app instance is not supported — relaunch.

## Isolated web storage

The webview keeps its own state (localStorage, IndexedDB, cookies, caches)
outside `SIMPLEAFY_DATA_DIR`, in a location picked from the app's identifier. E2E
builds therefore get their own identifier, `io.github.allenyolk.simpleafy.e2e`, from
`src-tauri/tauri.e2e.conf.json`. Without it, an e2e build shares the
`io.github.allenyolk.simpleafy` store with the installed app: the boot seed rewrites your
real settings (tours, font size, locale), and keys left behind by one run show
up in the next.

Build e2e apps with the overlay:

```bash
VITE_E2E_HOOKS=1 NODE_OPTIONS=--max-old-space-size=6144 pnpm tauri build --debug --features e2e-testing --bundles app \
  --config src-tauri/tauri.e2e.conf.json
SIMPLEAFY_E2E_APP_BINARY="${CARGO_TARGET_DIR:-$PWD/src-tauri/target}/debug/bundle/macos/Simpleafy.app/Contents/MacOS/simpleafy-desktop" \
  ./scripts/e2e.sh
```

`scripts/e2e.sh` and `scripts/e2e.ps1` pass the same overlay to
`pnpm tauri dev`. Each run starts by deleting the e2e identifier's storage, so
every run begins empty. Storage still survives the app restarts inside one
run. In `scripts/e2e.sh`, setting `SIMPLEAFY_E2E_REUSE_DATA_DIR` skips the
reset.

| Platform | Reset at the start of each run |
| --- | --- |
| macOS | `~/Library/WebKit/io.github.allenyolk.simpleafy.e2e`, plus the identifier's folders under `Caches`, `HTTPStorages`, `Application Support`, `Saved Application State` and `Logs` |
| Linux | `io.github.allenyolk.simpleafy.e2e` under `$XDG_DATA_HOME`, `$XDG_CACHE_HOME` and `$XDG_CONFIG_HOME` |
| Windows | `%LOCALAPPDATA%\io.github.allenyolk.simpleafy.e2e` (WebView2's `EBWebView`) and `%APPDATA%\io.github.allenyolk.simpleafy.e2e` |

Every window, the detached preview included, uses this one store. None of
them sets its own data directory, so they all share the app's default web
context.

On macOS, `scripts/e2e.sh` refuses to run a packaged binary that is not
bundled as `io.github.allenyolk.simpleafy.e2e`, because its web storage would not be
isolated: a build with the production identifier writes into the installed
app's store, and a binary outside an app bundle writes into the `simpleafy-desktop`
store that dev sessions use. Rebuild it as an app bundle with the overlay, or
set `SIMPLEAFY_E2E_ALLOW_SHARED_STORAGE=1` to run it anyway (a leftover build
from an earlier setup, for example).

Dev-mode runs on macOS are the exception. A `pnpm tauri dev` binary has no
bundle identifier, so WebKit files its storage under the process name,
`~/Library/WebKit/simpleafy-desktop`, which is also where your own `pnpm tauri dev`
sessions keep theirs. The runner leaves that folder alone. Use a packaged
build when a run must not see state from your dev sessions.

## Writing tests

- Prefer `data-testid` selectors; add ids to the app rather than matching
  Tailwind classes. `getByText` works for user-visible copy.
- The selector engine is CSS (`querySelector`) plus `getByTestId` /
  `getByText` / `getByLabel` / `getByRole` — no `:has-text()`.
- Global shortcuts (Cmd+K etc.): use `pressGlobal` from `helpers.ts`
  (dispatches a window keydown, which the app's real handlers receive).
- Typing into CodeMirror: `typeInEditorAfter` (anchored), `typeInEditorAtStart`
  and `typeAtCaret` from `helpers.ts`.
- Compile assertions: `.pdf-canvas` for a rendered page, the
  `compile-status` testid's `data-severity` attribute for zero-error runs,
  `.textLayer` for text that must appear in the PDF.
- Skip: native OS dialogs (the OS file picker behind import), rendering inside
  secondary native windows, and live replies from a real model.
- **Idempotency**: tests may be re-run against a live app while iterating, so
  restore what you toggle (theme, vim, ignored words), use `\providecommand`
  instead of `\newcommand` for injected LaTeX, and make injected command
  names unique per run. CodeMirror anchors must live inside ONE syntax token
  (no backslash-prefixed anchors - highlighting splits text nodes).
- Rail tabs: use `openRailTab` (handles the persisted collapsed-sidebar state
  AND the re-click-collapses-the-active-tab trap).
- Settings: `openSettings(page, section)`; toggles are `[role="switch"]` with
  their label as `aria-label`.
- TEXTAREAS: the plugin's `fill()` only drives `<input>` (it throws
  "HTMLInputElement.value setter" on textareas) - use `fillTextarea` from
  `helpers.ts` (the CLI-agent composer, the inline editor prompt).
- Hover-revealed controls (`opacity-0 group-hover`): the plugin's `click()`
  waits for visibility and never fires - click the element via `evaluate`
  (`el.click()` works fine on invisible elements).
- Panels that refresh on mount only (source control): after making an edit,
  loop "click Refresh -> check" rather than waiting once; the save-on-compile
  and the panel's own refresh both land asynchronously.
- A `data-severity="ok"` wait passes IMMEDIATELY if the chip is still "ok"
  from an earlier compile in the same test - don't use it as a "my second
  compile finished" signal; wait for the downstream effect instead.

## Opt-in env vars

Set them in your shell, or copy `e2e/.env.example` to `e2e/.env` (gitignored)
and fill in values - `fixtures.ts` loads it in every worker process (loading
it only from the Playwright config does NOT work: workers never see env vars
set while the main process evaluates the config).

| Var | Effect |
| --- | --- |
| `E2E_GITHUB_TOKEN` | Skips the "no Git hosting account is connected" case in `e2e/tests/12-git.spec.ts`, which asserts the Source Control panel with no account connected |
| `E2E_SKIP_NETWORK=1` | Skips the network-dependent font download (`15-fonts`) and dictionary downloads (`91-dictionaries`, `101-multilingual-spelling`), and the live DOI/ISBN/PMID lookups in `74-conversion-matrix` |
| `E2E_AI_TOKEN` | Runs the live-provider tests in `e2e/tests/69-agent-live.spec.ts`: the models the key really has access to, a saved key, a refresh and a rejected key |
