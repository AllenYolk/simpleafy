import type { ScopeReconciliation } from "@/lib/agent-turns";
import type { CompileSuccessCheckpoint } from "@/lib/compile-checkpoint";
import { isCompileCheckpointCurrent, type CompileStatus } from "@/store/compile";

export type CompileVerificationKind =
  | "no_source_changes"
  | "compiling"
  | "failed"
  | "unavailable"
  | "verified"
  | "uncompiled"
  | "unverified";

export type ScopeSummaryStatus =
  | { readonly kind: "out_of_scope"; readonly revertedCount: number; readonly unresolvedCount: number }
  | { readonly kind: "in_scope" }
  | { readonly kind: "project" };

export interface TurnHonestSummaryInput {
  projectId: string;
  changesKnown?: boolean;
  turnCompletedAt: number | null | undefined;
  turnFinishedRevision: number | null | undefined;
  keptSourcePaths: readonly string[];
  moreSourceFiles?: number;
  loadedChangeCount?: number | null;
  buildOnly?: boolean;
  scopeReconciliation: ScopeReconciliation | null | undefined;
  hasDeclaredScope: boolean;
  compileStatus: CompileStatus;
  compileCheckpoint: CompileSuccessCheckpoint | null;
  currentProjectRevision: number | null | undefined;
  compileAvailable: boolean;
  agentBusy: boolean;
  isCheckpointCurrent?: (checkpoint: CompileSuccessCheckpoint | null) => boolean;
}

export interface TurnHonestSummaryModel {
  keptFileCount: number | null;
  loadedChangeCount: number | null;
  buildOnly: boolean;
  scopeStatus: ScopeSummaryStatus;
  compileVerification: CompileVerificationKind;
  unverifiedPaths: readonly string[];
  moreUnverifiedCount: number;
  showCompileAction: boolean;
  compileActionDisabled: boolean;
}

function hasReliableTimestamp(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function deriveScopeStatus(
  reconciliation: ScopeReconciliation | null | undefined,
  hasDeclaredScope: boolean,
): ScopeSummaryStatus {
  const revertedCount = (reconciliation?.revertedFiles ?? 0) + (reconciliation?.revertedUnits ?? 0);
  const unresolvedCount = reconciliation?.unresolved.length ?? 0;
  if (revertedCount > 0 || unresolvedCount > 0) {
    return { kind: "out_of_scope", revertedCount, unresolvedCount };
  }
  if (hasDeclaredScope) return { kind: "in_scope" };
  return { kind: "project" };
}

export function deriveTurnHonestSummary(input: TurnHonestSummaryInput): TurnHonestSummaryModel {
  const moreSourceFiles = Math.max(0, input.moreSourceFiles ?? 0);
  const keptSourcePaths = input.keptSourcePaths;
  const keptFileCount = keptSourcePaths.length + moreSourceFiles;
  const loadedChangeCount =
    keptFileCount > 0 &&
    typeof input.loadedChangeCount === "number" &&
    Number.isFinite(input.loadedChangeCount) &&
    input.loadedChangeCount > 0
      ? input.loadedChangeCount
      : null;
  const buildOnly = keptFileCount === 0 && input.buildOnly === true;
  const scopeStatus = deriveScopeStatus(input.scopeReconciliation, input.hasDeclaredScope);

  let compileVerification: CompileVerificationKind;
  if (input.changesKnown === false) {
    compileVerification = "unverified";
  } else if (keptFileCount === 0) {
    compileVerification = "no_source_changes";
  } else if (input.compileStatus === "compiling") {
    compileVerification = "compiling";
  } else if (!input.compileAvailable || input.compileStatus === "unavailable") {
    compileVerification = "unavailable";
  } else if (input.compileStatus === "error") {
    compileVerification = "failed";
  } else {
    const checkpoint = input.compileCheckpoint;
    const checkCurrent = input.isCheckpointCurrent ?? isCompileCheckpointCurrent;
    const cond1 = input.compileStatus === "success" && checkpoint !== null && checkpoint.projectId === input.projectId;
    const cond2 = cond1 && checkCurrent(checkpoint);
    const turnCompletedAt = input.turnCompletedAt;
    const reliableTime = hasReliableTimestamp(turnCompletedAt);
    const cond3 = reliableTime && checkpoint !== null && checkpoint.completedAt >= turnCompletedAt;
    const cond4 =
      checkpoint !== null &&
      (input.turnFinishedRevision == null || checkpoint.projectRevision >= input.turnFinishedRevision) &&
      (input.currentProjectRevision == null || checkpoint.projectRevision >= input.currentProjectRevision);

    if (cond1 && cond2 && cond3 && cond4) {
      compileVerification = "verified";
    } else if (!reliableTime) {
      compileVerification = "unverified";
    } else {
      compileVerification = "uncompiled";
    }
  }

  const unverified =
    compileVerification === "uncompiled" ||
    compileVerification === "unverified" ||
    compileVerification === "failed";
  const showCompileAction = input.compileAvailable && unverified;
  const compileActionDisabled = showCompileAction && input.agentBusy;

  return {
    keptFileCount: input.changesKnown === false ? null : keptFileCount,
    loadedChangeCount,
    buildOnly,
    scopeStatus,
    compileVerification,
    unverifiedPaths: unverified ? keptSourcePaths : [],
    moreUnverifiedCount: unverified ? moreSourceFiles : 0,
    showCompileAction,
    compileActionDisabled,
  };
}
