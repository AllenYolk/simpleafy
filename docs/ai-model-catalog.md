# Choose a writing model

## Connect a provider

Open **Settings → Writing AI → Providers and keys**.

- **API provider**. Expand the provider, paste your key and click **Save**. Use **Replace key** to change a saved key.
- **Ollama**. Start Ollama with a model installed, click **Check for Ollama** and select the model. If the list is empty, install a model in Ollama and click **Re-check**.
- **Custom endpoint**. Click **Add custom provider**. Enter the endpoint and authentication details, then add the model ID your server accepts.

Under **Writing AI → Instructions**, set **Default writing model** for rewrites and sentence suggestions. Choose **AI completion model** for inline suggestions. The [CLI agent panel](AICopilot.md#connect-a-cli-agent) has its own model picker.

## Find a missing model

Open the provider's **Models** list. Turn on the models you want in the picker. If the provider supports model discovery, click **Refresh** to fetch its current list. To add one manually, enter the exact ID under **Add a model id** and click **Add**. **Restore defaults** brings back removed built-in entries.

| Badge | Meaning |
| --- | --- |
| Verified | Simpleafy has tested the model with the assistant. |
| Untested | Simpleafy has no test result for this model. |
| Blocked | The picker disables the model. Hover over the badge to read the reason. |

## Refresh model details

At the bottom of **Providers and keys**, **Refresh** updates model details such as context length and image support. To fetch the models your account can use, click **Refresh** inside the provider's **Models** list.

The app includes compatibility and model data. For a managed installation, `SIMPLEAFY_AI_MODELS_URL` selects an HTTPS compatibility catalog and `SIMPLEAFY_MODEL_METADATA_URL` selects an HTTPS model data file. Set these variables in the environment that launches Simpleafy.

[User guide](README.md) · [Rewrite a selection](AICopilot.md#rewrite-a-selection) · [Inline suggestions](AICopilot.md#get-suggestions-as-you-type)
