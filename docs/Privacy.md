# Privacy

Simpleafy keeps your projects, settings and logs on your Mac. Nothing is sent anywhere until you use a feature that needs the network. This page lists every feature that can send something, where it goes and when.

## What can leave your Mac

| Feature | Where it goes | When | What is sent | How to stop it |
| --- | --- | --- | --- | --- |
| Writing AI: selection rewrite, sentence suggestions, completions as you type, consistency check | The model provider you configured, such as OpenAI, Anthropic or Groq. An Ollama model that runs on this Mac keeps the request on this Mac. Ollama Cloud models appear in the same list, and Ollama forwards their requests to its own servers; a model whose name carries a `cloud` tag is one of them | When you ask for a rewrite or a sentence suggestion, while you type with completions on, and when you run a consistency check | The text the feature works on, such as the selection or the text before and after the cursor, your instruction and your saved writing instructions | For automatic completions alone, set **Writing AI → Instructions → AI completion model** to **Off**. For all AI features, turn on **Disable AI** in **Settings → General**. Removing a provider key does not stop the requests: another configured provider takes over, and with no key left, selection rewrites and sentence suggestions go to the CLI agent picked for Tools |
| CLI agents in the Agent panel | The agent's own vendor, through the agent program you chose, such as Codex CLI, Pi or Antigravity CLI | When you send a request in the Agent panel | Your request and the project files the agent reads. The agent uses its own sign-in and its own connection | Turn on **Disable AI** in **Settings → General**, or stop using the Agent panel |
| MCP servers you add | The server you added. A remote endpoint runs on another computer | When an agent calls one of the server's tools | What the tool call sends | Remove or disable the server in **Settings → CLI Agents → MCP** |
| Citation verification | DOI.org, arXiv and Crossref | After an agent turn changes a bibliography, and when you click **Verify bibliography** | The DOI, arXiv id or title of each new or changed entry | Turn off **Verify bibliography entries online** in **Settings → Integrations → Bibliography** |
| Cloud sync | The S3-compatible bucket or the Dropbox account you configured | While sync is on for a project | The project's files, the shared bibliography and the settings that sync | Pause the project, or turn off **Sync on this computer** in **Settings → Integrations → Cloud Sync** |
| Overleaf import | Your Overleaf server, usually www.overleaf.com | When you sign in and import a project | Your Overleaf sign-in and the project you pick | Sign out in **Settings → Integrations → Overleaf** |
| Zotero import | api.zotero.org, or the Zotero desktop app on this Mac | When you connect Zotero and import a library | Your Zotero key or local connection, and the library you import | Disconnect in **Settings → Integrations → Zotero** |
| arXiv import | export.arxiv.org | When you import an arXiv paper | The arXiv id | Nothing is sent until you import |
| Package, font, dictionary and language-server downloads | The download source you configured, or the vendor's site, such as CTAN, jsDelivr or GitHub releases | When a compile needs a package, and when you install a font, dictionary or language server | The name of the package or file | Turn on **Offline mode** in **Settings → General** to stop compiles from fetching packages |
| Git | The remote you configured | When you fetch, pull or push | What Git sends to that remote | Don't run those commands |
| Crash report | github.com | When you click **Report a crash (attach logs)** | The draft in the address bar: your system details, the error message and the end of `app.log` with home folder paths, URL credentials and registered secrets replaced | Don't click it. The draft reaches github.com when the page opens, before you submit |

**Disable AI** in **Settings → General** stops every model request and every agent, including completions as you type. Citation verification, cloud sync, imports and downloads keep working.

## What never leaves your Mac

- **No telemetry.** The app has no analytics SDK and reports nothing about how you use it.
- **No update check.** Simpleafy never asks a server whether a newer version exists.
- **Logs.** The app log stays in `~/.simpleafy/app.log`. **Settings → Logs** exports a redacted copy as a zip file, and nothing is sent unless you export it or click **Report a crash (attach logs)**.
- **Keys.** Provider keys and cloud sync tokens are stored in the macOS Keychain and are sent only to the service they belong to.

[User guide](README.md) · [Writing with AI](AICopilot.md) · [Cloud sync and integrations](Integrations.md)
