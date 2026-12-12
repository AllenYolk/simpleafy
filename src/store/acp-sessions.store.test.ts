import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcpEvent, AcpSession } from "@/lib/acp";

const mocks = vi.hoisted(() => ({
  acpCatalog: vi.fn(),
  acpDisconnect: vi.fn(),
  acpStart: vi.fn(),
  acpSnapshot: vi.fn(),
  acpEvents: vi.fn(),
  acpPrompt: vi.fn(),
  acpSetModel: vi.fn(),
  acpSetMode: vi.fn(),
  acpSetConfigOption: vi.fn(),
  onAcpEvent: vi.fn(),
  onAcpResync: vi.fn(),
  refreshOpenFilesFromDisk: vi.fn(),
  flushOpenFilesToDisk: vi.fn(),
}));

vi.mock("@/lib/acp", async (original) => ({
  ...(await original<typeof import("@/lib/acp")>()),
  acpCatalog: mocks.acpCatalog,
  acpDisconnect: mocks.acpDisconnect,
  acpStart: mocks.acpStart,
  acpSnapshot: mocks.acpSnapshot,
  acpEvents: mocks.acpEvents,
  acpPrompt: mocks.acpPrompt,
  acpSetModel: mocks.acpSetModel,
  acpSetMode: mocks.acpSetMode,
  acpSetConfigOption: mocks.acpSetConfigOption,
  onAcpEvent: mocks.onAcpEvent,
  onAcpResync: mocks.onAcpResync,
  onAcpSession: vi.fn(async () => () => {}), onAcpBufferRequest: vi.fn(async () => () => {}),
}));
vi.mock("@/lib/external-file-changes", () => ({
  refreshOpenFilesFromDisk: mocks.refreshOpenFilesFromDisk,
  flushOpenFilesToDisk: mocks.flushOpenFilesToDisk,
}));

import { attachAcpListeners, EMPTY_COMPOSER, useAcpSessionsStore } from "./acp-sessions";

function session(id: string, status: AcpSession["status"] = "ready", lastSequence = 0): AcpSession {
  return {
    id,
    projectId: "p",
    projectPath: "/project",
    agentId: "agent",
    agentVersion: null,
    nativeSessionId: id,
    parentSessionId: null,
    taskId: null,
    title: id,
    status,
    createdAt: 1,
    updatedAt: 1,
    turnId: null,
    lastSequence,
    error: null,
    authMethods: [],
    capabilities: {
      loadSession: true,
      resume: false,
      image: false,
      audio: false,
      embeddedContext: false,
      additionalDirectories: false,
      mcpHttp: true,
    },
    controls: { modelId: null, modelConfigId: null, models: [] },
  };
}

function event(sequence: number, kind = "agent_message_chunk", data: Record<string, unknown> = {}, sessionId = "s"): AcpEvent {
  return { sessionId, projectId: "p", agentId: "agent", modelId: null, taskId: null, turnId: "turn", sequence, timestamp: sequence, kind, data };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.flushOpenFilesToDisk.mockResolvedValue(undefined);
  useAcpSessionsStore.setState({
    catalog: [],
    catalogStatus: "idle",
    catalogError: null,
    sessions: {},
    activeByProject: {},
    events: {},
    permissions: {},
    composers: {},
    queues: {},
    errors: {},
    sessionErrors: {},
    starting: {},
    pendingSessionControls: {},
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ACP session actions", () => {
  it("merges pending settings per agent and clears only the connected agent", () => {
    const store = useAcpSessionsStore.getState();
    store.setComposer("p", { agentId: "codex" });
    store.setPreSessionControl("p", "pi", { modelId: "other" });
    store.setPreSessionControl("p", "codex", { configValues: { effort: "high" } });
    store.setPreSessionControl("p", "codex", { configValues: { model: "chosen" } });
    store.setPreSessionControl("p", "codex", { modeId: "read-only" });
    expect(useAcpSessionsStore.getState().composers.p.preSessionControls?.codex).toEqual({
      configValues: { effort: "high", model: "chosen" }, modeId: "read-only",
    });
    store.clearPreSessionControls("p", "codex");
    expect(useAcpSessionsStore.getState().composers.p).toEqual({
      agentId: "codex", preSessionControls: { pi: { modelId: "other" } },
    });
  });

  it("records an error per project and skips an unchanged one", () => {
    useAcpSessionsStore.getState().setError("p", "Sign in first");
    const before = useAcpSessionsStore.getState();
    useAcpSessionsStore.getState().setError("p", "Sign in first");

    expect(useAcpSessionsStore.getState()).toBe(before);
    expect(before.errors).toEqual({ p: "Sign in first" });
  });

  it("disconnects an idle conversation before starting a new agent", async () => {
    useAcpSessionsStore.setState({ sessions: { old: session("old", "ready") }, activeByProject: { p: "old" } });
    mocks.acpDisconnect.mockResolvedValue(undefined);
    mocks.acpStart.mockImplementation(async () => {
      expect(useAcpSessionsStore.getState().starting.p).toBe(true);
      return { session: session("fresh"), permissions: [] };
    });

    await useAcpSessionsStore.getState().start("p", "agent");

    expect(mocks.acpDisconnect).toHaveBeenCalledWith("p", "old");
    expect(useAcpSessionsStore.getState()).toMatchObject({
      activeByProject: { p: "fresh" },
      starting: { p: false },
    });
    expect(useAcpSessionsStore.getState().sessions.fresh.status).toBe("ready");
  });

  it("leaves a running conversation connected when another agent starts", async () => {
    useAcpSessionsStore.setState({ sessions: { busy: session("busy", "running") }, activeByProject: { p: "busy" } });
    mocks.acpStart.mockResolvedValue({ session: session("fresh"), permissions: [] });

    await useAcpSessionsStore.getState().start("p", "agent");

    expect(mocks.acpDisconnect).not.toHaveBeenCalled();
  });

  it("keeps what the agent sent while the conversation started", async () => {
    mocks.acpStart.mockResolvedValue({ session: session("fresh", "ready", 2), permissions: [] });
    mocks.acpEvents.mockResolvedValue({
      events: [event(1, "usage", {}, "fresh"), event(2, "status", { status: "ready" }, "fresh")],
      hasMore: false,
    });

    await useAcpSessionsStore.getState().start("p", "agent");

    expect(mocks.acpEvents).toHaveBeenCalledWith("p", "fresh", 0);
    expect(useAcpSessionsStore.getState().events.fresh.map((e) => e.sequence)).toEqual([1, 2]);
  });

  it("joins a start already under way for the same agent instead of launching a second one", async () => {
    let finish!: (value: { session: AcpSession; permissions: [] }) => void;
    mocks.acpStart.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));

    const first = useAcpSessionsStore.getState().start("p", "agent");
    const second = useAcpSessionsStore.getState().start("p", "agent");
    await vi.waitFor(() => expect(mocks.acpStart).toHaveBeenCalledTimes(1));
    finish({ session: session("fresh"), permissions: [] });
    await Promise.all([first, second]);

    expect(mocks.acpStart).toHaveBeenCalledTimes(1);
    expect(useAcpSessionsStore.getState()).toMatchObject({ activeByProject: { p: "fresh" }, starting: { p: false } });
  });

  it("starts another agent only after the start under way settles, and closes the one it opened", async () => {
    let finish!: (value: { session: AcpSession; permissions: [] }) => void;
    mocks.acpDisconnect.mockResolvedValue(undefined);
    mocks.acpStart
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce({ session: { ...session("second"), agentId: "other" }, permissions: [] });

    const first = useAcpSessionsStore.getState().start("p", "agent");
    const second = useAcpSessionsStore.getState().start("p", "other");
    await vi.waitFor(() => expect(mocks.acpStart).toHaveBeenCalledTimes(1));
    finish({ session: session("first"), permissions: [] });
    await Promise.all([first, second]);

    expect(mocks.acpStart.mock.calls).toEqual([["p", "agent"], ["p", "other"]]);
    expect(mocks.acpDisconnect).toHaveBeenCalledWith("p", "first");
    expect(useAcpSessionsStore.getState().activeByProject.p).toBe("second");
  });

  it("queues every message sent while one conversation starts", async () => {
    let finish!: (value: { session: AcpSession; permissions: [] }) => void;
    mocks.acpStart.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const draft = (text: string) => ({ text, attachments: [], mentions: [], selections: [], skill: null });

    const first = useAcpSessionsStore.getState().startWithPrompt("p", "agent", draft("one"));
    const second = useAcpSessionsStore.getState().startWithPrompt("p", "agent", draft("two"));
    await vi.waitFor(() => expect(mocks.acpStart).toHaveBeenCalledTimes(1));
    finish({ session: session("fresh", "connecting"), permissions: [] });
    await Promise.all([first, second]);

    expect(mocks.acpStart).toHaveBeenCalledTimes(1);
    expect(useAcpSessionsStore.getState().queues.fresh?.map((item) => item.text)).toEqual(["one", "two"]);
  });

  it("clears the starting flag when a start fails", async () => {
    mocks.acpStart.mockRejectedValue(new Error("agent not installed"));

    await expect(useAcpSessionsStore.getState().start("p", "agent")).rejects.toThrow("agent not installed");

    expect(useAcpSessionsStore.getState().starting.p).toBe(false);
  });

  it("opens a conversation with its latest 300 events", async () => {
    mocks.acpSnapshot.mockResolvedValue({ session: session("s", "ready", 450), permissions: [] });
    mocks.acpEvents.mockResolvedValue({ events: [event(151), event(152)], hasMore: true });

    await useAcpSessionsStore.getState().open("p", "s");

    expect(mocks.acpEvents).toHaveBeenCalledWith("p", "s", 150);
    expect(useAcpSessionsStore.getState().activeByProject.p).toBe("s");
    expect(useAcpSessionsStore.getState().events.s.map((e) => e.sequence)).toEqual([151, 152]);
  });

  it("loads earlier events before the first one shown", async () => {
    useAcpSessionsStore.setState({ events: { s: [event(400), event(401)] } });
    mocks.acpEvents.mockResolvedValue({ events: [event(99), event(399), event(400)], hasMore: false });

    await useAcpSessionsStore.getState().loadEarlier("p", "s");

    expect(mocks.acpEvents).toHaveBeenCalledWith("p", "s", 99, 300);
    expect(useAcpSessionsStore.getState().events.s.map((e) => e.sequence)).toEqual([99, 399, 400, 401]);
  });

  it("has nothing earlier to load at the start of a conversation", async () => {
    useAcpSessionsStore.setState({ events: { s: [event(1)] } });

    await useAcpSessionsStore.getState().loadEarlier("p", "s");
    await useAcpSessionsStore.getState().loadEarlier("p", "empty");

    expect(mocks.acpEvents).not.toHaveBeenCalled();
  });

  it("catches up page by page after the last event it has", async () => {
    useAcpSessionsStore.setState({ sessions: { s: session("s", "running", 2) }, events: { s: [event(2)] }, activeByProject: { p: "s" } });
    mocks.acpSnapshot.mockResolvedValue({ session: session("s", "running", 2), permissions: [] });
    mocks.acpEvents
      .mockResolvedValueOnce({ events: [event(3), event(4)], hasMore: true })
      .mockResolvedValueOnce({ events: [], hasMore: true })
      .mockResolvedValueOnce({ events: [event(5, "turn_complete")], hasMore: false });

    await useAcpSessionsStore.getState().resync("p", "s");

    expect(mocks.acpEvents.mock.calls.map((call) => call[2])).toEqual([2, 4, 4]);
    expect(useAcpSessionsStore.getState().events.s.map((e) => e.sequence)).toEqual([2, 3, 4, 5]);
    expect(useAcpSessionsStore.getState().sessions.s.status).toBe("ready");
  });

  it("starts a resync from the recent window when no events are loaded", async () => {
    mocks.acpSnapshot.mockResolvedValue({ session: session("s", "ready", 500), permissions: [] });
    mocks.acpEvents.mockResolvedValue({ events: [], hasMore: false });

    await useAcpSessionsStore.getState().resync("p", "s");

    expect(mocks.acpEvents).toHaveBeenCalledWith("p", "s", 200);
  });

  it("keeps a composer's other fields when one is patched", () => {
    const selections = [{ id: "q1", path: "main.tex", text: "hello", label: "main.tex:1-1" }];
    useAcpSessionsStore.getState().setComposer("p", { selections });
    useAcpSessionsStore.getState().setComposer("p", { agentId: "agent" });

    expect(useAcpSessionsStore.getState().composers.p).toEqual({ ...EMPTY_COMPOSER, selections, agentId: "agent" });
  });

  it("tracks catalog loading, ready, and error status during refreshCatalog", async () => {
    let finish!: (value: never[]) => void;
    mocks.acpCatalog.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const pending = useAcpSessionsStore.getState().refreshCatalog();
    expect(useAcpSessionsStore.getState().catalogStatus).toBe("loading");
    finish([]);
    await pending;
    expect(useAcpSessionsStore.getState()).toMatchObject({ catalogStatus: "ready", catalogError: null });

    mocks.acpCatalog.mockRejectedValueOnce(new Error("Catalog offline"));
    await expect(useAcpSessionsStore.getState().refreshCatalog()).rejects.toThrow("Catalog offline");
    expect(useAcpSessionsStore.getState()).toMatchObject({ catalogStatus: "error", catalogError: "Catalog offline" });
  });

  it("applies pre-selected model and config controls before sending the first prompt", async () => {
    const started: AcpSession = {
      ...session("fresh", "ready"),
      controls: {
        modelId: "default",
        modelConfigId: "model",
        models: [{ modelId: "default", name: "Default" }, { modelId: "opus", name: "Opus" }],
        options: [
          {
            id: "model",
            name: "Model",
            description: null,
            category: "model",
            kind: {
              type: "select",
              currentValue: "default",
              options: [
                { value: "default", name: "Default", description: null, group: null, blocked: false },
                { value: "opus", name: "Opus", description: null, group: null, blocked: false },
              ],
            },
          },
          {
            id: "effort",
            name: "Effort",
            description: null,
            category: "thought_level",
            kind: {
              type: "select",
              currentValue: "medium",
              options: [
                { value: "medium", name: "Medium", description: null, group: null, blocked: false },
                { value: "high", name: "High", description: null, group: null, blocked: false },
              ],
            },
          },
          {
            id: "mode",
            name: "Mode",
            description: null,
            category: "mode",
            kind: {
              type: "select",
              currentValue: "default",
              options: [
                { value: "default", name: "Default", description: null, group: null, blocked: false },
                { value: "plan", name: "Plan", description: null, group: null, blocked: false },
              ],
            },
          },
        ],
      },
    };
    const callOrder: string[] = [];
    mocks.acpStart.mockImplementation(async () => {
      callOrder.push("start");
      return { session: started, permissions: [] };
    });
    mocks.acpEvents.mockResolvedValue({ events: [], hasMore: false });
    mocks.acpSetConfigOption.mockImplementation(async (_project, _id, configId, value) => {
      callOrder.push(`config:${configId}=${typeof value === "string" ? value : value.value}`);
      return { session: { ...started, lastSequence: callOrder.length }, permissions: [] };
    });
    mocks.acpPrompt.mockImplementation(async () => {
      callOrder.push("prompt");
      return { session: { ...started, status: "running", lastSequence: 10 }, permissions: [] };
    });

    const store = useAcpSessionsStore.getState();
    store.setPreSessionControl("p", "agent", {
      modelId: "opus",
      modeId: "plan",
      configValues: { model: "opus", mode: "plan", effort: "high" },
    });
    await store.startWithPrompt("p", "agent", {
      text: "Check section 1",
      attachments: [],
      mentions: [],
      selections: [],
      skill: null,
    });

    expect(callOrder).toEqual(["start", "config:model=opus", "config:mode=plan", "config:effort=high", "prompt"]);
    expect(useAcpSessionsStore.getState().composers.p?.preSessionControls?.agent).toBeUndefined();
  });

  it("defers pre-session controls when the session needs sign-in and applies them before dispatching queued prompts", async () => {
    const authSession: AcpSession = {
      ...session("fresh", "auth_required"),
      controls: {
        modelId: "first",
        modelConfigId: null,
        models: [{ modelId: "first", name: "First" }, { modelId: "chosen", name: "Chosen" }],
        modes: [{ id: "default", name: "Default", description: null, blocked: false }, { id: "plan", name: "Plan", description: null, blocked: false }],
        modeId: "default",
      },
    };
    const callOrder: string[] = [];
    mocks.acpStart.mockResolvedValue({ session: authSession, permissions: [] });
    mocks.acpEvents.mockResolvedValue({ events: [], hasMore: false });
    mocks.acpSetModel.mockImplementation(async (_project, _id, modelId) => {
      callOrder.push(`model:${modelId}`);
      return { session: { ...authSession, status: "ready", controls: { ...authSession.controls, modelId }, lastSequence: 2 }, permissions: [] };
    });
    mocks.acpSetMode.mockImplementation(async (_project, _id, modeId) => {
      callOrder.push(`mode:${modeId}`);
      return { session: { ...authSession, status: "ready", controls: { ...authSession.controls, modelId: "chosen", modeId }, lastSequence: 3 }, permissions: [] };
    });
    mocks.acpPrompt.mockImplementation(async () => {
      callOrder.push("prompt");
      return { session: { ...authSession, status: "running", lastSequence: 4 }, permissions: [] };
    });

    const store = useAcpSessionsStore.getState();
    store.setPreSessionControl("p", "agent", { modelId: "chosen", modeId: "plan" });
    await store.startWithPrompt("p", "agent", {
      text: "Deferred hello",
      attachments: [],
      mentions: [],
      selections: [],
      skill: null,
    });

    expect(callOrder).toEqual([]);
    expect(useAcpSessionsStore.getState().pendingSessionControls.fresh).toEqual({ modelId: "chosen", modeId: "plan" });

    store.setSnapshot({ session: { ...authSession, status: "ready", lastSequence: 1 }, permissions: [] });
    await store.dispatchQueued("p", "fresh");

    expect(callOrder).toEqual(["model:chosen", "mode:plan", "prompt"]);
    expect(useAcpSessionsStore.getState().pendingSessionControls.fresh).toBeUndefined();
  });
});

describe("ACP event ingestion", () => {
  beforeEach(() => {
    useAcpSessionsStore.setState({ sessions: { s: session("s", "ready", 0) } });
  });

  it("tracks the session status from user messages, status changes and turn ends", () => {
    useAcpSessionsStore.getState().ingest([event(1, "user_message")]);
    expect(useAcpSessionsStore.getState().sessions.s.status).toBe("running");

    useAcpSessionsStore.getState().ingest([event(2, "status", { status: "cancelling" })]);
    expect(useAcpSessionsStore.getState().sessions.s.status).toBe("cancelling");

    useAcpSessionsStore.getState().ingest([event(3, "status", { status: 7 })]);
    expect(useAcpSessionsStore.getState().sessions.s.status).toBe("cancelling");

    useAcpSessionsStore.getState().ingest([event(4, "turn_complete")]);
    expect(useAcpSessionsStore.getState().sessions.s).toMatchObject({ status: "ready", lastSequence: 4, turnId: "turn" });
  });

  it("adds a permission request once and removes it when resolved", () => {
    const permission = { id: "perm", sessionId: "s", turnId: "turn", title: "Edit", toolCallId: null, options: [], expiresAt: Date.now() + 60_000 };

    useAcpSessionsStore.getState().ingest([event(1, "permission", permission), event(2, "permission", permission)]);
    expect(useAcpSessionsStore.getState().permissions.s).toHaveLength(1);

    useAcpSessionsStore.getState().ingest([event(3, "permission_resolved", { id: "perm" })]);
    expect(useAcpSessionsStore.getState().permissions.s).toEqual([]);

    useAcpSessionsStore.getState().ingest([event(4, "permission_resolved", { id: "gone" }, "other")]);
    expect(useAcpSessionsStore.getState().permissions.other).toEqual([]);
  });

  it("keeps pending permissions while the agent is still working", () => {
    const permission = { id: "perm", sessionId: "s", turnId: "turn", title: "Edit", toolCallId: null, options: [], expiresAt: Date.now() + 60_000 };
    useAcpSessionsStore.getState().ingest([event(1, "permission", permission)]);

    useAcpSessionsStore.getState().ingest([event(2, "status", { status: "running" })]);

    expect(useAcpSessionsStore.getState().permissions.s).toHaveLength(1);
  });
});

describe("ACP live listeners", () => {
  it("batches live events, refreshes snapshots and reloads files a finished turn changed", async () => {
    vi.useFakeTimers();
    let deliver: (value: AcpEvent) => void = () => {};
    const stopEvent = vi.fn();
    const stopResync = vi.fn();
    mocks.onAcpEvent.mockImplementation(async (handler) => {
      deliver = handler;
      return stopEvent;
    });
    mocks.onAcpResync.mockResolvedValue(stopResync);
    mocks.acpSnapshot.mockResolvedValue({ session: session("s", "ready", 3), permissions: [] });
    useAcpSessionsStore.setState({ sessions: { s: session("s", "running", 0) }, activeByProject: { p: "s" } });

    const detach = await attachAcpListeners();
    const detachSecond = await attachAcpListeners();
    expect(mocks.onAcpEvent).toHaveBeenCalledTimes(1);

    deliver(event(1));
    deliver(event(2, "tool_call_update", { status: "completed" }));
    deliver(event(3, "turn_complete"));
    expect(useAcpSessionsStore.getState().events.s).toBeUndefined();

    await vi.advanceTimersByTimeAsync(32);

    expect(useAcpSessionsStore.getState().events.s.map((e) => e.sequence)).toEqual([1, 2, 3]);
    expect(mocks.acpSnapshot).toHaveBeenCalledWith("p", "s");
    expect(mocks.refreshOpenFilesFromDisk).toHaveBeenCalledTimes(1);
    expect(mocks.refreshOpenFilesFromDisk).toHaveBeenCalledWith("p");

    detach();
    expect(stopEvent).not.toHaveBeenCalled();
    detachSecond();
    expect(stopEvent).toHaveBeenCalledTimes(1);
    expect(stopResync).toHaveBeenCalledTimes(1);
  });

  it("sends a message that waited once the session turns ready without a turn ending", async () => {
    mocks.onAcpEvent.mockResolvedValue(() => {});
    mocks.onAcpResync.mockResolvedValue(() => {});
    const dispatchQueued = vi.fn(async () => {});
    const waiting = { id: "q1", text: "?", attachments: [], mentions: [], selections: [], skill: null };
    useAcpSessionsStore.setState({
      sessions: { s: session("s", "connecting"), t: session("t", "connecting") },
      queues: { s: [waiting], t: [{ ...waiting, id: "q2", sending: true }] },
      dispatchQueued,
    });
    const detach = await attachAcpListeners();

    useAcpSessionsStore.setState((state) => ({
      sessions: { ...state.sessions, s: session("s", "ready"), t: session("t", "ready") },
    }));
    await Promise.resolve();

    expect(dispatchQueued).toHaveBeenCalledExactlyOnceWith("p", "s");
    detach();
  });

  it("drops queued events when the last listener detaches", async () => {
    vi.useFakeTimers();
    let deliver: (value: AcpEvent) => void = () => {};
    mocks.onAcpEvent.mockImplementation(async (handler) => {
      deliver = handler;
      return () => {};
    });
    mocks.onAcpResync.mockResolvedValue(() => {});

    const detach = await attachAcpListeners();
    deliver(event(1));
    detach();
    await vi.advanceTimersByTimeAsync(32);

    expect(useAcpSessionsStore.getState().events.s).toBeUndefined();
  });

  it("resyncs every open conversation when the backend asks", async () => {
    let resync: () => void = () => {};
    mocks.onAcpEvent.mockResolvedValue(() => {});
    mocks.onAcpResync.mockImplementation(async (handler) => {
      resync = handler;
      return () => {};
    });
    mocks.acpSnapshot.mockResolvedValue({ session: session("s", "ready", 0), permissions: [] });
    mocks.acpEvents.mockResolvedValue({ events: [], hasMore: false });
    useAcpSessionsStore.setState({ activeByProject: { p: "s", q: null } });

    const detach = await attachAcpListeners();
    resync();
    await vi.waitFor(() => expect(mocks.acpEvents).toHaveBeenCalled());

    expect(mocks.acpSnapshot).toHaveBeenCalledTimes(1);
    expect(mocks.acpSnapshot).toHaveBeenCalledWith("p", "s");
    detach();
  });

  it("lets a later attach retry after the listeners failed to register", async () => {
    mocks.onAcpEvent.mockRejectedValueOnce(new Error("no event bus"));

    await expect(attachAcpListeners()).rejects.toThrow("no event bus");

    mocks.onAcpEvent.mockResolvedValue(() => {});
    mocks.onAcpResync.mockResolvedValue(() => {});
    const detach = await attachAcpListeners();
    expect(mocks.onAcpEvent).toHaveBeenCalledTimes(2);
    detach();
  });
});
