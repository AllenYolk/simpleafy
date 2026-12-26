# Choose a writing model

## Connect a provider

Open **Settings → Writing AI → Providers and keys**. Connecting a provider enables [automatic AI completion](AICopilot.md#get-suggestions-as-you-type) in LaTeX files by default unless you have selected **Off**. Each request includes text around the cursor.

- **API provider**. Expand the provider, paste your key and click **Save**. Use **Replace key** to change a saved key.
- **Ollama**. Start Ollama with a model installed, click **Check for Ollama** and select the model. If the list is empty, install a model in Ollama and click **Re-check**.
- **Custom endpoint**. Click **Add custom provider**. Enter the endpoint and authentication details, then add the model ID your server accepts.

Under **Writing AI → Instructions**, set **Default writing model** for rewrites and sentence suggestions. Choose **AI completion model** for automatic requests as you type, or select **Off** to stop them. The [CLI agent panel](AICopilot.md#connect-a-cli-agent) has its own model picker.

## Find a missing model

Open the provider's **Models** list. Turn on the models you want in the picker. If the provider supports model discovery, click **Refresh** to fetch its current list. To add one manually, enter the exact ID under **Add a model id** and click **Add**. **Restore defaults** brings back removed built-in entries.

| Badge | Meaning |
| --- | --- |
| Verified | Simpleafy has tested the model with the assistant. |
| Untested | Simpleafy has no test result for this model. |
| Blocked | Hover over the badge to see the compatibility problem. Choose another model for that task. |

## Refresh model details

To fetch the models your account can use, click **Refresh** inside the provider's **Models** list.

The separate **Refresh** at the bottom of **Providers and keys** concerns metadata such as context length and image support. By default the app uses bundled data. Without `SIMPLEAFY_MODEL_METADATA_URL`, this button returns the current status without downloading anything.

For remote updates, set `SIMPLEAFY_MODEL_METADATA_URL` for model details or `SIMPLEAFY_AI_MODELS_URL` for the compatibility catalog. Use HTTPS addresses in the environment that launches Simpleafy, or in your login shell when the app starts from Finder, the Dock or `open`.

[User guide](README.md) · [Rewrite a selection](AICopilot.md#rewrite-a-selection) · [Inline suggestions](AICopilot.md#get-suggestions-as-you-type)
