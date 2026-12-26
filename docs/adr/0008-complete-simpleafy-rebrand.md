# 0008 — Use the Simpleafy identity throughout the project

**Accepted. Supersedes [ADR-0001](0001-superseded-initial-naming-policy.md).**

Keep the fork independent of upstream package names, credentials and private download infrastructure. Preserve upstream attribution in the [notice](../../NOTICE), citation metadata, acknowledgements, fork history and the app's About view.

| Boundary | Convention |
| --- | --- |
| Rust | `simpleafy-*` crates, `simpleafy-desktop` app, `simpleafy_lib` library, `simpleafy-cli` bundled helper and `simpleafy` standalone command |
| Frontend | `@simpleafy/*` packages and a `simpleafy` prefix for app events, storage keys and error identifiers |
| Environment | `SIMPLEAFY_*`, including `SIMPLEAFY_DATA_DIR`, `SIMPLEAFY_CLI` and `SIMPLEAFY_DOWNLOAD_MIRROR` |
| Project files | `.simpleafy/`, `_simpleafy_entry.tex`, `.simpleafy-latexmkrc`, `.simpleafy-checkpoints` and the `SIMPLEAFYCPARCHV` archive signature |
| Skills | `simpleafy-*` names |

Keep the data directory `~/.simpleafy` and Keychain service `io.github.allenyolk.simpleafy` stable so existing libraries and credentials remain usable.

Use documented [download sources](../download-sources.md) for TeX, language tools, fonts and dictionaries. Support explicitly configured HTTPS mirrors. Use bundled catalogs for skills and AI model metadata by default. Fetch remote catalogs only when their URL overrides are configured.
