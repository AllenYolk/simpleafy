# The `simpleafy` command

For a source checkout, follow [Run the CLI from source](developer/README.md#command-line) to find the development compiler tools. When pairing with `pnpm tauri dev`, set `SIMPLEAFY_DATA_DIR="$HOME/.simpleafy-dev"` in the CLI environment unless you chose a different directory for the app. Otherwise the CLI reads the installed app's settings. The examples below use the installed command.

For an installed build, move Simpleafy to **Applications**. Open **Settings → General → System integration** and click **Install** next to **Terminal command**. Open a new terminal and run `simpleafy --version`. Use **Update** if the command points to an older copy.

Run commands in the folder containing the manuscript. To work from another directory, add `-C` and the project path, as in `simpleafy -C ~/Papers/draft compile`.

## Build a PDF

```bash
simpleafy compile
simpleafy compile --main main.tex -o ~/Desktop/paper.pdf
```

`simpleafy compile` reads the saved files. It uses the project's main document, engine and build folder. For a plain folder it detects the main document and reports the choice. A failed build leaves the previous PDF in place. `-o` copies the new PDF to a file or directory only after a successful build.

| Option | Use |
| --- | --- |
| `--main FILE` | Build a different file for this run. With Tectonic this selects V1, even with a root `Tectonic.toml`. |
| `--compiler NAME` | Select a latexmk compiler. Choices are `pdflatex`, `xelatex`, `lualatex`, `uplatex` and `platex`. |
| `--offline` | Use cached compiler resources. |
| `--fast` | Request a fast build. Tectonic V2 always runs the full project profile. |
| `--halt-on-error` | Stop at the first document error. |
| `--timeout SECONDS` | Set the compiler timeout. The default is 300 seconds. Tectonic downloads can extend the wait. |

The CLI blocks LaTeX shell escape even when the project has permission in the app. For a paper that runs external commands, review the commands and [compile in the app](CompilationEngines.md).

## Check a submission

```bash
simpleafy check --profile neurips --anonymous
simpleafy check --format sarif -o preflight.sarif --exit-code --fail-on warning
```

`simpleafy check` skips a build log or PDF that predates the sources. Compile first to include both. Use `--pdf FILE` and `--build-log FILE` to inspect other outputs, or `--no-build-output` to check only the sources.

- `--profile` overrides venue detection. Choose `generic`, `arxiv`, `neurips`, `iclr`, `icml`, `ieee` or `acm`.
- `--checks` selects `compile`, `submission`, `a11y`, `refs`, `privacy` or `all`.
- `--anonymous` checks for names and acknowledgements that could identify authors.

`check.app_only_rules` lists rules the CLI skips, including PDF reading order and tagging. For writing style, use [Preflight](Preflight.md) in the app.

## Find and fix writing errors

```bash
simpleafy lint
simpleafy lint main.tex --dialect british
simpleafy lint main.tex --fix
```

`simpleafy lint` checks the project or the files and folders you name. `--fix` edits files in place. Review the diff for spelling, capitalization, punctuation and repeated words.

Use `--no-prose` to skip spelling and grammar. `--dialect` accepts `american` (default), `australian`, `british`, `canadian` or `indian`. Pass `--words FILE` for extra accepted words, one per line.

## Verify a bibliography

`simpleafy verify-bib references.bib --json` compares entries with published records and leaves the file unchanged. It sends identifiers or titles to DOI.org, arXiv or Crossref. It compares author names locally.

Read `entries` in file order. Each result has a tier of `consistent`, `fieldMismatch`, `notFound` or `unverified`. A completed batch exits 0 even when some entries need review. Turning off online verification in **Settings → Integrations → Bibliography** skips queries and reports the count in `unchecked`.

## Connect an AI client

`simpleafy mcp` starts a server on standard input and output. Use `simpleafy mcp config --client codex` to preview a client configuration. See [MCP](mcp.md) for other clients, permissions and project selection.

## Use results in scripts

```bash
simpleafy compile --json --log tail
simpleafy check --json --exit-code --fail-on error
```

`--json` writes a single result to standard output for a build, check, lint run or bibliography check. Read `ok` and `warnings` first. Failures include `error.kind`, `error.code` and `error.message`. Check `error.hint` for a suggested fix. Detailed results live in `build`, `check`, `lint` or `entries`.

Use `--events` for newline-delimited progress events followed by the result. `--log` accepts `none`, `tail` or `full`. `--no-input` stops a command that needs confirmation.

Both `check` and `lint` accept `--format human`, `--format json` or `--format sarif`. Findings affect the exit code only with `--exit-code`. Choose the lowest failing severity with `--fail-on error` (default), `warning` or `info`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Command completed |
| 1 | Internal error |
| 2 | Invalid arguments or missing confirmation |
| 3 | Project, input, path or file error |
| 4 | Missing tool or system error |
| 5 | Build failed |
| 6 | Authentication required |
| 7 | Network error |
| 8 | Conflict, such as another build holding the project |
| 9 | Findings reached the selected severity |
| 10 | Run limit reached |
| 130 | Interrupted |

## Environment

`SIMPLEAFY_DATA_DIR` changes the data directory from `~/.simpleafy`. `SIMPLEAFY_LATEXMK` selects the latexmk executable. See [Download sources](download-sources.md) for bundle and repository overrides.

[User guide](README.md) · [Keyboard shortcuts](KeyboardShortcuts.md) · [Bibliography](Citations.md)
