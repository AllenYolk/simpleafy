# Connect an external AI client

Use the [terminal command](cli.md) for a client that starts an MCP server. For a client that takes a URL and headers, connect directly to the running app. To chat with a CLI agent inside Simpleafy, see [Writing with AI](AICopilot.md).

When testing against `pnpm tauri dev`, set `SIMPLEAFY_DATA_DIR` to the same absolute directory in the process that launches the CLI server. The default for the development app is `~/.simpleafy-dev`. Without this setting, the CLI looks for the [desktop connection](#connect-to-the-desktop-app) under `~/.simpleafy` and `auto` can fall back to the standalone server.

The repository's `server.json` and `mcpb/` describe an older packaging format. There is no published MCP bundle to download.

## Check an MCP server

**Settings → CLI Agents → MCP** lets Simpleafy check servers you add. When you open the tab, it checks up to 64 enabled servers and repeats the check every minute while the panel is loaded. Changing tabs can leave it loaded. Validation can start a local command or connect to a remote endpoint and request its tool list, even without an agent conversation. Disable or remove servers you no longer use.

The Agent panel does not pass those servers to CLI agents. To let another client access your manuscript, use one of the two connections below. See [Privacy](Privacy.md) for the data involved.

## Set up a client from Terminal

1. Open Terminal in the manuscript folder. Preview the configuration and check the destination path.

   ```bash
   simpleafy mcp config --client codex
   ```

2. Write the entry and confirm the change.

   ```bash
   simpleafy mcp config --client codex --write
   ```

3. Reload the client. Ask it to call `get_status` and check the project and main document before requesting edits.

Use the name in the first column in place of `codex`.

| Client | Default destination in a project |
| --- | --- |
| `codex` | `.codex/config.toml` |
| `claude-code` | `.mcp.json` |
| `cursor` | `.cursor/mcp.json` |
| `gemini` | `.gemini/settings.json` |
| `claude-desktop` | Claude Desktop user settings. This entry requires the running app and its MCP server. |

Use `--scope project` to target the project explicitly. Outside a project, the default is `--scope user`. Claude Desktop accepts only user settings. For Claude Code user settings, run the `claude mcp add` command that Simpleafy prints.

If a project entry fails because the client cannot find `simpleafy`, rerun `simpleafy mcp config` with `--command "$(command -v simpleafy)"` and the same client and scope. Use `--write` to save the change. User entries already include the full executable path. The CLI backs up an existing file with the suffix `.simpleafy-backup`.

## Choose the project the client sees

`simpleafy mcp` communicates over standard input and output. Its `--bridge` setting determines which project and tools the client gets.

| Mode | Project |
| --- | --- |
| `auto` (default) | Connect to the app when its MCP server has the same project open. Otherwise serve the folder where the command runs. |
| `always` | Use the project open in the app. The connection fails if the app's MCP server is unavailable. |
| `never` | Serve the command's folder independently. Use `-C` to choose another folder. |

The standalone server can read the project, compile and run checks. Try asking the client to call `project_map`, then `compile` and `get_log`. It also offers `get_status`, `context`, `list_files`, `read_file`, `search_project`, `cite_lookup`, `doctor`, `preflight_check` and `lint_sources`. It has no source editing tools. A client with its own file access can still edit files directly.

## Connect to the desktop app

The app's MCP server is part of [Writing with AI](AICopilot.md#turn-ai-off): while **Disable AI** is on, the server does not start and external clients cannot reach the app. The terminal command above keeps working.

1. Open the project. In **Settings → Integrations → Simpleafy MCP**, turn on **Enable MCP server**.
2. Choose **Read-only** for reading and compiling, or select an approval policy for edits.
3. Under **Connect your apps**, copy the connection settings into the client's HTTP server configuration. The snippet includes the local URL and the full bearer token, even when the screen masks it. Keep it out of shared project files.
4. Ask for `get_status`. Check the project again after switching windows or projects.

The server listens on this Mac at `127.0.0.1`. It rejects requests with an `Origin` header, including browser requests. All clients using the token share the same policy. Click **Regenerate** to revoke the old token, then update each client.

### Approve edits

The app shares trusted folders opened in place as read-only. Untrusted folders stay closed to MCP. For a writable library copy, use [Copy into library](ProjectLibrary.md#open-a-folder-or-make-a-copy).

| Approval policy | What happens in Simpleafy |
| --- | --- |
| Confirm every change | Review each file change before applying it. |
| Auto-approve edits, confirm deletes | Writes, replacements, new files and renames go through immediately. Deletions need approval. |
| Trust this connection | Simpleafy skips confirmation for permitted tools except shell commands. This includes deleting files, switching projects and changing the main document. |

**Always allow** on an edit request applies to writes, replacements, new files and renames for the session. Project rules in `approvals.toml` can deny a tool. Keep a project window open for edits and approvals.

### Fix a connection

- **Connection refused**. Check **Enable MCP server** and copy the current URL. Restarting the server can change the port.
- **Unauthorized**. Copy the current token with the `Bearer` prefix in the `Authorization` header.
- **Only read tools appear**. Check `get_status`, the bridge mode, folder trust and **Read-only**. A standalone server offers a different set of tools from the app.

[User guide](README.md) · [CLI](cli.md) · [Skills](Skills.md)
