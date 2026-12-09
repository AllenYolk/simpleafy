import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render as renderWithoutProviders, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { restore } = await vi.hoisted(async () => {
  vi.resetModules();
  const { initTestI18n, installUiDom } = await import("./tests/ui-fixtures");
  await initTestI18n();
  return installUiDom();
});
vi.mock("@/lib/acp", async (original) => ({
  ...await original<typeof import("@/lib/acp")>(),
  acpCatalog: vi.fn(), acpSessions: vi.fn(), acpSnapshot: vi.fn(), acpEvents: vi.fn(),
  acpStart: vi.fn(), acpAuthenticate: vi.fn(), acpDisconnect: vi.fn(), acpReconnect: vi.fn(),
  acpSetModel: vi.fn(), acpPrompt: vi.fn(), acpPermission: vi.fn(), acpCancel: vi.fn(),
  acpSessionPage: vi.fn(), acpSessionRename: vi.fn(),
  onAcpEvent: vi.fn(), onAcpResync: vi.fn(),
  onAcpSession: vi.fn(async () => () => {}), onAcpBufferRequest: vi.fn(async () => () => {}),
}));
vi.mock("@/lib/agent-turns", async (original) => ({
  ...await original<typeof import("@/lib/agent-turns")>(),
  agentTurnStatus: vi.fn(), agentTurnPreview: vi.fn(), agentTurnRevert: vi.fn(), agentTurnRedo: vi.fn(),
}));
vi.mock("@/lib/tauri", async (original) => ({
  ...await original<typeof import("@/lib/tauri")>(),
  gitIsInitialized: vi.fn(),
}));
vi.mock("./export-conversation", () => ({ exportConversation: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), errorUnique: vi.fn(), successUnique: vi.fn() } }));
vi.mock("@/components/layout/CleanLibraryDialog", () => ({
  CleanLibraryDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="clean-library-dialog" /> : null),
}));
vi.mock("@/lib/skills", async (original) => ({
  ...await original<typeof import("@/lib/skills")>(),
  useSkills: () => ({
    data: [
      {
        id: "simpleafy-verify-claims",
        name: "Verify claims",
        description: "Check claims against sources.",
        instructions: "",
        dir: "/skills/simpleafy-verify-claims",
        files: [],
        allowedTools: [],
        tier: "native",
        phase: "review",
        tools: [],
        source: "bundled",
        updateAvailable: false,
        projectEnabled: false,
        enabled: true,
        removable: false,
        validation: { status: "valid" },
      },
    ],
    isPending: false,
    isFetching: false,
  }),
}));
import type { ReactNode } from "react";
import {
  acpCatalog, acpEvents, acpPrompt, acpSessionPage, acpSessions, acpSnapshot, onAcpEvent, onAcpResync,
  acpDisconnect, type AcpEvent, type AcpPermission, type AcpSnapshot,
} from "@/lib/acp";
import { agentTurnStatus } from "@/lib/agent-turns";
import { gitIsInitialized } from "@/lib/tauri";
import { toast } from "@/lib/toast";
import { acpComposerId, useAcpSessionsStore } from "@/store/acp-sessions";
import { useComposerDrafts } from "@/store/composer-drafts";
import { useFilesStore } from "@/store/files";
import { AssistantShellAcpActions } from "@/components/ai/AssistantShellAcpActions";
import { useTurnReviewStore } from "@/components/ai/turns/turn-review-store";
import { agent, event, openPastSessions, session } from "./tests/ui-fixtures";
import { exportConversation } from "./export-conversation";
import { AcpWorkspaceAssistant } from "./AcpWorkspaceAssistant";

function render(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithoutProviders(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

let snapshots: Record<string, AcpSnapshot>;
let history: Record<string, AcpEvent[]>;
let emit: (value: AcpEvent) => void;

function turnChanges(overrides: Record<string, unknown> = {}) {
  return {
    turnId: "turn",
    snapshotId: "snap-1",
    files: [{ index: 0, path: "main.tex", change: "modified", beforeSize: 1, afterSize: 2, added: 4, removed: 1, alsoEditedHere: false, build: false }],
    moreFiles: 0,
    skipped: [],
    overlapped: false,
    unavailable: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  useTurnReviewStore.getState().reset();
  snapshots = { saved: { session: session(), permissions: [] } };
  history = { saved: [] };
  emit = () => { throw new Error("The native event listener is not attached"); };
  useAcpSessionsStore.setState({ catalog: [], sessions: {}, events: {}, permissions: {}, activeByProject: { paper: "saved" }, composers: {}, errors: {}, sessionErrors: {}, starting: {} });
  useComposerDrafts.setState({ drafts: {} });
  useFilesStore.setState({ projectName: "Thesis" });
  vi.mocked(acpCatalog).mockResolvedValue([agent()]);
  vi.mocked(acpSessions).mockImplementation(async () => Object.values(snapshots).map((value) => value.session));
  vi.mocked(acpSessionPage).mockImplementation(async () => ({ sessions: Object.values(snapshots).map((value) => value.session), hasMore: false }));
  vi.mocked(acpSnapshot).mockImplementation(async (_project, id) => {
    if (!snapshots[id]) throw new Error("Conversation missing");
    return snapshots[id];
  });
  vi.mocked(acpEvents).mockImplementation(async (_project, id, after = 0, limit = 300) => {
    const remaining = (history[id] ?? []).filter((value) => value.sequence > after);
    return { events: remaining.slice(0, limit), hasMore: remaining.length > limit };
  });
  vi.mocked(onAcpEvent).mockImplementation(async (listener) => { emit = listener; return () => {}; });
  vi.mocked(onAcpResync).mockResolvedValue(() => {});
  vi.mocked(acpDisconnect).mockResolvedValue();
  vi.mocked(gitIsInitialized).mockResolvedValue(false);
  vi.mocked(agentTurnStatus).mockResolvedValue({ expired: false, files: [] });
});
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
afterAll(restore);

async function publish(...events: AcpEvent[]) {
  act(() => { for (const value of events) emit(value); });
  await waitFor(() => expect(useAcpSessionsStore.getState().events[events[0].sessionId]?.at(-1)?.sequence).toBe(events.at(-1)?.sequence));
}

function typeMessage(input: HTMLElement, value: string) {
  fireEvent.focusIn(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.keyUp(input, { key: "a" });
}

describe("CLI skill chip", () => {
  it("sends the chosen skill with the message and shows it on the user row", async () => {
    vi.mocked(acpPrompt).mockImplementation(async (_project, _id, input) => {
      history.saved = [event(1, "user_message", { text: input.text, skill: { id: input.skillId, name: "Verify claims" } })];
      snapshots.saved = { session: session("saved", { status: "running", lastSequence: 1 }), permissions: [] };
      emit(history.saved[0]);
      return snapshots.saved;
    });
    useAcpSessionsStore.setState({
      composers: { paper: { agentId: "fixture", skill: { id: "simpleafy-verify-claims", name: "Verify claims" } } },
    });
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    expect(await ui.findByTestId("acp-skill-chip")).toHaveTextContent("Verify claims");
    const input = ui.getByLabelText("Message CLI agent");
    expect(input).toHaveValue("");
    typeMessage(input, "Check section 3");
    await waitFor(() => expect(ui.getByRole("button", { name: "Send" })).toBeEnabled());
    fireEvent.click(ui.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(acpPrompt).toHaveBeenCalledExactlyOnceWith("paper", "saved", {
      text: "Check section 3", images: [], files: [], selections: [], skillId: "simpleafy-verify-claims",
    }));
    await waitFor(() => expect(ui.queryByTestId("acp-skill-chip")).toBeNull());
    expect(await ui.findByTestId("user-skill-chip")).toHaveTextContent("Verify claims");
  });

  it("lets the user remove the skill chip", async () => {
    useAcpSessionsStore.setState({ composers: { paper: { agentId: "fixture", skill: { id: "simpleafy-verify-claims", name: "Verify claims" } } } });
    useComposerDrafts.getState().setText(acpComposerId("paper", "fixture", "saved"), "Hi");
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    fireEvent.click(await ui.findByRole("button", { name: "Remove skill Verify claims" }));
    expect(ui.queryByTestId("acp-skill-chip")).toBeNull();
    expect(useAcpSessionsStore.getState().composers.paper?.skill).toBeNull();
  });
});

describe("CLI turn review", () => {
  it("puts the single honest summary first in the flat turn segment", async () => {
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    await publish(
      event(1, "user_message", { text: "Tighten the intro" }),
      event(2, "agent_message_chunk", { content: { type: "text", text: "Tightened it." } }),
      event(3, "turn_changes", turnChanges()),
      event(4, "turn_complete", { stopReason: "end_turn" }),
    );
    const card = await ui.findByTestId("turn-changes");
    expect(card).toHaveTextContent("1 file changed");
    const rows = ui.container.querySelectorAll("[data-chat-message-row]");
    expect(rows).toHaveLength(2);
    expect(rows[1]).not.toContainElement(card);
    expect(ui.getAllByTestId("turn-honest-summary")).toHaveLength(1);
    expect(card.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(agentTurnStatus).toHaveBeenCalledWith("paper", "snap-1"));
  });

  it("shows unavailable review metadata only for the expanded turn", async () => {
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    const unavailable = turnChanges({ snapshotId: null, files: [], unavailable: "too_many_files" });
    await publish(
      event(1, "user_message", { text: "One" }),
      event(2, "agent_message_chunk", { content: { type: "text", text: "First." } }),
      event(3, "turn_changes", unavailable),
      event(4, "turn_complete", { stopReason: "end_turn" }),
      { ...event(5, "user_message", { text: "Two" }), turnId: "turn-2" },
      { ...event(6, "agent_message_chunk", { content: { type: "text", text: "Second." } }), turnId: "turn-2" },
      { ...event(7, "turn_changes", { ...unavailable, turnId: "turn-2" }), turnId: "turn-2" },
      { ...event(8, "turn_complete", { stopReason: "end_turn" }), turnId: "turn-2" },
    );
    await waitFor(() => expect(ui.getAllByTestId("turn-changes")).toHaveLength(1));
    expect(ui.getByTestId("turn-changes")).toHaveTextContent(
      "Undo isn't available for this turn: the project has too many files.",
    );
  });

  it("gives the permission list most of the panel height", async () => {
    const request: AcpPermission = {
      id: "request", sessionId: "saved", turnId: "turn", title: "Edit main.tex", toolCallId: "tool",
      options: [{ optionId: "allow-once", name: "Allow once", kind: "allow_once" }], expiresAt: Date.now() + 60_000,
      locations: ["main.tex"], diffs: [{ path: "main.tex", oldText: "a", newText: "b", truncated: false }],
    };
    snapshots.saved = { session: session("saved", { status: "running" }), permissions: [request] };
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    const allow = await ui.findByRole("button", { name: "Allow once" });
    expect(allow.closest(".max-h-\\[60vh\\]")).not.toBeNull();
    expect(ui.getByRole("button", { name: "Show change" })).toHaveAttribute("aria-expanded", "false");
  });
});

describe("CLI status and errors", () => {
  it("keeps the status pill while omitting the standalone session title", async () => {
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready"));
    expect(ui.queryByTestId("acp-session-header")).toBeNull();
    expect(ui.queryByTestId("acp-session-title")).toBeNull();
    expect(ui.getByTestId("acp-session-status")).toHaveTextContent("Research CLI");
  });

  it("shows why a message did not go out only with its own conversation", async () => {
    useAcpSessionsStore.setState({ sessionErrors: { other: "The agent stopped answering." } });
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready"));
    expect(ui.queryByRole("alert")).toBeNull();

    act(() => useAcpSessionsStore.getState().setSessionError("saved", "The message was too large."));
    expect(await ui.findByRole("alert")).toHaveTextContent("The message was too large.");
  });
});

describe("CLI conversation names and export", () => {
  it("names the agent in the status pill and the saved list", async () => {
    const ui = render(
      <>
        <AssistantShellAcpActions projectId="paper" />
        <AcpWorkspaceAssistant projectId="paper" />
      </>,
    );
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready"));
    const archive = await openPastSessions(ui.getByTestId("acp-session-menu"));
    expect(within(archive).getByTestId("acp-history-rows")).toHaveTextContent("Research CLI");
  });

  it("exports the open conversation from the all-conversations dialog", async () => {
    vi.mocked(exportConversation).mockResolvedValue(true);
    const ui = render(
      <>
        <AssistantShellAcpActions projectId="paper" />
        <AcpWorkspaceAssistant projectId="paper" />
      </>,
    );
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready"));
    await openPastSessions(ui.getByTestId("acp-session-menu"));
    const dialog = await ui.findByTestId("acp-history-dialog");
    fireEvent.click(within(dialog).getByTestId("acp-export-conversation"));
    await waitFor(() => expect(exportConversation).toHaveBeenCalledWith({
      projectId: "paper",
      session: expect.objectContaining({ id: "saved" }),
      projectName: "Thesis",
      agentName: "Research CLI",
    }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Conversation exported"));
  });

  it("reports an export failure in the history dialog", async () => {
    vi.mocked(exportConversation).mockRejectedValue(new Error("Disk is full"));
    const ui = render(
      <>
        <AssistantShellAcpActions projectId="paper" />
        <AcpWorkspaceAssistant projectId="paper" />
      </>,
    );
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready"));
    await openPastSessions(ui.getByTestId("acp-session-menu"));
    const dialog = await ui.findByTestId("acp-history-dialog");
    fireEvent.click(within(dialog).getByTestId("acp-export-conversation"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Disk is full");
    expect(within(ui.container).queryByText("Conversation exported")).toBeNull();
  });
});

describe("CLI history menu details", () => {
  function workspace() {
    return render(
      <>
        <AssistantShellAcpActions projectId="paper" />
        <AcpWorkspaceAssistant projectId="paper" />
      </>,
    );
  }

  it("stays quiet when the export is cancelled and leaves an unnamed project out", async () => {
    useFilesStore.setState({ projectName: "" });
    vi.mocked(exportConversation).mockResolvedValue(false);
    const ui = workspace();
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready"));

    await openPastSessions(ui.getByTestId("acp-session-menu"));
    const dialog = await ui.findByTestId("acp-history-dialog");
    fireEvent.click(within(dialog).getByTestId("acp-export-conversation"));

    await waitFor(() => expect(exportConversation).toHaveBeenCalledWith(expect.objectContaining({ projectName: null })));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("names an untitled conversation and an agent that left the catalog", async () => {
    snapshots.old = { session: session("old", { title: "", agentId: "retired", updatedAt: 0 }), permissions: [] };
    const ui = workspace();
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready"));

    const archive = await openPastSessions(ui.getByTestId("acp-session-menu"));
    const row = (await within(archive).findByRole("button", { name: "Untitled conversation" })).closest("li");
    expect(row).toHaveTextContent("retired");
  });

  it("does nothing when the open conversation is picked again", async () => {
    const ui = workspace();
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready"));
    const reads = vi.mocked(acpSnapshot).mock.calls.length;

    const archive = await openPastSessions(ui.getByTestId("acp-session-menu"));
    fireEvent.click(await within(archive).findByRole("button", { name: "Conversation saved" }));

    expect(vi.mocked(acpSnapshot).mock.calls).toHaveLength(reads);
    expect(acpDisconnect).not.toHaveBeenCalled();
  });

  it("opens another conversation without disconnecting one that is already offline", async () => {
    snapshots.saved = { session: session("saved", { status: "disconnected" }), permissions: [] };
    snapshots.other = { session: session("other", { title: "Second thread", updatedAt: 0 }), permissions: [] };
    const ui = workspace();
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveTextContent("Research CLI · disconnected"));

    const archive = await openPastSessions(ui.getByTestId("acp-session-menu"));
    fireEvent.click(await within(archive).findByRole("button", { name: "Second thread" }));

    await waitFor(() => expect(useAcpSessionsStore.getState().activeByProject.paper).toBe("other"));
    expect(acpDisconnect).not.toHaveBeenCalled();
  });
});

