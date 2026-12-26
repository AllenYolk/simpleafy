# 0003 — Separate CLI agents from writing suggestions

Use external CLI agents over ACP for multi-step tasks. The Agent panel hosts those sessions. A built-in chat agent would duplicate session handling, tool execution, context management and review.

Keep a direct, single-request text path for writing suggestions. Starting an agent process for each completion would add latency while typing. The `simpleafy-agent` crate supports direct requests without a tool loop or persistent chat session.

The original fallback for manual rewriting used Pi. The [current routing code](../../src/lib/ai-route.ts) can use the configured CLI agent when no direct provider is set up. Inline completion still needs a direct provider and never launches a CLI agent. See [Writing AI](../AICopilot.md).
