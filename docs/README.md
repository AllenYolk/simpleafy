# Engineering and product documentation

This directory contains references for people using, integrating, and developing
simpleafy. Product pages explain the application's working surfaces and their
limits. Engineering pages describe the contracts behind them, including
architecture, integrations and the local quality gate. Where a screen is part
of the explanation, the pages reuse the curated screenshots in
[`screenshots/`](screenshots/), which the root README shows as well.

| Area | References |
| --- | --- |
| Product surface | [Features](features.md), [General](General.md), [Project library](ProjectLibrary.md), [Editor](Editor.md), [PDF preview](PDFPreview.md), [Source control](SourceControl.md), [Checkpoints](Checkpoints.md) |
| Authoring tools | [Keyboard shortcuts](KeyboardShortcuts.md), [AI Copilot](AICopilot.md), [Citations](Citations.md), [Skills](Skills.md) |
| Document quality | [Preflight](Preflight.md), [Export](Export.md), [Compilation engines](CompilationEngines.md) |
| Integrations | [Integrations](Integrations.md), [MCP integration](mcp.md), [AI model catalog](ai-model-catalog.md) |
| System design | [Product architecture](architecture.md), [Design system](design-system.md), [Development](development.md), [Opening folders from the OS](os-integration.md), [Language-server toolchain](language-server-toolchain.md), [Download sources](download-sources.md), [Deferred app zoom experiment](app-zoom-experiment.md) |

Decisions that are hard to reverse live in `docs/adr/`; the vocabulary lives in
[GLOSSARY.md](../GLOSSARY.md).

End-user task guides are maintained separately from this engineering reference.
