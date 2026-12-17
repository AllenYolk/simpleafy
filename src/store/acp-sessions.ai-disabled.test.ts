import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcpSession, AcpSnapshot } from "@/lib/acp";

const mocks = vi.hoisted(() => ({
  acpPrompt: vi.fn(),
  acpSteer: vi.fn(),
  acpStart: vi.fn(),
  acpCatalog: vi.fn(),
  acpSnapshot: vi.fn(),
  acpEvents: vi.fn(),
  acpDisconnect: vi.fn(),
  acpBufferReply: vi.fn(),
  onAcpEvent: vi.fn(),
  onAcpResync: vi.fn(),
  onAcpSession: vi.fn(),
  onAcpBufferRequest: vi.fn(),
  flushOpenFilesToDisk: vi.fn(),
  refreshOpenFilesFromDisk: vi.fn(),
  toPromptInput: vi.fn(),
  bufferContent: vi.fn(),
  files: { projectId: "p" as string | null, tree: [] as { path: string; name: string; is_dir: boolean }[] },
}));

vi.mock("@/lib/acp", async (original) => ({
  ...(await original<typeof import("@/lib/acp")>()),
  acpPrompt: mocks.acpPrompt,
  acpSteer: mocks.acpSteer,
  acpStart: mocks.acpStart,
  acpCatalog: mocks.acpCatalog,
  acpSnapshot: mocks.acpSnapshot,
  acpEvents: mocks.acpEvents,
  acpDisconnect: mocks.acpDisconnect,
  acpBufferReply: mocks.acpBufferReply,
  onAcpEvent: mocks.onAcpEvent,
  onAcpResync: mocks.onAcpResync,
  onAcpSession: mocks.onAcpSession,
  onAcpBufferRequest: mocks.onAcpBufferRequest,
}));
vi.mock("@/lib/external-file-changes", () => ({
  flushOpenFilesToDisk: mocks.flushOpenFilesToDisk,
  refreshOpenFilesFromDisk: mocks.refreshOpenFilesFromDisk,
}));
vi.mock("@/components/ai/acp/acp-attachments", async (original) => ({
  ...(await original<typeof import("@/components/ai/acp/acp-attachments")>()),
  toPromptInput: mocks.toPromptInput,
}));
vi.mock("@/components/ai/acp/acp-buffers", () => ({ bufferContent: mocks.bufferContent }));
vi.mock("@/store/files", () => ({ useFilesStore: { getState: () => mocks.files } }));
vi.mock("@/lib/config-cache", () => ({ getConfigCached: vi.fn(), invalidateConfigCache: vi.fn() }));

import { initTestI18n } from "@/components/ai/acp/tests/ui-fixtures";
import { useAiGateStore } from "@/store/ai-gate";
import { queuedPromptCount, useAcpSessionsStore, type AcpPromptDraft } from "./acp-sessions";

function session(id: string, overrides: Partial<AcpSession> = {}): AcpSession {
  return {
    id, projectId: "p", projectPath: "/project", agentId: "agent", agentVersion: null, nativeSessionId: id,
    parentSessionId: null, taskId: null, title: id, status: "ready", createdAt: 1, updatedAt: 1, turnId: null,
    lastSequence: 0, error: null, authMethods: [],
    capabilities: { loadSession: true, resume: false, image: false, audio: false, embeddedContext: false, additionalDirectories: false, mcpHttp: true, steering: true },
    controls: { modelId: null, modelConfigId: null, models: [] },
    ...overrides,
  };
}

function draft(text: string): AcpPromptDraft {
  return { text, attachments: [], mentions: [], selections: [], skill: null };
}

const snapshot = (value: AcpSession): AcpSnapshot => ({ session: value, permissions: [] });

beforeEach(async () => {
  await initTestI18n();
  vi.resetAllMocks();
  mocks.flushOpenFilesToDisk.mockResolvedValue(undefined);
  mocks.toPromptInput.mockImplementation(async (value: AcpPromptDraft) => ({ text: value.text, images: [], files: [], selections: [], skillId: null }));
  mocks.acpEvents.mockResolvedValue({ events: [], hasMore: false });
  mocks.files = { projectId: "p", tree: [] };
  useAcpSessionsStore.setState({
    catalog: [], sessions: { s: session("s") }, activeByProject: { p: "s" }, events: {}, permissions: {}, elicitations: {},
    composers: {}, activeTurnScopes: {}, queues: {}, watched: {}, sending: {}, earlierLoaded: {}, errors: {}, sessionErrors: {}, starting: {},
    pendingSessionControls: {},
  });
  useAiGateStore.setState({ disabled: true, loaded: true });
});

afterEach(() => {
  useAiGateStore.setState({ disabled: false, loaded: false });
});

describe("the agent store with AI turned off", () => {
  it("starts no agent", async () => {
    await expect(useAcpSessionsStore.getState().start("p", "agent")).rejects.toThrow(/AI is turned off/);
    expect(mocks.acpStart).not.toHaveBeenCalled();
  });

  it("starts no agent for a hand-off", async () => {
    await expect(useAcpSessionsStore.getState().startWithPrompt("p", "agent", draft("Look"))).rejects.toThrow(/AI is turned off/);
    expect(mocks.acpStart).not.toHaveBeenCalled();
  });

  it("sends no prompt", async () => {
    await expect(useAcpSessionsStore.getState().sendPrompt("p", "s", draft("Look"))).rejects.toThrow(/AI is turned off/);
    expect(mocks.acpPrompt).not.toHaveBeenCalled();
  });

  it("leaves a queued prompt unsent", async () => {
    useAcpSessionsStore.getState().enqueue("s", draft("Look"));

    await useAcpSessionsStore.getState().dispatchQueued("p", "s");

    expect(mocks.acpPrompt).not.toHaveBeenCalled();
    expect(queuedPromptCount()).toBe(1);
  });

  it("steers nothing into a running turn", async () => {
    useAcpSessionsStore.setState({ sessions: { s: session("s", { status: "running" }) } });
    useAcpSessionsStore.getState().enqueue("s", draft("Also check the abstract"));

    await useAcpSessionsStore.getState().steerQueued("p", "s", useAcpSessionsStore.getState().queues.s[0].id);

    expect(mocks.acpSteer).not.toHaveBeenCalled();
  });

  it("does not probe the installed agents", async () => {
    await expect(useAcpSessionsStore.getState().refreshCatalog(true)).resolves.toBe(false);
    expect(mocks.acpCatalog).not.toHaveBeenCalled();
  });

  it("drops the queue when the switch goes off, so nothing waits for it to come back", () => {
    useAiGateStore.setState({ disabled: false, loaded: true });
    useAcpSessionsStore.getState().enqueue("s", draft("Look"));
    expect(queuedPromptCount()).toBe(1);

    useAiGateStore.setState({ disabled: true, loaded: true });

    expect(queuedPromptCount()).toBe(0);
  });

  it("works as before once the switch is back on", async () => {
    useAiGateStore.setState({ disabled: false, loaded: true });
    mocks.acpPrompt.mockResolvedValue(snapshot(session("s", { status: "running", lastSequence: 1 })));

    await expect(useAcpSessionsStore.getState().sendPrompt("p", "s", draft("Look"))).resolves.toBe(true);
    expect(mocks.acpPrompt).toHaveBeenCalledTimes(1);
  });
});
