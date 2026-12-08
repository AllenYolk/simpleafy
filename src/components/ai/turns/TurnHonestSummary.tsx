import { useId, useMemo, useState, type ReactNode } from "react";
import { Check, ShieldOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { TurnHonestSummaryModel } from "./turn-honest-summary";

const VISIBLE_UNVERIFIED_LIMIT = 2;

function basenameOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash >= 0 ? path.slice(slash + 1) : path;
}

function compactTailLabels(paths: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const base = basenameOf(path);
    counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  return paths.map((path) => {
    const base = basenameOf(path);
    if ((counts.get(base) ?? 0) <= 1) return base;
    const parts = path.split("/");
    return parts.length >= 2 ? parts.slice(-2).join("/") : path;
  });
}

export interface TurnHonestSummaryProps {
  model: TurnHonestSummaryModel;
  lineTotals?: ReactNode;
  actions?: ReactNode;
  onCompile?: () => void;
  onLocateOutOfScope?: () => void;
  className?: string;
}

export function TurnHonestSummary({
  model,
  lineTotals,
  actions,
  onCompile,
  onLocateOutOfScope,
  className,
}: Readonly<TurnHonestSummaryProps>) {
  const { t } = useTranslation(["common", "ai"]);
  const [pathsExpanded, setPathsExpanded] = useState(false);
  const pathsListId = useId();

  const keptSummaryText = (() => {
    if (model.keptFileCount === null) return t(($) => $.ai.timeline.changesUnknown);
    if (model.keptFileCount === 0) {
      return model.buildOnly
        ? t(($) => $.ai.turnChanges.buildOnly)
        : t(($) => $.ai.turnChanges.honestSummary.zeroKept);
    }
    if (model.loadedChangeCount !== null) {
      return `${t(($) => $.ai.turnChanges.honestSummary.changesCount, { count: model.loadedChangeCount })} · ${t(($) => $.ai.turnChanges.honestSummary.filesCount, { count: model.keptFileCount })}`;
    }
    return t(($) => $.ai.turnChanges.honestSummary.filesChanged, { count: model.keptFileCount });
  })();

  const visiblePaths = model.unverifiedPaths.slice(0, VISIBLE_UNVERIFIED_LIMIT);
  const visiblePathSummary = useMemo(() => compactTailLabels(visiblePaths).join(", "), [visiblePaths]);
  const visiblePathTooltip = useMemo(() => visiblePaths.join(", "), [visiblePaths]);
  const hasNestedVisiblePath = visiblePaths.some((path) => path.includes("/"));
  const hiddenPathsCount =
    Math.max(0, model.unverifiedPaths.length - VISIBLE_UNVERIFIED_LIMIT) + model.moreUnverifiedCount;

  const compileButton = model.showCompileAction && onCompile ? (
    model.compileActionDisabled ? (
      <Tooltip label={t(($) => $.ai.turnChanges.honestSummary.waitingForTurn)}>
        <span className="inline-flex shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled
            data-testid="honest-summary-compile"
            className="h-6 shrink-0 rounded-[4px] px-2 text-xs font-medium"
          >
            {t(($) => $.ai.turnChanges.honestSummary.compileAction)}
          </Button>
        </span>
      </Tooltip>
    ) : (
      <Button
        type="button"
        variant="ghost"
        size="xs"
        data-testid="honest-summary-compile"
        onClick={onCompile}
        className="h-6 shrink-0 rounded-[4px] px-2 text-xs font-medium text-foreground"
      >
        {t(($) => $.ai.turnChanges.honestSummary.compileAction)}
      </Button>
    )
  ) : null;

  const unverifiedInlineText = visiblePaths.length > 0 ? (
    hasNestedVisiblePath ? (
      <Tooltip label={visiblePathTooltip} className="min-w-0 overflow-hidden">
        <span className="block truncate font-mono text-foreground">{visiblePathSummary}</span>
      </Tooltip>
    ) : (
      <span className="min-w-0 truncate font-mono text-foreground">{visiblePathSummary}</span>
    )
  ) : (
    <span className="min-w-0 truncate text-foreground">
      {t(($) => $.ai.turnChanges.honestSummary.unverifiedFallback)}
    </span>
  );

  return (
    <div
      data-testid="turn-honest-summary"
      className={cn("border-b border-border px-2.5 py-2 text-xs text-muted-foreground", className)}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="font-medium tabular-nums text-foreground" data-testid="honest-summary-kept">
            {keptSummaryText}
          </span>
          {lineTotals}
          {model.scopeStatus.kind === "out_of_scope" ? (
            <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span aria-hidden className="text-muted-foreground/50">·</span>
              {model.scopeStatus.revertedCount > 0 ? (
                <button
                  type="button"
                  data-testid="honest-summary-out-of-scope"
                  onClick={onLocateOutOfScope}
                  className="inline-flex items-center gap-1 rounded-[4px] px-1 py-0.5 font-medium tabular-nums text-[var(--signal)] transition-colors hover:bg-muted/70 focus-visible:bg-focus focus-visible:text-focus-foreground"
                >
                  <ShieldOff aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
                  <span>
                    {t(($) => $.ai.turnChanges.honestSummary.outOfScopeReverted, {
                      count: model.scopeStatus.revertedCount,
                    })}
                  </span>
                </button>
              ) : null}
              {model.scopeStatus.unresolvedCount > 0 ? (
                <span
                  data-testid="honest-summary-unresolved"
                  className="font-medium tabular-nums text-[var(--destructive-text)]"
                >
                  {t(($) => $.ai.turnChanges.honestSummary.outOfScopeUnresolved, {
                    count: model.scopeStatus.unresolvedCount,
                  })}
                </span>
              ) : null}
            </span>
          ) : model.scopeStatus.kind === "in_scope" ? (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums text-muted-foreground" data-testid="honest-summary-scope">
              <span aria-hidden className="text-muted-foreground/50">·</span>
              <span>{t(($) => $.ai.turnChanges.honestSummary.zeroOutOfScope)}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted-foreground" data-testid="honest-summary-scope">
              <span aria-hidden className="text-muted-foreground/50">·</span>
              <span>{t(($) => $.ai.turnChanges.honestSummary.projectScope)}</span>
            </span>
          )}
        </div>
        {actions ? <span className="ml-auto flex max-w-full shrink-0 flex-wrap items-center gap-1">{actions}</span> : null}
      </div>

      <div className="mt-1.5 flex min-w-0 items-center gap-2" data-testid="honest-summary-compile-row">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {model.compileVerification === "no_source_changes" ? (
            <span className="truncate text-muted-foreground">
              {t(($) => $.ai.turnChanges.honestSummary.noSourceChanges)}
            </span>
          ) : model.compileVerification === "compiling" ? (
            <span className="truncate text-muted-foreground">
              {t(($) => $.ai.turnChanges.honestSummary.compiling)}
            </span>
          ) : model.compileVerification === "failed" ? (
            <span className="truncate font-medium text-[var(--destructive-text)]">
              {t(($) => $.ai.turnChanges.honestSummary.compileFailed)}
            </span>
          ) : model.compileVerification === "unavailable" ? (
            <span className="truncate text-muted-foreground">
              {t(($) => $.ai.turnChanges.honestSummary.compileUnavailable)}
            </span>
          ) : model.compileVerification === "verified" ? (
            <span className="inline-flex min-w-0 items-center gap-1 text-foreground">
              <Check aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{t(($) => $.ai.turnChanges.honestSummary.compileVerified)}</span>
            </span>
          ) : (
            <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
              <span className="shrink-0 text-muted-foreground">
                {model.compileVerification === "unverified"
                  ? t(($) => $.ai.turnChanges.honestSummary.unverifiedPrefix)
                  : t(($) => $.ai.turnChanges.honestSummary.uncompiledPrefix)}
              </span>
              {unverifiedInlineText}
              {hiddenPathsCount > 0 ? (
                <button
                  type="button"
                  data-testid="honest-summary-more-files"
                  aria-expanded={pathsExpanded}
                  aria-controls={pathsListId}
                  onClick={() => setPathsExpanded((open) => !open)}
                  className="shrink-0 rounded-[4px] px-1 py-0.5 text-[0.6875rem] font-medium tabular-nums text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
                >
                  {t(($) => $.ai.turnChanges.honestSummary.moreFiles, { count: hiddenPathsCount })}
                </button>
              ) : null}
            </div>
          )}
        </div>
        {compileButton}
      </div>

      {pathsExpanded && hiddenPathsCount > 0 ? (
        <ul
          id={pathsListId}
          data-testid="honest-summary-unverified-list"
          aria-label={t(($) => $.ai.turnChanges.honestSummary.unverifiedFilesLabel)}
          className="mt-1.5 space-y-0.5 border-t border-border/60 pt-1.5 pl-2"
        >
          {model.unverifiedPaths.map((path) => (
            <li key={path} className="truncate font-mono text-[0.6875rem] text-foreground">
              {path}
            </li>
          ))}
          {model.moreUnverifiedCount > 0 ? (
            <li className="text-[0.6875rem] tabular-nums text-muted-foreground">
              {t(($) => $.ai.turnChanges.moreFiles, { count: model.moreUnverifiedCount })}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
