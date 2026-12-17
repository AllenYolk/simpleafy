# Use a skill with a CLI agent

A skill gives an agent reusable instructions for a task such as reviewing citations.

## Run a skill

1. Open the [agent panel](AICopilot.md#connect-a-cli-agent) in a project. Type `/` in the message box.
2. Choose an item under **Skills**. Its name appears above the message. Selecting the item attaches the instructions. Typing the name as plain text sends only the text.
3. Describe the task. For example, choose `simpleafy-verify-claims` and write “Check the citations in the second paragraph of Results. Quote the sentence each source supports.”
4. Choose the [edit scope](agent-edit-scope.md) and press Enter. A skill that writes a separate report needs permission to create that file.

When you send the message, the agent receives the instructions, the skill folder path and the names of supporting files. It can read those files during the turn. Remove the skill from the message to leave it out.

## Tools a skill names

The agent panel connects no MCP server, so tools such as `literature_search`, `read_paper`, `verify_citation` and `project_map` are not available to the agent. Simpleafy adds a note to the skill it sends: the agent is told to use the `simpleafy` command where it covers the step (`simpleafy compile --json`, `simpleafy check --json`, `simpleafy lint --json`, `simpleafy verify-bib <file> --json`), to use its own file and shell tools for the rest, and to say what it could not do instead of inventing a result. The message box shows a short reminder while a skill is selected.

## Bundled skills

| Skill | Task |
| --- | --- |
| `simpleafy-literature-sweep` | Build an annotated reading list for a research question. |
| `simpleafy-bib-entries` | Add or correct BibTeX records using published metadata. |
| `simpleafy-latex-build` | Diagnose compile errors, edit the source and rebuild. |
| `simpleafy-verify-claims` | Compare claims with the evidence in cited papers. |
| `simpleafy-review-manuscript` | Write a referee report and leave the manuscript unchanged. |
| `simpleafy-pre-submission` | Check a paper against submission requirements. |

## Choose which skills appear

While **Disable AI** is on, Simpleafy stops sharing skills with agents and removes the links it made; turning it back on restores them. Open **Settings → CLI Agents → Skills**. Choose **All projects** to change the default on this Mac. Choose **This project** to override it for the open paper. **Reset** removes a project override.

If a skill is missing from the `/` menu, check its switch for this project. If it says **Invalid**, open the card, correct the problem in `SKILL.md` and validate it again.

## Add a skill

Choose **Create skill** and enter a name, a description of when to use it and the instructions. A name such as `check-notation` becomes the folder name. Use lowercase letters, digits and single hyphens, up to 64 characters.

Use **Add folder** to copy in an existing skill with its own `SKILL.md`. Simpleafy stores skills under `~/.simpleafy/skills/` by default. Review the instructions and any scripts before using an imported skill.

The **Domain shelf** lists extra skills from a configured catalog. Click **Refresh** to update the list and **Install** to download a skill. The bundled catalog contains only the six skills above. A custom catalog uses `SIMPLEAFY_SKILLS_BASE_URL` and the path `/catalogs/skills.json`. Set the variable in the environment that launches Simpleafy, or in your login shell when the app starts from Finder, the Dock or `open`.

[User guide](README.md) · [Writing with AI](AICopilot.md) · [External clients](mcp.md)
