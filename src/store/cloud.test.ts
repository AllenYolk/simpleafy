// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { APP_ERROR_PREFIX, describeError } from "@/lib/app-error";
import type { CloudProject, CloudProviderInfo, CloudState } from "@/lib/cloud";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  open: vi.fn(),
  gatherCloudSettings: vi.fn(),
  applyCloudSettings: vi.fn(),
  refreshProjects: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: mocks.open }));
vi.mock("@/lib/cloud-settings", () => ({
  gatherCloudSettings: mocks.gatherCloudSettings,
  applyCloudSettings: mocks.applyCloudSettings,
}));
vi.mock("@/lib/toast", () => ({
  toast: {
    successUnique: vi.fn(),
    errorUnique: vi.fn(),
    infoUnique: vi.fn(),
  },
}));
vi.mock("@/store/files", () => ({
  useFilesStore: {
    getState: () => ({
      projectId: "proj-1",
      files: { "main.tex": { dirty: true }, "clean.tex": { dirty: false } },
      refreshProjects: mocks.refreshProjects,
    }),
  },
}));

import { toast } from "@/lib/toast";
import { cloudErrorCode, useCloudStore } from "./cloud";

function appErr(code: string, detail?: string): string {
  return `${APP_ERROR_PREFIX}${JSON.stringify({ code, ...(detail ? { detail } : {}) })}`;
}

const PROVIDERS: CloudProviderInfo[] = [
  { kind: "dropbox", auth: "oauth", available: true, pasteCode: true, quota: true },
  { kind: "s3", auth: "credentials", available: true, pasteCode: false, quota: false },
];

function makeProject(overrides: Partial<CloudProject> = {}): CloudProject {
  return {
    localId: "proj-1",
    cloudId: "cloud-1",
    name: "Paper A",
    mode: "sync",
    lastSyncedMs: 1_700_000_000_000,
    sizeBytes: 2048,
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

function makeState(overrides: Partial<CloudState> = {}): CloudState {
  return {
    status: "connected",
    provider: "s3",
    email: "r2.example.com/papers",
    displayName: "papers",
    deviceName: "mbp",
    enabled: true,
    lastEmail: null,
    lastProvider: null,
    lastSyncedMs: 1_700_000_000_000,
    lastError: null,
    quotaFull: false,
    linkedCount: 0,
    projects: [makeProject()],
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  mocks.invoke.mockReset();
  mocks.open.mockReset().mockResolvedValue(undefined);
  mocks.gatherCloudSettings.mockReset().mockResolvedValue({ appearance: { theme: "dark" } });
  mocks.applyCloudSettings.mockReset().mockResolvedValue({ appearance: { theme: "light" } });
  mocks.refreshProjects.mockReset().mockResolvedValue(undefined);

  useCloudStore.setState({
    autoSync: true,
    progress: {},
    resumedAt: {},
    status: "unknown",
    state: null,
    loadError: null,
    providers: null,
    providersError: null,
    space: null,
    remote: [],
    detailsLoaded: false,
    detailsError: null,
    connectFlow: null,
    connectProvider: null,
    connectBusy: false,
    pasteBusy: false,
    connectError: null,
    disconnecting: false,
    syncing: false,
    lastReport: null,
    syncError: null,
    failureStreak: 0,
    nextRetryAtMs: null,
    retryDelayMs: null,
    pendingProjects: [],
    pendingSettingsSync: false,
    suspendedProjects: [],
    applyingSettings: false,
    settingsChoice: null,
    settingsChoiceBusy: false,
    settingsChoiceError: null,
    settingsProblem: null,
    downloading: [],
    downloadProgress: null,
    busyProjects: [],
    libraryRevision: 0,
  });
});

describe("useCloudStore", () => {
  it("loads state and providers, and decodes cloud.already_connected & cloud.keychain_unavailable", async () => {
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "cloud_state") return makeState({ status: "disconnected", provider: null, projects: [] });
      if (cmd === "cloud_providers") return PROVIDERS;
      if (cmd === "cloud_connect_credentials") {
        throw appErr("cloud.keychain_unavailable", "Keychain locked");
      }
      if (cmd === "cloud_connect_begin") {
        throw appErr("cloud.already_connected");
      }
      throw new Error(`Unexpected command: ${cmd}`);
    });

    await useCloudStore.getState().refresh();
    await useCloudStore.getState().loadProviders();
    expect(useCloudStore.getState().status).toBe("disconnected");
    expect(useCloudStore.getState().providers).toHaveLength(2);

    const ok = await useCloudStore
      .getState()
      .connectWithCredentials(
        "s3",
        { endpoint: "https://s3.example.com", region: "auto", bucket: "b", prefix: "", pathStyle: true },
        "AKIA",
        "SECRET",
      );
    expect(ok).toBe(false);
    expect(cloudErrorCode(useCloudStore.getState().connectError)).toBe("cloud.keychain_unavailable");
    expect(describeError(useCloudStore.getState().connectError)).toMatch(/Keychain/i);

    await useCloudStore.getState().beginConnect("dropbox");
    expect(cloudErrorCode(useCloudStore.getState().connectError)).toBe("cloud.already_connected");
    expect(describeError(useCloudStore.getState().connectError)).toMatch(/Disconnect/i);
  });

  it("handles settings.json conflict 3-way choices: defer, keepLocal, and useCloud", async () => {
    const state = makeState();
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "cloud_settings_sync") {
        return {
          outcome: "choose",
          values: { appearance: { theme: "light" } },
          stamp: "42",
          deferred: false,
        };
      }
      if (cmd === "cloud_settings_defer") return undefined;
      if (cmd === "cloud_settings_applied") return undefined;
      if (cmd === "cloud_settings_keep_local") return undefined;
      throw new Error(`Unexpected command: ${cmd}`);
    });

    useCloudStore.setState({ status: "connected", state });
    await useCloudStore.getState().syncSettings();
    expect(useCloudStore.getState().settingsChoice).toEqual({
      values: { appearance: { theme: "light" } },
      stamp: "42",
      deferred: false,
    });

    useCloudStore.getState().deferSettingsChoice();
    expect(useCloudStore.getState().settingsChoice?.deferred).toBe(true);
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_settings_defer", { stamp: "42" });

    await useCloudStore.getState().chooseSettings("cloud");
    expect(mocks.applyCloudSettings).toHaveBeenCalledWith({ appearance: { theme: "light" } });
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_settings_applied", {
      stamp: "42",
      values: { appearance: { theme: "light" } },
    });
    expect(useCloudStore.getState().settingsChoice).toBeNull();

    // Test keep local branch
    useCloudStore.setState({
      settingsChoice: { values: { a: 1 }, stamp: "99", deferred: true },
    });
    await useCloudStore.getState().chooseSettings("local");
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_settings_keep_local", {
      values: { appearance: { theme: "dark" } },
    });
    expect(useCloudStore.getState().settingsChoice).toBeNull();
  });

  it("persists autoSync, updates deviceName with rollback on validation error, and disconnects cleanly", async () => {
    const state = makeState();
    mocks.invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "cloud_set_device_name") {
        if (args?.name === "") throw appErr("cloud.device_name_empty");
        return undefined;
      }
      if (cmd === "cloud_state") {
        return makeState({ status: "disconnected", provider: null, email: null, projects: [] });
      }
      if (cmd === "cloud_disconnect") return { remoteRevoked: true };
      throw new Error(`Unexpected command: ${cmd}`);
    });

    useCloudStore.setState({ status: "connected", state });

    useCloudStore.getState().setAutoSync(false);
    expect(useCloudStore.getState().autoSync).toBe(false);
    expect(localStorage.getItem("simpleafy.cloudSync.auto")).toBe("off");

    const err = await useCloudStore.getState().setDeviceName("");
    expect(cloudErrorCode(err)).toBe("cloud.device_name_empty");
    expect(useCloudStore.getState().state?.deviceName).toBe("mbp");

    const disconnected = await useCloudStore.getState().disconnect();
    expect(disconnected).toBe(true);
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_disconnect");
    expect(useCloudStore.getState().status).toBe("disconnected");
  });

  it("handles per-project pause/resume, hold resolution, conflict dismiss, and cloud download", async () => {
    const state = makeState({
      projects: [
        makeProject({
          localId: "proj-1",
          mode: "held",
          hold: { kind: "massDelete", count: 4, total: 5 },
          conflictCopies: ["main (mini 2026-12-09).tex"],
          conflicts: 1,
        }),
      ],
    });
    const remoteProject = makeProject({
      localId: null,
      cloudId: "remote-2",
      name: "Remote Thesis",
      mode: "download",
    });

    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "cloud_project_set_mode") return undefined;
      if (cmd === "cloud_project_resolve_hold") {
        return {
          localId: "proj-1",
          uploaded: 0,
          downloaded: 4,
          deletedRemote: 0,
          deletedLocal: 0,
          conflicts: 0,
          skipped: 0,
          held: false,
          error: null,
          changed: [],
          changedTruncated: false,
        };
      }
      if (cmd === "cloud_project_dismiss_conflicts") return undefined;
      if (cmd === "cloud_download_project") return { localId: "proj-2", restored: false };
      if (cmd === "cloud_state") return state;
      if (cmd === "cloud_sync_now") return { projects: [], lastSyncedMs: 1, error: null };
      if (cmd === "cloud_settings_sync") return { outcome: "current" };
      throw new Error(`Unexpected command: ${cmd}`);
    });

    useCloudStore.setState({ status: "connected", state, remote: [remoteProject] });

    await useCloudStore.getState().setProjectMode("proj-1", "pause");
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_project_set_mode", {
      localId: "proj-1",
      mode: "pause",
    });

    await useCloudStore.getState().resolveHold("proj-1", "restore");
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_project_resolve_hold", {
      localId: "proj-1",
      choice: "restore",
      dirty: [{ localId: "proj-1", path: "main.tex" }],
    });

    await useCloudStore.getState().dismissConflicts("proj-1");
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_project_dismiss_conflicts", {
      localId: "proj-1",
    });

    await useCloudStore.getState().downloadProject("remote-2");
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_download_project", {
      cloudId: "remote-2",
    });
    expect(useCloudStore.getState().remote).toEqual([]);
  });

  it("reports shared bibliography conflict copies after automatic sync", async () => {
    const state = makeState();
    vi.mocked(toast.infoUnique).mockClear();
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "cloud_sync_now") return {
        projects: [], error: null, lastSyncedMs: 1,
        sharedBibliography: { changed: true, suspended: false, conflicts: ["library (mini 2026-12-12).bib"] },
      };
      if (cmd === "cloud_state") return state;
      if (cmd === "cloud_settings_sync") return { outcome: "current" };
      throw new Error(`Unexpected command: ${cmd}`);
    });
    useCloudStore.setState({ status: "connected", state });
    await useCloudStore.getState().syncNow(false);
    expect(toast.infoUnique).toHaveBeenCalledWith(expect.any(String), expect.stringContaining("library (mini 2026-12-12).bib"));
  });

  it("says why a manual round left a project out, in the backend's words", async () => {
    const state = makeState();
    vi.mocked(toast.infoUnique).mockClear();
    vi.mocked(toast.successUnique).mockClear();
    const reasons: Record<string, { reason: string; resumable: boolean } | null> = {
      "proj-1": { reason: "unsettledReconciliation", resumable: true },
      "proj-2": { reason: "turn", resumable: false },
    };
    mocks.invoke.mockImplementation(async (cmd: string, args?: { localId?: string }) => {
      if (cmd === "cloud_sync_now") {
        return { projects: [], error: null, lastSyncedMs: 1, suspended: ["proj-1", "proj-2"] };
      }
      if (cmd === "cloud_sync_suspension") return reasons[args?.localId ?? ""] ?? null;
      if (cmd === "cloud_state") return state;
      if (cmd === "cloud_settings_sync") return { outcome: "current" };
      throw new Error(`Unexpected command: ${cmd}`);
    });
    useCloudStore.setState({ status: "connected", state });

    await useCloudStore.getState().syncNow(true);

    await vi.waitFor(() => expect(toast.infoUnique).toHaveBeenCalledTimes(1));
    const [, sentence] = vi.mocked(toast.infoUnique).mock.calls[0];
    expect(sentence).toContain("Sync is paused for 1 project because changes an AI turn made outside the edit scope could not be reverted safely.");
    expect(sentence).toContain("Resume sync");
    expect(sentence).toContain("Sync is paused for 1 project while a CLI agent turn is active.");
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_sync_suspension", { localId: "proj-1" });
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_sync_suspension", { localId: "proj-2" });
    expect(toast.successUnique).not.toHaveBeenCalled();
  });

  it("offers nothing to do for an interrupted turn and keeps the generic line when no reason can be read", async () => {
    const state = makeState();
    vi.mocked(toast.infoUnique).mockClear();
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "cloud_sync_now") {
        return { projects: [], error: null, lastSyncedMs: 1, suspended: ["proj-1"] };
      }
      if (cmd === "cloud_sync_suspension") return { reason: "interruptedTurn", resumable: false };
      if (cmd === "cloud_state") return state;
      if (cmd === "cloud_settings_sync") return { outcome: "current" };
      throw new Error(`Unexpected command: ${cmd}`);
    });
    useCloudStore.setState({ status: "connected", state });

    await useCloudStore.getState().syncNow(true);

    await vi.waitFor(() => expect(toast.infoUnique).toHaveBeenCalledTimes(1));
    const [, interrupted] = vi.mocked(toast.infoUnique).mock.calls[0];
    expect(interrupted).toContain("Sync is paused for 1 project after an interrupted AI turn.");
    expect(interrupted).toContain("Resolve it in the agent panel to resume sync.");
    expect(interrupted).not.toContain("Resume sync");

    vi.mocked(toast.infoUnique).mockClear();
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "cloud_sync_now") {
        return {
          projects: [], error: null, lastSyncedMs: 1, suspended: ["proj-1"],
          sharedBibliography: { changed: false, suspended: true, conflicts: [] },
        };
      }
      if (cmd === "cloud_sync_suspension") throw new Error("The app is closing.");
      if (cmd === "cloud_state") return state;
      if (cmd === "cloud_settings_sync") return { outcome: "current" };
      throw new Error(`Unexpected command: ${cmd}`);
    });

    await useCloudStore.getState().syncNow(true);

    await vi.waitFor(() => expect(toast.infoUnique).toHaveBeenCalledTimes(1));
    expect(vi.mocked(toast.infoUnique).mock.calls[0][1]).toBe(
      "Shared bibliography sync is waiting for active agent turns or unresolved changes.",
    );
  });

  it("preserves mid-flight pending saves and retry backoff state on transient failures", async () => {
    const state = makeState({
      projects: [makeProject({ localId: "proj-1" }), makeProject({ localId: "proj-2", cloudId: "cloud-2" })],
    });
    let resolveSync: (value: unknown) => void = () => undefined;
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "cloud_sync_now") {
        return new Promise((resolve) => {
          resolveSync = resolve;
        });
      }
      if (cmd === "cloud_state") return state;
      if (cmd === "cloud_settings_sync") return { outcome: "current" };
      throw new Error(`Unexpected command: ${cmd}`);
    });

    useCloudStore.setState({ status: "connected", state });
    useCloudStore.getState().markProjectPending("proj-1");
    useCloudStore.getState().markProjectPending("proj-2");

    const round = useCloudStore.getState().syncNow(false);
    // A new save arrives for proj-1 while the round is in flight.
    useCloudStore.getState().markProjectPending("proj-1");
    resolveSync({ projects: [], lastSyncedMs: 2, error: null });
    await round;

    // proj-2 cleared, proj-1 stays pending because it was edited again mid-flight.
    expect(useCloudStore.getState().pendingProjects).toEqual(["proj-1"]);

    // Retryable failure preserves pendingProjects and records backoff info.
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "cloud_sync_now") {
        return { projects: [], lastSyncedMs: 0, error: appErr("cloud.network") };
      }
      if (cmd === "cloud_state") return state;
      throw new Error(`Unexpected command: ${cmd}`);
    });
    await useCloudStore.getState().syncNow(false);
    expect(useCloudStore.getState().failureStreak).toBe(1);
    expect(useCloudStore.getState().retryDelayMs).toBe(60_000);
    expect(useCloudStore.getState().nextRetryAtMs).not.toBeNull();
    expect(useCloudStore.getState().pendingProjects).toEqual(["proj-1"]);
  });
});
