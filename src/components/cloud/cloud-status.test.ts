// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  compactStatusLabel,
  compactStatusTooltip,
  deriveProjectCloudStatus,
  formatRetryNotice,
  isCloudConfigured,
  openCloudSyncSettings,
  selectCloudOnlyProjects,
} from "@/components/cloud/cloud-status";
import { i18n } from "@/i18n";
import type { CloudProject, CloudState } from "@/lib/cloud";
import { useSettingsStore } from "@/store/settings";

const NOW = 1_700_000_000_000;

function makeProject(overrides: Partial<CloudProject> = {}): CloudProject {
  return {
    localId: "proj-1",
    cloudId: "cloud-1",
    name: "Paper One",
    mode: "sync",
    lastSyncedMs: NOW - 5 * 60_000,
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

function makeState(overrides: Partial<CloudState> = {}): CloudState {
  return {
    status: "connected",
    provider: "s3",
    email: "s3://papers-bucket/simpleafy",
    displayName: null,
    deviceName: "mbp",
    enabled: true,
    lastEmail: null,
    lastProvider: null,
    lastSyncedMs: NOW - 5 * 60_000,
    lastError: null,
    quotaFull: false,
    linkedCount: 0,
    projects: [makeProject()],
    ...overrides,
  };
}

const t = i18n.getFixedT("en", ["cloud"]);

describe("cloud-status", () => {
  beforeEach(() => {
    useSettingsStore.setState({
      settingsOpen: false,
      settingsInitialSection: null,
      settingsScrollTarget: null,
    });
  });

  it("returns off when cloud sync is disconnected, unknown, or revoked", () => {
    expect(isCloudConfigured("connected")).toBe(true);
    expect(isCloudConfigured("disconnected")).toBe(false);
    expect(isCloudConfigured("unknown")).toBe(false);
    expect(isCloudConfigured("revoked")).toBe(false);

    for (const cloudStatus of ["disconnected", "unknown", "revoked"] as const) {
      const status = deriveProjectCloudStatus({
        localId: "proj-1",
        linked: false,
        cloudStatus,
        cloudState: makeState({ status: cloudStatus === "unknown" ? "disconnected" : cloudStatus }),
        progressMap: {},
        syncing: false,
        syncError: null,
        pendingProjects: [],
        suspendedProjects: [],
        resumedAtMap: {},
        nextRetryAtMs: null,
        retryDelayMs: null,
        autoSync: true,
      });
      expect(status.kind).toBe("off");
      expect(compactStatusLabel(t, status, NOW)).toBe("");
    }
  });

  it("classifies linked folders as localOnly and never reports them synced", () => {
    const status = deriveProjectCloudStatus({
      localId: "linked-1",
      linked: true,
      cloudStatus: "connected",
      cloudState: makeState(),
      progressMap: {},
      syncing: false,
      syncError: null,
      pendingProjects: [],
      suspendedProjects: [],
      resumedAtMap: {},
      nextRetryAtMs: null,
      retryDelayMs: null,
      autoSync: true,
    });
    expect(status.kind).toBe("localOnly");
    expect(status.tone).toBe("muted");
    expect(compactStatusLabel(t, status, NOW)).toBe("Local only");
  });

  it("does not promise automatic retry when autoSync is off and no retry is scheduled", () => {
    const status = deriveProjectCloudStatus({
      localId: "proj-1",
      linked: false,
      cloudStatus: "connected",
      cloudState: makeState(),
      progressMap: {},
      syncing: false,
      syncError: '@simpleafy/error:{"code":"cloud.network","params":{}}',
      pendingProjects: [],
      suspendedProjects: [],
      resumedAtMap: {},
      nextRetryAtMs: null,
      retryDelayMs: null,
      autoSync: false,
    });
    expect(status.retryScheduled).toBe(false);
    expect(status.kind).toBe("error");
    expect(status.tone).toBe("danger");
    expect(compactStatusLabel(t, status, NOW)).toBe("Sync error");
    const tooltip = compactStatusTooltip(t, status, "S3-compatible storage", false, NOW);
    expect(tooltip).toMatch(/Check your network connection/i);
    expect(tooltip).not.toMatch(/retry automatically/i);
  });

  it("formats synced, transferring, retrying, suspended, paused, conflict, held, and error states", () => {
    const base = {
      localId: "proj-1",
      linked: false,
      cloudStatus: "connected" as const,
      cloudState: makeState(),
      progressMap: {},
      syncing: false,
      syncError: null,
      pendingProjects: [] as string[],
      suspendedProjects: [] as string[],
      resumedAtMap: {},
      nextRetryAtMs: null as number | null,
      retryDelayMs: null as number | null,
      autoSync: true,
    };

    const synced = deriveProjectCloudStatus(base);
    expect(synced.kind).toBe("synced");
    expect(synced.tone).toBe("muted");
    expect(compactStatusLabel(t, synced, NOW)).toBe("Synced · 5m ago");

    const uploading = deriveProjectCloudStatus({
      ...base,
      progressMap: {
        "proj-1": { projectId: "proj-1", cloudId: "cloud-1", phase: "uploading", done: 2, total: 6 },
      },
    });
    expect(uploading.kind).toBe("transferring");
    expect(uploading.tone).toBe("muted");
    expect(compactStatusLabel(t, uploading, NOW)).toBe("Uploading 2/6");

    const fetching = deriveProjectCloudStatus({
      ...base,
      progressMap: {
        "proj-1": {
          projectId: "proj-1",
          cloudId: "cloud-1",
          phase: "fetching",
          done: 2 * 1024 * 1024,
          total: 8 * 1024 * 1024,
        },
      },
    });
    expect(fetching.kind).toBe("transferring");
    expect(compactStatusLabel(t, fetching, NOW)).toContain("Downloading");

    const conflict = deriveProjectCloudStatus({
      ...base,
      cloudState: makeState({
        projects: [makeProject({ conflictCopies: ["main (mini 2026-12-09).tex"] })],
      }),
    });
    expect(conflict.kind).toBe("conflict");
    expect(conflict.tone).toBe("signal");
    expect(compactStatusLabel(t, conflict, NOW)).toBe("Conflict");

    const held = deriveProjectCloudStatus({
      ...base,
      cloudState: makeState({
        projects: [
          makeProject({
            mode: "held",
            hold: { kind: "massDelete", count: 8, total: 10 },
          }),
        ],
      }),
    });
    expect(held.kind).toBe("held");
    expect(held.tone).toBe("signal");
    expect(compactStatusLabel(t, held, NOW)).toBe("Held");

    const retrying = deriveProjectCloudStatus({
      ...base,
      syncError: '@simpleafy/error:{"code":"cloud.network","params":{}}',
      nextRetryAtMs: NOW + 120_000,
      retryDelayMs: 120_000,
    });
    expect(retrying.kind).toBe("retrying");
    expect(retrying.tone).toBe("muted");
    expect(compactStatusLabel(t, retrying, NOW)).toBe("Pending · retry");

    const lastingError = deriveProjectCloudStatus({
      ...base,
      cloudState: makeState({
        projects: [
          makeProject({
            error: '@simpleafy/error:{"code":"cloud.remote_unreadable","params":{}}',
          }),
        ],
      }),
    });
    expect(lastingError.kind).toBe("error");
    expect(lastingError.tone).toBe("danger");
    expect(compactStatusLabel(t, lastingError, NOW)).toBe("Sync error");

    const suspended = deriveProjectCloudStatus({
      ...base,
      suspendedProjects: ["proj-1"],
    });
    expect(suspended.kind).toBe("suspended");
    expect(suspended.tone).toBe("muted");
    expect(compactStatusLabel(t, suspended, NOW)).toBe("Paused · AI");

    const paused = deriveProjectCloudStatus({
      ...base,
      cloudState: makeState({ enabled: false }),
    });
    expect(paused.kind).toBe("pausedGlobal");
    expect(paused.tone).toBe("muted");
    expect(compactStatusLabel(t, paused, NOW)).toBe("Paused");
  });

  it("shows an unsettled reconciliation as needing review, with or without a turn", () => {
    const base = {
      localId: "proj-1",
      linked: false,
      cloudStatus: "connected" as const,
      cloudState: makeState(),
      progressMap: {},
      syncing: false,
      syncError: null,
      pendingProjects: [] as string[],
      suspendedProjects: [] as string[],
      resumedAtMap: {},
      nextRetryAtMs: null as number | null,
      retryDelayMs: null as number | null,
      autoSync: true,
    };

    // No agent is running: the quarantine is the only thing holding sync.
    const quarantined = deriveProjectCloudStatus({
      ...base,
      suspension: { reason: "unsettledReconciliation", resumable: true },
    });
    expect(quarantined.kind).toBe("quarantined");
    expect(quarantined.tone).toBe("signal");
    expect(quarantined.suspension).toEqual({ reason: "unsettledReconciliation", resumable: true });
    expect(compactStatusLabel(t, quarantined, NOW)).toBe("Paused · review AI changes");
    expect(compactStatusTooltip(t, quarantined, "Dropbox", true, NOW)).toBe(
      "Paused until you review what an AI turn left unsettled.",
    );

    // An interrupted turn the author still has to resolve is the same state.
    const interrupted = deriveProjectCloudStatus({
      ...base,
      suspension: { reason: "interruptedTurn", resumable: false },
    });
    expect(interrupted.kind).toBe("quarantined");

    // A turn the frontend still believes is running does not hide the review.
    const both = deriveProjectCloudStatus({
      ...base,
      suspendedProjects: ["proj-1"],
      suspension: { reason: "unsettledReconciliation", resumable: true },
    });
    expect(both.kind).toBe("quarantined");

    // A turn in flight, and nothing unsettled, is the ordinary pause.
    const turn = deriveProjectCloudStatus({
      ...base,
      suspension: { reason: "turn", resumable: false },
    });
    expect(turn.kind).toBe("suspended");
    expect(compactStatusLabel(t, turn, NOW)).toBe("Paused · AI");
    const running = deriveProjectCloudStatus({
      ...base,
      suspendedProjects: ["proj-1"],
      suspension: { reason: "turn", resumable: false },
    });
    expect(running.kind).toBe("suspended");

    // Without an answer from the backend nothing changes.
    expect(deriveProjectCloudStatus(base).kind).toBe("synced");
    expect(deriveProjectCloudStatus({ ...base, suspension: null }).kind).toBe("synced");
  });

  it("formats retry countdowns only when a retry is actually scheduled", () => {
    expect(formatRetryNotice(t, NOW + 120_000, 120_000, NOW, true)).toBe("Will retry automatically in ~2m.");
    expect(formatRetryNotice(t, NOW + 25_000, 25_000, NOW, true)).toBe("Will retry automatically in ~25s.");
    expect(formatRetryNotice(t, NOW, 60_000, NOW, true)).toBe("Will retry automatically.");
    expect(formatRetryNotice(t, null, null, NOW, true)).toBeNull();
    expect(formatRetryNotice(t, NOW + 120_000, 120_000, NOW, false)).toBeNull();
    expect(formatRetryNotice(t, null, null, NOW, false)).toBeNull();
  });

  it("selects only cloud-only downloadable projects not already present locally", () => {
    const state = makeState({
      projects: [makeProject({ localId: "p1", cloudId: "c1" })],
    });
    const remote = [
      makeProject({ localId: null, cloudId: "c1", mode: "download", name: "Already Local" }),
      makeProject({ localId: null, cloudId: "c2", mode: "download", name: "Remote Only" }),
      makeProject({ localId: null, cloudId: "c3", mode: "sync", name: "Not Downloadable" }),
    ];
    expect(selectCloudOnlyProjects(state, remote).map((p) => p.cloudId)).toEqual(["c2"]);
  });

  it("navigates directly to Settings -> Integrations -> Cloud Sync", () => {
    openCloudSyncSettings();
    const settings = useSettingsStore.getState();
    expect(settings.settingsOpen).toBe(true);
    expect(settings.settingsInitialSection).toBe("integrations");
    expect(settings.settingsScrollTarget).toBe("cloud");
  });
});
