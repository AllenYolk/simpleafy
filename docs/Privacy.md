# Privacy

Simpleafy stores manuscripts locally. You can write and compile without an AI account. A first compile may download TeX resources. Connecting a writing provider enables automatic requests by default. Review these settings before opening a confidential manuscript.

## What can leave your Mac

| Feature | Where it goes | When | What is sent | How to stop it |
| --- | --- | --- | --- | --- |
| Writing AI: selection rewrite, sentence suggestions, completions as you type, consistency check | The model provider you configured, such as OpenAI, Anthropic or Groq. An Ollama model that runs on this Mac keeps the request on this Mac. Ollama Cloud models appear in the same list. Ollama forwards their requests to its own servers | When you ask for a rewrite or a sentence suggestion, while you type with completions on, and when you run a consistency check | The text the feature works on, such as the selection or the text before and after the cursor, your instruction and your saved writing instructions | For automatic completions alone, set **Writing AI → Instructions → AI completion model** to **Off**. For all AI features, turn on **Disable AI** in **Settings → General**. Removing one provider key does not stop the requests if another configured provider takes over. With no writing provider, manual rewrites and sentence suggestions can use the CLI agent picked for Tools in an older configuration. The current settings have no Tools picker |
| CLI agents in the Agent panel | The agent's own vendor, through the agent program you chose, such as Codex CLI, Pi or Antigravity CLI | When you send a request in the Agent panel or route a manual writing request through a CLI agent | Your request and the project files the agent reads. The agent uses its own sign-in and its own connection | Turn on **Disable AI** in **Settings → General** |
| CLI agent discovery and installation | The ACP catalog at `cdn.agentclientprotocol.com` and the selected package or download host, including npm | Searching **Find more agents** or choosing **Install bridge** | A catalog request (the app filters it locally) or a request for the selected software and its dependencies | Skip registry search and installation if you do not need them |
| Model lists and tests | Your configured provider and, if specified, [catalog URLs](ai-model-catalog.md#refresh-model-details) | When listing or testing models, or refreshing configured catalogs | Provider authentication and model queries, a test prompt for a probe, or a request for catalog data | Leave providers and custom catalog URLs unset if you do not want these connections |
| External MCP clients | The client you connect, which may use a remote model | When the client requests project information | Results from the tools the client can access, potentially including source files | Review [MCP permissions](mcp.md) and disconnect clients you do not use |
| MCP servers you add | The configured remote endpoint or local program | On validation, including when you open **Settings → CLI Agents → MCP** and at one-minute intervals while its settings panel remains loaded | A connection and tool-list request with configured authentication. Local servers can start a process | Disable or remove the server. [Checking a server](mcp.md#check-an-mcp-server) does not attach it to the Agent panel |
| MCP registry search | `registry.modelcontextprotocol.io` | Submitting a search under **Browse registry** | Your search terms | Avoid entering private text or skip the search |
| Citation verification | `doi.org`, `export.arxiv.org` and `api.crossref.org` | After an agent turn changes a bibliography, when you click **Verify bibliography** or when you run `simpleafy verify-bib` | The DOI, arXiv ID or title of the entries checked | Turn off **Verify bibliography entries online** in **Settings → Integrations → Bibliography** |
| Cloud sync | The S3-compatible bucket or the Dropbox account you configured | While sync is on for a project | The project's files, the shared bibliography and the settings that sync | Pause the project, or turn off **Sync on this computer** in **Settings → Integrations → Cloud Sync** |
| Overleaf import | Your Overleaf server, usually www.overleaf.com | When you sign in and import a project | Your Overleaf sign-in and the project you pick | Sign out in **Settings → Integrations → Overleaf** |
| Zotero import | api.zotero.org, or the Zotero desktop app on this Mac | When you connect Zotero and import a library | Your Zotero key or local connection, and the library you import | Disconnect in **Settings → Integrations → Zotero** |
| arXiv import | export.arxiv.org | When you import an arXiv paper | The arXiv id | Nothing is sent until you import |
| Package, font, dictionary and language-server downloads | Your [download source](download-sources.md), including `data1.fullyjustified.net` for Tectonic, `raw.githubusercontent.com` for fonts, CTAN, jsDelivr or GitHub releases | When a compile needs a package, and when you install a font, dictionary or language server | The name of the package or file | Turn on **Offline mode** in **Settings → General** to stop compiles from fetching packages |
| Git | The remote you configured | When you fetch, pull or push | What Git sends to that remote | Don't run those commands |
| Crash report | github.com | When you click **Report a crash (attach logs)** | The draft in the address bar: your system details, the error message and the end of `app.log` with home folder paths, URL credentials and registered secrets replaced | Don't click it. The draft reaches github.com when the page opens, before you submit |

The [development app and CLI](developer/README.md#command-line) can use different settings. Make sure they use the same data directory before relying on a saved preference such as online bibliography verification.

**Disable AI** in **Settings → General** stops the app's AI requests, CLI agent sessions and desktop MCP server. The standalone CLI, citation verification, cloud sync, imports and downloads keep working.

## Local data and credentials

- **No telemetry.** The app has no analytics SDK and reports nothing about how you use it.
- **No update check.** Simpleafy never asks a server whether a newer version exists.
- **Logs.** The app log normally lives in `~/.simpleafy/app.log`. **Settings → Logs** can export a redacted ZIP locally. Inspect it before sharing. Opening a crash report sends a draft to GitHub as described above.
- **Credentials.** The app stores provider keys, Git hosting tokens and MCP secrets in encrypted files in its data directory. The encryption key is accessible to the same macOS account. Cloud sync credentials use the macOS Keychain. CLI agents may store separate sign-in data.
- **External tools.** The app's controls do not govern the network activity of independent programs, including external MCP clients and commands run in a terminal. Review [agent permissions](agent-edit-scope.md) and the [security policy](../SECURITY.md).

[User guide](README.md) · [Writing with AI](AICopilot.md) · [Cloud sync and integrations](Integrations.md)
