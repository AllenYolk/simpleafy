import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Popover } from "@/components/ui/popover";
import {
  collectProjectInfo,
  type ProjectInfoSnapshot,
} from "@/components/editor/project-info-data";
import { WordCountPopover } from "@/components/editor/WordCountPopover";
import {
  subscribeEditorDocChange,
  subscribeEditorSelection,
} from "@/components/editor/cm/cursor-signal";
import { activeSelectionText } from "@/components/editor/selection-text";
import { formatNumber } from "@/lib/intl";
import { countWords } from "@/lib/wordcount";
import { useFilesStore } from "@/store/files";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";

export const DOCUMENT_STATS_DEBOUNCE_MS = 400;
export const SELECTION_DEBOUNCE_MS = 120;

export function EditorWordCountBar() {
  const { t } = useTranslation(["editor"]);
  const projectId = useFilesStore((s) => s.projectId);
  const mainDoc = useFilesStore((s) => s.mainDoc);
  const activePath = useFilesStore((s) => s.activePath);
  const docVersion = useFilesStore((s) => s.docVersion);
  const activeEdits = useFilesStore((s) =>
    s.activePath ? (s.files[s.activePath]?.edits ?? 0) : 0,
  );
  const cachedWords = useManuscriptMetaStore((s) =>
    projectId ? (s.byProject[projectId]?.wordCount?.words ?? null) : null,
  );

  const [snapshot, setSnapshot] = useState<ProjectInfoSnapshot | null>(null);
  const [selectionWords, setSelectionWords] = useState<number | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);

  const aliveRef = useRef(true);
  const requestSeqRef = useRef(0);
  const docTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMountedContextRef = useRef(false);

  const clearDocTimer = useCallback(() => {
    if (docTimerRef.current !== null) {
      clearTimeout(docTimerRef.current);
      docTimerRef.current = null;
    }
  }, []);

  const clearSelectionTimer = useCallback(() => {
    if (selectionTimerRef.current !== null) {
      clearTimeout(selectionTimerRef.current);
      selectionTimerRef.current = null;
    }
  }, []);

  const runRefresh = useCallback(() => {
    clearDocTimer();
    const seq = ++requestSeqRef.current;
    const expectedProjectId = useFilesStore.getState().projectId;
    const isCurrent = () =>
      aliveRef.current &&
      requestSeqRef.current === seq &&
      useFilesStore.getState().projectId === expectedProjectId;

    void Promise.resolve(
      collectProjectInfo({ shouldCommit: isCurrent }),
    )
      .then((next) => {
        if (!next || !isCurrent()) return;
        setSnapshot(next);
      })
      .catch(() => {
        // Keep last valid counts on transient failure.
      });
  }, [clearDocTimer]);

  const scheduleDocRefresh = useCallback(() => {
    // Invalidate any in-flight request started before this edit so a slow response cannot overwrite newer text.
    requestSeqRef.current++;
    clearDocTimer();
    docTimerRef.current = setTimeout(() => {
      docTimerRef.current = null;
      runRefresh();
    }, DOCUMENT_STATS_DEBOUNCE_MS);
  }, [clearDocTimer, runRefresh]);

  const syncSelectionNow = useCallback(() => {
    clearSelectionTimer();
    const selected = activeSelectionText();
    setSelectionWords(selected === null ? null : countWords(selected).words);
  }, [clearSelectionTimer]);

  const scheduleSelectionRefresh = useCallback(() => {
    const selected = activeSelectionText();
    if (selected === null) {
      clearSelectionTimer();
      setSelectionWords(null);
      return;
    }
    clearSelectionTimer();
    selectionTimerRef.current = setTimeout(() => {
      selectionTimerRef.current = null;
      if (!aliveRef.current) return;
      const latest = activeSelectionText();
      setSelectionWords(latest === null ? null : countWords(latest).words);
    }, SELECTION_DEBOUNCE_MS);
  }, [clearSelectionTimer]);

  // Lifecycle cleanup
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      requestSeqRef.current++;
      clearDocTimer();
      clearSelectionTimer();
    };
  }, [clearDocTimer, clearSelectionTimer]);

  // Immediate refresh on mount or when project / mainDoc / activePath changes
  // biome-ignore lint/correctness/useExhaustiveDependencies: mainDoc and activePath intentionally trigger a fresh count.
  useEffect(() => {
    hasMountedContextRef.current = false;
    setSnapshot(null);
    syncSelectionNow();
    runRefresh();
  }, [projectId, mainDoc, activePath, runRefresh, syncSelectionNow]);

  // Debounced refresh when store document version or active file edits change
  // biome-ignore lint/correctness/useExhaustiveDependencies: docVersion and activeEdits intentionally schedule a debounced recount.
  useEffect(() => {
    if (!hasMountedContextRef.current) {
      hasMountedContextRef.current = true;
      return;
    }
    scheduleDocRefresh();
  }, [docVersion, activeEdits, scheduleDocRefresh]);

  // Subscribe to CodeMirror document changes (debounced) and selection changes (light-debounced)
  useEffect(() => {
    const unsubDoc = subscribeEditorDocChange(() => {
      scheduleDocRefresh();
    });
    const unsubSel = subscribeEditorSelection(() => {
      scheduleSelectionRefresh();
    });
    return () => {
      unsubDoc();
      unsubSel();
    };
  }, [scheduleDocRefresh, scheduleSelectionRefresh]);

  const handleOpenChange = useCallback(
    (open: boolean) => {
      setPopoverOpen(open);
      if (open) {
        syncSelectionNow();
        if (docTimerRef.current !== null || snapshot === null) {
          runRefresh();
        }
      }
    },
    [runRefresh, snapshot, syncSelectionNow],
  );

  const totalWords = snapshot?.stats.words ?? cachedWords;

  let label: string;
  if (totalWords === null) {
    label = t(($) => $.editor.projectInfo.counting);
  } else if (selectionWords !== null) {
    label = t(($) => $.editor.wordCountBar.selectionAndTotal, {
      count: totalWords,
      selection: formatNumber(selectionWords),
      total: formatNumber(totalWords),
    });
  } else {
    label = t(($) => $.editor.wordCountBar.words, {
      count: totalWords,
      formatted: formatNumber(totalWords),
    });
  }

  return (
    <div
      data-testid="editor-word-count-bar"
      className="flex h-7 shrink-0 items-center justify-end border-t border-border/60 bg-[var(--surface-card)] px-3"
    >
      <Popover
        open={popoverOpen}
        onOpenChange={handleOpenChange}
        side="top"
        align="right"
        closeOnClick={false}
        ariaLabel={t(($) => $.editor.wordCountBar.triggerAria)}
        contentAriaLabel={t(($) => $.editor.wordCountBar.popoverTitle)}
        className="w-68 p-3"
        triggerClassName="h-5 px-1.5 text-xs font-normal tabular-nums text-muted-foreground hover:text-foreground"
        trigger={
          <span data-testid="editor-word-count-label" className="tabular-nums">
            {label}
          </span>
        }
      >
        <WordCountPopover
          snapshot={snapshot}
          selectionWords={selectionWords}
          activePath={activePath}
        />
      </Popover>
    </div>
  );
}
