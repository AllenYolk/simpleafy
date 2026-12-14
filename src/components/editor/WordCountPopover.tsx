import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectInfoSnapshot } from "@/components/editor/project-info-data";
import { documentStats } from "@/lib/document-stats";
import { formatNumber } from "@/lib/intl";
import { basename } from "@/lib/path-utils";
import { cn } from "@/lib/utils";
import { useFilesStore } from "@/store/files";

type StatsScope = "document" | "current";

function SectionLabel({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <p className="px-0.5 pb-1 pt-3 text-[0.625rem] font-medium uppercase tracking-[0.08em] text-muted-foreground/70 first:pt-0">
      {children}
    </p>
  );
}

function StatRow({
  label,
  value,
  indent,
}: Readonly<{
  label: string;
  value: number;
  indent?: boolean;
}>) {
  return (
    <div className="flex items-center justify-between gap-3 py-1 text-xs">
      <span
        className={cn(
          "truncate text-muted-foreground",
          indent && "pl-3 text-muted-foreground/80",
        )}
      >
        {label}
      </span>
      <span className="shrink-0 font-mono text-xs tabular-nums text-foreground">
        {formatNumber(value)}
      </span>
    </div>
  );
}

interface WordCountPopoverProps {
  snapshot: ProjectInfoSnapshot | null;
  selectionWords: number | null;
  activePath: string | null;
}

export function WordCountPopover({
  snapshot,
  selectionWords,
  activePath,
}: Readonly<WordCountPopoverProps>) {
  const { t } = useTranslation(["editor"]);
  const [scope, setScope] = useState<StatsScope>("document");
  const activeFileEntry = useMemo(() => {
    if (!snapshot || !activePath) return null;
    return snapshot.files.find((entry) => entry.path === activePath) ?? null;
  }, [snapshot, activePath]);

  const canCompareCurrentFile = Boolean(
    snapshot &&
      activePath &&
      (snapshot.fileCount > 1 || activePath !== snapshot.root),
  );
  const effectiveScope: StatsScope = canCompareCurrentFile ? scope : "document";

  const activeFileContent = useFilesStore((s) =>
    effectiveScope === "current" && !activeFileEntry && activePath ? (s.files[activePath]?.content ?? null) : null,
  );
  const displayedStats = useMemo(() => {
    if (!snapshot) return null;
    if (effectiveScope === "document") return snapshot.stats;
    if (activeFileEntry) return activeFileEntry.stats;
    if (activeFileContent !== null) return documentStats(activeFileContent);
    return snapshot.stats;
  }, [snapshot, effectiveScope, activeFileEntry, activeFileContent]);

  let scopeSummary: string;
  if (!snapshot) {
    scopeSummary = t(($) => $.editor.projectInfo.counting);
  } else if (effectiveScope === "current" && activePath) {
    scopeSummary = t(($) => $.editor.wordCountBar.currentFileSummary, {
      file: activePath,
    });
  } else if (snapshot.fileCount > 1) {
    scopeSummary = t(($) => $.editor.projectInfo.fileSummary, {
      count: snapshot.fileCount,
      root: basename(snapshot.root),
    });
  } else {
    scopeSummary = basename(snapshot.root);
  }

  return (
    <div data-testid="word-count-popover">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">
            {t(($) => $.editor.wordCountBar.popoverTitle)}
          </p>
          <p
            data-testid="word-count-scope-summary"
            className="mt-0.5 truncate text-xs text-muted-foreground"
          >
            {scopeSummary}
          </p>
        </div>
      </div>

      {canCompareCurrentFile ? (
        <div
          role="tablist"
          aria-label={t(($) => $.editor.wordCountBar.popoverTitle)}
          className="mt-2 inline-flex w-full items-center gap-0.5 rounded-md bg-muted/60 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={effectiveScope === "document"}
            onClick={() => setScope("document")}
            className={cn(
              "flex-1 rounded px-2 py-1 text-xs font-medium transition-colors",
              effectiveScope === "document"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(($) => $.editor.wordCountBar.scopeDocument)}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveScope === "current"}
            onClick={() => setScope("current")}
            className={cn(
              "flex-1 rounded px-2 py-1 text-xs font-medium transition-colors",
              effectiveScope === "current"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(($) => $.editor.wordCountBar.scopeCurrentFile)}
          </button>
        </div>
      ) : null}

      {displayedStats && snapshot ? (
        <>
          <SectionLabel>{t(($) => $.editor.projectInfo.document)}</SectionLabel>
          <div className="divide-y divide-border/60">
            {selectionWords !== null ? (
              <StatRow
                label={t(($) => $.editor.projectInfo.selection)}
                value={selectionWords}
              />
            ) : null}
            <StatRow
              label={t(($) => $.editor.projectInfo.words)}
              value={displayedStats.words}
            />
            <StatRow
              label={t(($) => $.editor.projectInfo.characters)}
              value={displayedStats.characters}
            />
            <StatRow
              label={t(($) => $.editor.projectInfo.lines)}
              value={displayedStats.lines}
            />
          </div>

          <SectionLabel>{t(($) => $.editor.wordCountBar.structure)}</SectionLabel>
          <div className="divide-y divide-border/60">
            <StatRow
              indent
              label={t(($) => $.editor.projectInfo.inText)}
              value={displayedStats.wordsInText}
            />
            <StatRow
              indent
              label={t(($) => $.editor.projectInfo.inHeaders)}
              value={displayedStats.wordsInHeaders}
            />
            <StatRow
              indent
              label={t(($) => $.editor.projectInfo.outsideText)}
              value={displayedStats.wordsOutsideText}
            />
            <StatRow
              label={t(($) => $.editor.projectInfo.headers)}
              value={displayedStats.headers}
            />
            <StatRow
              label={t(($) => $.editor.projectInfo.figures)}
              value={displayedStats.figures}
            />
            <StatRow
              label={t(($) => $.editor.projectInfo.mathInline)}
              value={displayedStats.mathInline}
            />
            <StatRow
              label={t(($) => $.editor.projectInfo.mathDisplayed)}
              value={displayedStats.mathDisplayed}
            />
          </div>

          {snapshot.files.length > 1 ? (
            <>
              <SectionLabel>{t(($) => $.editor.wordCountBar.byFile)}</SectionLabel>
              <div
                data-testid="word-count-files"
                className="max-h-36 divide-y divide-border/60 overflow-y-auto"
              >
                {snapshot.files.map((entry) => {
                  const isActive = entry.path === activePath;
                  return (
                    <div
                      key={entry.path}
                      className={cn(
                        "flex items-center justify-between gap-3 py-1 text-xs",
                        isActive ? "font-medium text-foreground" : "text-muted-foreground",
                      )}
                    >
                      <span className="truncate">{entry.path}</span>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-foreground">
                        {formatNumber(entry.stats.words)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : null}

          {snapshot.unreadable.length > 0 ? (
            <p className="pt-2 text-[0.625rem] leading-relaxed text-amber-600 dark:text-amber-400">
              {t(($) => $.editor.projectInfo.unreadable, {
                count: snapshot.unreadable.length,
              })}
            </p>
          ) : null}
        </>
      ) : (
        <div className="py-6 text-center text-xs text-muted-foreground/70">
          {t(($) => $.editor.projectInfo.countingDocument)}
        </div>
      )}
    </div>
  );
}
