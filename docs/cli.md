# The `simpleafy` command

`simpleafy` builds, checks and inspects Simpleafy projects from a terminal. It
uses the same compilers, settings and folders as the app, so a project
builds the same way in both. It also speaks MCP, so AI clients such as
Claude Code, Codex, Cursor and Gemini can work with your project through it.

Every command can print one JSON result (`--json`) with stable error codes
and exit codes, which makes it easy to script and easy for coding agents
to use.

The command has five subcommands: `simpleafy compile`, `simpleafy check`,
`simpleafy lint`, `simpleafy verify-bib` and `simpleafy mcp`. Everything the app does on its own
(checkpoints, templates, project settings, the literature and citation
lookups) stays in the app.

## Install

`simpleafy` comes with Simpleafy and has no separate download. This page covers
the commands in 0.4.8 and later.

- **macOS and Linux:** open Settings › General › Terminal command and choose
  Install. Simpleafy links `simpleafy` into a folder on your PATH (usually
  `~/.local/bin`). The Linux packages also install `/usr/bin/simpleafy`.
- **Windows:** Settings › General › Terminal command copies `simpleafy.exe` to
  `%LOCALAPPDATA%\Simpleafy\bin` and adds that folder to your PATH. Open a
  new terminal afterwards. Remove undoes both, and so does uninstalling
  Simpleafy.
- **Programs Simpleafy starts** (the built-in terminal and the app's own
  tools) find `simpleafy` on their PATH, and its full path in the
  `SIMPLEAFY_CLI` variable, once Simpleafy has set it up on its first launch.
- **AppImage:** Simpleafy copies `simpleafy` instead of linking it. The engines
  stay inside the AppImage, so the copy can use them from the built-in
  terminal, but not from a terminal you open yourself. Use Simpleafy's
  built-in terminal or install a native Simpleafy package.

## Quick start

```bash
simpleafy compile    # writes the PDF into the build folder
simpleafy check      # the app's pre-submission checks
simpleafy lint       # spelling, grammar and style problems
simpleafy mcp        # an MCP server for your AI client
```

`-C <folder>` runs any command against another project folder.

## Verify a bibliography

`simpleafy verify-bib references.bib --json` checks existing entries in file order.
It sends identifiers and titles to DOI.org, arXiv and Crossref. Author matching
happens locally. The command leaves the file untouched. Each result in
`entries` includes its key, content hash, tier, source, authoritative fields,
differing fields and any reason the record could not be verified.
The tiers are `consistent`, `fieldMismatch`, `notFound` and `unverified`.
A completed batch exits 0 even when individual entries need attention.
An unreadable or malformed library produces a project error. Resolved records
are cached under the Simpleafy data directory by entry content and source.
Settings → Integrations → Bibliography controls online verification for the
app and the CLI. When disabled, the report gives the number of entries in
`unchecked` and sends no queries.

## Builds match the app

`simpleafy compile` uses the app's bundled Tectonic 0.17.0 and paired Biber,
or your TeX distribution when you select latexmk. It uses the same compile arguments, the same
`project.json` and the same build folder.

Tectonic is never discovered on the system PATH, and `SIMPLEAFY_TECTONIC` is ignored.
If the bundled executable is missing or cannot run, reinstall Simpleafy; no external
compiler is substituted. Your explicit latexmk / TeX distribution selection is unchanged.

- A folder you opened in place in the app (without a `project.json`) builds
  with the engine and main document you chose in the app, into the app's
  build folder for it (`~/.simpleafy/linked/<id>/build`). Nothing is written
  into your folder.
- The app and the CLI never build the same project at once. The second one
  waits for the first, up to the timeout.
- latexmk projects use the TeX distribution you picked under Settings ›
  Engines › TeX environment › Manage distributions.
- A failed build keeps the last good PDF.
- `-o <file or folder>` copies the PDF somewhere else after a good build.
- Unlike the app, `simpleafy compile` always blocks LaTeX shell commands,
  even for a project you allowed in the app, so a document that needs shell
  escape (minted, PythonTeX) fails here. To build such a document, click
  Allow external commands and build it in the app, or run latexmk yourself
  with `-shell-escape`. Only do this if you trust every file in the
  project.

## Commands

### `simpleafy compile`

```bash
simpleafy compile [--main FILE] [--compiler COMPILER] [-o PATH]
                [--offline] [--fast] [--halt-on-error] [--timeout SECONDS]
```

Compiles the main document once. A failed build keeps the last good PDF and
lists up to 20 errors with their explanations and hints (`-q` lists only
the errors). With `-o` pointing inside the project, writing the copy
doesn't affect the project. `--main` builds another document of the
project (on Windows, `\` works as well as `/`). `--compiler` picks the
LaTeX compiler for latexmk projects (`pdflatex`, `xelatex`, `lualatex`,
`uplatex`, `platex`).

```bash
simpleafy compile -o ~/Desktop/paper.pdf
simpleafy --json compile --log tail
```

`--timeout` stops a compiler after that many seconds (300 by default).
While Tectonic downloads packages, the time counts from the last download,
up to 30 minutes or the `--timeout` value if that's longer.

A plain folder of LaTeX files, with no `project.json` and not opened in the
app, builds with the built-in engine (Tectonic) unless something asks for
latexmk: `--compiler`, `latex.default_engine` set to `latexmk`, a
`% !TEX program` comment naming `pdflatex`, `lualatex`, `uplatex` or
`platex`, or a class that needs upLaTeX or pLaTeX, such as `ujarticle`.
When a `pdflatex` or `lualatex` comment can't run through latexmk on this
computer, the build stays on the built-in engine and prints a warning, with
the code `build.detected_engine` in `--json` output.

When latexmk isn't found, the error's hint says how to get TeX: TinyTeX from
the app if the app is installed, the install steps for this system, and how
to go back to the built-in engine if Tectonic is available.

### `simpleafy check`

```bash
simpleafy check [--profile PROFILE] [--anonymous] [--checks LIST]
              [--format human|json|sarif] [-o FILE] [--exit-code] [--fail-on LEVEL]
              [--build-log FILE] [--pdf FILE] [--no-build-output]
```

Runs the app's Preflight checks: the build log, submission rules for a
venue (`generic`, `arxiv`, `ieee`, `acm`, `journal`, `thesis`; picked
from the main document when you don't name one), accessibility, references
and privacy. It reads the last build's log and PDF when they are newer than
the sources; `--build-log` and `--pdf` name others, and
`--no-build-output` checks the sources only. With `--build-log`,
`check` reads from the log whether that build failed. `--checks` picks
what to report (`compile`, `submission`, `a11y`, `refs`, `privacy` or
`all`).

Some PDF checks (accessibility tags, reading order, résumé parsing) run only
in the app; the JSON report lists them in `app_only_rules`.

With `--exit-code`, findings at `--fail-on` (`error` by default, or
`warning`, `info`) make the command exit with 9, for CI. Offsets in the
JSON report count UTF-16 code units in the file with LF line endings; lines
and columns start at 1.

`--format sarif` writes SARIF 2.1.0 for code scanning. On GitHub:

```bash
simpleafy check --format sarif --output preflight.sarif
```

then upload `preflight.sarif` with `github/codeql-action/upload-sarif`. Use
`--output` rather than `>`: Windows PowerShell 5.1 writes redirected output
as UTF-16.

### `simpleafy lint`

```bash
simpleafy lint [PATH]... [--fix] [--no-prose] [--dialect DIALECT] [--words FILE]...
             [--format human|json|sarif] [-o FILE] [--exit-code] [--fail-on LEVEL]
```

Finds the problems the editor underlines in LaTeX and BibTeX files, and
spelling and grammar problems in LaTeX and Markdown (with Harper).
Without paths it lints the whole project, leaving out dependency and vendored
folders. `--fix` repairs repeated words, typos, punctuation and
capitalization when the fix is certain, keeps each file's line endings and
never touches a file that changed while it was checked. `--words` adds
accepted words, one per line. Spelling uses Harper's dictionary, so it can
differ from the app's spelling dictionaries.

### `simpleafy mcp`

```bash
simpleafy mcp [--bridge auto|always|never]
simpleafy mcp config --client CLIENT [--scope project|user] [--command PATH] [--name NAME]
                   [--write] [--yes]
```

`simpleafy mcp` is an MCP server on stdio. On its own it offers read tools
(project status, the project map and context, files, search, logs, the setup
report, citation lookup) and `compile`. When the app has the project open,
it bridges to the app's own MCP server instead, so you get the app's tools
and its approval prompts (`--bridge always` requires the app,
`--bridge never` never uses it).

`mcp config` prints the entry for `claude-code`, `claude-desktop`,
`codex`, `cursor` or `gemini`, and with `--write` adds it to that
client's settings file (keeping a backup). Inside a project the entry goes
in the project's settings, elsewhere in your user settings; Claude Desktop
has user settings only. `--command` sets the program the client starts (by
default `simpleafy` for a project, or this command's full path for user
settings), and `--name` the server's name in the client (`simpleafy` by
default). Claude Code keeps user servers in its own settings, so with
`--client claude-code --scope user` the command prints the
`claude mcp add` line to run instead, and `--write` is refused.

```bash
simpleafy mcp config --client claude-code --write
```

Each release also carries `simpleafy.mcpb`, a Claude Desktop extension. Open
it and Claude Desktop installs it. It runs `simpleafy mcp --bridge always`
with the `simpleafy` command the app installed, so it needs the app. The MCP
Registry lists the same bundle as `io.github.allenyolk/simpleafy`.

## JSON output

With `--json`, a command writes one JSON result object to stdout and nothing
else. Every result has:

| Field | Meaning |
|---|---|
| `schema_version` | `1` today. It changes only when a field is removed or changes meaning. |
| `type` | `"result"` |
| `ok` | `true` or `false` |
| `command` | the command, such as `"compile"` or `"mcp"` |
| `warnings` | `[{code, message}]`, possibly empty |
| `error` | on failure: `{kind, code, message, hint?, retryable?, details?}` |

Every result with `"ok": false` has an `error`, and the exit code matches
`error.kind`:

| `error.kind` | Exit code |
|---|---|
| `internal` | 1 |
| `usage` | 2 |
| `invalid_input`, `not_initialized`, `invalid_manifest`, `unsafe_path`, `io` | 3 |
| `missing_tool`, `system` (a file outside the project, such as a client's settings, couldn't be read or written) | 4 |
| `build` | 5 |
| `auth` | 6 |
| `network` | 7 |
| `conflict` | 8 |
| `findings` | 9 |
| `interrupted` | 130 |

When the command's own fields already say what went wrong (a failed build or
the findings of `check` and `lint`), `error` carries a general code such
as `build.failed` or `findings`, and the details stay in those fields.

`--events` adds progress lines before the result, each with
`"type": "event"` and an `"event"` name. Progress and warnings for
people go to stderr.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | It worked. |
| 1 | Something inside Simpleafy went wrong (a bug). |
| 2 | The command was used wrongly, or it needs `--yes` to go ahead. |
| 3 | The project is missing or invalid, or a path points outside it. |
| 4 | A tool or the Simpleafy app it needs isn't installed, or a file outside the project (a client's settings) couldn't be read or written. |
| 5 | The build failed. |
| 6 | You need to sign in. |
| 7 | The network failed. |
| 8 | Something else holds the project (another build, the app). |
| 9 | A check found problems. |
| 10 | The agent stopped at its step or time limit. |
| 130 | You pressed Ctrl+C. |

## Tectonic project mode

With the bundled Tectonic engine, a root `Tectonic.toml` selects V2 project compilation automatically. Simpleafy builds the PDF profile named `default`, or the first declared PDF profile, and publishes its PDF, log and SyncTeX data through the same preview and checkpoint pipeline. Failed builds keep the previous successful PDF.

V2 uses the bundle and inputs declared by the project. Simpleafy prepares its runtime configuration outside the source tree; it does not rewrite the author's `Tectonic.toml` or create one when it is missing. The pinned Biber remains paired with the bundled compiler, so incompatible project bundle/Biber versions produce an explicit diagnostic.

A project may store `"tectonic_mode": "v1"` or `"v2"` in its Simpleafy project settings. Omitting the property follows the root manifest automatically. V1 forces the existing single-file `-X compile` path, and removing `Tectonic.toml` safely falls back to V1. Remove `tectonic_mode` to restore automatic following.

The app's compile menu offers Tectonic V1 and V2 and remembers an explicit choice for the project. V2 is disabled until the author adds a root `Tectonic.toml`.

The explicit `--main FILE` option selects V1 for that invocation. V2 runs the complete selected profile; `--fast` applies to the V1 path. Existing latexmk compiler choices are unchanged.

## Environment

| Variable | Use |
|---|---|
| `SIMPLEAFY_DATA_DIR` | Simpleafy's data folder (default: `~/.simpleafy`). |
| `SIMPLEAFY_LATEXMK` | The latexmk compiler to use instead of the one Simpleafy finds. |
| `SIMPLEAFY_APP` | The Simpleafy app to open folders in. An Simpleafy AppImage sets it in the terminals it opens. |
| `SIMPLEAFY_TEX_BUNDLE_URL` | The V1 TeX package bundle override. V2 uses `doc.bundle` from `Tectonic.toml`. |
| `SIMPLEAFY_DOWNLOAD_MIRROR` | Where pinned downloads come from: `automatic`, `original`, or your own mirror's HTTPS address. See [Download sources](download-sources.md). |
| `SIMPLEAFY_TEX_REPOSITORY` | The TeX Live repository tlmgr installs packages from. |
| `SIMPLEAFY_CLI` | Set for programs Simpleafy starts: this command's path. |
| `CODEX_HOME` | Where Codex keeps its settings (for `mcp config`). |
| `CI` | When set to anything but `0` or `false`, Simpleafy never asks questions. |
| `NO_COLOR` | When set, output has no color. |

`--no-input` also turns off questions; a command that needs confirmation
then fails with exit code 2 and asks for `--yes`.

## For AI agents

Simpleafy bundles an `simpleafy-cli` skill that teaches coding agents the loop:

1. `simpleafy --json compile` to build the project,
2. edit the sources,
3. `simpleafy --json compile` again and fix the first error in
   `build.errors`,
4. repeat until the build is clean,
5. `simpleafy --json check` for the pre-submission checks.

Always check `ok`, act on `error.code` and `error.hint`, and don't pass
`--yes` or `--force` without the user's go-ahead.

The MCP server offers the same build as its `compile` tool, plus the
project map, the file tools, the build log, the setup report and citation
lookup.

## What stays in the app

The app alone creates projects, restores checkpoints over a
project, installs TinyTeX and runs external commands from LaTeX (shell escape,
PythonTeX).

## Developing the CLI

The binary target is `simpleafy` so it doesn't clash with the app's own
binary. Run it from the repository with `cargo run -p simpleafy-cli --bin simpleafy -- compile`.
