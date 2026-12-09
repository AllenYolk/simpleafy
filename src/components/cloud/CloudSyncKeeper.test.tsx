// @vitest-environment jsdom

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcpSession } from "@/lib/acp";
import type { CloudProject, CloudState } from "@/lib/cloud";

const mocks = vi.hoisted(() => ({
  lead: true,
  cloud: {
    cloudState: vi.fn(),
    cloudDetails: vi.fn(async () => ({ space: null, remote: [], error: null })),
    cloudSyncNow: vi.fn(),
    cloudSettingsSync: vi.fn(),
    cloudSettingsApplied: vi.fn(async () => undefined),
    cloudSettingsKeepLocal: vi.fn(async () => undefined),
    cloudSettingsDefer: vi.fn(async () => undefined),
    cloudConnectCancel: vi.fn(async () => undefined),
    cloudWaitForChanges: vi.fn(),
    CLOUD_PROGRESS_EVENT: "cloud-progress",
  },
  settings: {
    gatherCloudSettings: vi.fn(async () => ({ appearance: { theme: "dark" } })),
    applyCloudSettings: vi.fn(async () => ({ appearance: { theme: "light" } })),
  },
  toast: {
    success: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    successUnique: vi.fn(),
    infoUnique: vi.fn(),
    errorUnique: vi.fn(),
  },
}));

vi.mock("@/lib/cloud", () => mocks.cloud);
vi.mock("@/lib/cloud-settings", () => mocks.settings);
vi.mock("@/lib/toast", () => ({ toast: mocks.toast }));
vi.mock("@/lib/lead-window", () => ({
  useLeadWindow: () => mocks.lead,
}));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn(async () => undefined) }));

import {
  CHANGE_DELAY_MS,
  FIRST_ROUND_DELAY_MS,
  MIN_ROUND_GAP_MS,
  nextCheckDelay,
  RETRY_BASE_MS,
  retryBackoffDelay,
  SETTINGS_DEBOUNCE_MS,
  waitRetryDelay,
} from "@/components/cloud/cloud-schedule";
import { loadNamespace } from "@/i18n";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useCloudStore } from "@/store/cloud";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { useTourStore } from "@/store/tours";
import CloudSyncKeeper from "./CloudSyncKeeper";

const NETWORK = '@simpleafy/error:{"code":"cloud.network","params":{}}';
const RATE_LIMITED = '@simpleafy/error:{"code":"cloud.rate_limited","params":{}}';
const SERVER_ERR = '@simpleafy/error:{"code":"cloud.server","params":{}}';
const initialCloud = useCloudStore.getState();

function cloudState(overrides: Partial<CloudState> = {}): CloudState {
  return {
    status: "connected",
    provider: "dropbox",
    email: "ada@uni.edu",
    displayName: null,
    deviceName: "mbp",
    enabled: true,
    lastEmail: "ada@uni.edu",
    lastProvider: "dropbox",
    lastSyncedMs: 0,
    lastError: null,
    quotaFull: false,
    linkedCount: 0,
    projects: [],
    ...overrides,
  };
}

function makeProject(overrides: Partial<CloudProject> = {}): CloudProject {
  return {
    localId: "thesis",
    cloudId: "c-thesis",
    name: "Thesis",
    mode: "sync",
    lastSyncedMs: 1,
    sizeBytes: 1024,
    error: null,
    conflicts: 0,
    skipped: 0,
    skippedFiles: [],
    conflictCopies: [],
    hold: null,
    recycled: false,
    removedBy: null,
    pendingFiles: null,
    uploadingFrom: null,
    ...overrides,
  };
}

function makeSession(overrides: Partial<AcpSession> = {}): AcpSession {
  return {
    id: "sess-1",
    projectId: "thesis",
    projectPath: "/tmp/thesis",
    agentId: "pi",
    agentVersion: null,
    nativeSessionId: null,
    parentSessionId: null,
    taskId: null,
    title: "Agent turn",
    status: "running",
    createdAt: 1,
    updatedAt: 1,
    turnId: "turn-1",
    capabilities: { steering: false, image: false, audio: false },
    controls: { options: [] },
    authMethods: [],
    error: null,
    lastSequence: 1,
    ...overrides,
  } as unknown as AcpSession;
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mountKeeper() {
  const view = render(<CloudSyncKeeper />);
  await advance(0);
  return view;
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
}

function changeInCloud() {
  let answer: (value: { changes: boolean; retryAfterMs: number | null }) => void = () => undefined;
  mocks.cloud.cloudWaitForChanges.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  return (changes: boolean, retryAfterMs: number | null = null) => answer({ changes, retryAfterMs });
}

beforeAll(async () => {
  await loadNamespace("cloud");
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  mocks.lead = true;
  setHidden(false);
  useCloudStore.setState(initialCloud, true);
  useCloudStore.setState({
    autoSync: true,
    pendingProjects: [],
    pendingSettingsSync: false,
    suspendedProjects: [],
    nextRetryAtMs: null,
    retryDelayMs: null,
  });
  useAcpSessionsStore.setState({ sessions: {} });
  useFilesStore.setState({
    projectId: null,
    files: {},
    refreshProjects: vi.fn(async () => undefined),
  });
  useSettingsStore.setState({
    settingsOpen: false,
    settingsInitialSection: null,
    settingsScrollTarget: null,
  });
  useTourStore.setState({ activeTourId: null });
  delete document.documentElement.dataset.cloudAttention;
  mocks.cloud.cloudState.mockResolvedValue(cloudState());
  mocks.cloud.cloudSyncNow.mockResolvedValue({ projects: [], lastSyncedMs: 1, error: null });
  mocks.cloud.cloudSettingsSync.mockResolvedValue({ outcome: "current" });
  mocks.cloud.cloudWaitForChanges.mockImplementation(() => new Promise(() => undefined));
});

afterEach(() => {
  vi.useRealTimers();
  setHidden(false);
});

describe("cloud-schedule (60s low-frequency policy)", () => {
  it("enforces 60-second debounce, min round gap, settings debounce, and exponential backoff", () => {
    expect(FIRST_ROUND_DELAY_MS).toBe(20_000);
    expect(CHANGE_DELAY_MS).toBe(60_000);
    expect(MIN_ROUND_GAP_MS).toBe(60_000);
    expect(SETTINGS_DEBOUNCE_MS).toBe(60_000);
    expect(RETRY_BASE_MS).toBe(60_000);

    expect(nextCheckDelay(false, 0)).toBe(300_000);
    expect(nextCheckDelay(true, 0)).toBe(900_000);
    expect(nextCheckDelay(false, 1)).toBe(60_000);
    expect(nextCheckDelay(false, 2)).toBe(120_000);
    expect(nextCheckDelay(false, 3)).toBe(240_000);
    expect(nextCheckDelay(false, 4)).toBe(300_000);
    expect(nextCheckDelay(true, 4)).toBe(480_000);
    expect(nextCheckDelay(true, 5)).toBe(900_000);

    expect(retryBackoffDelay(false, 0)).toBeNull();
    expect(retryBackoffDelay(false, 2)).toBe(120_000);
  });

  it("backs off failed long-poll waits exponentially up to five minutes", () => {
    expect(waitRetryDelay(1)).toBe(60_000);
    expect(waitRetryDelay(2)).toBe(120_000);
    expect(waitRetryDelay(3)).toBe(240_000);
    expect(waitRetryDelay(4)).toBe(300_000);
  });
});

describe("CloudSyncKeeper", () => {
  it("waits 20s before the first round, then checks every five minutes", async () => {
    await mountKeeper();
    expect(mocks.cloud.cloudState).toHaveBeenCalled();
    await advance(19_000);
    expect(mocks.cloud.cloudSyncNow).not.toHaveBeenCalled();
    await advance(1_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);
    await advance(299_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);
    await advance(1_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(2);
    expect(mocks.toast.successUnique).not.toHaveBeenCalled();
    expect(mocks.toast.errorUnique).not.toHaveBeenCalled();
  });

  it("debounces file saves for 60 seconds, coalesces bursts, and clears pendingProjects on success", async () => {
    useFilesStore.setState({
      projectId: "thesis",
      files: { "main.tex": { content: "a", dirty: true } },
    });
    await mountKeeper();
    await advance(20_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);

    await advance(10_000);
    act(() =>
      useFilesStore.setState({ files: { "main.tex": { content: "a", dirty: false } } }),
    );
    expect(useCloudStore.getState().pendingProjects).toEqual(["thesis"]);

    // A second save 15s later resets the 60s debounce window.
    await advance(15_000);
    act(() =>
      useFilesStore.setState({ files: { "main.tex": { content: "b", dirty: true } } }),
    );
    act(() =>
      useFilesStore.setState({ files: { "main.tex": { content: "b", dirty: false } } }),
    );

    await advance(59_999);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(2);
    expect(useCloudStore.getState().pendingProjects).toEqual([]);

    // Non-dirty buffer edits do not schedule an automatic sync.
    act(() =>
      useFilesStore.setState({ files: { "main.tex": { content: "c", dirty: false } } }),
    );
    await advance(120_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(2);
  });

  it("lets manual Sync now bypass the 60-second debounce immediately", async () => {
    useFilesStore.setState({
      projectId: "thesis",
      files: { "main.tex": { content: "a", dirty: true } },
    });
    await mountKeeper();
    await advance(20_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);

    act(() =>
      useFilesStore.setState({ files: { "main.tex": { content: "a", dirty: false } } }),
    );
    expect(useCloudStore.getState().pendingProjects).toEqual(["thesis"]);

    // Only 5 seconds elapsed — auto-sync would wait 55s more, but manual sync runs right now.
    await advance(5_000);
    await act(async () => {
      await useCloudStore.getState().syncNow(true);
    });
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(2);
    expect(useCloudStore.getState().pendingProjects).toEqual([]);
    expect(mocks.toast.successUnique).toHaveBeenCalledTimes(1);
  });

  it("runs no automatic rounds when autoSync is disabled", async () => {
    useCloudStore.setState({ autoSync: false });
    await mountKeeper();
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("simpleafy:ai-config-changed"));
    await advance(30 * 60_000);
    expect(mocks.cloud.cloudSyncNow).not.toHaveBeenCalled();
    expect(mocks.cloud.cloudSettingsSync).not.toHaveBeenCalled();
    expect(mocks.cloud.cloudWaitForChanges).not.toHaveBeenCalled();
  });

  it("enforces lead-window guard: non-lead windows never schedule automatic rounds or long-poll", async () => {
    mocks.lead = false;
    useFilesStore.setState({
      projectId: "thesis",
      files: { "main.tex": { content: "a", dirty: true } },
    });
    await mountKeeper();
    expect(mocks.cloud.cloudState).toHaveBeenCalledTimes(1);

    act(() =>
      useFilesStore.setState({ files: { "main.tex": { content: "a", dirty: false } } }),
    );
    act(() => useSettingsStore.getState().setEditorFontSize(20));
    window.dispatchEvent(new Event("online"));
    await advance(30 * 60_000);

    expect(mocks.cloud.cloudSyncNow).not.toHaveBeenCalled();
    expect(mocks.cloud.cloudSettingsSync).not.toHaveBeenCalled();
    expect(mocks.cloud.cloudWaitForChanges).not.toHaveBeenCalled();
  });

  it("backs off exponentially on network/rate-limit/server errors, retains pendingProjects, and catches up when online", async () => {
    useFilesStore.setState({
      projectId: "thesis",
      files: { "main.tex": { content: "v1", dirty: true } },
    });
    mocks.cloud.cloudSyncNow
      .mockResolvedValueOnce({ projects: [], lastSyncedMs: 0, error: NETWORK })
      .mockResolvedValueOnce({ projects: [], lastSyncedMs: 0, error: RATE_LIMITED })
      .mockResolvedValueOnce({ projects: [], lastSyncedMs: 0, error: SERVER_ERR })
      .mockResolvedValue({ projects: [], lastSyncedMs: 99, error: null });

    await mountKeeper();
    act(() =>
      useFilesStore.setState({ files: { "main.tex": { content: "v1", dirty: false } } }),
    );
    expect(useCloudStore.getState().pendingProjects).toEqual(["thesis"]);

    // 1st failure after 60s save debounce -> streak 1, next retry in 60s
    await advance(59_999);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(0);
    await advance(1);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);
    expect(useCloudStore.getState()).toMatchObject({
      failureStreak: 1,
      syncError: NETWORK,
      retryDelayMs: 60_000,
      pendingProjects: ["thesis"],
    });
    expect(useCloudStore.getState().nextRetryAtMs).toBeGreaterThan(Date.now());

    // 2nd failure (429) at +60s -> streak 2, next retry in 120s
    await advance(60_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(2);
    expect(useCloudStore.getState()).toMatchObject({
      failureStreak: 2,
      syncError: RATE_LIMITED,
      retryDelayMs: 120_000,
      pendingProjects: ["thesis"],
    });

    // 3rd failure (500) at +120s -> streak 3, next retry in 240s
    await advance(119_999);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(3);
    expect(useCloudStore.getState()).toMatchObject({
      failureStreak: 3,
      syncError: SERVER_ERR,
      retryDelayMs: 240_000,
      pendingProjects: ["thesis"],
    });

    // Connectivity returns -> online event triggers catch-up in 60s (instead of waiting 240s)
    window.dispatchEvent(new Event("online"));
    await advance(60_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(4);
    expect(useCloudStore.getState()).toMatchObject({
      failureStreak: 0,
      syncError: null,
      retryDelayMs: null,
      nextRetryAtMs: null,
      pendingProjects: [],
    });
    expect(mocks.toast.errorUnique).not.toHaveBeenCalled();
  });

  it("suspends cloud sync while a CLI agent turn is running and resumes 60s after reconciliation settles", async () => {
    mocks.cloud.cloudState.mockResolvedValue(
      cloudState({ projects: [makeProject({ localId: "thesis" })] }),
    );
    useAcpSessionsStore.setState({
      sessions: { "sess-1": makeSession({ projectId: "thesis", status: "running" }) },
    });
    useFilesStore.setState({
      projectId: "thesis",
      files: { "main.tex": { content: "draft", dirty: true } },
    });

    await mountKeeper();
    expect(useCloudStore.getState().suspendedProjects).toEqual(["thesis"]);

    // Saving while agent is busy queues the project but does NOT upload.
    act(() =>
      useFilesStore.setState({ files: { "main.tex": { content: "draft", dirty: false } } }),
    );
    expect(useCloudStore.getState().pendingProjects).toEqual(["thesis"]);

    await advance(6 * 60_000);
    expect(mocks.cloud.cloudSyncNow).not.toHaveBeenCalled();

    // Still suspended during cancelling / post-turn scope reconciliation.
    act(() =>
      useAcpSessionsStore.setState({
        sessions: { "sess-1": makeSession({ projectId: "thesis", status: "cancelling" }) },
      }),
    );
    await advance(2 * 60_000);
    expect(mocks.cloud.cloudSyncNow).not.toHaveBeenCalled();

    // Turn settles and out-of-scope reversions finish -> status becomes ready.
    act(() =>
      useAcpSessionsStore.setState({
        sessions: { "sess-1": makeSession({ projectId: "thesis", status: "ready" }) },
      }),
    );
    expect(useCloudStore.getState().suspendedProjects).toEqual([]);

    await advance(59_999);
    expect(mocks.cloud.cloudSyncNow).not.toHaveBeenCalled();
    await advance(1);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledWith([], []);
    expect(useCloudStore.getState().pendingProjects).toEqual([]);
  });

  it("passes only busy projects as suspended when an idle sibling project syncs", async () => {
    mocks.cloud.cloudState.mockResolvedValue(
      cloudState({
        projects: [
          makeProject({ localId: "busy-paper", cloudId: "c-busy", name: "Busy" }),
          makeProject({ localId: "idle-paper", cloudId: "c-idle", name: "Idle" }),
        ],
      }),
    );
    useAcpSessionsStore.setState({
      sessions: {
        "sess-busy": makeSession({ id: "sess-busy", projectId: "busy-paper", status: "running" }),
        // Delegated task sessions do not match useProjectAgentBusy and must not suspend idle-paper.
        "sess-task": makeSession({
          id: "sess-task",
          projectId: "idle-paper",
          taskId: "task-1",
          status: "running",
        }),
      },
    });
    mocks.cloud.cloudSyncNow.mockResolvedValueOnce({
      projects: [],
      lastSyncedMs: 10,
      error: null,
      suspended: ["busy-paper"],
    });

    await mountKeeper();
    useCloudStore.getState().markProjectPending("busy-paper");
    useCloudStore.getState().markProjectPending("idle-paper");

    await advance(20_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledWith([], ["busy-paper"]);
    // idle-paper cleared; busy-paper remains pending until its turn finishes.
    expect(useCloudStore.getState().pendingProjects).toEqual(["busy-paper"]);
  });

  it("debounces settings.json changes for 60 seconds and ignores changes while applying remote settings", async () => {
    await mountKeeper();
    await advance(20_000);
    mocks.cloud.cloudSyncNow.mockClear();
    mocks.cloud.cloudSettingsSync.mockClear();

    act(() => useSettingsStore.getState().setEditorFontSize(21));
    expect(useCloudStore.getState().pendingSettingsSync).toBe(true);

    await advance(10_000);
    window.dispatchEvent(new Event("simpleafy:ai-config-changed"));

    await advance(59_999);
    expect(mocks.cloud.cloudSettingsSync).not.toHaveBeenCalled();
    await advance(1);
    expect(mocks.cloud.cloudSettingsSync).toHaveBeenCalledTimes(1);
    expect(mocks.cloud.cloudSyncNow).not.toHaveBeenCalled();
    expect(useCloudStore.getState().pendingSettingsSync).toBe(false);

    // Edits made while applying cloud settings must not loop back.
    useCloudStore.setState({ applyingSettings: true });
    act(() => useSettingsStore.getState().setEditorFontSize(22));
    await advance(65_000);
    expect(mocks.cloud.cloudSettingsSync).toHaveBeenCalledTimes(1);
  });

  it("syncs after remote change notifications respecting the 60-second minimum gap", async () => {
    const answer = changeInCloud();
    await mountKeeper();
    expect(mocks.cloud.cloudWaitForChanges).toHaveBeenCalledTimes(1);
    await advance(20_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);

    await advance(5_000);
    answer(true);
    await advance(0);
    await advance(59_999);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);
    expect(mocks.cloud.cloudWaitForChanges).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(2);
    await advance(0);
    expect(mocks.cloud.cloudWaitForChanges).toHaveBeenCalledTimes(2);
  });

  it("honours cloudWaitForChanges backoff and retries failed waits less often", async () => {
    const quiet = changeInCloud();
    mocks.cloud.cloudWaitForChanges.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    await mountKeeper();
    quiet(false, 60_000);
    await advance(59_999);
    expect(mocks.cloud.cloudWaitForChanges).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mocks.cloud.cloudWaitForChanges).toHaveBeenCalledTimes(2);
    await advance(59_999);
    expect(mocks.cloud.cloudWaitForChanges).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(mocks.cloud.cloudWaitForChanges).toHaveBeenCalledTimes(3);
  });

  it("handles settings.json conflict dialog globally: use cloud, keep local, and decide later", async () => {
    mocks.cloud.cloudState.mockResolvedValue(cloudState({ provider: "s3" }));
    mocks.cloud.cloudSettingsSync.mockResolvedValue({
      outcome: "choose",
      values: { appearance: { theme: "light" } },
      stamp: "9007199254740993",
      deferred: false,
    });
    await mountKeeper();
    await advance(20_000);

    const dialog = screen.getByTestId("cloud-settings-choice");
    expect(dialog).toHaveTextContent("S3-compatible storage");

    // Defer via Escape records deferral and raises cloudAttention.
    fireEvent.keyDown(screen.getByTestId("cloud-settings-keep-local"), { key: "Escape" });
    await advance(0);
    expect(mocks.cloud.cloudSettingsDefer).toHaveBeenCalledWith("9007199254740993");
    expect(screen.queryByTestId("cloud-settings-choice")).toBeNull();
    expect(document.documentElement.dataset.cloudAttention).toBe("true");

    // Reopen and choose remote settings.
    act(() => useCloudStore.getState().reopenSettingsChoice());
    fireEvent.click(screen.getByTestId("cloud-settings-use-cloud"));
    await advance(0);
    expect(mocks.settings.applyCloudSettings).toHaveBeenCalledWith({
      appearance: { theme: "light" },
    });
    expect(mocks.cloud.cloudSettingsApplied).toHaveBeenCalledWith("9007199254740993", {
      appearance: { theme: "light" },
    });
    expect(screen.queryByTestId("cloud-settings-choice")).toBeNull();
    expect(document.documentElement.dataset.cloudAttention).toBeUndefined();

    // New conflict resolved via Keep local.
    mocks.cloud.cloudSettingsSync.mockResolvedValueOnce({
      outcome: "choose",
      values: { appearance: { theme: "dark" } },
      stamp: "99",
      deferred: false,
    });
    await act(async () => {
      await useCloudStore.getState().syncSettings();
    });
    fireEvent.click(screen.getByTestId("cloud-settings-keep-local"));
    await advance(0);
    expect(mocks.cloud.cloudSettingsKeepLocal).toHaveBeenCalledWith({
      appearance: { theme: "dark" },
    });
    expect(screen.queryByTestId("cloud-settings-choice")).toBeNull();
  });

  it("routes Settings to Integrations → Cloud Sync once per new attention reason", async () => {
    mocks.cloud.cloudState.mockResolvedValue(cloudState({ quotaFull: true }));
    await mountKeeper();
    expect(document.documentElement.dataset.cloudAttention).toBe("true");
    expect(document.getElementById("cloud-attention")).toHaveTextContent(
      "Cloud sync needs your attention.",
    );

    act(() => useSettingsStore.getState().setSettingsOpen(true));
    expect(useSettingsStore.getState().settingsInitialSection).toBe("integrations");
    expect(useSettingsStore.getState().settingsScrollTarget).toBe("cloud");

    act(() => {
      useSettingsStore.getState().setSettingsScrollTarget(null);
      useSettingsStore.getState().setSettingsOpen(false);
    });
    // Same attention reason does not hijack Settings a second time.
    act(() => useSettingsStore.getState().setSettingsOpen(true));
    expect(useSettingsStore.getState().settingsInitialSection).toBeNull();
    expect(useSettingsStore.getState().settingsScrollTarget).toBeNull();
  });

  it("clears every timer, listener, and retry schedule on unmount", async () => {
    mocks.cloud.cloudSyncNow.mockResolvedValue({ projects: [], lastSyncedMs: 0, error: NETWORK });
    const view = await mountKeeper();
    await advance(20_000);
    expect(useCloudStore.getState().nextRetryAtMs).not.toBeNull();

    view.unmount();
    expect(useCloudStore.getState().nextRetryAtMs).toBeNull();
    expect(useCloudStore.getState().retryDelayMs).toBeNull();
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("simpleafy:ai-config-changed"));
    await advance(60 * 60_000);
    expect(mocks.cloud.cloudSyncNow).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
