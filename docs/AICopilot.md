# Writing with AI

For a sentence or paragraph, use Writing AI to compare suggestions in the editor. For work across files, open the agent panel. A CLI agent can change files on disk as it works.

## Rewrite a selection

1. Open **Settings → Writing AI → Providers and keys**. Save a provider key or connect Ollama, then choose a [default writing model](ai-model-catalog.md).
2. Select text in the editor and press ⌘L. Enter an instruction such as “Shorten this paragraph. Keep the numbers, citations and LaTeX commands.”
3. Click **Submit**. Review the diff and choose **Accept**, **Reject** or **Retry**.

The model receives the selection and your instructions. **Settings → Writing AI → Instructions** lets you set **Custom instructions** for rewrites and sentence suggestions. Add reusable requests under **Saved instructions** and select them in the rewrite box.

**Continue in the AI assistant with full project tools** passes your instructions, selection and proposed rewrite to the agent panel. A ready agent can start immediately. To limit the work, set the [agent's edit scope](agent-edit-scope.md) before clicking.

## Revise one sentence

Put the cursor in a sentence or select a passage, then press ⌥⌘L. The model receives the text and nearby context.

1. Read **Restatement**. If it changes your meaning, click **Keep original**. Otherwise click **Restatement is right**.
2. Compare the proposed revisions, including changes in tone, length and information. Use **Preview diff** to see one in place.
3. Click **Apply selected** to replace the text.

To get comments without a rewrite, choose **Annotate only**. You can also search the command palette for `Annotate Sentence Only`.

## Get suggestions as you type

Turn on **Settings → Appearance → Editor → Inline suggestion**. Tab accepts the dim text after the cursor and Esc dismisses it. Set **AI completion model** under **Writing AI → Instructions**.

Inline suggestions send text before and after the cursor to the selected model. For a review of the manuscript as a whole, run [Consistency check](Preflight.md#run-a-consistency-check).

## Connect a CLI agent

1. Open **Settings → CLI Agents** and click **Check installed agents**. The built-in choices are Codex CLI, Pi and Antigravity CLI. Use **Choose…** to locate a command manually.
2. Click **Install bridge** if the agent needs an adapter. Use **Test** to check the command.
3. Open a trusted project. Press ⌘K, search for `Toggle Agent Panel` and choose the agent above the message box.
4. Sign in when prompted. **Open sign-in terminal** starts the agent's login command. After login, click **Reconnect after sign-in**.
5. Select an [edit scope](agent-edit-scope.md), type a request and press Enter. ⇧Enter adds a line. For example, choose **Section** and ask “Check that each figure in this section has a label and a reference. List what you changed.”

Agents use their own models and sign-in. On supported agent cards, **Use my Simpleafy API key** lets you choose a saved provider key. **Find more agents** searches the registry. **Register a custom agent** adds a command you specify.

## Review and continue

Expand a turn in the timeline and click **Review**. Inspect the diff and choose **Accept** or **Reject** for each change. Check any reported [out-of-scope edits](agent-edit-scope.md#review-changes) before compiling.

For a rewrite or sentence suggestion, click the file and line number to return to the passage. If the text has changed, choose **Open file only**.

A message sent while the agent works joins the queue. **Send now** adds a plain message to the running request when the agent supports it. Scoped requests wait for their own turn.

Use **Past sessions…** to find a conversation, **Fork conversation** to try another direction with a supported agent, or **Reset agent context** to start fresh.

[User guide](README.md) · [Skills](Skills.md) · [Models](ai-model-catalog.md) · [External clients](mcp.md)
