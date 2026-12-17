import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import enAi from "@/i18n/locales/en/ai.json" with { type: "json" };

const { restore } = await vi.hoisted(async () => {
  vi.resetModules();
  const { initTestI18n, installUiDom } = await import("./tests/ui-fixtures");
  await initTestI18n();
  return installUiDom();
});

import type { AcpEvent } from "@/lib/acp";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { event, session } from "./tests/ui-fixtures";
import { AcpScopeBar } from "./AcpScopeBar";

function tool(sequence: number, data: Record<string, unknown>): AcpEvent {
  return event(sequence, "tool_call", data);
}

function touched(count: number): string {
  return (count === 1 ? enAi.acp.scope.touched_one : enAi.acp.scope.touched_other).replace("{{count}}", String(count));
}

beforeEach(() => {
  useAcpSessionsStore.setState({
    activeByProject: { paper: "saved" },
    sessions: { saved: session("saved") },
    events: { saved: [] },
    permissions: { saved: [] },
    composers: {},
  });
});
afterEach(() => cleanup());
afterAll(restore);

describe("the line under the scope bar", () => {
  it("always says the agent writes to disk itself and Simpleafy does not block it", () => {
    render(<AcpScopeBar projectId="paper" slot="paper" />);
    expect(screen.getByTestId("acp-scope-direct-writes")).toHaveTextContent(enAi.acp.scope.directWrites);
  });

  it("stays when no agent session is open", () => {
    useAcpSessionsStore.setState({ activeByProject: { paper: null } });
    render(<AcpScopeBar projectId="paper" slot="paper" />);
    expect(screen.getByTestId("acp-scope-direct-writes")).toHaveTextContent(enAi.acp.scope.directWrites);
    expect(screen.queryByTestId("acp-turn-touched")).toBeNull();
  });

  it("shows no count before the first turn", () => {
    render(<AcpScopeBar projectId="paper" slot="paper" />);
    expect(screen.queryByTestId("acp-turn-touched")).toBeNull();
  });

  it("counts the files the running turn's tool calls name, live", () => {
    render(<AcpScopeBar projectId="paper" slot="paper" />);
    act(() => {
      useAcpSessionsStore.setState({
        events: {
          saved: [
            tool(1, { locations: [{ path: "/paper/main.tex" }] }),
            tool(2, { content: [{ type: "diff", path: "main.tex" }, { type: "diff", path: "refs.bib" }] }),
          ],
        },
      });
    });
    expect(screen.getByTestId("acp-turn-touched")).toHaveTextContent(touched(2));
    act(() => {
      useAcpSessionsStore.setState({
        events: {
          saved: [
            tool(1, { locations: [{ path: "/paper/main.tex" }] }),
            tool(2, { content: [{ type: "diff", path: "main.tex" }, { type: "diff", path: "refs.bib" }] }),
            tool(3, { locations: [{ path: "chapters/intro.tex" }] }),
          ],
        },
      });
    });
    expect(screen.getByTestId("acp-turn-touched")).toHaveTextContent(touched(3));
  });

  it("shows zero while a turn has named no file yet", () => {
    render(<AcpScopeBar projectId="paper" slot="paper" />);
    act(() => {
      useAcpSessionsStore.setState({ events: { saved: [event(1, "user_message", { text: "Tighten the proof" })] } });
    });
    expect(screen.getByTestId("acp-turn-touched")).toHaveTextContent(touched(0));
  });
});
