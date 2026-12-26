# Security policy

## Report a vulnerability privately

Please keep security reports out of public issues, discussions, pull requests and crash reports.

Use **Security → Report a vulnerability** on [this repository](https://github.com/AllenYolk/simpleafy/security) if available. If the button is missing, contact the maintainer privately using the email listed on [AllenYolk's GitHub profile](https://github.com/AllenYolk). Start with a short description and ask how to share sensitive details.

Include the affected commit or version, macOS version, impact and reproduction steps using a synthetic project. Remove manuscript content, credentials, authorization codes, MCP tokens, account names and identifying paths. We aim to acknowledge reports within 72 hours. Tell us if you prefer to remain anonymous.

## Scope and supported versions

Security fixes target `main`. Only the most recent release is supported once one is available. For a source build, include the output of `git rev-parse HEAD`.

Reports of unintended reads or writes, unsafe command execution, credential disclosure or script injection are especially useful. Include how the project was opened, its trust state, the compiler, any agent permissions and whether the issue involved a preview or an external client.

## Trust boundaries

- **Files.** Library projects normally live under `~/.simpleafy/projects/`. Opening another folder in place permits changes to the original files. Review unfamiliar projects before granting trust, allowing shell escape or enabling command-line tools.
- **Agents.** [Edit scope](docs/agent-edit-scope.md) governs which changes the app keeps after a turn. Agents can read files and execute commands under their own permissions. A project snapshot cannot undo all side effects.
- **Credentials.** The app stores provider keys, Git hosting tokens and MCP secrets in encrypted files in its data folder. The local encryption key is available to the same OS account. Treat the whole folder and its backups as sensitive. Cloud sync credentials use the macOS Keychain.
- **Reports.** Opening a crash report sends a redacted draft to GitHub before submission. See [Privacy](docs/Privacy.md) for details and network controls.
- **Builds.** A local ad-hoc signature does not identify a distributor. See the [distribution guide](docs/development.md#distribution-developer-id-and-notarization) for Developer ID signing and notarization.
