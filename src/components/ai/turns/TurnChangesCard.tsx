import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import type { TFunction } from "i18next";
import { ChevronRight, GitCommitHorizontal, ShieldOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { TrackPermissionBadge } from "@/components/ai/TrackPermissionBadge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { type DiffChangeControl, editorPositions, useChangeControls } from "@/components/editor/diff/change-controls";
import { i18n } from "@/i18n";
import type { RevertedScopeChange, ScopeReconciliation, TurnChange, TurnFilePreview, TurnFileState, TurnUnavailable, TurnUnitState } from "@/lib/agent-turns";
import { describeError } from "@/lib/app-error";
import { cn } from "@/lib/utils";
import type { ChatTurnChanges } from "@/store/chats";
import { isCompileCheckpointCurrent, useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { useProjectAnalysisStore } from "@/store/project-analysis";
import { DiffPreview } from "./DiffPreview";
import { findScopeReversionForUnit, OUT_OF_SCOPE_DEFAULT_LIMIT } from "./scope-reversion";
import { deriveTurnHonestSummary } from "./turn-honest-summary";
import { TurnHonestSummary } from "./TurnHonestSummary";
import {
  changeKey,
  turnReviewFor,
  useTurnReviewStore,
  type TurnAction,
  type TurnOutcome,
  type TurnReview,
} from "./turn-review-store";
import { useProjectAgentBusy } from "./use-project-agent-busy";

export function turnUnavailableText(reason: TurnUnavailable): string {
  switch (reason) {
    case "too_large":
      return i18n.t(($) => $.ai.turnChanges.unavailable.tooLarge);
    case "too_many_files":
      return i18n.t(($) => $.ai.turnChanges.unavailable.tooManyFiles);
    case "timeout":
      return i18n.t(($) => $.ai.turnChanges.unavailable.timeout);
    default:
      return i18n.t(($) => $.ai.turnChanges.unavailable.error);
  }
}

function changeKindText(change: TurnChange["change"]): string {
  if (change === "added") return i18n.t(($) => $.ai.turnChanges.kind.added);
  if (change === "deleted") return i18n.t(($) => $.ai.turnChanges.kind.deleted);
  return i18n.t(($) => $.ai.turnChanges.kind.modified);
}

function doneText(outcome: TurnOutcome): string {
  const count = outcome.done;
  if (outcome.scope === "changes") {
    return outcome.action === "undo"
      ? i18n.t(($) => $.ai.turnChanges.undidChanges, { count })
      : i18n.t(($) => $.ai.turnChanges.redidChanges, { count });
  }
  return outcome.action === "undo"
    ? i18n.t(($) => $.ai.turnChanges.undid, { count })
    : i18n.t(($) => $.ai.turnChanges.redid, { count });
}

function outcomeText(outcome: TurnOutcome | null): string {
  if (!outcome || outcome.failed) return "";
  const parts: string[] = [];
  if (outcome.done > 0) parts.push(doneText(outcome));
  if (outcome.edited) {
    parts.push(
      outcome.scope === "changes"
        ? i18n.t(($) => $.ai.turnChanges.changeSkippedEdited)
        : i18n.t(($) => $.ai.turnChanges.skippedEdited),
    );
  }
  if (outcome.failedWrites) parts.push(i18n.t(($) => $.ai.turnChanges.skippedFailed));
  return parts.join(" ");
}

function LineCounts({ added, removed }: Readonly<{ added: number; removed: number }>) {
  return (
    <span className="shrink-0 font-mono text-[0.65625rem] tabular-nums">
      <span className="text-[#0F8A5F] dark:text-[#34D399]">+{added}</span>{" "}
      <span className="text-[#DC2626] dark:text-[#F87171]">-{removed}</span>
    </span>
  );
}

function lineTotals(files: readonly TurnChange[]): { added: number; removed: number } | null {
  const counted = files.filter((file) => file.added !== null || file.removed !== null);
  if (counted.length === 0) return null;
  return counted.reduce(
    (sum, file) => ({ added: sum.added + (file.added ?? 0), removed: sum.removed + (file.removed ?? 0) }),
    { added: 0, removed: 0 },
  );
}

interface HeaderAction {
  action: TurnAction;
  indices: number[] | null;
}

function headerActionFor(
  changes: ChatTurnChanges,
  source: readonly TurnChange[],
  states: Readonly<Record<number, TurnFileState>>,
  undoable: boolean,
): HeaderAction | null {
  if (!undoable || changes.overlapped) return null;
  const stateOf = (file: TurnChange): TurnFileState => states[file.index] ?? "applied";
  const committed = changes.committed ?? {};
  const eligible = source.filter(
    (file) => !file.alsoEditedHere && !committed[file.path] && stateOf(file) !== "edited",
  );
  const toUndo = eligible.filter((file) => stateOf(file) === "applied" || stateOf(file) === "partial");
  const toRedo = eligible.filter((file) => stateOf(file) === "undone");
  const anyCommitted = Object.keys(committed).length > 0;
  if (changes.moreFiles > 0 && !anyCommitted) {
    const listed = new Set(changes.files.map((file) => file.index));
    const unlistedUndone = Object.entries(states).some(
      ([index, state]) => state === "undone" && !listed.has(Number(index)),
    );
    if (toUndo.length === 0 && (toRedo.length > 0 || unlistedUndone)) {
      return { action: "redo", indices: null };
    }
    return { action: "undo", indices: null };
  }
  const anyUndone = source.some((file) => stateOf(file) === "undone");
  if (toUndo.length > 0) {
    return {
      action: "undo",
      indices: anyUndone || anyCommitted ? toUndo.map((file) => file.index) : null,
    };
  }
  if (toRedo.length > 0) return { action: "redo", indices: toRedo.map((file) => file.index) };
  return null;
}

function changeControlsFor(
  t: TFunction<["common", "ai"]>,
  preview: TurnFilePreview,
  review: TurnReview,
  reconciliation: ScopeReconciliation | undefined,
  busy: boolean,
  onAccept: (id: string) => void,
  onReject: (id: string) => void,
): DiffChangeControl[] {
  const inA = editorPositions(preview.before ?? "");
  const inB = editorPositions(preview.after ?? "");
  return preview.units.map((unit, position) => {
    const key = changeKey(preview.index, unit.id);
    const pendingHere = review.pending === key;
    const disabled = busy || (review.pending !== null && !pendingHere);
    const waitDescription = busy ? t(($) => $.ai.turnChanges.waitForRun) : undefined;
    const where = { number: position + 1, line: unit.line, path: preview.path };
    const base = {
      fromA: inA(unit.fromA),
      toA: inA(unit.toA),
      fromB: inB(unit.fromB),
      toB: inB(unit.toB),
      muted: unit.state === "undone",
      description: waitDescription,
    };
    if (unit.state === "edited") {
      return {
        ...base,
        statusLabel: t(($) => $.ai.turnChanges.changeEdited),
        statusName: t(($) => $.ai.turnChanges.changeEditedLabel, where),
        description: t(($) => $.ai.turnChanges.editedAfter),
        actions: [],
      };
    }
    const acceptAction = {
      id: "accept" as const,
      label: t(($) => $.ai.turnChanges.redo),
      name: t(($) => $.ai.turnChanges.redoChange, where),
      description: waitDescription,
      disabled,
      busy: pendingHere,
      run: () => {
        if (!pendingHere) onAccept(unit.id);
      },
    };
    const rejectAction = {
      id: "reject" as const,
      label: t(($) => $.ai.turnChanges.undo),
      name: t(($) => $.ai.turnChanges.undoChange, where),
      description: waitDescription,
      disabled,
      busy: pendingHere,
      run: () => {
        if (!pendingHere) onReject(unit.id);
      },
    };
    if (unit.state === "undone") {
      const scopeReversion = findScopeReversionForUnit(reconciliation, preview.index, unit.id);
      if (scopeReversion) {
        return {
          ...base,
          reversionReason: "out-of-scope" as const,
          statusLabel: t(($) => $.ai.turnChanges.outOfScopeUnitLabel),
          statusName: t(($) => $.ai.turnChanges.changeOutOfScopeLabel, where),
          actions: [
            {
              ...acceptAction,
              label: t(($) => $.ai.turnChanges.keepAnyway),
              name: t(($) => $.ai.turnChanges.keepAnywayUnit, { path: preview.path, line: unit.line }),
            },
          ],
        };
      }
      return {
        ...base,
        reversionReason: "manual" as const,
        statusLabel: t(($) => $.ai.turnChanges.undone),
        statusName: t(($) => $.ai.turnChanges.changeRejectedLabel, where),
        actions: [acceptAction],
      };
    }
    const accepted = !!review.acceptedUnits[key];
    if (accepted) {
      return {
        ...base,
        statusLabel: t(($) => $.ai.turnChanges.accepted),
        statusName: t(($) => $.ai.turnChanges.changeAcceptedLabel, where),
        actions: [rejectAction],
      };
    }
    return {
      ...base,
      actions: [acceptAction, rejectAction],
    };
  });
}

function PreviewBody({
  file,
  review,
  reconciliation,
  projectId,
  snapshotId,
  busy,
  controllable,
}: Readonly<{
  file: TurnChange;
  review: TurnReview;
  reconciliation: ScopeReconciliation | undefined;
  projectId: string;
  snapshotId: string;
  busy: boolean;
  controllable: boolean;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const preview = review.previews[file.index];
  const acceptChange = useTurnReviewStore((store) => store.acceptChange);
  const rejectChange = useTurnReviewStore((store) => store.rejectChange);
  const controls = useMemo(
    () =>
      controllable && preview && preview.units.length > 0
        ? changeControlsFor(
            t,
            preview,
            review,
            reconciliation,
            busy,
            (id) => {
              void acceptChange(projectId, snapshotId, preview.index, id);
            },
            (id) => {
              void rejectChange(projectId, snapshotId, preview.index, id);
            },
          )
        : undefined,
    [acceptChange, busy, controllable, preview, projectId, reconciliation, rejectChange, review, snapshotId, t],
  );
  const setup = useChangeControls(controls);
  if (review.previewFailed === file.index) {
    return (
      <p role="alert" className="text-[0.6875rem] text-destructive">
        {t(($) => $.ai.turnChanges.previewFailed)}
      </p>
    );
  }
  if (!preview) return <p className="text-[0.6875rem]">{t(($) => $.ai.turnChanges.previewLoading)}</p>;
  if (preview.binary) return <p className="text-[0.6875rem]">{t(($) => $.ai.turnChanges.binary)}</p>;
  if (preview.tooLarge) return <p className="text-[0.6875rem]">{t(($) => $.ai.turnChanges.tooLarge)}</p>;
  const acceptedCount = preview.units.filter(
    (unit) => unit.state === "applied" && !!review.acceptedUnits[changeKey(preview.index, unit.id)],
  ).length;
  const rejectedCount = preview.units.filter((unit) => unit.state === "undone").length;
  return (
    <div className="space-y-1">
      {controllable && preview.units.length > 0 ? (
        <p data-testid="turn-units-summary" className="text-[0.6875rem] tabular-nums text-muted-foreground">
          {t(($) => $.ai.turnChanges.unitsSummary, {
            count: preview.units.length,
            accepted: acceptedCount,
            rejected: rejectedCount,
          })}
        </p>
      ) : null}
      <DiffPreview
        path={preview.path}
        oldText={preview.before ?? ""}
        newText={preview.after ?? ""}
        label={t(($) => $.ai.turnChanges.diffLabel, { path: preview.path })}
        loadingLabel={t(($) => $.ai.turnChanges.previewLoading)}
        setup={setup}
      />
    </div>
  );
}

function fileActionFor(undoable: boolean, commit: string | undefined, state: TurnFileState): TurnAction | null {
  if (!undoable || commit || state === "edited") return null;
  return state === "undone" ? "redo" : "undo";
}

function FileRowStatus({
  file,
  commit,
  state,
}: Readonly<{ file: TurnChange; commit: string | undefined; state: TurnFileState }>) {
  const { t } = useTranslation(["common", "ai"]);
  return (
    <>
      <span className="shrink-0">{changeKindText(file.change)}</span>
      {file.added !== null || file.removed !== null ? (
        <LineCounts added={file.added ?? 0} removed={file.removed ?? 0} />
      ) : null}
      {commit ? (
        <span className="shrink-0">
          {t(($) => $.ai.turnChanges.committed, { commit: commit.slice(0, 7) })}
        </span>
      ) : null}
      {!commit && state === "undone" ? <span className="shrink-0">{t(($) => $.ai.turnChanges.undone)}</span> : null}
      {!commit && state === "partial" ? <span className="shrink-0">{t(($) => $.ai.turnChanges.partial)}</span> : null}
      {!commit && state === "edited" ? (
        <span className="shrink-0">{t(($) => $.ai.turnChanges.editedAfter)}</span>
      ) : null}
    </>
  );
}

function FileRowAction({
  action,
  path,
  busy,
  blocked,
  pendingHere,
  onRun,
}: Readonly<{
  action: TurnAction;
  path: string;
  busy: boolean;
  blocked: boolean;
  pendingHere: boolean;
  onRun: () => void;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  return (
    <Tooltip label={t(($) => $.ai.turnChanges.waitForRun)} suppressed={!busy}>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={blocked}
        aria-busy={pendingHere || undefined}
        aria-disabled={pendingHere || undefined}
        aria-label={
          action === "undo"
            ? t(($) => $.ai.turnChanges.undoFile, { path })
            : t(($) => $.ai.turnChanges.redoFile, { path })
        }
        onClick={onRun}
      >
        {action === "undo" ? t(($) => $.ai.turnChanges.undo) : t(($) => $.ai.turnChanges.redo)}
      </Button>
    </Tooltip>
  );
}

function FileRow({
  file,
  projectId,
  snapshotId,
  review,
  reconciliation,
  state,
  commit,
  undoable,
  busy,
}: Readonly<{
  file: TurnChange;
  projectId: string;
  snapshotId: string | null;
  review: TurnReview;
  reconciliation: ScopeReconciliation | undefined;
  state: TurnFileState;
  commit: string | undefined;
  undoable: boolean;
  busy: boolean;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const panelId = useId();
  const togglePreview = useTurnReviewStore((store) => store.togglePreview);
  const run = useTurnReviewStore((store) => store.run);
  const open = review.open === file.index;
  const previewable = !!snapshotId && undoable;
  const action = fileActionFor(undoable, commit, state);
  const pendingHere = review.pending === file.index;
  const blocked = busy || (review.pending !== null && !pendingHere);
  const path = file.path;
  return (
    <li className="py-1">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {previewable ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => {
              if (snapshotId) void togglePreview(projectId, snapshotId, file.index);
            }}
            className="flex min-w-[min(8rem,100%)] flex-1 items-center gap-1.5 rounded px-1 py-0.5 text-left text-foreground transition-colors hover:bg-accent focus-visible:bg-focus focus-visible:text-focus-foreground"
          >
            <ChevronRight strokeWidth={1.75}
              aria-hidden
              className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
            />
            <span className="min-w-0 flex-1 truncate font-mono">{path}</span>
          </button>
        ) : (
          <span className="min-w-[min(8rem,100%)] flex-1 truncate px-1 font-mono text-foreground">{path}</span>
        )}
        <TrackPermissionBadge permission="structure" />
        <FileRowStatus file={file} commit={commit} state={state} />
        {action ? (
          <FileRowAction
            action={action}
            path={path}
            busy={busy}
            blocked={blocked}
            pendingHere={pendingHere}
            onRun={() => {
              if (!snapshotId || pendingHere) return;
              void run(projectId, snapshotId, action, [file.index], file.index);
            }}
          />
        ) : null}
      </div>
      {file.alsoEditedHere ? (
        <p className="pl-6 text-[0.6875rem] text-muted-foreground">
          {t(($) => $.ai.turnChanges.alsoEdited)}
        </p>
      ) : null}
      {open && snapshotId ? (
        <div id={panelId} className="mt-1.5">
          <PreviewBody
            file={file}
            review={review}
            reconciliation={reconciliation}
            projectId={projectId}
            snapshotId={snapshotId}
            busy={busy}
            controllable={!commit}
          />
        </div>
      ) : null}
    </li>
  );
}

function HeaderActionButton({
  action,
  busy,
  pending,
  onRun,
}: Readonly<{
  action: TurnAction;
  busy: boolean;
  pending: TurnReview["pending"];
  onRun: () => void;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const pendingAll = pending === "all";
  return (
    <Tooltip label={t(($) => $.ai.turnChanges.waitForRun)} suppressed={!busy}>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={busy || (pending !== null && !pendingAll)}
        aria-busy={pendingAll || undefined}
        aria-disabled={pendingAll || undefined}
        onClick={onRun}
      >
        {action === "undo" ? t(($) => $.ai.turnChanges.undoAll) : t(($) => $.ai.turnChanges.redoAll)}
      </Button>
    </Tooltip>
  );
}

function TurnNotes({
  changes,
  showUnavailable,
  expired,
  undoable,
}: Readonly<{
  changes: ChatTurnChanges;
  showUnavailable: boolean;
  expired: boolean;
  undoable: boolean;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  return (
    <>
      {showUnavailable && changes.unavailable ? <p className="mt-1">{turnUnavailableText(changes.unavailable)}</p> : null}
      {changes.snapshotId && expired ? <p className="mt-1">{t(($) => $.ai.turnChanges.expired)}</p> : null}
      {undoable && changes.overlapped ? <p className="mt-1">{t(($) => $.ai.turnChanges.overlapped)}</p> : null}
    </>
  );
}

function revertedItemState(
  item: RevertedScopeChange,
  review: TurnReview,
): TurnUnitState {
  if (item.unitId) {
    const known = review.unitStates[changeKey(item.index, item.unitId)];
    if (known) return known;
    const fileState = review.states[item.index];
    if (fileState === "applied") return "applied";
    return "undone";
  }
  const fileState = review.states[item.index];
  if (fileState === "applied") return "applied";
  if (fileState === "edited") return "edited";
  return "undone";
}

const MICRO_TAG_BASE =
  "inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[4px] border border-border px-1.5 text-[0.6875rem] leading-none";

const REV_BTN_CLASS =
  "inline-flex h-[20px] shrink-0 items-center gap-[4px] rounded-[5px] border-0 bg-[rgba(15,23,42,0.045)] px-[7px] text-[0.65625rem] font-medium leading-none whitespace-nowrap text-[#5F6572] transition-colors hover:bg-[rgba(15,23,42,0.08)] hover:text-[#18191D] disabled:opacity-45 dark:bg-[rgba(255,255,255,0.055)] dark:text-[#9DA3B0] dark:hover:bg-[rgba(255,255,255,0.1)] dark:hover:text-[#ECEEF2]";

const REV_AMBER_BTN_CLASS =
  "inline-flex h-[20px] shrink-0 items-center gap-[4px] rounded-[5px] border-0 bg-[rgba(245,158,11,0.11)] px-[7px] text-[0.65625rem] font-medium leading-none whitespace-nowrap text-[#B45309] transition-colors hover:bg-[rgba(245,158,11,0.18)] disabled:opacity-45 dark:bg-[rgba(245,158,11,0.14)] dark:text-[#FBBF24] dark:hover:bg-[rgba(245,158,11,0.22)]";

function OutOfScopeReport({
  sectionRef,
  projectId,
  snapshotId,
  files,
  reconciliation,
  committed,
  review,
  undoable,
  busy,
}: Readonly<{
  sectionRef?: RefObject<HTMLElement | null>;
  projectId: string;
  snapshotId: string | null;
  files: readonly TurnChange[];
  reconciliation: ScopeReconciliation;
  committed: Readonly<Record<string, string>>;
  review: TurnReview;
  undoable: boolean;
  busy: boolean;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const run = useTurnReviewStore((store) => store.run);
  const runChange = useTurnReviewStore((store) => store.runChange);
  const togglePreview = useTurnReviewStore((store) => store.togglePreview);
  const headingId = useId();
  const listId = useId();
  const [showAll, setShowAll] = useState(false);
  const [openDiffKey, setOpenDiffKey] = useState<string | null>(null);
  const revertedTotal = reconciliation.revertedFiles + reconciliation.revertedUnits;
  if (revertedTotal === 0 && reconciliation.unresolved.length === 0) return null;

  const items = reconciliation.reverted;
  const overflowCount = Math.max(0, items.length - OUT_OF_SCOPE_DEFAULT_LIMIT);
  const visibleItems = showAll ? items : items.slice(0, OUT_OF_SCOPE_DEFAULT_LIMIT);

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      data-testid="scope-reconciliation"
      aria-labelledby={headingId}
      className="space-y-1.5 border-b-[0.5px] border-[rgba(15,23,42,0.07)] bg-[rgba(245,158,11,0.06)] px-[10px] py-[6px] dark:border-[rgba(255,255,255,0.07)] dark:bg-[rgba(245,158,11,0.07)]"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <div className="flex shrink-0 items-center gap-1.5">
          <ShieldOff
            aria-hidden
            className="size-[13px] shrink-0 text-[#B45309] dark:text-[#FBBF24]"
            strokeWidth={1.75}
          />
          <h3 id={headingId} className="text-[0.7rem] font-medium tabular-nums text-[#18191D] dark:text-[#ECEEF2]">
            {revertedTotal > 0
              ? t(($) => $.ai.turnChanges.outOfScopeReverted, { count: revertedTotal })
              : t(($) => $.ai.turnChanges.outOfScopeHeadingUnresolved)}
          </h3>
        </div>
        {reconciliation.scopeLabel ? (
          <span className="ml-auto min-w-0 truncate font-mono text-[0.675rem] text-[#5F6572] dark:text-[#9DA3B0]">
            {reconciliation.scopeLabel}
          </span>
        ) : null}
      </div>
      {visibleItems.length > 0 ? (
        <ul id={listId} className="divide-y-[0.5px] divide-[rgba(15,23,42,0.07)] dark:divide-[rgba(255,255,255,0.07)]">
          {visibleItems.map((item, itemIdx) => {
            const key = item.unitId ? changeKey(item.index, item.unitId) : `file:${item.index}`;
            const state = revertedItemState(item, review);
            const isCommitted = !!committed[item.path];
            const canRestore = undoable && !isCommitted && Boolean(snapshotId);
            const hasInlineSnippet = item.before !== undefined || item.after !== undefined;
            const canSnapshotPreview = Boolean(snapshotId) && undoable && !isCommitted;
            const canDiff = hasInlineSnippet || canSnapshotPreview;
            const diffOpen = openDiffKey === key;
            const pendingKey = item.unitId ? changeKey(item.index, item.unitId) : item.index;
            const pendingHere = review.pending === pendingKey;
            const blocked = busy || (review.pending !== null && !pendingHere);
            const location = item.line !== undefined ? `${item.path}:${item.line}` : item.path;
            const label = item.line !== undefined
              ? t(($) => $.ai.turnChanges.keepAnywayUnit, { path: item.path, line: item.line })
              : t(($) => $.ai.turnChanges.keepAnywayFile, { path: item.path });
            const diffLabel = t(($) => $.ai.turnChanges.diffOutOfScopeAria, { location });
            const reasonId = `${listId}-reason-${itemIdx}`;
            const diffReasonId = `${listId}-diff-reason-${itemIdx}`;
            const diffPanelId = `${listId}-diff-panel-${itemIdx}`;
            const unavailableReason = isCommitted
              ? t(($) => $.ai.turnChanges.outOfScopeStates.unavailableCommitted)
              : review.expired
                ? t(($) => $.ai.turnChanges.outOfScopeStates.unavailableExpired)
                : t(($) => $.ai.turnChanges.outOfScopeStates.unavailableGeneric);
            const diffUnavailableReason = canDiff ? unavailableReason : (review.expired || isCommitted ? unavailableReason : t(($) => $.ai.turnChanges.diffUnavailable));
            const waitReason = t(($) => $.ai.turnChanges.waitForRun);
            const matchedFile: TurnChange = files.find((candidate) => candidate.index === item.index) ?? {
              index: item.index,
              path: item.path,
              change: item.change,
              build: false,
              added: null,
              removed: null,
              beforeSize: null,
              afterSize: null,
              alsoEditedHere: false,
            };

            const onToggleDiff = () => {
              if (!canDiff) return;
              const nextOpen = diffOpen ? null : key;
              setOpenDiffKey(nextOpen);
              if (nextOpen && canSnapshotPreview && snapshotId && !review.previews[item.index] && review.open !== item.index) {
                void togglePreview(projectId, snapshotId, item.index);
              }
            };

            return (
              <li
                key={key}
                data-testid="scope-reverted-item"
                className="flex flex-col gap-1.5 py-[6px] text-[0.7rem]"
              >
                <div className="flex flex-wrap items-center gap-x-[8px] gap-y-1">
                  <span className="min-w-0 truncate font-mono text-[0.6875rem] font-medium text-[#18191D] dark:text-[#ECEEF2]">
                    {location}
                  </span>
                  <span className="shrink-0 text-[0.6875rem] text-[#5F6572] dark:text-[#9DA3B0]">
                    {item.kind ?? changeKindText(item.change)}
                  </span>
                  {hasInlineSnippet ? (
                    <span className="min-w-0 flex-1 truncate font-mono text-[0.675rem] text-[#5F6572] dark:text-[#9DA3B0]">
                      {item.before ?? ""} → {item.after ?? ""}
                    </span>
                  ) : null}
                  <span className="ml-auto flex shrink-0 items-center gap-1.5">
                    {canDiff ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        data-testid="scope-reverted-diff-btn"
                        aria-expanded={diffOpen}
                        aria-controls={diffPanelId}
                        aria-label={diffLabel}
                        className={REV_BTN_CLASS}
                        onClick={onToggleDiff}
                      >
                        {t(($) => $.ai.turnChanges.diffOutOfScope)}
                      </Button>
                    ) : (
                      <Tooltip label={diffUnavailableReason}>
                        <span className="inline-flex shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled
                            data-testid="scope-reverted-diff-btn"
                            aria-label={diffLabel}
                            aria-describedby={diffReasonId}
                            className={REV_BTN_CLASS}
                          >
                            {t(($) => $.ai.turnChanges.diffOutOfScope)}
                          </Button>
                          <span id={diffReasonId} className="sr-only">{diffUnavailableReason}</span>
                        </span>
                      </Tooltip>
                    )}

                    {state === "applied" ? (
                      <span
                        data-testid="scope-item-state"
                        className={cn(MICRO_TAG_BASE, "font-medium text-foreground")}
                      >
                        {t(($) => $.ai.turnChanges.keptAnyway)}
                      </span>
                    ) : state === "edited" ? (
                      <span
                        data-testid="scope-item-state"
                        className={cn(MICRO_TAG_BASE, "text-muted-foreground")}
                      >
                        {t(($) => $.ai.turnChanges.outOfScopeStates.editedManually)}
                      </span>
                    ) : canRestore ? (
                      <>
                        <span
                          data-testid="scope-item-state"
                          className={cn(
                            MICRO_TAG_BASE,
                            "border-transparent bg-transparent px-0 font-medium text-[#B45309] dark:text-[#FBBF24]",
                          )}
                        >
                          <ShieldOff aria-hidden className="size-[12px] shrink-0" strokeWidth={1.75} />
                          {t(($) => $.ai.turnChanges.outOfScopeStates.reverted)}
                        </span>
                        {busy ? (
                          <Tooltip label={waitReason}>
                            <span className="inline-flex shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                disabled
                                aria-label={label}
                                aria-describedby={reasonId}
                                className={REV_AMBER_BTN_CLASS}
                              >
                                {t(($) => $.ai.turnChanges.keepAnyway)}
                              </Button>
                              <span id={reasonId} className="sr-only">{waitReason}</span>
                            </span>
                          </Tooltip>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled={blocked}
                            aria-busy={pendingHere || undefined}
                            aria-label={label}
                            className={REV_AMBER_BTN_CLASS}
                            onClick={() => {
                              if (pendingHere || !snapshotId) return;
                              if (item.unitId) {
                                void runChange(projectId, snapshotId, "redo", item.index, item.unitId);
                              } else {
                                void run(projectId, snapshotId, "redo", [item.index], item.index);
                              }
                            }}
                          >
                            {t(($) => $.ai.turnChanges.keepAnyway)}
                          </Button>
                        )}
                      </>
                    ) : (
                      <>
                        <span
                          data-testid="scope-item-state"
                          className={cn(MICRO_TAG_BASE, "text-muted-foreground")}
                        >
                          {t(($) => $.ai.turnChanges.outOfScopeStates.unavailable)}
                        </span>
                        <Tooltip label={unavailableReason}>
                          <span className="inline-flex shrink-0">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              disabled
                              aria-label={label}
                              aria-describedby={reasonId}
                              className={REV_AMBER_BTN_CLASS}
                            >
                              {t(($) => $.ai.turnChanges.keepAnyway)}
                            </Button>
                            <span id={reasonId} className="sr-only">{unavailableReason}</span>
                          </span>
                        </Tooltip>
                      </>
                    )}
                  </span>
                </div>
                {diffOpen ? (
                  <div
                    id={diffPanelId}
                    data-testid="scope-reverted-diff-panel"
                    className="rounded-[6px] border-[0.5px] border-[rgba(15,23,42,0.08)] bg-[var(--surface-card)] p-2 dark:border-[rgba(255,255,255,0.08)]"
                  >
                    {canSnapshotPreview && snapshotId && (review.previews[item.index] || review.loadingPreview === item.index || !hasInlineSnippet) ? (
                      <PreviewBody
                        file={matchedFile}
                        review={review}
                        reconciliation={reconciliation}
                        projectId={projectId}
                        snapshotId={snapshotId}
                        busy={busy}
                        controllable={!isCommitted}
                      />
                    ) : (
                      <section className="space-y-1 font-mono text-[0.6875rem]" aria-label={diffLabel}>
                        {item.before !== undefined ? (
                          <div className="rounded bg-[var(--diff-delete)]/40 px-1.5 py-0.5 text-foreground">
                            - {item.before}
                          </div>
                        ) : null}
                        {item.after !== undefined ? (
                          <div className="rounded bg-[var(--diff-insert)]/40 px-1.5 py-0.5 text-foreground">
                            + {item.after}
                          </div>
                        ) : null}
                      </section>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : revertedTotal > 0 ? (
        <p className="text-[0.6875rem] text-muted-foreground">
          {t(($) => $.ai.turnChanges.scopeReconciled, {
            files: reconciliation.revertedFiles,
            units: reconciliation.revertedUnits,
          })}
        </p>
      ) : null}
      {overflowCount > 0 ? (
        <button
          type="button"
          data-testid="scope-reverted-toggle"
          aria-expanded={showAll}
          aria-controls={listId}
          onClick={() => setShowAll((current) => !current)}
          className="-ml-1 rounded-[4px] px-1 py-0.5 text-[0.6875rem] font-medium tabular-nums text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
        >
          {showAll
            ? t(($) => $.ai.turnChanges.outOfScopeStates.showLess)
            : t(($) => $.ai.turnChanges.outOfScopeStates.showMore, { count: overflowCount })}
        </button>
      ) : null}
      {reconciliation.unresolved.length > 0 ? (
        <p data-testid="scope-unresolved" className="text-[0.6875rem] font-medium text-[var(--destructive-text)]">
          {t(($) => $.ai.turnChanges.outOfScopeUnresolved, { files: reconciliation.unresolved.join(", ") })}
        </p>
      ) : null}
    </section>
  );
}

function TurnFileList({
  id,
  buildId,
  projectId,
  changes,
  source,
  build,
  review,
  undoable,
  busy,
  onToggleBuild,
}: Readonly<{
  id: string;
  buildId: string;
  projectId: string;
  changes: ChatTurnChanges;
  source: readonly TurnChange[];
  build: readonly TurnChange[];
  review: TurnReview;
  undoable: boolean;
  busy: boolean;
  onToggleBuild: () => void;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const committed = changes.committed ?? {};
  const stateOf = (file: TurnChange): TurnFileState => review.states[file.index] ?? "applied";
  return (
    <div id={id} className="mt-1.5 space-y-1.5">
      {source.length > 0 ? (
        <ul className="divide-y divide-border/60">
          {source.map((file) => (
            <FileRow
              key={file.index}
              file={file}
              projectId={projectId}
              snapshotId={changes.snapshotId}
              review={review}
              reconciliation={changes.scopeReconciliation}
              state={stateOf(file)}
              commit={committed[file.path]}
              undoable={undoable}
              busy={busy}
            />
          ))}
        </ul>
      ) : null}
      {changes.moreFiles > 0 ? (
        <p>{t(($) => $.ai.turnChanges.moreFiles, { count: changes.moreFiles })}</p>
      ) : null}
      {changes.skipped.length > 0 ? (
        <p>{t(($) => $.ai.turnChanges.skipped, { count: changes.skipped.length })}</p>
      ) : null}
      {build.length > 0 ? (
        <div>
          <button
            type="button"
            aria-expanded={review.buildExpanded}
            aria-controls={buildId}
            onClick={onToggleBuild}
            className="flex items-center gap-1.5 rounded px-1 py-0.5 transition-colors hover:bg-accent focus-visible:bg-focus focus-visible:text-focus-foreground"
          >
            <ChevronRight strokeWidth={1.75}
              aria-hidden
              className={cn("size-3.5 shrink-0 transition-transform", review.buildExpanded && "rotate-90")}
            />
            {t(($) => $.ai.turnChanges.buildFiles)}
          </button>
          {review.buildExpanded ? (
            <ul id={buildId} className="pl-6">
              {build.map((file) => (
                <li key={file.index} className="truncate font-mono">
                  {file.path}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function TurnOutcomeMessages({ status, failed }: Readonly<{ status: string; failed: TurnAction | null }>) {
  const { t } = useTranslation(["common", "ai"]);
  return (
    <>
      <output aria-live="polite" className={cn("block", status ? "mt-1" : "sr-only")}>
        {status}
      </output>
      {failed ? (
        <p role="alert" className="mt-1 text-destructive">
          {failed === "undo" ? t(($) => $.ai.turnChanges.undoFailed) : t(($) => $.ai.turnChanges.redoFailed)}
        </p>
      ) : null}
    </>
  );
}

function CommitTurnForm({
  files,
  defaultMessage,
  onCommit,
  onClose,
}: Readonly<{
  files: readonly string[];
  defaultMessage: string;
  onCommit(paths: string[], message: string): Promise<void>;
  onClose(): void;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const [message, setMessage] = useState(defaultMessage);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(files));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fieldId = useId();
  const trimmed = message.trim();
  const valid = trimmed.length > 0 && trimmed.length <= 2000 && chosen.size > 0;
  return (
    <form
      data-testid="turn-changes-commit-form"
      aria-label={t(($) => $.ai.acp.commit.title)}
      className="mt-2 space-y-2 border-t pt-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || saving) return;
        setSaving(true);
        setError(null);
        void onCommit(files.filter((path) => chosen.has(path)), trimmed)
          .then(onClose)
          .catch((cause: unknown) => setError(describeError(cause)))
          .finally(() => setSaving(false));
      }}
    >
      <label htmlFor={`${fieldId}-message`} className="block space-y-1">
        <span className="font-medium text-foreground">{t(($) => $.ai.acp.commit.message)}</span>
        <Textarea
          id={`${fieldId}-message`}
          value={message}
          maxLength={2000}
          rows={2}
          className="min-h-0 text-xs"
          onChange={(event) => setMessage(event.target.value)}
        />
      </label>
      <fieldset className="space-y-1">
        <legend className="font-medium text-foreground">{t(($) => $.ai.acp.commit.files)}</legend>
        {files.map((path, index) => (
          <label key={path} htmlFor={`${fieldId}-file-${index}`} className="flex items-center gap-2">
            <Checkbox
              id={`${fieldId}-file-${index}`}
              checked={chosen.has(path)}
              onCheckedChange={(checked) => setChosen((current) => {
                const next = new Set(current);
                if (checked === true) next.add(path);
                else next.delete(path);
                return next;
              })}
            />
            <span className="min-w-0 truncate font-mono">{path}</span>
          </label>
        ))}
      </fieldset>
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" size="xs" disabled={!valid || saving}>{t(($) => $.ai.acp.commit.submit)}</Button>
        <Button type="button" size="xs" variant="ghost" onClick={onClose}>{t(($) => $.ai.acp.commit.cancel)}</Button>
      </div>
    </form>
  );
}

const UNKNOWN_CHANGES: ChatTurnChanges = { snapshotId: null, files: [], moreFiles: 0, skipped: [], overlapped: false, unavailable: null };

export function TurnChangesCard({
  projectId,
  changes: suppliedChanges,
  showUnavailable = false,
  className,
  onCommit,
  commitDefaultMessage = "",
  turnCompletedAt,
  turnFinishedRevision,
  hasDeclaredScope,
}: Readonly<{
  projectId: string;
  changes: ChatTurnChanges | null;
  showUnavailable?: boolean;
  className?: string;
  onCommit?: (paths: string[], message: string) => Promise<void>;
  commitDefaultMessage?: string;
  turnCompletedAt?: number | null;
  turnFinishedRevision?: number | null;
  hasDeclaredScope?: boolean;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const changes = suppliedChanges ?? UNKNOWN_CHANGES;
  const snapshotId = changes.snapshotId;
  const localKey = useId();
  const reviewKey = snapshotId ?? `local${localKey}`;
  const review = useTurnReviewStore((store) => turnReviewFor(store.reviews, reviewKey));
  const loadStatus = useTurnReviewStore((store) => store.loadStatus);
  const toggleExpanded = useTurnReviewStore((store) => store.toggleExpanded);
  const toggleBuild = useTurnReviewStore((store) => store.toggleBuild);
  const run = useTurnReviewStore((store) => store.run);
  const busy = useProjectAgentBusy(projectId);
  const compileStatus = useCompileStore((store) => store.status);
  const compileCheckpoint = useCompileStore((store) => store.lastCompileCheckpoint);
  const compiledSources = useCompileStore((store) => store.compiledSources);
  const recompile = useCompileStore((store) => store.recompile);
  const filesProjectId = useFilesStore((store) => store.projectId);
  const engineLoaded = useFilesStore((store) => store.engineLoaded);
  const engineError = useFilesStore((store) => store.engineError);
  const mainDoc = useFilesStore((store) => store.mainDoc);
  const analysisIdentity = useProjectAnalysisStore((store) => store.snapshot.identity);
  const currentProjectRevision =
    analysisIdentity.projectId === projectId ? analysisIdentity.projectRevision : null;
  const outOfScopeRef = useRef<HTMLElement | null>(null);
  const listId = useId();
  const buildId = useId();
  const hasFiles = changes.files.length + changes.moreFiles > 0;
  const hasScopeReconciliation = Boolean(
    changes.scopeReconciliation &&
      (changes.scopeReconciliation.revertedFiles + changes.scopeReconciliation.revertedUnits > 0 ||
        changes.scopeReconciliation.unresolved.length > 0),
  );
  const undoable = !!snapshotId && !changes.unavailable && !review.expired;
  const [committing, setCommitting] = useState(false);

  useEffect(() => {
    if ((hasFiles || hasScopeReconciliation) && snapshotId && !changes.unavailable) {
      void loadStatus(projectId, snapshotId);
    }
  }, [changes.unavailable, hasFiles, hasScopeReconciliation, loadStatus, projectId, snapshotId]);

  const source = useMemo(() => changes.files.filter((file) => !file.build), [changes.files]);
  const build = useMemo(() => changes.files.filter((file) => file.build), [changes.files]);
  const keptSourceFiles = useMemo(
    () => source.filter((file) => (review.states[file.index] ?? "applied") !== "undone"),
    [review.states, source],
  );
  const loadedChangeCount = useMemo(() => {
    if (keptSourceFiles.length === 0 || changes.moreFiles > 0) return null;
    let totalUnits = 0;
    for (const file of keptSourceFiles) {
      const preview = review.previews[file.index];
      if (!preview || preview.units.length === 0) return null;
      for (const unit of preview.units) {
        const unitState = review.unitStates[changeKey(file.index, unit.id)] ?? unit.state;
        if (unitState !== "undone") totalUnits += 1;
      }
    }
    return totalUnits > 0 ? totalUnits : null;
  }, [changes.moreFiles, keptSourceFiles, review.previews, review.unitStates]);

  const compileAvailable =
    compileStatus !== "unavailable" &&
    (filesProjectId !== projectId || (engineLoaded && engineError === null));

  const summaryModel = useMemo(() => {
    // Touch compiledSources and mainDoc so freshness recomputes whenever compile output or mainDoc changes.
    void compiledSources;
    void mainDoc;
    return deriveTurnHonestSummary({
      projectId,
      changesKnown: suppliedChanges !== null && !changes.unavailable,
      turnCompletedAt: turnCompletedAt !== undefined ? turnCompletedAt : changes.completedAt,
      turnFinishedRevision: turnFinishedRevision !== undefined ? turnFinishedRevision : changes.finishedRevision,
      keptSourcePaths: keptSourceFiles.map((file) => file.path),
      moreSourceFiles: changes.moreFiles,
      loadedChangeCount,
      buildOnly: source.length === 0 && build.length > 0 && !hasScopeReconciliation,
      scopeReconciliation: changes.scopeReconciliation,
      hasDeclaredScope: hasDeclaredScope ?? Boolean(changes.hasDeclaredScope || changes.scopeReconciliation),
      compileStatus,
      compileCheckpoint,
      currentProjectRevision,
      compileAvailable,
      agentBusy: busy,
      isCheckpointCurrent: isCompileCheckpointCurrent,
    });
  }, [
    build.length,
    busy,
    changes.completedAt,
    changes.finishedRevision,
    changes.hasDeclaredScope,
    changes.moreFiles,
    changes.scopeReconciliation,
    changes.unavailable,
    compileAvailable,
    compileCheckpoint,
    compileStatus,
    compiledSources,
    currentProjectRevision,
    hasDeclaredScope,
    hasScopeReconciliation,
    keptSourceFiles,
    loadedChangeCount,
    mainDoc,
    projectId,
    source.length,
    turnCompletedAt,
    turnFinishedRevision,
    suppliedChanges,
  ]);

  const header = headerActionFor(changes, source, review.states, undoable);
  const totals = lineTotals(source);
  const status = outcomeText(review.outcome);
  const failed = review.outcome?.failed ? review.outcome.action : null;
  const pendingAll = review.pending === "all";
  const committable = onCommit
    ? source
        .filter((file) => !changes.committed?.[file.path] && (review.states[file.index] ?? "applied") !== "undone")
        .map((file) => file.path)
    : [];
  const hasNotes =
    Boolean(showUnavailable && changes.unavailable) ||
    Boolean(changes.snapshotId && review.expired) ||
    Boolean(undoable && changes.overlapped);
  const hasBody =
    (committing && Boolean(onCommit) && committable.length > 0) ||
    hasNotes ||
    review.expanded ||
    Boolean(status) ||
    Boolean(failed);

  const locateOutOfScope = () => {
    const element = outOfScopeRef.current;
    if (!element) return;
    element.scrollIntoView?.({ block: "nearest" });
    element.focus({ preventScroll: true });
  };

  return (
    <fieldset
      data-testid="turn-changes"
      data-tour="ai-turn-changes"
      aria-label={t(($) => $.ai.turnChanges.ariaLabel)}
      className={cn(
        "min-w-0 overflow-hidden rounded-[9px] border-[0.5px] border-[rgba(15,23,42,0.07)] bg-[#F8F9FB] text-[0.7rem] text-muted-foreground dark:border-[rgba(255,255,255,0.07)] dark:bg-[#191C22]",
        className,
      )}
    >
      {hasScopeReconciliation && changes.scopeReconciliation ? (
        <OutOfScopeReport
          sectionRef={outOfScopeRef}
          projectId={projectId}
          snapshotId={changes.snapshotId}
          files={changes.files}
          reconciliation={changes.scopeReconciliation}
          committed={changes.committed ?? {}}
          review={review}
          undoable={undoable}
          busy={busy}
        />
      ) : null}
      <TurnHonestSummary
        model={summaryModel}
        className={cn(!hasBody && "border-b-0")}
        lineTotals={totals ? <LineCounts added={totals.added} removed={totals.removed} /> : null}
        onCompile={() => void recompile()}
        onLocateOutOfScope={locateOutOfScope}
        actions={
          <>
            <TrackPermissionBadge permission="structure" />
            {hasFiles ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-expanded={review.expanded}
                aria-controls={listId}
                onClick={() => {
                  if (!review.expanded && undoable && snapshotId) void loadStatus(projectId, snapshotId, true);
                  toggleExpanded(reviewKey);
                }}
              >
                {t(($) => $.ai.turnChanges.review)}
              </Button>
              {header ? (
                <HeaderActionButton
                  action={header.action}
                  busy={busy}
                  pending={review.pending}
                  onRun={() => {
                    if (!snapshotId || pendingAll) return;
                    void run(projectId, snapshotId, header.action, header.indices, "all");
                  }}
                />
              ) : null}
              {committable.length > 0 && !committing ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  data-testid="turn-changes-commit"
                  disabled={busy}
                  onClick={() => setCommitting(true)}
                >
                  <GitCommitHorizontal className="size-3.5" strokeWidth={1.75} />
                  {t(($) => $.ai.acp.commit.button)}
                </Button>
              ) : null}
            </>
          ) : null}
          </>
        }
      />
      <div className={cn(hasBody && "px-2.5 py-1.5")}>
        {committing && onCommit && committable.length > 0 ? (
          <CommitTurnForm
            files={committable}
            defaultMessage={commitDefaultMessage}
            onCommit={onCommit}
            onClose={() => setCommitting(false)}
          />
        ) : null}
        <TurnNotes changes={changes} showUnavailable={showUnavailable} expired={review.expired} undoable={undoable} />
        {review.expanded ? (
          <TurnFileList
            id={listId}
            buildId={buildId}
            projectId={projectId}
            changes={changes}
            source={source}
            build={build}
            review={review}
            undoable={undoable}
            busy={busy}
            onToggleBuild={() => toggleBuild(reviewKey)}
          />
        ) : null}
        <TurnOutcomeMessages status={status} failed={failed} />
      </div>
    </fieldset>
  );
}
