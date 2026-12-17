import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as renderWithoutProviders, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const { restore } = await vi.hoisted(async () => {
  vi.resetModules();
  const { initTestI18n, installUiDom } = await import("./tests/ui-fixtures");
  await initTestI18n();
  return installUiDom();
});
const listen = vi.hoisted(() => vi.fn(async () => () => {}));
vi.mock("@tauri-apps/api/event", () => ({ listen }));
vi.mock("@/lib/acp", async (original) => ({
  ...await original<typeof import("@/lib/acp")>(),
  acpCatalog: vi.fn(), acpSessions: vi.fn(), acpSnapshot: vi.fn(), acpEvents: vi.fn(),
  acpStart: vi.fn(), acpAuthenticate: vi.fn(), acpDisconnect: vi.fn(), acpReconnect: vi.fn(),
  acpSetModel: vi.fn(), acpPrompt: vi.fn(), acpPermission: vi.fn(), acpCancel: vi.fn(),
  acpSignInCommand: vi.fn(), acpElicitationRespond: vi.fn(), acpCancelStart: vi.fn(),
  onAcpEvent: vi.fn(), onAcpResync: vi.fn(),
  onAcpSession: vi.fn(async () => () => {}), onAcpBufferRequest: vi.fn(async () => () => {}),
}));
vi.mock("@/lib/tauri", async (original) => ({
  ...await original<typeof import("@/lib/tauri")>(),
  gitIsInitialized: vi.fn(async () => false),
}));
vi.mock("@/lib/external-file-changes", async (original) => ({
  ...await original<typeof import("@/lib/external-file-changes")>(),
  flushOpenFilesToDisk: vi.fn(async () => {}),
}));
vi.mock("@/lib/skills", async (original) => ({
  ...await original<typeof import("@/lib/skills")>(),
  useSkills: () => ({ data: [], isPending: false, isFetching: false }),
}));
vi.mock("@/lib/agent-turns", async (original) => ({
  ...await original<typeof import("@/lib/agent-turns")>(),
  agentTurnRecoveries: vi.fn(),
  agentTurnRecoverRestore: vi.fn(),
  agentTurnRecoverSettle: vi.fn(),
}));

import { acpCatalog, acpEvents, acpSessions, onAcpEvent, onAcpResync } from "@/lib/acp";
import { agentTurnRecoveries, agentTurnRecoverSettle } from "@/lib/agent-turns";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useComposerDrafts } from "@/store/composer-drafts";
import { AcpWorkspaceAssistant } from "./AcpWorkspaceAssistant";

function render(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithoutProviders(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const INTERRUPTED = {
  snapshotId: "snap-1",
  label: "pi",
  openedMs: 1,
  changes: {
    snapshotId: "snap-1",
    files: [],
    moreFiles: 0,
    skipped: [],
    overlapped: false,
    unavailable: null,
  },
  pending: [{ path: "main.tex", change: "modified", restorable: true }],
};

beforeEach(() => {
  vi.resetAllMocks();
  listen.mockResolvedValue(() => {});
  useAcpSessionsStore.setState({
    catalog: [],
    catalogStatus: "idle",
    catalogError: null,
    sessions: {},
    events: {},
    permissions: {},
    elicitations: {},
    activeByProject: {},
    composers: {},
    queues: {},
    errors: {},
    sessionErrors: {},
    starting: {},
    pendingSessionControls: {},
  });
  useComposerDrafts.setState({ drafts: {} });
  vi.mocked(acpCatalog).mockResolvedValue([]);
  vi.mocked(acpSessions).mockResolvedValue([]);
  vi.mocked(acpEvents).mockResolvedValue({ events: [], hasMore: false });
  vi.mocked(onAcpEvent).mockResolvedValue(() => {});
  vi.mocked(onAcpResync).mockResolvedValue(() => {});
  vi.mocked(agentTurnRecoveries).mockResolvedValue([]);
});

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

afterAll(restore);

describe("interrupted turns in the agent panel", () => {
  it("lists the turn an earlier process left open and settles it when a file is kept", async () => {
    vi.mocked(agentTurnRecoveries)
      .mockResolvedValueOnce([INTERRUPTED] as never)
      .mockResolvedValue([]);
    vi.mocked(agentTurnRecoverSettle).mockResolvedValue(true);

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    const card = await ui.findByTestId("interrupted-turn");
    expect(card).toHaveTextContent("main.tex");
    expect(agentTurnRecoveries).toHaveBeenCalledWith("paper");

    fireEvent.click(within(card).getByRole("button", { name: "Keep" }));
    await waitFor(() =>
      expect(agentTurnRecoverSettle).toHaveBeenCalledWith("paper", "snap-1", "main.tex"),
    );
    await waitFor(() => expect(ui.queryByTestId("interrupted-turn")).toBeNull());
    expect(agentTurnRecoveries).toHaveBeenCalledTimes(2);
  });

  it("shows nothing when the project has no interrupted turn", async () => {
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(agentTurnRecoveries).toHaveBeenCalled());
    expect(ui.queryByTestId("interrupted-turn")).toBeNull();
  });
});
