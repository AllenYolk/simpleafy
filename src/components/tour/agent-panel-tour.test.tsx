import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render as renderWithoutProviders, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { restore } = await vi.hoisted(async () => {
  vi.resetModules();
  const { initTestI18n, installUiDom } = await import("@/components/ai/acp/tests/ui-fixtures");
  await initTestI18n();
  return installUiDom();
});
vi.mock("@/lib/acp", async (original) => ({
  ...await original<typeof import("@/lib/acp")>(),
  acpSessionPage: vi.fn(), acpCatalog: vi.fn(), acpSessions: vi.fn(), acpSnapshot: vi.fn(), acpEvents: vi.fn(),
  acpStart: vi.fn(), acpAuthenticate: vi.fn(), acpDisconnect: vi.fn(), acpReconnect: vi.fn(),
  acpSetModel: vi.fn(), acpPrompt: vi.fn(), acpPermission: vi.fn(), acpCancel: vi.fn(), acpCancelStart: vi.fn(),
  onAcpEvent: vi.fn(), onAcpResync: vi.fn(),
  onAcpSession: vi.fn(async () => () => {}), onAcpBufferRequest: vi.fn(async () => () => {}),
}));
vi.mock("@/lib/skills", async (original) => ({
  ...await original<typeof import("@/lib/skills")>(),
  useSkills: () => ({ data: [], isPending: false, isFetching: false }),
}));
import type { ReactNode } from "react";
import {
  acpCatalog, acpEvents, acpSessionPage, acpSessions, acpSnapshot, onAcpEvent, onAcpResync,
  type AcpEvent, type AcpSnapshot,
} from "@/lib/acp";
import { ChatPanel } from "@/components/ai/ChatPanel";
import { agent, event, session } from "@/components/ai/acp/tests/ui-fixtures";
import { clearExpansionState } from "@/components/ai/activity/expansion-state";
import { tourRegistry } from "@/lib/tours/registry";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useComposerDrafts } from "@/store/composer-drafts";
import { useFilesStore } from "@/store/files";

function render(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithoutProviders(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

function selectorsFor(steps: readonly { id: string; target: string; spotlightTarget?: string }[]) {
  return steps.flatMap((step) =>
    [step.target, step.spotlightTarget]
      .filter((selector): selector is string => Boolean(selector))
      .map((selector) => ({ step: step.id, selector })),
  );
}

function missingTargets(steps: readonly { id: string; target: string; spotlightTarget?: string }[]) {
  return selectorsFor(steps)
    .filter(({ selector }) => document.querySelector(selector) === null)
    .map(({ step, selector }) => `${step} -> ${selector}`);
}

let snapshots: Record<string, AcpSnapshot>;
let history: Record<string, AcpEvent[]>;

beforeEach(() => {
  vi.resetAllMocks();
  snapshots = {};
  history = {};
  useFilesStore.setState({ projectId: "paper" });
  useAcpSessionsStore.setState({ catalog: [], sessions: {}, events: {}, permissions: {}, activeByProject: {}, composers: {}, errors: {} });
  useComposerDrafts.setState({ drafts: {} });
  vi.mocked(acpCatalog).mockResolvedValue([]);
  vi.mocked(acpSessionPage).mockImplementation(async () => ({ sessions: Object.values(snapshots).map((value) => value.session), hasMore: false }));
  vi.mocked(acpSessions).mockImplementation(async () => Object.values(snapshots).map((value) => value.session));
  vi.mocked(acpSnapshot).mockImplementation(async (_project, id) => {
    if (!snapshots[id]) throw new Error("Conversation missing");
    return snapshots[id];
  });
  vi.mocked(acpEvents).mockImplementation(async (_project, id, after = 0, limit = 300) => {
    const remaining = (history[id] ?? []).filter((value) => value.sequence > after);
    return { events: remaining.slice(0, limit), hasMore: remaining.length > limit };
  });
  vi.mocked(onAcpEvent).mockResolvedValue(() => {});
  vi.mocked(onAcpResync).mockResolvedValue(() => {});
});
afterEach(async () => {
  cleanup();
  clearExpansionState();
  useFilesStore.setState({ projectId: null });
  await new Promise((resolve) => setTimeout(resolve, 0));
});
afterAll(restore);

describe("Agent panel tour targets", () => {
  it("renders every target the tour points at before any CLI agent is installed", async () => {
    const ui = render(<ChatPanel />);
    await ui.findByTestId("acp-transcript");
    await waitFor(() => expect(ui.queryByTestId("acp-catalog-loading")).toBeNull());

    expect(missingTargets(tourRegistry.ai.steps)).toEqual([]);
  });

  it("renders every target with a ready CLI agent and no conversation yet", async () => {
    vi.mocked(acpCatalog).mockResolvedValue([agent()]);
    const ui = render(<ChatPanel />);
    await ui.findByTestId("agent-picker-fixture");

    expect(missingTargets(tourRegistry.ai.steps)).toEqual([]);
  });

  it("renders every target when a conversation already fills the timeline", async () => {
    history.saved = [
      event(1, "user_message", { text: "Tighten the proof" }),
      event(2, "agent_message_chunk", { content: { type: "text", text: "The proof is tighter." } }),
      event(3, "turn_complete", { stopReason: "end_turn" }),
    ];
    snapshots.saved = { session: session("saved", { status: "ready", lastSequence: 3 }), permissions: [] };
    useAcpSessionsStore.setState({ activeByProject: { paper: "saved" } });
    const ui = render(<ChatPanel />);
    await ui.findByTestId("turn-timeline");

    expect(missingTargets(tourRegistry.ai.steps)).toEqual([]);
  });

  it("starts on a target inside the panel body, which loads on its own", async () => {
    const ui = render(<ChatPanel />);
    await ui.findByTestId("acp-transcript");

    const panel = document.querySelector('[data-tour="ai-panel"]');
    const first = document.querySelector(tourRegistry.ai.steps[0].target);
    expect(first).not.toBeNull();
    expect(panel?.contains(first)).toBe(true);
  });

  it("reports a target that nothing renders", async () => {
    const ui = render(<ChatPanel />);
    await ui.findByTestId("acp-transcript");

    expect(
      missingTargets([{ id: "ai-assistant", target: '[data-tour="ai-assistant-header"]' }]),
    ).toEqual(['ai-assistant -> [data-tour="ai-assistant-header"]']);
  });
});
