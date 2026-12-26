# Writing with AI

For a sentence or paragraph, use Writing AI to compare suggestions in the editor. For work across files, press ⌘K and run **AI: Toggle Agent Panel**. You can also find it by typing `chat`. A CLI agent can change files on disk as it works.

## Turn AI off

**Settings → General → Disable AI** turns off everything on this page at once: selection rewrite, sentence suggestions, completions as you type, the consistency check, the agent panel, skill sharing with agents and the built-in MCP server. Simpleafy sends no text to a model and starts no agent while it is off, and a turn that is already running stops. The setting is saved on this Mac and is not synced. Turn it back on to restore every feature as it was. Citation lookups and local search keep working.

## Rewrite a selection

1. Open **Settings → Writing AI → Providers and keys**. Save a provider key or connect Ollama, then choose a [default writing model](ai-model-catalog.md).
2. Select text in the editor and press ⌘L. Enter an instruction such as “Shorten this paragraph. Keep the numbers, citations and LaTeX commands.”
3. Click **Submit**. Review the diff and choose **Accept**, **Reject** or **Retry**.

When a rewrite changes numbers, adjacent unit symbols, citation keys, cross-references, labels or formulas, **Check these changes** shows the relevant source before and after. This comparison runs locally on the completed suggestion. It recognizes common notation without expanding macros, checking facts or deciding whether formulas are equivalent. Review the full diff before accepting.

The model receives the selection and your instructions. **Settings → Writing AI → Instructions** lets you set **Custom instructions** for rewrites and sentence suggestions. Add reusable requests under **Saved instructions** and select them in the rewrite box.

Set the [agent's edit scope](agent-edit-scope.md) before clicking **Continue in the Agent panel with full project tools**. A ready agent receives the request immediately, without another confirmation. The message includes your instructions, the original selection and the proposed rewrite. If the agent is busy, the request joins its queue.

## Revise one sentence

Put the cursor in a sentence or select a passage, then press ⌥⌘L. The model receives the text and nearby context.

1. Read **Restatement**. If it changes your meaning, click **Keep original**. Otherwise click **Restatement is right**.
2. Compare the proposed revisions, including changes in tone, length and information. Use **Preview diff** to see one in place.
3. Click **Apply selected** to replace the text.

To get comments without a rewrite, choose **Annotate only**. You can also search the command palette for `Annotate Sentence Only`.

## Get suggestions as you type

With a writing provider configured, Simpleafy requests completions by default as you type in LaTeX files. Each request sends text before and after the cursor to the model. Tab accepts a suggestion and Esc dismisses it.

Set **Settings → Writing AI → Instructions → AI completion model** to **Off** to stop automatic requests and connection warmups. This cancels pending completions and clears AI suggestions. Selection rewrites, sentence suggestions and CLI agents stay available. Pick a model to resume. **Disable AI** in **General** takes priority and preserves your choice.

**Settings → Appearance → Editor → Inline suggestion** controls local word suggestions independently. These suggestions send nothing to a model.

Simpleafy saves your choice on this Mac and includes it in settings exports. Importing a completion choice replaces yours. Without a choice, after a Writing AI reset or if a selected provider becomes unavailable, completions use the default writing model. **Off** prevents this fallback. Older versions that lack **Off** use the default model instead, so turn on **Disable AI** before downgrading to keep requests off.

To check the manuscript as a whole, run [Consistency check](Preflight.md#run-a-consistency-check).

## Connect a CLI agent

1. Open **Settings → CLI Agents** and click **Check installed agents**. The built-in choices are Codex CLI, Pi and Antigravity CLI. Use **Choose…** to locate a command manually.
2. Click **Install bridge** if the agent needs an adapter. Use **Test** to check the command.
3. Open a trusted project. Press ⌘K, search for `Toggle Agent Panel` and choose the agent above the message box.
4. Choose a sign-in method in the panel. For terminal login, finish signing in on the terminal tab, then click **Reconnect after sign-in**. If the agent offers API key sign-in, enter the key in the panel.
5. Select an [edit scope](agent-edit-scope.md), type a request and press Enter. ⇧Enter adds a line. For example, choose **Section** and ask “Check that each figure in this section has a label and a reference. List what you changed.”

Agents use their own models and sign-in. In **Settings → CLI Agents**, use **Find more agents** to search the registry or **Register a custom agent** to enter a command.

The first time the agent panel opens, a short tour points out the panel, the CLI agent, the three-track timeline, the scope bar and the instruction box. It sends nothing, stops when the panel closes and starts over the next time the panel opens. It does not run while **Disable AI** is on.

## Install a CLI agent

When Simpleafy can't find an agent's command line tool, the agent's card shows the vendor's own install command and a link to its instructions, in Settings and in the agent panel. The commands below are the vendors' installers for macOS.

- **Codex CLI**: `curl -fsSL https://chatgpt.com/codex/install.sh | sh`, [instructions](https://learn.chatgpt.com/docs/codex/cli).
- **Pi**: `curl -fsSL https://pi.dev/install.sh | sh`, [instructions](https://pi.dev/).
- **Antigravity CLI**: `curl -fsSL https://antigravity.google/cli/install.sh | bash`, [instructions](https://antigravity.google/docs/getting-started/).

Codex CLI and Pi run their bridge on Node.js. A card that says the agent needs a newer Node.js links to the [Node.js download page](https://nodejs.org/en/download). After installing, click **Check installed agents** again, then **Install bridge** if the card offers it.

## See what the agent reports about usage

The usage button in the agent panel's message box opens what the agent reports for the conversation: context used, tokens, cost and plan limits. Simpleafy shows only what the agent sends. A cost or a plan limit the agent does not report is named as not reported, and an agent that reports nothing says so. **Refresh plan usage** asks the agent for its plan report when it has a `/usage` or `/status` command.

## Review and continue

Expand a turn in the timeline and click **Review**. Inspect the diff and choose **Accept** or **Reject** for each change. Check any reported [out-of-scope edits](agent-edit-scope.md#review-changes) before compiling.

For a rewrite or sentence suggestion, click the file and line number to return to the passage. If the text has changed, choose **Open file only**.

A message sent while the agent works joins the queue. **Send now** adds a plain message to the running request when the agent supports it. Scoped requests wait for their own turn.

Use **Past sessions…** to find a conversation, **Fork conversation** to try another direction with a supported agent, or **Reset agent context** to start fresh.

[User guide](README.md) · [Skills](Skills.md) · [Models](ai-model-catalog.md) · [External clients](mcp.md)
