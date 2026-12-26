# Contributing to Simpleafy

Simpleafy targets single-author LaTeX projects on Apple silicon Macs. The app and user guides are in English. Start with the [user guide](docs/README.md) or the [architecture overview](docs/architecture.md).

## Report a problem

- [Search existing issues](https://github.com/AllenYolk/simpleafy/issues) first. For a bug, include your macOS version, app version or commit, compiler and the smallest example that reproduces it.
- Replace private manuscript text, names, unpublished results, credentials and local paths with invented examples. Review screenshots and log excerpts before posting.
- For a [feature request](https://github.com/AllenYolk/simpleafy/issues/new/choose), describe the writing task and where you get stuck. Discuss large changes before starting work.
- Use the [private security reporting instructions](SECURITY.md) for vulnerabilities.

## Set up a checkout

Fork the repository, clone your fork and create a branch from `main`. Follow [Build from source](README.md#build-from-source) in your checkout, starting with the prerequisites and dependency installation. Fetch **both** compiler tools. Keep the downloaded binaries and generated files out of Git.

`pnpm tauri dev` uses `~/.simpleafy-dev` by default. Use a disposable manuscript for testing. Autosave writes to any folder you open in place. To isolate app data further, set `SIMPLEAFY_DATA_DIR` to a fresh directory. Keep live services and personal credentials out of tests.

For Rust tests, install [cargo-nextest](https://nexte.st/) and make Python 3 available as `python3`. See [local setup](docs/development.md#local-setup-notes) and [native tests](e2e/README.md).

## Make and verify the change

Before committing, check `git var GIT_AUTHOR_IDENT` and `git var GIT_COMMITTER_IDENT`. Both identities appear in public Git history. Use your GitHub noreply address if you want to keep your email private.

Keep changes focused. Use the existing UI components and terminology. Show keyboard focus with a visible tint or border change and follow the [design system](docs/design-system.md). Update the relevant guide when behavior changes.

Run the closest regression test first. For filesystem, Git, process or project boundary changes, cover a failure case. For performance changes, compare the same workload and settings. Then run the applicable local checks from the repository root.

| Change | Run |
| --- | --- |
| Frontend or editor packages | `scripts/gate.sh --frontend` |
| Rust or desktop backend | `scripts/gate.sh --rust` |
| Both | `scripts/gate.sh` |
| Documentation only | Check affected links, examples and instructions |

The local gates cover lint, English catalogs, type checking, production frontend build and Vitest, or Rust formatting, Clippy and nextest. `pnpm install` configures the pre-commit hook. It runs checks for the files you stage, including `cargo nextest` for Rust changes. Keep it enabled. GitHub Actions CI is manual. See [checks before opening a PR](docs/development.md#checks-before-opening-a-pr) for specialized suites.

## Open a pull request

Target `AllenYolk/simpleafy` on `main`. Explain the user-visible result, reference related issue numbers without automatic closing keywords, and list what you tested and what you could not verify. For UI work, use screenshots with sample content. Never distribute a test build with automation hooks.

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Contributions are licensed under the project's [GNU Affero General Public License v3.0 or later](LICENSE). For packaging and distribution see [Releasing](docs/development.md#releasing).
