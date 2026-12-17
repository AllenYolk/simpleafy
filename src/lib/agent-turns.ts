import { invoke } from "@tauri-apps/api/core";
import type { ProjectStateChanged } from "@/lib/tauri";

export type TurnUnavailable = "too_large" | "too_many_files" | "timeout" | "error";
export type TurnSkipReason = "too_large" | "symlink" | "unreadable" | "cloud_placeholder" | "store_full";
export interface TurnSkipped { path: string; reason: TurnSkipReason }
export type TurnChangeKind = "added" | "modified" | "deleted";
export interface TurnChange {
  index: number;
  path: string;
  change: TurnChangeKind;
  beforeSize: number | null;
  afterSize: number | null;
  added: number | null;
  removed: number | null;
  alsoEditedHere: boolean;
  build: boolean;
}
export interface RevertedScopeChange {
  index: number;
  path: string;
  change: TurnChangeKind;
  unitId?: string;
  kind?: TurnUnitKind;
  line?: number;
  before?: string;
  after?: string;
}
export interface ScopeReconciliation {
  revertedFiles: number;
  revertedUnits: number;
  reverted: RevertedScopeChange[];
  unresolved: string[];
  scopeLabel?: string;
}
export interface TurnChanges {
  snapshotId: string | null;
  files: TurnChange[];
  moreFiles: number;
  skipped: TurnSkipped[];
  overlapped: boolean;
  unavailable: TurnUnavailable | null;
  scopeReconciliation?: ScopeReconciliation;
}
export interface PendingFile { path: string; change: TurnChangeKind | null; restorable: boolean }
export interface InterruptedTurn {
  snapshotId: string;
  label: string;
  openedMs: number;
  changes: TurnChanges;
  pending: PendingFile[];
  unrecoverable?: string;
  /** The turn's changes still have to be reviewed before it can settle. */
  review: boolean;
  /** Cloud sync stays paused for the project until the turn is settled. */
  syncPaused: boolean;
}
export interface RestoreOutcome {
  settled: boolean;
  restored: number;
  skipped: number;
  projectState: ProjectStateChanged;
}
export interface TurnBegin { snapshotId: string | null; unavailable: TurnUnavailable | null }
export type TurnFileState = "applied" | "undone" | "partial" | "edited";
export interface TurnStatus { expired: boolean; files: { index: number; state: TurnFileState }[] }
export type TurnUnitKind = "text" | "lines" | "command" | "math" | "environment" | "entry";
export type TurnUnitState = "applied" | "undone" | "edited";
export interface TurnUnit {
  id: string;
  kind: TurnUnitKind;
  fromA: number;
  toA: number;
  fromB: number;
  toB: number;
  line: number;
  state: TurnUnitState;
}
export interface TurnFilePreview {
  index: number;
  path: string;
  change: TurnChangeKind;
  before: string | null;
  after: string | null;
  binary: boolean;
  tooLarge: boolean;
  state: TurnFileState;
  units: TurnUnit[];
}
export type TurnRevertSkipReason = "edited" | "expired" | "write_failed";
export interface TurnRevertResult {
  reverted: number[];
  skipped: { index: number; reason: TurnRevertSkipReason }[];
  projectState: ProjectStateChanged;
}
export interface TurnUnitsResult {
  done: string[];
  skipped: { id: string; reason: TurnRevertSkipReason }[];
  projectState: ProjectStateChanged;
}

export const agentTurnBegin = (projectId: string, label: string) => invoke<TurnBegin>("agent_turn_begin", { projectId, label });
export const agentTurnFinish = (projectId: string, snapshotId: string, toolPaths: string[] | null = null) =>
  invoke<TurnChanges>("agent_turn_finish", { projectId, snapshotId, toolPaths });
export const agentTurnStatus = (projectId: string, snapshotId: string) => invoke<TurnStatus>("agent_turn_status", { projectId, snapshotId });
export const agentTurnPreview = (projectId: string, snapshotId: string, index: number) =>
  invoke<TurnFilePreview>("agent_turn_preview", { projectId, snapshotId, index });
export const agentTurnRevert = (projectId: string, snapshotId: string, indices: number[] | null, expectedGeneration: number) =>
  invoke<TurnRevertResult>("agent_turn_revert", { projectId, snapshotId, indices, expectedGeneration });
export const agentTurnRedo = (projectId: string, snapshotId: string, indices: number[] | null, expectedGeneration: number) =>
  invoke<TurnRevertResult>("agent_turn_redo", { projectId, snapshotId, indices, expectedGeneration });
export const agentTurnRevertUnits = (projectId: string, snapshotId: string, index: number, ids: string[], expectedGeneration: number) =>
  invoke<TurnUnitsResult>("agent_turn_revert_units", { projectId, snapshotId, index, ids, expectedGeneration });
export const agentTurnRedoUnits = (projectId: string, snapshotId: string, index: number, ids: string[], expectedGeneration: number) =>
  invoke<TurnUnitsResult>("agent_turn_redo_units", { projectId, snapshotId, index, ids, expectedGeneration });

/** Emitted with the project id once an interrupted turn has been reconciled. */
export const AGENT_TURN_RECOVERY_EVENT = "agent-turn-recovery";

export const agentTurnRecoveries = (projectId: string) => invoke<InterruptedTurn[]>("agent_turn_recoveries", { projectId });
export const agentTurnRecoverRestore = (projectId: string, snapshotId: string, path: string, expectedGeneration: number) =>
  invoke<RestoreOutcome>("agent_turn_recover_restore", { projectId, snapshotId, path, expectedGeneration });
export const agentTurnRecoverSettle = (projectId: string, snapshotId: string, path: string | null) =>
  invoke<boolean>("agent_turn_recover_settle", { projectId, snapshotId, path });

const UNAVAILABLE: readonly TurnUnavailable[] = ["too_large", "too_many_files", "timeout", "error"];
const SKIP_REASONS: readonly TurnSkipReason[] = ["too_large", "symlink", "unreadable", "cloud_placeholder", "store_full"];
const CHANGE_KINDS: readonly TurnChangeKind[] = ["added", "modified", "deleted"];
const UNIT_KINDS: readonly TurnUnitKind[] = ["text", "lines", "command", "math", "environment", "entry"];

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Loose) : null;
const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : null;

function turnChangeFrom(value: unknown): TurnChange | null {
  const row = record(value);
  const index = count(row?.index);
  const change = oneOf(row?.change, CHANGE_KINDS);
  if (!row || index === null || !Number.isInteger(index) || typeof row.path !== "string" || !row.path || !change) {
    return null;
  }
  return {
    index,
    path: row.path,
    change,
    beforeSize: count(row.beforeSize),
    afterSize: count(row.afterSize),
    added: count(row.added),
    removed: count(row.removed),
    alsoEditedHere: row.alsoEditedHere === true,
    build: row.build === true,
  };
}

export function turnChangesFrom(value: unknown): TurnChanges | null {
  const data = record(value);
  if (!data) return null;
  const files = Array.isArray(data.files)
    ? data.files.map(turnChangeFrom).filter((file): file is TurnChange => file !== null)
    : [];
  const skipped = Array.isArray(data.skipped)
    ? data.skipped.flatMap((entry): TurnSkipped[] => {
        const item = record(entry);
        const reason = oneOf(item?.reason, SKIP_REASONS);
        return item && typeof item.path === "string" && reason ? [{ path: item.path, reason }] : [];
      })
    : [];
  const unavailable =
    data.unavailable === null || data.unavailable === undefined
      ? null
      : oneOf(data.unavailable, UNAVAILABLE) ?? "error";
  const scope = record(data.scopeReconciliation);
  const reverted = scope && Array.isArray(scope.reverted)
    ? scope.reverted.flatMap((entry): RevertedScopeChange[] => {
        const item = record(entry);
        const index = count(item?.index);
        const change = oneOf(item?.change, CHANGE_KINDS);
        if (!item || index === null || !Number.isInteger(index) || typeof item.path !== "string" || !item.path || !change) {
          return [];
        }
        const unitId = typeof item.unitId === "string" && item.unitId ? item.unitId : undefined;
        const kind = oneOf(item.kind, UNIT_KINDS) ?? undefined;
        const line = count(item.line) ?? undefined;
        const before = typeof item.before === "string" ? item.before : undefined;
        const after = typeof item.after === "string" ? item.after : undefined;
        return [{
          index,
          path: item.path,
          change,
          ...(unitId ? { unitId } : {}),
          ...(kind ? { kind } : {}),
          ...(line !== undefined ? { line } : {}),
          ...(before !== undefined ? { before } : {}),
          ...(after !== undefined ? { after } : {}),
        }];
      })
    : [];
  const scopeLabel = typeof scope?.scopeLabel === "string" && scope.scopeLabel ? scope.scopeLabel : undefined;
  return {
    snapshotId: typeof data.snapshotId === "string" && data.snapshotId ? data.snapshotId : null,
    files,
    moreFiles: count(data.moreFiles) ?? 0,
    skipped,
    overlapped: data.overlapped === true,
    unavailable,
    ...(scope ? { scopeReconciliation: {
      revertedFiles: count(scope.revertedFiles) ?? 0,
      revertedUnits: count(scope.revertedUnits) ?? 0,
      reverted,
      unresolved: Array.isArray(scope.unresolved) ? scope.unresolved.filter((path): path is string => typeof path === "string") : [],
      ...(scopeLabel ? { scopeLabel } : {}),
    } } : {}),
  };
}

function pendingFileFrom(value: unknown): PendingFile | null {
  const row = record(value);
  if (!row || typeof row.path !== "string" || !row.path) return null;
  // A file the comparison could not read or keep has no change kind.
  const change = row.change == null ? null : oneOf(row.change, CHANGE_KINDS);
  if (row.change != null && !change) return null;
  return { path: row.path, change, restorable: row.restorable === true };
}

/** Reads the turns an earlier process left open, as the backend lists them. */
export function interruptedTurnsFrom(value: unknown): InterruptedTurn[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): InterruptedTurn[] => {
    const row = record(entry);
    const snapshotId = typeof row?.snapshotId === "string" && row.snapshotId ? row.snapshotId : null;
    if (!row || !snapshotId) return [];
    const changes = turnChangesFrom({ ...(record(row.changes) ?? {}), scopeReconciliation: row.scopeReconciliation });
    if (!changes) return [];
    return [{
      snapshotId,
      label: typeof row.label === "string" ? row.label : "",
      openedMs: count(row.openedMs) ?? 0,
      changes,
      pending: Array.isArray(row.pending)
        ? row.pending.map(pendingFileFrom).filter((file): file is PendingFile => file !== null)
        : [],
      ...(typeof row.unrecoverable === "string" && row.unrecoverable ? { unrecoverable: row.unrecoverable } : {}),
      review: row.review === true,
      syncPaused: row.syncPaused === true,
    }];
  });
}
