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
  const cachedWords = useManuscriptMetaStore((s) =>
    projectId ? (s.byProject[projectId]?.wordCount?.words ?? null) : null,
  );

  const [result, setResult] = useState<ProjectInfoSnapshot | "failed" | null>(null);
  const snapshot = result === "failed" ? null : result;
  const [selectionWords, setSelectionWords] = useState<number | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);

  const requestSeq = useRef(0);
  const docTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const selectionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const refresh = useCallback(() => {
    clearTimeout(docTimer.current);
    docTimer.current = undefined;
    const seq = ++requestSeq.current;
    const isCurrent = () => {
      const files = useFilesStore.getState();
      return seq === requestSeq.current && files.projectId === projectId &&
        files.mainDoc === mainDoc && files.activePath === activePath;
    };
    void collectProjectInfo({ shouldCommit: isCurrent })
      .then((next) => {
        if (isCurrent()) setResult(next);
      })
      .catch(() => {
        if (isCurrent()) setResult((previous) => previous ?? "failed");
      });
  }, [projectId, mainDoc, activePath]);

  const syncSelection = useCallback(() => {
    clearTimeout(selectionTimer.current);
    const selected = activeSelectionText();
    setSelectionWords(selected === null ? null : countWords(selected).words);
  }, []);

  useEffect(() => {
    setResult(null);
    syncSelection();
    refresh();

    const scheduleRefresh = () => {
      // An edit invalidates pending results before the next request starts.
      requestSeq.current++;
      clearTimeout(docTimer.current);
      docTimer.current = setTimeout(refresh, DOCUMENT_STATS_DEBOUNCE_MS);
    };
    const unsubscribeFiles = useFilesStore.subscribe((files, previous) => {
      if (
        files.docVersion !== previous.docVersion ||
        (activePath && files.files[activePath]?.edits !== previous.files[activePath]?.edits)
      ) scheduleRefresh();
    });
    const unsubscribeDoc = subscribeEditorDocChange(scheduleRefresh);
    const unsubscribeSelection = subscribeEditorSelection(() => {
      clearTimeout(selectionTimer.current);
      if (activeSelectionText() === null) setSelectionWords(null);
      else selectionTimer.current = setTimeout(syncSelection, SELECTION_DEBOUNCE_MS);
    });
    return () => {
      unsubscribeFiles();
      unsubscribeDoc();
      unsubscribeSelection();
      requestSeq.current++;
      clearTimeout(docTimer.current);
      clearTimeout(selectionTimer.current);
    };
  }, [activePath, refresh, syncSelection]);

  const handleOpenChange = (open: boolean) => {
    setPopoverOpen(open);
    if (!open) return;
    syncSelection();
    if (docTimer.current !== undefined || snapshot === null) refresh();
  };

  const totalWords = snapshot?.stats.words ?? cachedWords;

  let label: string;
  if (totalWords === null) {
    label = result === "failed" ? "—" : t(($) => $.editor.projectInfo.counting);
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
        {result === "failed" ? (
          <p role="alert" className="text-xs">{t(($) => $.editor.projectInfo.readFailed)}</p>
        ) : (
          <WordCountPopover
            snapshot={snapshot}
            selectionWords={selectionWords}
            activePath={activePath}
          />
        )}
      </Popover>
    </div>
  );
}
