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
  acpSessionPage: vi.fn(), acpCatalog: vi.fn(), acpSessions: vi.fn(), acpSnapshot: vi.fn(), acpEvents: vi.fn(),
  acpStart: vi.fn(), acpAuthenticate: vi.fn(), acpDisconnect: vi.fn(), acpReconnect: vi.fn(),
  acpSetModel: vi.fn(), acpPrompt: vi.fn(), acpPermission: vi.fn(), acpCancel: vi.fn(), acpCancelStart: vi.fn(),
  onAcpEvent: vi.fn(), onAcpResync: vi.fn(),
  onAcpSession: vi.fn(async () => () => {}), onAcpBufferRequest: vi.fn(async () => () => {}),
}));
vi.mock("@/lib/skills", async (original) => ({
  ...await original<typeof import("@/lib/skills")>(),
  useSkills: () => ({
    data: [
      {
        id: "fixture-skill",
        name: "Fixture skill",
        description: "A skill the fixture offers.",
        instructions: "",
        dir: "/skills/fixture-skill",
        files: [],
        allowedTools: [],
        tier: "native",
        phase: "research",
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
  acpAuthenticate, acpCancel, acpCancelStart, acpCatalog, acpDisconnect, acpEvents, acpPermission, acpPrompt,
  acpReconnect, acpSessionPage, acpSessions, acpSetModel, acpSnapshot, acpStart, onAcpEvent, onAcpResync,
  type AcpEvent, type AcpPermission, type AcpSnapshot,
} from "@/lib/acp";
import enAi from "@/i18n/locales/en/ai.json" with { type: "json" };
import { APP_ERROR_PREFIX } from "@/lib/app-error";
import { acpComposerId, useAcpSessionsStore } from "@/store/acp-sessions";
import { useComposerDrafts } from "@/store/composer-drafts";
import { useAgentHandoffStore } from "@/store/agent-handoff";
import { SaveFlushError, useFilesStore } from "@/store/files";
import { AssistantShellAcpActions } from "@/components/ai/AssistantShellAcpActions";
import {
  agent, chooseMenuItem, deferred, event, openPastSessions, session,
} from "./tests/ui-fixtures";
import { clearExpansionState } from "@/components/ai/activity/expansion-state";
import { AcpWorkspaceAssistant } from "./AcpWorkspaceAssistant";
import { useFolderAccessStore } from "@/store/folder-access";

function render(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithoutProviders(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

function AcpWorkspace({ projectId = "paper" }: { projectId?: string }) {
  return (
    <>
      <AssistantShellAcpActions projectId={projectId} />
      <AcpWorkspaceAssistant projectId={projectId} />
    </>
  );
}

let snapshots: Record<string, AcpSnapshot>;
let history: Record<string, AcpEvent[]>;
let emit: (value: AcpEvent) => void;
const stopEvents = vi.fn();
const stopResync = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  snapshots = { saved: { session: session(), permissions: [] } };
  history = { saved: [] };
  emit = () => { throw new Error("The native event listener is not attached"); };
  useAcpSessionsStore.setState({ catalog: [], sessions: {}, events: {}, permissions: {}, activeByProject: { paper: "saved" }, composers: {}, errors: {} });
  useComposerDrafts.setState({ drafts: {} });
  vi.mocked(acpCatalog).mockResolvedValue([agent()]);
  vi.mocked(acpSessionPage).mockImplementation(async () => ({ sessions: Object.values(snapshots).map((value) => value.session).filter((value) => !value.taskId && !value.parentSessionId), hasMore: false }));
  vi.mocked(acpSessions).mockImplementation(async () => Object.values(snapshots).map((value) => value.session));
  vi.mocked(acpSnapshot).mockImplementation(async (_project, id) => {
    if (!snapshots[id]) throw new Error("Conversation missing");
    return snapshots[id];
  });
  vi.mocked(acpEvents).mockImplementation(async (_project, id, after = 0, limit = 300) => {
    const remaining = (history[id] ?? []).filter((value) => value.sequence > after);
    return { events: remaining.slice(0, limit), hasMore: remaining.length > limit };
  });
  vi.mocked(onAcpEvent).mockImplementation(async (listener) => { emit = listener; return stopEvents; });
  vi.mocked(onAcpResync).mockResolvedValue(stopResync);
  vi.mocked(acpDisconnect).mockResolvedValue();
});
afterEach(async () => {
  cleanup();
  clearExpansionState();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
afterAll(restore);

async function chooseModel(ui: ReturnType<typeof render>, name: string) {
  fireEvent.click(ui.getByTestId("acp-model-picker"));
  const listbox = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('[role="listbox"][aria-label="Agent model"]');
    if (!found) throw new Error("The model picker did not open.");
    return found;
  });
  const option = within(listbox).getByRole("option", { name });
  await act(async () => {
    fireEvent.click(option);
  });
}

function typeMessage(input: HTMLElement, value: string) {
  fireEvent.focusIn(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.keyUp(input, { key: "a" });
}

async function publish(...events: AcpEvent[]) {
  act(() => { for (const value of events) emit(value); });
  await waitFor(() => expect(useAcpSessionsStore.getState().events[events[0].sessionId]?.at(-1)?.sequence).toBe(events.at(-1)?.sequence));
}

function permission(overrides: Partial<AcpPermission> = {}): AcpPermission {
  return { id: "request", sessionId: "saved", turnId: "turn", title: "Read the linked evidence?", toolCallId: "tool", options: [{ optionId: "allow-once", name: "Allow once", kind: "allow_once" }], expiresAt: Date.now() + 60_000, ...overrides };
}

describe("ACP assistant acceptance", () => {
  it("says external agents need a trusted folder before the user picks one", async () => {
    useFolderAccessStore.getState().reset("paper");
    useFolderAccessStore.setState({
      loaded: true,
      trust: { trusted: false, source: null, parent: null, repository: null },
    });
    snapshots = {};
    useAcpSessionsStore.setState({ activeByProject: {} });
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    const notice = await ui.findByTestId("trust-required-notice");
    expect(notice).toHaveTextContent("Trust this folder to use CLI agents.");
    expect(within(notice).getByRole("button", { name: "Trust this folder" })).toBeInTheDocument();
    act(() => useFolderAccessStore.getState().reset(null));
  });

  it("reopens persisted messages, loads older activity, and retains unknown usage without inventing token totals", async () => {
    history.saved = [
      event(1, "user_message", { text: "Compare the source methods" }),
      ...Array.from({ length: 300 }, (_, index) => event(index + 2, "usage_update", { used: 900, size: 8000, inputTokens: null, outputTokens: null })),
      event(302, "agent_message_chunk", { content: { type: "text", text: "The saved methods comparison." } }),
      event(303, "turn_complete", { stopReason: "end_turn" }),
    ];
    snapshots.saved = { session: session("saved", { status: "disconnected", lastSequence: 303 }), permissions: [] };
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    expect(await ui.findByText("The saved methods comparison.")).toBeInTheDocument();
    expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 3);
    expect(ui.queryByText("Compare the source methods")).not.toBeInTheDocument();
    fireEvent.click(ui.getByRole("button", { name: "Load earlier activity" }));
    expect((await ui.findAllByText("Compare the source methods")).length).toBeGreaterThan(0);
    expect(acpEvents).toHaveBeenLastCalledWith("paper", "saved", 0, 3);
    expect(ui.queryByRole("button", { name: "Load earlier activity" })).not.toBeInTheDocument();
    expect(useAcpSessionsStore.getState().events.saved).toHaveLength(303);
    expect(useAcpSessionsStore.getState().events.saved[1].data).toMatchObject({ inputTokens: null, outputTokens: null });
    expect(ui.container).not.toHaveTextContent("900 tokens");
    expect(ui.container).not.toHaveTextContent("0 tokens");
    ui.unmount();
    expect(stopEvents).toHaveBeenCalledOnce();
    expect(stopResync).toHaveBeenCalledOnce();
    const reopened = render(<AcpWorkspaceAssistant projectId="paper" />);
    expect(await reopened.findByText("The saved methods comparison.")).toBeInTheDocument();
    await waitFor(() => expect(onAcpEvent).toHaveBeenCalledTimes(2));
    expect(reopened.getAllByText("The saved methods comparison.")).toHaveLength(1);
    expect(useAcpSessionsStore.getState().events.saved).toHaveLength(303);
    expect(acpStart).not.toHaveBeenCalled();
  });

  it("starts the chosen CLI, exposes authentication errors, and reconnects only after disconnect finishes", async () => {
    useAcpSessionsStore.setState({ activeByProject: {} });
    snapshots = {};
    const required = session("new", { status: "auth_required", authMethods: [{ id: "browser-login", name: "Sign in in browser", description: null }] });
    vi.mocked(acpStart).mockRejectedValueOnce(new Error("The agent executable is missing.")).mockResolvedValueOnce({ session: required, permissions: [] });
    vi.mocked(acpAuthenticate).mockRejectedValueOnce(new Error("Complete sign-in in the CLI."));
    const disconnect = deferred<void>();
    vi.mocked(acpDisconnect).mockReturnValueOnce(disconnect.promise);
    vi.mocked(acpReconnect).mockResolvedValue({ session: session("new"), permissions: [] });
    vi.mocked(acpSetModel).mockImplementation(async (_project, id, modelId) => ({ session: { ...session(id), controls: { ...session(id).controls, modelId } }, permissions: [] }));
    const ui = render(<AcpWorkspace />);
    await waitFor(() => expect(ui.getByTestId("agent-picker-fixture")).toHaveTextContent("Research CLI"));
    await chooseMenuItem(ui.getByTestId("acp-session-menu"), "Reset agent context");
    expect(await ui.findByRole("alert")).toHaveTextContent("The agent executable is missing.");
    expect(ui.getByLabelText("Message CLI agent")).toBeEnabled();
    expect(ui.getByLabelText("Message CLI agent")).toHaveAttribute(
      "placeholder",
      enAi.acp.composerPlaceholderStart.replace("{{agent}}", "Research CLI"),
    );
    expect(acpPrompt).not.toHaveBeenCalled();
    await chooseMenuItem(ui.getByTestId("acp-session-menu"), "Reset agent context");
    fireEvent.click(await ui.findByRole("button", { name: "Sign in in browser" }));
    expect(await ui.findByRole("alert")).toHaveTextContent("Complete sign-in in the CLI.");
    expect(acpAuthenticate).toHaveBeenCalledExactlyOnceWith("paper", "new", "browser-login");
    fireEvent.click(ui.getByRole("button", { name: "Reconnect after sign-in" }));
    expect(acpDisconnect).toHaveBeenCalledExactlyOnceWith("paper", "new");
    expect(acpReconnect).not.toHaveBeenCalled();
    expect(ui.getByRole("button", { name: "Reconnect after sign-in" })).toBeDisabled();
    await act(async () => disconnect.resolve());
    await waitFor(() => expect(ui.getByLabelText("Message CLI agent")).toBeEnabled());
    expect(acpReconnect).toHaveBeenCalledExactlyOnceWith("paper", "new");
    expect(ui.queryByRole("alert")).not.toBeInTheDocument();
    await chooseModel(ui, "Chosen model");
    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("Chosen model"));
    expect(acpSetModel).toHaveBeenCalledExactlyOnceWith("paper", "new", "chosen");
    expect(vi.mocked(acpStart).mock.calls).toEqual([["paper", "fixture"], ["paper", "fixture"]]);
  });

  it("renders streamed reasoning and tool results, and keeps a rejected permission available for retry", async () => {
    vi.mocked(acpPrompt).mockImplementation(async (_project, _id, input) => {
      const accepted = event(1, "user_message", { text: input.text });
      history.saved = [accepted];
      snapshots.saved = { session: session("saved", { status: "running", lastSequence: 1 }), permissions: [] };
      emit(accepted);
      return snapshots.saved;
    });
    const pending = deferred<void>();
    vi.mocked(acpPermission).mockReturnValueOnce(pending.promise).mockResolvedValue();
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    typeMessage(ui.getByLabelText("Message CLI agent"), "Check the linked evidence");
    fireEvent.click(ui.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(ui.getByRole("button", { name: "Stop" })).toBeEnabled());
    expect(acpPrompt).toHaveBeenCalledExactlyOnceWith("paper", "saved", {
      text: "Check the linked evidence", images: [], files: [], selections: [], skillId: null,
    });
    const request = permission();
    await publish(
      event(2, "agent_thought_chunk", { content: { type: "text", text: "I will compare the sample sizes." } }),
      event(3, "tool_call", { toolCallId: "tool", title: "Read linked evidence", status: "in_progress" }),
      event(4, "permission", { ...request }),
    );
    const approval = ui.getByRole("group", { name: "Agent permission" });
    fireEvent.click(within(approval).getByRole("button", { name: "Allow once" }));
    expect(within(approval).getByRole("button", { name: "Allow once" })).toBeDisabled();
    expect(within(approval).getByRole("button", { name: "Dismiss" })).toBeDisabled();
    await act(async () => pending.reject(new Error("Permission response could not be sent.")));
    expect(ui.getByRole("alert")).toHaveTextContent("Permission response could not be sent.");
    fireEvent.click(within(approval).getByRole("button", { name: "Allow once" }));
    expect(ui.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(acpPermission).toHaveBeenCalledTimes(2));
    expect(acpPermission).toHaveBeenLastCalledWith("paper", "saved", "request", "allow-once");
    snapshots.saved = { session: session("saved", { status: "ready", lastSequence: 8 }), permissions: [] };
    await publish(
      event(5, "permission_resolved", { id: "request" }),
      event(6, "tool_call_update", { toolCallId: "tool", status: "completed", content: [{ type: "content", content: { type: "text", text: "Both sources used 120 participants." } }] }),
      event(7, "agent_message_chunk", { content: { type: "text", text: "The sample sizes match." } }),
      event(8, "turn_complete", { stopReason: "end_turn" }),
    );
    expect(await ui.findByText("The sample sizes match.")).toBeInTheDocument();
    expect(ui.queryByRole("alert")).not.toBeInTheDocument();
    expect(ui.queryByRole("group", { name: "Agent permission" })).not.toBeInTheDocument();
    for (const group of ui.getAllByTestId("worked-steps-toggle")) fireEvent.click(group);
    fireEvent.click(ui.getByRole("button", { name: "Reasoning" }));
    expect(await ui.findByText("I will compare the sample sizes.")).toBeInTheDocument();
    fireEvent.click(ui.getByRole("button", { name: /Read linked evidence/ }));
    expect(ui.getByText("Both sources used 120 participants.")).toBeInTheDocument();
    expect(ui.getByLabelText("Message CLI agent")).toHaveValue("");
    expect(ui.getByLabelText("Message CLI agent")).toBeEnabled();
  });

  it("retries a failed stop, catches up to cancellation, and retains the partial answer for reconnect", async () => {
    history.saved = [event(1, "user_message", { text: "Review these results" }), event(2, "agent_message_chunk", { content: { type: "text", text: "The first result needs a larger sample." } })];
    snapshots.saved = { session: session("saved", { status: "running", lastSequence: 2 }), permissions: [] };
    vi.mocked(acpCancel).mockRejectedValueOnce(new Error("The agent could not be stopped yet.")).mockImplementationOnce(async () => {
      history.saved.push(event(3, "turn_complete", { stopReason: "cancelled" }));
      snapshots.saved = { session: session("saved", { status: "cancelled", lastSequence: 3 }), permissions: [] };
    });
    vi.mocked(acpReconnect).mockRejectedValueOnce(new Error("The executable is temporarily unavailable.")).mockResolvedValueOnce({ session: session("saved", { lastSequence: 3 }), permissions: [] });
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await ui.findByText("The first result needs a larger sample.");
    expect(ui.getByLabelText("Message CLI agent")).toBeEnabled();
    expect(ui.getByLabelText("Message CLI agent")).toHaveAttribute("placeholder", enAi.acp.composerPlaceholderRunning);
    fireEvent.click(ui.getByRole("button", { name: "Stop" }));
    expect(await ui.findByRole("alert")).toHaveTextContent("The agent could not be stopped yet.");
    fireEvent.click(ui.getByRole("button", { name: "Stop" }));
    const reconnect = await ui.findByRole("button", { name: "Reconnect to conversation" });
    expect(acpCancel).toHaveBeenCalledTimes(2);
    expect(acpCancel).toHaveBeenLastCalledWith("paper", "saved");
    expect(acpEvents).toHaveBeenLastCalledWith("paper", "saved", 2);
    expect(ui.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
    expect(ui.getByText("The first result needs a larger sample.")).toBeInTheDocument();
    fireEvent.click(reconnect);
    expect(await ui.findByRole("alert")).toHaveTextContent("The executable is temporarily unavailable.");
    fireEvent.click(reconnect);
    await waitFor(() => expect(ui.getByLabelText("Message CLI agent")).toBeEnabled());
    expect(acpReconnect).toHaveBeenLastCalledWith("paper", "saved");
    expect(ui.queryByRole("alert")).not.toBeInTheDocument();
    expect(ui.getByText("The first result needs a larger sample.")).toBeInTheDocument();
  });

  it("defaults to a ready agent, omits unavailable agents from the picker, and still shows the bridge install card when none is ready", async () => {
    useAcpSessionsStore.setState({ activeByProject: {} });
    snapshots = {};
    const missing = agent("pi", {
      definition: { ...agent().definition, id: "pi", name: "Pi", builtin: true },
      installed: false, executable: null, managed: false, canInstall: true,
      cli: { command: "pi", displayName: "Pi", path: "/home/researcher/.local/bin/pi", version: "2.1.258", signInCommand: "pi auth login" },
    });
    vi.mocked(acpCatalog).mockResolvedValue([missing, agent()]);
    const ui = render(<AcpWorkspace />);
    await waitFor(() => expect(ui.getByTestId("agent-picker-fixture")).toHaveTextContent("Research CLI"));
    fireEvent.pointerDown(ui.getByTestId("acp-session-menu"), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await ui.findByRole("menuitem", { name: "Reset agent context" })).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(await ui.findByRole("menu"), { key: "Escape" });
    expect(
      [...ui.getByTestId("agent-picker-row").querySelectorAll("button")].map((node) => node.getAttribute("aria-label")),
    ).toEqual(["Research CLI"]);
    expect(ui.queryByTestId("agent-picker-pi")).toBeNull();
    ui.unmount();

    useAcpSessionsStore.setState({ activeByProject: {}, composers: {} });
    vi.mocked(acpCatalog).mockResolvedValue([missing]);
    const noneReady = render(<AcpWorkspace />);
    await waitFor(() => expect(noneReady.getByTestId("acp-bridge-card-pi")).toHaveTextContent(
      "Pi 2.1.258 found at /home/researcher/.local/bin/pi",
    ));
    expect(noneReady.queryByTestId("agent-picker-row")).toBeNull();
    fireEvent.pointerDown(noneReady.getByTestId("acp-session-menu"), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await noneReady.findByRole("menuitem", { name: "Reset agent context" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(await ui.findByRole("menu"), { key: "Escape" });
    expect(noneReady.container).not.toHaveTextContent("not installed");
    expect(useAcpSessionsStore.getState().composers.paper?.agentId).toBe("pi");
  });

  it("starts a conversation from the header action in empty state and shows the session status inside the composer", async () => {
    useAcpSessionsStore.setState({ activeByProject: {} });
    snapshots = {};
    const pi = agent("pi", {
      definition: { ...agent().definition, id: "pi", name: "Pi", builtin: true },
      installed: false, executable: null, canInstall: false,
    });
    vi.mocked(acpCatalog).mockResolvedValue([agent(), pi]);
    vi.mocked(acpStart).mockResolvedValueOnce({ session: session("new"), permissions: [] });
    const ui = render(<AcpWorkspace />);
    await waitFor(() => expect(ui.getByTestId("agent-picker-fixture")).toHaveTextContent("Research CLI"));
    expect(ui.queryByTestId("acp-start-conversation")).not.toBeInTheDocument();
    expect(ui.queryByTestId("assistant-home")).not.toBeInTheDocument();
    expect(ui.queryByTestId("acp-quick-start")).not.toBeInTheDocument();
    const roster = ui.getByTestId("agent-picker-row");
    const rosterNames = [...roster.querySelectorAll("button")].map((node) => node.getAttribute("aria-label"));
    expect(rosterNames).toEqual(["Research CLI"]);
    expect(ui.getByTestId("agent-picker-fixture")).toHaveAttribute("aria-pressed", "true");
    expect(ui.queryByTestId("agent-picker-pi")).toBeNull();
    expect(ui.queryByTestId("acp-session-status")).not.toBeInTheDocument();
    expect(ui.container).not.toHaveTextContent("CLI account limits apply");
    fireEvent.pointerDown(ui.getByTestId("acp-session-menu"), { button: 0, ctrlKey: false, pointerType: "mouse" });
    const newButton = await ui.findByTestId("acp-new-conversation");
    await waitFor(() => expect(newButton).toBeEnabled());
    fireEvent.click(newButton);
    await waitFor(() => expect(acpStart).toHaveBeenCalledExactlyOnceWith("paper", "fixture"));
    await waitFor(() => expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready"));
    expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready");
    expect(ui.queryByTestId("assistant-home")).not.toBeInTheDocument();
    expect(ui.getByTestId("agent-picker-row")).toBeInTheDocument();
    expect(ui.queryByTestId("acp-start-conversation")).not.toBeInTheDocument();
    const controls = ui.getByTestId("acp-composer-controls");
    expect(ui.getByTestId("agent-picker-fixture")).toHaveTextContent("Research CLI");
    expect(within(controls).getByRole("button", { name: "Agent model" })).toHaveTextContent("First model");
    expect(within(controls).getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("moves the live conversation to the agent the picker chooses", async () => {
    const other = agent("other", {
      definition: { ...agent().definition, id: "other", name: "Other CLI" },
    });
    vi.mocked(acpCatalog).mockResolvedValue([agent(), other]);
    vi.mocked(acpStart).mockResolvedValue({
      session: session("switched", { agentId: "other" }),
      permissions: [],
    });
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready");

    fireEvent.click(ui.getByTestId("agent-picker-other"));

    await waitFor(() => expect(acpStart).toHaveBeenCalledExactlyOnceWith("paper", "other"));
    expect(acpDisconnect).toHaveBeenCalledExactlyOnceWith("paper", "saved");
    await waitFor(() => expect(useAcpSessionsStore.getState().activeByProject.paper).toBe("switched"));
    expect(useAcpSessionsStore.getState().composers.paper?.agentId).toBe("other");
  });

  it("does not carry the previous agent's model into the new conversation", async () => {
    const other = agent("other", {
      definition: { ...agent().definition, id: "other", name: "Other CLI" },
    });
    vi.mocked(acpCatalog).mockResolvedValue([agent(), other]);
    const switched = session("switched", { agentId: "other" });
    vi.mocked(acpStart).mockResolvedValue({
      session: {
        ...switched,
        controls: {
          modelId: "codex-spark",
          modelConfigId: null,
          models: [{ modelId: "codex-spark", name: "Codex Spark" }],
        },
      },
      permissions: [],
    });
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("First model");

    fireEvent.click(ui.getByTestId("agent-picker-other"));

    await waitFor(() =>
      expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("Codex Spark"),
    );
    expect(acpSetModel).not.toHaveBeenCalled();
    expect(ui.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps unavailable agents out of the picker while an active conversation is open", async () => {
    const missing = agent("missing", {
      definition: { ...agent().definition, id: "missing", name: "Missing CLI" },
      installed: false,
      executable: null,
    });
    vi.mocked(acpCatalog).mockResolvedValue([agent(), missing]);
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));

    expect(ui.getByTestId("agent-picker-fixture")).toBeInTheDocument();
    expect(ui.queryByTestId("agent-picker-missing")).toBeNull();
  });

  it("shows a starting state while a conversation opens from the header", async () => {
    useAcpSessionsStore.setState({ activeByProject: {} });
    snapshots = {};
    const pending = deferred<AcpSnapshot>();
    vi.mocked(acpStart).mockReturnValueOnce(pending.promise);
    const ui = render(<AcpWorkspace />);
    fireEvent.pointerDown(ui.getByTestId("acp-session-menu"), { button: 0, ctrlKey: false, pointerType: "mouse" });
    await waitFor(() => expect(ui.getByRole("menuitem", { name: "Reset agent context" })).not.toHaveAttribute("aria-disabled", "true"));
    fireEvent.keyDown(await ui.findByRole("menu"), { key: "Escape" });
    expect(ui.queryByTestId("acp-connecting")).not.toBeInTheDocument();

    await chooseMenuItem(ui.getByTestId("acp-session-menu"), "Reset agent context");

    const connecting = await ui.findByTestId("acp-connecting");
    expect(connecting).toHaveTextContent("Starting Research CLI");
    expect(ui.queryByTestId("assistant-home")).not.toBeInTheDocument();

    await act(async () => {
      pending.resolve({ session: session("new"), permissions: [] });
    });
    await waitFor(() => expect(ui.queryByTestId("acp-connecting")).not.toBeInTheDocument());
    expect(ui.getByTestId("acp-session-status")).toHaveAttribute("data-status", "ready");
  });

  it("goes back quietly when a start from the header is cancelled", async () => {
    useAcpSessionsStore.setState({ activeByProject: {} });
    snapshots = {};
    const pending = deferred<AcpSnapshot>();
    vi.mocked(acpStart).mockReturnValueOnce(pending.promise);
    vi.mocked(acpCancelStart).mockImplementation(async () => {
      pending.reject(`${APP_ERROR_PREFIX}${JSON.stringify({ code: "acp.start.cancelled", params: {}, detail: null })}`);
      return true;
    });
    const ui = render(<AcpWorkspace />);
    fireEvent.pointerDown(ui.getByTestId("acp-session-menu"), { button: 0, ctrlKey: false, pointerType: "mouse" });
    await waitFor(() => expect(ui.getByRole("menuitem", { name: "Reset agent context" })).not.toHaveAttribute("aria-disabled", "true"));
    fireEvent.keyDown(await ui.findByRole("menu"), { key: "Escape" });
    await chooseMenuItem(ui.getByTestId("acp-session-menu"), "Reset agent context");

    const connecting = await ui.findByTestId("acp-connecting");
    fireEvent.click(within(connecting).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(ui.queryByTestId("acp-connecting")).not.toBeInTheDocument());
    expect(acpCancelStart).toHaveBeenCalledExactlyOnceWith("paper");
    expect(ui.queryByRole("alert")).toBeNull();
    expect(ui.queryByTestId("acp-session-status")).not.toBeInTheDocument();
    fireEvent.pointerDown(ui.getByTestId("acp-session-menu"), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await ui.findByRole("menuitem", { name: "Reset agent context" })).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(await ui.findByRole("menu"), { key: "Escape" });
  });

  it("saves the open file before the agent reads it, and holds the prompt when saving fails", async () => {
    const initialFiles = useFilesStore.getState();
    const prepareExternalMutation = vi.fn(async () => 1);
    useFilesStore.setState({ projectId: "paper", prepareExternalMutation });
    try {
      vi.mocked(acpPrompt).mockResolvedValue(snapshots.saved);
      const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
      await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
      typeMessage(ui.getByLabelText("Message CLI agent"), "Fix the introduction");
      fireEvent.click(ui.getByRole("button", { name: "Send" }));
      await waitFor(() => expect(acpPrompt).toHaveBeenCalledOnce());
      expect(prepareExternalMutation).toHaveBeenCalledWith("paper");
      expect(prepareExternalMutation.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(acpPrompt).mock.invocationCallOrder[0],
      );

      prepareExternalMutation.mockRejectedValueOnce(
        new SaveFlushError([{ path: "main.tex", reason: "disk full" }]),
      );
      typeMessage(ui.getByLabelText("Message CLI agent"), "Try again");
      fireEvent.click(ui.getByRole("button", { name: "Send" }));
      await waitFor(() => expect(prepareExternalMutation).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(ui.getByRole("button", { name: "Send" })).toBeEnabled());
      expect(acpPrompt).toHaveBeenCalledOnce();
      expect(ui.getByLabelText("Message CLI agent")).toHaveValue("Try again");
    } finally {
      useFilesStore.setState({
        projectId: initialFiles.projectId,
        prepareExternalMutation: initialFiles.prepareExternalMutation,
      });
    }
  });

  it("keeps the composer draft when the panel unmounts", async () => {
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    typeMessage(ui.getByLabelText("Message CLI agent"), "Half written question");
    expect(useComposerDrafts.getState().drafts[acpComposerId("paper", "fixture", "saved")]?.text).toBe("Half written question");
    ui.unmount();
    const reopened = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(reopened.getByLabelText("Message CLI agent")).toHaveValue("Half written question"));
  });

  it("hides delegated conversations from the saved list", async () => {
    snapshots = {
      saved: { session: session(), permissions: [] },
      "task-run": { session: session("task-run", { taskId: "task-9", title: "Task conversation" }), permissions: [] },
      "child-run": { session: session("child-run", { parentSessionId: "chat-1", title: "Delegated conversation" }), permissions: [] },
    };
    history["task-run"] = [];
    history["child-run"] = [];
    const ui = render(<AcpWorkspace />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    const archive = await openPastSessions(ui.getByTestId("acp-session-menu"));
    expect(within(archive).getByRole("button", { name: "Conversation saved" })).toBeInTheDocument();
    expect(archive).not.toHaveTextContent("Task conversation");
    expect(archive).not.toHaveTextContent("Delegated conversation");
  });

  it("opens a saved conversation from the header menu after disconnecting the current one", async () => {
    snapshots.other = { session: session("other", { status: "disconnected", title: "Earlier review" }), permissions: [] };
    history.other = [];
    const ui = render(<AcpWorkspace />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    const archive = await openPastSessions(ui.getByTestId("acp-session-menu"));
    fireEvent.click(await within(archive).findByRole("button", { name: "Earlier review" }));
    await waitFor(() => expect(acpDisconnect).toHaveBeenCalledExactlyOnceWith("paper", "saved"));
    await waitFor(() => expect(useAcpSessionsStore.getState().activeByProject.paper).toBe("other"));
    expect(acpEvents).toHaveBeenLastCalledWith("paper", "other", 0);
  });

  it("does not offer reconnect for a delegated child conversation", async () => {
    snapshots.saved = { session: session("saved", { status: "failed", parentSessionId: "chat-1" }), permissions: [] };
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    expect(await ui.findByText("This conversation belongs to a delegated agent run.")).toBeInTheDocument();
    expect(ui.queryByRole("button", { name: "Reconnect to conversation" })).not.toBeInTheDocument();
  });

  it("re-enables the composer when a stop leaves the agent connected", async () => {
    history.saved = [event(1, "user_message", { text: "Review these results" })];
    snapshots.saved = { session: session("saved", { status: "running", lastSequence: 1 }), permissions: [] };
    vi.mocked(acpCancel).mockImplementation(async () => {
      history.saved.push(event(2, "turn_complete", { stopReason: "cancelled" }));
      snapshots.saved = { session: session("saved", { status: "ready", lastSequence: 2 }), permissions: [] };
    });
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(ui.getByRole("button", { name: "Stop" })).toBeEnabled());
    fireEvent.click(ui.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(ui.getByLabelText("Message CLI agent")).toBeEnabled());
    expect(ui.queryByRole("button", { name: "Reconnect to conversation" })).not.toBeInTheDocument();
    expect(acpReconnect).not.toHaveBeenCalled();
  });

  it("omits agent setup and usage report buttons from the assistant header", async () => {
    const ui = render(<AcpWorkspace />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    expect(ui.queryByRole("button", { name: "Configure CLI agents" })).not.toBeInTheDocument();
    expect(ui.queryByRole("button", { name: "Agent setup" })).not.toBeInTheDocument();
    expect(ui.queryByRole("button", { name: "Usage report" })).not.toBeInTheDocument();
  });

  it("shows a saved conversation's coded error as a sentence, and an older plain one as written", async () => {
    const coded = `${APP_ERROR_PREFIX}${JSON.stringify({
      code: "acp.session.no_reply_with_output",
      params: { output: "panic: boom" },
      detail: null,
    })}`;
    snapshots.saved = { session: session("saved", { status: "disconnected", error: coded }), permissions: [] };
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    const alert = await ui.findByRole("alert");
    expect(alert).toHaveTextContent("The agent disconnected before replying. Last output from the agent: panic: boom");
    expect(alert).not.toHaveTextContent(APP_ERROR_PREFIX);
    cleanup();

    useAcpSessionsStore.setState({ sessions: {}, errors: {} });
    snapshots.saved = { session: session("saved", { status: "disconnected", error: "The agent disconnected." }), permissions: [] };
    const plain = render(<AcpWorkspaceAssistant projectId="paper" />);
    expect(await plain.findByRole("alert")).toHaveTextContent("The agent disconnected.");
  });

  it("does not offer expired approvals or reconnect a task conversation outside the task lifecycle", async () => {
    snapshots.saved = { session: session("saved", { status: "failed", taskId: "task-42" }), permissions: [permission({ expiresAt: Date.now() - 1000 })] };
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    expect(await ui.findByText("Open the research task to resume this work.")).toBeInTheDocument();
    expect(ui.getByRole("group", { name: "Agent permission" })).toHaveTextContent("This request expired.");
    expect(ui.queryByRole("button", { name: "Allow once" })).not.toBeInTheDocument();
    expect(ui.queryByRole("button", { name: "Reconnect to conversation" })).not.toBeInTheDocument();
    expect(acpPermission).not.toHaveBeenCalled();
    expect(acpReconnect).not.toHaveBeenCalled();
  });

  it("offers the CLI sign-in instead of repeating an expired login", async () => {
    const detail = "Internal error: Failed to authenticate: OAuth session expired and could not be refreshed";
    vi.mocked(acpPrompt).mockImplementation(async (_project, _id, input) => {
      const accepted = event(1, "user_message", { text: input.text });
      history.saved = [
        accepted,
        event(2, "agent_message_chunk", { content: { type: "text", text: "Failed to authenticate: OAuth session expired and could not be refreshed" } }),
        event(3, "turn_complete", { stopReason: "error", error: detail }),
      ];
      snapshots.saved = { session: session("saved", { status: "auth_required", lastSequence: 3, error: detail }), permissions: [] };
      emit(accepted);
      throw new Error(detail);
    });
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpEvents).toHaveBeenCalledWith("paper", "saved", 0));
    typeMessage(ui.getByLabelText("Message CLI agent"), "Hello");
    fireEvent.click(ui.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(ui.getByText("Run research-fixture login")).toBeInTheDocument());
    expect(ui.getByRole("button", { name: "Reconnect after sign-in" })).toBeInTheDocument();
    expect(ui.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("hand-offs from elsewhere in the app", () => {
  const drafted = () => Object.values(useComposerDrafts.getState().drafts).map((draft) => draft.text);

  it("puts a hand-off for the CLI assistant in its composer", async () => {
    useAgentHandoffStore.setState({ pendingPrompt: "Fix the compile error", autoSend: false, pendingImages: [], target: "acp" });
    render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(useAgentHandoffStore.getState().pendingPrompt).toBeNull());
    expect(drafted()).toContain("Fix the compile error");
    expect(acpPrompt).not.toHaveBeenCalled();
  });

  it("sends an auto-send hand-off to the ready conversation", async () => {
    vi.mocked(acpPrompt).mockResolvedValue({ session: session("saved", { status: "running" }), permissions: [] });
    useAgentHandoffStore.setState({ pendingPrompt: "Generate the table", autoSend: true, pendingImages: [], target: "acp" });
    render(<AcpWorkspaceAssistant projectId="paper" />);
    await waitFor(() => expect(acpPrompt).toHaveBeenCalled());
    expect(vi.mocked(acpPrompt).mock.calls[0][2]).toMatchObject({ text: "Generate the table" });
  });

  it("keeps tool failures and permission cards visible while consecutive tool calls stay collapsed", async () => {
    const request = permission({ title: "Allow running pdflatex?" });
    history.saved = [
      event(1, "user_message", { text: "Compile the draft" }),
      event(2, "tool_call", { toolCallId: "read", title: "Read main.tex", status: "completed" }),
      event(3, "tool_call", {
        toolCallId: "build",
        title: "Run pdflatex",
        status: "failed",
        content: [{ type: "content", content: { type: "text", text: "Missing \\end{document}" } }],
      }),
    ];
    snapshots.saved = { session: session("saved", { status: "running", lastSequence: 3 }), permissions: [request] };

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    const group = await ui.findByTestId("compact-tool-steps");
    expect(group).toHaveAttribute("data-tool-activity-state", "error");
    expect(group).toHaveAttribute("data-failed-count", "1");
    expect(within(group).getByTestId("worked-steps-toggle")).toHaveAttribute("aria-expanded", "false");
    expect(within(group).getByTestId("compact-tool-failure")).toHaveTextContent(/^1 failed$/);
    expect(group).not.toHaveTextContent(/pdflatex|Missing/);
    expect(ui.getByRole("group", { name: "Agent permission" })).toHaveTextContent("Allow running pdflatex?");
  });

});
