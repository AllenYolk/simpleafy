import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  acpPrompt: vi.fn(),
  acpSnapshot: vi.fn(),
  acpEvents: vi.fn(async () => ({ events: [], hasMore: false })),
  readFileContent: vi.fn(async () => "body"),
  flushOpenFilesToDisk: vi.fn(async () => {}),
}));

vi.mock("@/lib/acp", async (original) => ({
  ...(await original<typeof import("@/lib/acp")>()),
  acpPrompt: mocks.acpPrompt,
  acpSnapshot: mocks.acpSnapshot,
  acpEvents: mocks.acpEvents,
}));

vi.mock("@/lib/tauri", async (original) => ({
  ...(await original<typeof import("@/lib/tauri")>()),
  readFileContent: mocks.readFileContent,
}));

vi.mock("@/lib/external-file-changes", async (original) => ({
  ...(await original<typeof import("@/lib/external-file-changes")>()),
  flushOpenFilesToDisk: mocks.flushOpenFilesToDisk,
}));

import type { AcpEvent, AcpSession } from "@/lib/acp";
import type { EditScope } from "@/lib/edit-scope";
import { selectActiveProjectTurnScope, useAcpSessionsStore } from "./acp-sessions";
import { useFilesStore } from "./files";

const SCOPE: EditScope = {
  kind: "section",
  path: "main.tex",
  from: 0,
  to: 4,
  text: "body",
  label: "main.tex:1 · Methods",
};

function makeSession(id: string, overrides: Partial<AcpSession> = {}): AcpSession {
  return {
    id,
    projectId: "proj-a",
    projectPath: "/tmp/proj-a",
    agentId: "claude",
    modelId: null,
    modeId: null,
    parentSessionId: null,
    taskId: null,
    title: "Session",
    status: "ready",
    createdAt: 1,
    updatedAt: 1,
    turnId: null,
    lastSequence: 0,
    capabilities: { image: false, steering: false },
    controls: { modes: [], models: [], configOptions: [] },
    ...overrides,
  } as unknown as AcpSession;
}

function ev(sessionId: string, sequence: number, kind: string, data: Record<string, unknown>, turnId: string | null = "turn-1"): AcpEvent {
  return {
    sessionId,
    projectId: "proj-a",
    agentId: "claude",
    modelId: null,
    taskId: null,
    turnId,
    sequence,
    timestamp: sequence * 1000,
    kind,
    data,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readFileContent.mockResolvedValue("body");
  useFilesStore.setState({ projectId: "proj-a", tree: [{ path: "main.tex", is_dir: false }] as never });
  useAcpSessionsStore.setState({
    sessions: { s1: makeSession("s1"), s2: makeSession("s2") },
    activeByProject: { "proj-a": "s1" },
    events: {},
    permissions: {},
    elicitations: {},
    composers: {},
    activeTurnScopes: {},
    queues: {},
    sending: {},
    errors: {},
    sessionErrors: {},
  });
});

describe("useAcpSessionsStore activeTurnScopes (#120)", () => {
  it("binds scope during sendPrompt only while running, isolates by project/session, and clears immediately on terminal events", async () => {
    mocks.acpPrompt.mockResolvedValue({
      session: makeSession("s1", { status: "running", turnId: "turn-1", lastSequence: 1 }),
      permissions: [],
    });

    // Draft scope alone does not create an active turn scope
    useAcpSessionsStore.getState().setComposer("proj-a", { scope: SCOPE });
    expect(selectActiveProjectTurnScope(useAcpSessionsStore.getState(), "proj-a")).toBeNull();

    await useAcpSessionsStore.getState().sendPrompt("proj-a", "s1", {
      text: "Tighten prose",
      attachments: [],
      mentions: [],
      selections: [],
      skill: null,
      scope: SCOPE,
    });

    expect(selectActiveProjectTurnScope(useAcpSessionsStore.getState(), "proj-a")).toEqual({
      projectId: "proj-a",
      sessionId: "s1",
      turnId: "turn-1",
      scope: SCOPE,
    });
    // Project isolation: another project never sees proj-a scope
    expect(selectActiveProjectTurnScope(useAcpSessionsStore.getState(), "proj-b")).toBeNull();

    // Switching active session to idle s2 immediately hides frozen scope
    useAcpSessionsStore.getState().setActive("proj-a", "s2");
    expect(selectActiveProjectTurnScope(useAcpSessionsStore.getState(), "proj-a")).toBeNull();
    useAcpSessionsStore.getState().setActive("proj-a", "s1");
    expect(selectActiveProjectTurnScope(useAcpSessionsStore.getState(), "proj-a")?.scope).toEqual(SCOPE);

    // Terminal turn_complete clears immediately
    useAcpSessionsStore.getState().ingest([ev("s1", 2, "turn_complete", { stopReason: "end_turn" })]);
    expect(useAcpSessionsStore.getState().activeTurnScopes.s1).toBeUndefined();
    expect(selectActiveProjectTurnScope(useAcpSessionsStore.getState(), "proj-a")).toBeNull();
  });

  it.each(["cancelled", "failed", "disconnected"] as const)("clears activeTurnScope immediately on status=%s", (terminal) => {
    useAcpSessionsStore.setState({
      sessions: { s1: makeSession("s1", { status: "running", turnId: "turn-1", lastSequence: 1 }) },
      activeTurnScopes: { s1: { projectId: "proj-a", sessionId: "s1", turnId: "turn-1", scope: SCOPE } },
    });
    useAcpSessionsStore.getState().ingest([ev("s1", 2, "status", { status: terminal })]);
    expect(useAcpSessionsStore.getState().activeTurnScopes.s1).toBeUndefined();
  });

  it("binds scope on dispatchQueued and leaves project scope (undefined) unfrozen", async () => {
    mocks.acpPrompt.mockResolvedValueOnce({
      session: makeSession("s1", { status: "running", turnId: "turn-q", lastSequence: 1 }),
      permissions: [],
    });
    useAcpSessionsStore.getState().enqueue("s1", {
      text: "Revise methods",
      attachments: [],
      mentions: [],
      selections: [],
      skill: null,
      scope: SCOPE,
    });
    await useAcpSessionsStore.getState().dispatchQueued("proj-a", "s1");
    expect(selectActiveProjectTurnScope(useAcpSessionsStore.getState(), "proj-a")).toMatchObject({
      turnId: "turn-q",
      scope: SCOPE,
    });

    // Resync returning ready clears immediately
    mocks.acpSnapshot.mockResolvedValue({
      session: makeSession("s1", { status: "ready", turnId: null, lastSequence: 3 }),
      permissions: [],
    });
    await useAcpSessionsStore.getState().resync("proj-a", "s1");
    expect(useAcpSessionsStore.getState().activeTurnScopes.s1).toBeUndefined();

    // Unscoped (project) sendPrompt does not set activeTurnScopes
    mocks.acpPrompt.mockResolvedValueOnce({
      session: makeSession("s1", { status: "running", turnId: "turn-proj", lastSequence: 4 }),
      permissions: [],
    });
    await useAcpSessionsStore.getState().sendPrompt("proj-a", "s1", {
      text: "Whole project refactor",
      attachments: [],
      mentions: [],
      selections: [],
      skill: null,
    });
    expect(useAcpSessionsStore.getState().activeTurnScopes.s1).toBeUndefined();
  });
});
