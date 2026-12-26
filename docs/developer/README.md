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
| [Glossary](../../GLOSSARY.md) · [Decisions](../adr/) | Product terms and architectural decisions |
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

`simpleafy` manages Simpleafy projects without launching the desktop app. It
builds from source in this repository and is not published as a standalone
package yet.

```bash
cargo run -p simpleafy-cli --bin simpleafy -- --help
cargo run -p simpleafy-cli --bin simpleafy -- -C "$HOME/Papers/draft" check
```

Run these commands from the checkout and substitute your own manuscript directory for `$HOME/Papers/draft`. The installed command defaults to the current directory. Pass `-C <path>` to point at
another project. Run `simpleafy --help` for the full command list. The
[CLI reference](../cli.md) has examples and exit codes.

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
