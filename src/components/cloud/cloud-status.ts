import type { useTranslation } from "react-i18next";
import { describeError } from "@/lib/app-error";
import type {
  CloudHold,
  CloudProgress,
  CloudProject,
  CloudProjectMode,
  CloudState,
  CloudSyncSuspension,
} from "@/lib/cloud";
import { formatBytes } from "@/lib/format-bytes";
import { formatNumber, relativeTimeSpan } from "@/lib/intl";
import {
  type CloudConnection,
  cloudErrorCode,
  isRetryableCloudError,
} from "@/store/cloud";
import { useSettingsStore } from "@/store/settings";

export type CloudTranslate = ReturnType<typeof useTranslation<["cloud"]>>["t"];

export type CloudVisualTone = "muted" | "signal" | "danger";

export type ProjectCloudKind =
  | "off"
  | "localOnly"
  | "revoked"
  | "pausedGlobal"
  | "transferring"
  | "held"
  | "conflict"
  | "quotaFull"
  | "error"
  | "retrying"
  | "suspended"
  | "quarantined"
  | "pausedProject"
  | "syncing"
  | "pending"
  | "synced";

export interface ProjectCloudStatus {
  kind: ProjectCloudKind;
  tone: CloudVisualTone;
  progress: CloudProgress | null;
  lastSyncedMs: number;
  conflictCopies: readonly string[];
  hold: CloudHold | null;
  error: string | null;
  retryable: boolean;
  retryScheduled: boolean;
  nextRetryAtMs: number | null;
  retryDelayMs: number | null;
  suspendedByAgent: boolean;
  /** Why the backend holds sync for the project, when it does. */
  suspension: CloudSyncSuspension | null;
  pendingChanges: boolean;
  projectMode: CloudProjectMode | null;
  removedBy: string | null;
}

export interface DeriveProjectCloudStatusInput {
  localId: string;
  linked: boolean;
  cloudStatus: CloudConnection;
  cloudState: CloudState | null;
  progressMap: Readonly<Record<string, CloudProgress>>;
  syncing: boolean;
  syncError: string | null;
  pendingProjects: readonly string[];
  suspendedProjects: readonly string[];
  /** What the backend says holds sync; omitted where it is not asked for. */
  suspension?: CloudSyncSuspension | null;
  resumedAtMap: Readonly<Record<string, number>>;
  nextRetryAtMs: number | null;
  retryDelayMs: number | null;
  autoSync: boolean;
}

const ACCOUNT_LEVEL_ERRORS: ReadonlySet<string> = new Set([
  "cloud.revoked",
  "cloud.quota_full",
  "cloud.not_connected",
  "cloud.disabled",
]);

export function openCloudSyncSettings(): void {
  const settings = useSettingsStore.getState();
  settings.setSettingsScrollTarget("cloud");
  settings.openSettingsAt("integrations");
}

export function isCloudConfigured(status: CloudConnection): boolean {
  return status === "connected";
}

export function selectCloudOnlyProjects(
  state: CloudState | null,
  remote: readonly CloudProject[],
): CloudProject[] {
  const known = new Set((state?.projects ?? []).map((project) => project.cloudId).filter(Boolean));
  return remote.filter((project) => project.mode === "download" && !known.has(project.cloudId));
}

export function formatCompactRelativeTime(
  t: CloudTranslate,
  timestamp: number,
  now: number,
): string {
  const span = relativeTimeSpan(timestamp, now);
  if (!span) return t(($) => $.cloud.shortTime.justNow);
  return t(($) => $.cloud.shortTime[span.unit], { count: span.value });
}

export function formatCompactTransfer(t: CloudTranslate, progress: CloudProgress): string {
  if (progress.phase === "fetching") {
    return t(($) => $.cloud.compact.fetching, {
      done: formatBytes(progress.done),
      total: formatBytes(progress.total),
    });
  }
  const values = {
    done: formatNumber(progress.done),
    total: formatNumber(progress.total),
  };
  return progress.phase === "uploading"
    ? t(($) => $.cloud.compact.uploading, values)
    : t(($) => $.cloud.compact.downloading, values);
}

export function formatDetailedTransfer(t: CloudTranslate, progress: CloudProgress): string {
  if (progress.phase === "fetching") {
    return t(($) => $.cloud.transfer.fetching, {
      done: formatBytes(progress.done),
      total: formatBytes(progress.total),
    });
  }
  const values = {
    count: progress.total,
    done: formatNumber(progress.done),
    total: formatNumber(progress.total),
  };
  return progress.phase === "uploading"
    ? t(($) => $.cloud.transfer.uploading, values)
    : t(($) => $.cloud.transfer.downloading, values);
}

export function hasScheduledRetry(
  autoSync: boolean,
  nextRetryAtMs: number | null,
  retryDelayMs: number | null,
): boolean {
  return autoSync && (nextRetryAtMs !== null || (retryDelayMs !== null && retryDelayMs > 0));
}

export function formatCloudErrorReason(
  t: CloudTranslate,
  error: string,
  provider: string,
  retryScheduled: boolean,
): string {
  if (retryScheduled && cloudErrorCode(error) === "cloud.network") {
    return t(($) => $.cloud.projects.offline, { provider });
  }
  return describeError(error);
}

export function formatRetryNotice(
  t: CloudTranslate,
  nextRetryAtMs: number | null,
  retryDelayMs: number | null,
  now: number,
  autoSync: boolean,
): string | null {
  if (!hasScheduledRetry(autoSync, nextRetryAtMs, retryDelayMs)) {
    return null;
  }
  const remainingMs =
    nextRetryAtMs !== null ? Math.max(0, nextRetryAtMs - now) : (retryDelayMs ?? 0);
  if (remainingMs <= 0) {
    return t(($) => $.cloud.toolbar.retrySoon);
  }
  if (remainingMs >= 60_000) {
    return t(($) => $.cloud.toolbar.retryInMinutes, {
      count: Math.max(1, Math.round(remainingMs / 60_000)),
    });
  }
  return t(($) => $.cloud.toolbar.retryInSeconds, {
    count: Math.max(1, Math.round(remainingMs / 1000)),
  });
}

function emptyStatus(kind: ProjectCloudKind, tone: CloudVisualTone): ProjectCloudStatus {
  return {
    kind,
    tone,
    progress: null,
    lastSyncedMs: 0,
    conflictCopies: [],
    hold: null,
    error: null,
    retryable: false,
    retryScheduled: false,
    nextRetryAtMs: null,
    retryDelayMs: null,
    suspendedByAgent: false,
    suspension: null,
    pendingChanges: false,
    projectMode: null,
    removedBy: null,
  };
}

export function deriveProjectCloudStatus(input: DeriveProjectCloudStatusInput): ProjectCloudStatus {
  const {
    localId,
    linked,
    cloudStatus,
    cloudState,
    progressMap,
    syncing,
    syncError,
    pendingProjects,
    suspendedProjects,
    suspension: held = null,
    resumedAtMap,
    nextRetryAtMs,
    retryDelayMs,
    autoSync,
  } = input;

  if (!isCloudConfigured(cloudStatus) || !cloudState) {
    return emptyStatus("off", "muted");
  }
  if (linked) {
    return emptyStatus("localOnly", "muted");
  }

  const project = cloudState.projects.find((entry) => entry.localId === localId) ?? null;
  const progress =
    progressMap[localId] ?? (project?.cloudId ? progressMap[project.cloudId] : undefined) ?? null;
  const lastSyncedMs = project?.lastSyncedMs ?? 0;
  const conflictCopies = project?.conflictCopies ?? [];
  const hold = project?.hold ?? null;
  const suspendedByAgent = suspendedProjects.includes(localId);
  const resumedAt = resumedAtMap[localId];
  const pendingChanges =
    pendingProjects.includes(localId) || (resumedAt !== undefined && lastSyncedMs < resumedAt);
  const projectMode = project?.mode ?? null;
  const removedBy = project?.removedBy ?? null;

  const rawRoundError = syncError ?? cloudState.lastError ?? null;
  const roundCode = cloudErrorCode(rawRoundError);
  const effectiveRoundError =
    rawRoundError && (!roundCode || !ACCOUNT_LEVEL_ERRORS.has(roundCode)) ? rawRoundError : null;
  const error = project?.error ?? effectiveRoundError;
  const retryable = error !== null ? isRetryableCloudError(error) : nextRetryAtMs !== null;
  const retryScheduled =
    cloudState.enabled &&
    retryable &&
    hasScheduledRetry(autoSync, nextRetryAtMs, retryDelayMs);

  const base = {
    progress,
    lastSyncedMs,
    conflictCopies,
    hold,
    error,
    retryable,
    retryScheduled,
    nextRetryAtMs,
    retryDelayMs,
    suspendedByAgent,
    suspension: held,
    pendingChanges,
    projectMode,
    removedBy,
  };

  if (!cloudState.enabled) {
    return { ...base, kind: "pausedGlobal", tone: "muted" };
  }
  if (progress) {
    return { ...base, kind: "transferring", tone: "muted" };
  }
  if (projectMode === "held") {
    return { ...base, kind: "held", tone: "signal" };
  }
  if (conflictCopies.length > 0) {
    return { ...base, kind: "conflict", tone: "signal" };
  }
  if (cloudState.quotaFull) {
    return { ...base, kind: "quotaFull", tone: "danger" };
  }
  if (projectMode === "pause" || projectMode === "removed") {
    return { ...base, kind: "pausedProject", tone: "muted" };
  }
  if (error !== null && !retryScheduled) {
    return { ...base, kind: "error", tone: "danger" };
  }
  if (retryScheduled) {
    return { ...base, kind: "retrying", tone: "muted" };
  }
  // An unsettled reconciliation outranks a turn the frontend still believes
  // is running: nothing clears it by itself, and the author has to resume.
  if (held && held.reason !== "turn") {
    return { ...base, kind: "quarantined", tone: "signal" };
  }
  // The backend's own view of a turn in flight covers the post-turn
  // reconciliation too, which the session's status no longer reports.
  if (held?.reason === "turn" || suspendedByAgent) {
    return { ...base, kind: "suspended", tone: "muted" };
  }
  if (syncing) {
    return { ...base, kind: "syncing", tone: "muted" };
  }
  if (pendingChanges || lastSyncedMs === 0) {
    return { ...base, kind: "pending", tone: "muted" };
  }
  return { ...base, kind: "synced", tone: "muted" };
}

export function compactStatusLabel(
  t: CloudTranslate,
  status: ProjectCloudStatus,
  now: number,
): string {
  switch (status.kind) {
    case "off":
      return "";
    case "localOnly":
      return t(($) => $.cloud.compact.localOnly);
    case "revoked":
      return t(($) => $.cloud.compact.revoked);
    case "pausedGlobal":
    case "pausedProject":
      return t(($) => $.cloud.compact.paused);
    case "transferring":
      return status.progress
        ? formatCompactTransfer(t, status.progress)
        : t(($) => $.cloud.compact.syncing);
    case "held":
      return t(($) => $.cloud.compact.held);
    case "conflict":
      return t(($) => $.cloud.compact.conflict);
    case "quotaFull":
      return t(($) => $.cloud.compact.quotaFull);
    case "error":
      return t(($) => $.cloud.compact.error);
    case "retrying":
      return t(($) => $.cloud.compact.pendingRetry);
    case "suspended":
      return t(($) => $.cloud.compact.pausedAi);
    case "quarantined":
      return t(($) => $.cloud.compact.pausedAiReview);
    case "syncing":
      return t(($) => $.cloud.compact.syncing);
    case "pending":
      return t(($) => $.cloud.compact.pending);
    case "synced":
      return t(($) => $.cloud.compact.synced, {
        time: formatCompactRelativeTime(t, status.lastSyncedMs, now),
      });
  }
}

export function compactStatusTooltip(
  t: CloudTranslate,
  status: ProjectCloudStatus,
  provider: string,
  autoSync: boolean,
  now: number,
): string | null {
  switch (status.kind) {
    case "off":
      return null;
    case "localOnly":
      return t(($) => $.cloud.compact.localOnlyHint);
    case "revoked":
      return t(($) => $.cloud.toolbar.revokedBody, { provider });
    case "pausedGlobal":
      return t(($) => $.cloud.toolbar.pausedGlobal);
    case "pausedProject":
      if (status.projectMode === "removed") {
        return status.removedBy
          ? t(($) => $.cloud.row.removed, { device: status.removedBy, provider })
          : t(($) => $.cloud.row.removedUnknown, { provider });
      }
      return t(($) => $.cloud.toolbar.pausedProject);
    case "transferring":
      return status.progress ? formatDetailedTransfer(t, status.progress) : null;
    case "held":
      return t(($) => $.cloud.row.held);
    case "conflict":
      return t(($) => $.cloud.row.conflicts, { count: status.conflictCopies.length });
    case "quotaFull":
      return t(($) => $.cloud.quotaFull, { provider });
    case "error":
      return status.error ? formatCloudErrorReason(t, status.error, provider, false) : null;
    case "retrying": {
      const reason = status.error
        ? formatCloudErrorReason(t, status.error, provider, status.retryScheduled)
        : null;
      const retry = status.retryScheduled
        ? formatRetryNotice(t, status.nextRetryAtMs, status.retryDelayMs, now, autoSync)
        : null;
      if (reason && retry) return `${reason} ${retry}`;
      return reason ?? retry;
    }
    case "suspended":
      return t(($) => $.cloud.compact.aiSuspendedHint);
    case "quarantined":
      return t(($) => $.cloud.compact.aiReviewHint);
    case "syncing":
      return t(($) => $.cloud.toolbar.syncing, { provider });
    case "pending":
      if (status.pendingChanges) {
        return autoSync
          ? t(($) => $.cloud.compact.pendingHint)
          : t(($) => $.cloud.compact.pendingManualHint);
      }
      return t(($) => $.cloud.compact.notSyncedHint, { provider });
    case "synced":
      return t(($) => $.cloud.row.synced, {
        time: formatCompactRelativeTime(t, status.lastSyncedMs, now),
      });
  }
}
