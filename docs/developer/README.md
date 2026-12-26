# Developer documentation

[Back to Simpleafy](../../README.md)

For installation and writing help, start with the [user guide](../README.md).

| Reference | Covers |
| --- | --- |
| [Troubleshooting](../features.md) | Compilation, missing references, file recovery and sync |
| [Compilation engines](../CompilationEngines.md) | The two LaTeX engines and the toolchains behind them |
| [Export](../Export.md) | What a project can write out, and where |
| [Product architecture](../architecture.md) | System boundaries, package ownership, and extension points |
| [Design system](../design-system.md) · [App zoom experiment](../app-zoom-experiment.md) | UI conventions and zoom behavior |
| [Scope](../../SPEC.md) · [Glossary](../../GLOSSARY.md) · [Decisions](../adr/) | Product boundaries, terminology and architectural decisions |
| [Development](../development.md) | Local setup, tests, and contribution workflow |
| [Language-server toolchain](../language-server-toolchain.md) | Fetching, integrity, and distribution policy |
| [MCP integration](../mcp.md) | External clients, access tokens, and approval policies |

## Build from source

Follow the [Apple silicon setup](../../README.md#build-from-source) to install the locked dependencies and both compiler tools. See the [development guide](../development.md) for local testing, build measurements, packaging and signing.

Editor intelligence through TexLab is optional for a local run.
Fetch the language server with `pnpm language-servers:fetch`. See the
[language-server toolchain](../language-server-toolchain.md) for its integrity,
licensing, and distribution policy.

### Command line

The desktop build includes a CLI. To run a CLI from this checkout, first let `pnpm tauri dev` finish building the desktop app and staging its compiler tools. In a second terminal, run these commands from the repository root. Substitute your own manuscript directory for `$HOME/Papers/draft`.

```bash
export SIMPLEAFY_DATA_DIR="$HOME/.simpleafy-dev"
export SIMPLEAFY_APP="${CARGO_TARGET_DIR:-$PWD/src-tauri/target}/debug/simpleafy-desktop"
cargo run -p simpleafy-cli --bin simpleafy -- --help
cargo run -p simpleafy-cli --bin simpleafy -- -C "$HOME/Papers/draft" check
```

- **Settings and MCP.** A separately launched CLI defaults to `~/.simpleafy`. Use the same `SIMPLEAFY_DATA_DIR` as the app for its bibliography verification preference and [MCP connection](../mcp.md). If you set a custom directory, use that path in both terminals.
- **Compiling with Biber.** Point `SIMPLEAFY_APP` at the desktop executable so the CLI finds `tectonic` and `tectonic-biber` beside it. The target-suffixed Biber download in `src-tauri/binaries` alone is insufficient. If the app was built with a custom Cargo target directory, use that same directory here.
- **Installed copies.** Close this terminal before switching back to the installed command, or run `unset SIMPLEAFY_DATA_DIR SIMPLEAFY_APP` if you set them just for this session.

See the [CLI reference](../cli.md) for examples and exit codes.

## Model data and agent checks

Run `pnpm sync:model-metadata` to regenerate the bundled model metadata from models.dev. For a local snapshot, pass the path to `api.json` as the first argument. See [Writing models](../ai-model-catalog.md) for remote overrides.

To test [edit scope](../agent-edit-scope.md) with Pi, set `SIMPLEAFY_LIVE_SCOPE_AGENT` to an authenticated Pi ACP launcher with isolated home and session directories. Set `SIMPLEAFY_LIVE_SCOPE_REPORT` for a redacted report. Run the test from the repository root.

```bash
cargo test -p simpleafy-desktop --lib live_pi_frozen_region_reconciliation -- --ignored --test-threads=1
```

## Contribute

Read the [contributing guide](../../CONTRIBUTING.md) for the development workflow,
code conventions, and required checks. Report security issues through the
[security policy](../../SECURITY.md).

## Credits

Simpleafy builds on
[Tauri](https://tauri.app/),
[React](https://react.dev/),
[CodeMirror](https://codemirror.net/),
[Tectonic](https://tectonic-typesetting.github.io/),
[pdf.js](https://mozilla.github.io/pdf.js/),
[Zustand](https://github.com/pmndrs/zustand),
[Tailwind CSS](https://tailwindcss.com/),
[Harper](https://writewithharper.com/), and
[Hunspell](https://hunspell.github.io/).

Simpleafy is licensed under
[AGPL-3.0-or-later](../../LICENSE). Third-party notices are listed in
[THIRD_PARTY_LICENSES.md](../../THIRD_PARTY_LICENSES.md).
