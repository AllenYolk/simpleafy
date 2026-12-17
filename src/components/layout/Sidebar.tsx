import { memo, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { lazy } from "@/lib/preloadable";
import { useTranslation } from "react-i18next";
import { FileText, Link2, Search } from "lucide-react";
import { useFilesStore } from "@/store/files";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";
import { useProjectAnalysisStore } from "@/store/project-analysis";
import { useSettingsStore } from "@/store/settings";
import { useAiEnabled } from "@/store/ai-gate";
import { formatNumber } from "@/lib/intl";
import type { SearchHit, TextSearchHit } from "@/lib/tauri";
import { useSearchModeStore } from "@/store/search-modes";
import { Highlighted } from "@/components/ui/highlighted";
import { SearchModeMenu } from "@/components/ui/search-mode-menu";
import { useDocSearch } from "@/hooks/use-doc-search";
import { invalidPattern, matchColumns, textSearchTruncated } from "@/lib/text-search-query";
import { useScrollMemory } from "@/hooks/use-scroll-memory";
import { useScrollTopOnChange } from "@/hooks/use-scroll-top-on-change";
import { useSidebarViewMemory } from "@/hooks/use-sidebar-view-memory";
import { readSidebarView } from "@/store/sidebar-view-state";
import { gotoLine } from "@/components/editor/cm/controller";
import { registry } from "@simpleafy/registry";
import { FileTree } from "@/components/files/FileTree";
import { SidebarViews } from "@/components/layout/WorkspaceControls";
import { SidebarPanelHeader } from "@/components/layout/SidebarSection";
import { SidebarSectionStack, type StackSection } from "@/components/layout/SidebarSectionStack";
import { objectKey } from "@/lib/react-key";
import { basename } from "@/lib/path-utils";
import { cn } from "@/lib/utils";
import { useInitialFocus } from "@/components/ui/use-initial-focus";
import { Input, SEARCH_INPUT } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useSectionOrder } from "./section-order";

const DocumentOutline = lazy(() =>
  import("@/components/layout/DocumentOutline").then((module) => ({
    default: memo(module.DocumentOutline),
  })), { warm: true });

const SourceTree = memo(FileTree);

const EXPLORER_GROUP_ID = "sidebar-explorer-sections-v3";

export function ProjectSearch() {
  const { t } = useTranslation(["shell", "common"]);
  const projectId = useFilesStore((s) => s.projectId);
  const openFile = useFilesStore((s) => s.openFile);
  const [remembered] = useState(() => readSidebarView(projectId, "search"));
  const [q, setQ] = useState(remembered?.query ?? "");
  const [queryEdits, setQueryEdits] = useState(0);
  const mode = useSearchModeStore((state) => state.files);
  const { hits, loading, term, error } = useDocSearch(q, { projectId, mode });
  const patternError = invalidPattern(error);
  const truncated = textSearchTruncated(q.trim(), false);
  const searchInputRef = useInitialFocus<HTMLInputElement>();
  const resultsRef = useScrollTopOnChange(queryEdits);
  const settled = useRef<{ term: string; hits: readonly SearchHit[] } | null>(
    remembered?.term ? remembered : null,
  );
  if (!loading) settled.current = term ? { term, hits } : null;
  const shownHits =
    loading && settled.current?.term === term ? settled.current.hits : hits;
  useSidebarViewMemory(projectId, "search", {
    query: q,
    term: settled.current?.term ?? "",
    hits: settled.current?.hits ?? [],
  });
  useScrollMemory({ scrollRef: resultsRef, projectId, slot: "search" });
  const previousProjectId = useRef(projectId);
  useEffect(() => {
    if (previousProjectId.current === projectId) return;
    previousProjectId.current = projectId;
    const next = readSidebarView(projectId, "search");
    settled.current = next?.term ? next : null;
    setQ(next?.query ?? "");
  }, [projectId]);

  const open = async (hit: SearchHit) => {
    useSettingsStore.getState().revealEditor();
    await openFile(hit.path);
    if (hit.line > 0) window.setTimeout(() => gotoLine(hit.line, ...matchColumns(hit)), 80);
  };

  return (
    <div className="flex h-full flex-col">
      <SidebarPanelHeader icon={Search} title={t(($) => $.shell.projectSearch.title)} />
      <div className="flex items-center gap-1 border-b border-sidebar-border p-2">
        <Input
          {...SEARCH_INPUT}
          ref={searchInputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setQueryEdits((count) => count + 1);
          }}
          placeholder={t(($) => $.shell.projectSearch.placeholder)}
          data-testid="project-search-input"
          className="h-10 w-full rounded-md bg-background px-2 text-sm"
        />
        <SearchModeMenu value={mode} onChange={(next) => useSearchModeStore.getState().setMode("files", next)} />
      </div>
      <div ref={resultsRef} className="flex-1 overflow-auto p-1.5">
        {shownHits.map((hit) => (
          <button type="button"
            key={objectKey(hit, "search-hit")}
            data-testid="project-search-hit"
            onClick={() => void open(hit)}
            className="block w-full cursor-pointer rounded-md px-2 py-1.5 text-left hover:bg-sidebar-accent"
          >
            <div className="flex items-center gap-1.5 text-sm">
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium">{basename(hit.path)}</span>
              {hit.link && (
                <span className="flex shrink-0 items-center gap-1 text-[0.625rem] text-muted-foreground">
                  <Link2 aria-hidden className="size-3" />
                  {t(($) => $.shell.projectSearch.linkHit)}
                </span>
              )}
              {hit.line > 0 && (
                <span className="ml-auto shrink-0 font-mono text-[0.625rem] text-muted-foreground">
                  {`:${hit.line}`}
                </span>
              )}
            </div>
            <div className="mt-0.5 truncate font-mono text-[0.6875rem] text-muted-foreground">
              <Highlighted text={hit.preview} ranges={(hit as Partial<TextSearchHit>).ranges ?? []} />
            </div>
          </button>
        ))}
        {q.trim() && !loading && shownHits.length === 0 && (
          <p className={cn("px-2 py-6 text-center text-xs text-muted-foreground", patternError && "whitespace-pre-wrap text-left font-mono")}>
            {patternError
              ? t(($) => $.common.searchModes.invalid, { error: patternError })
              : t(($) => $.shell.projectSearch.noResults)}
          </p>
        )}
        {!q.trim() && (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {t(($) => $.shell.projectSearch.hint)}
          </p>
        )}
      </div>
      {truncated && (
        <p role="status" className="border-t border-sidebar-border px-3 py-2 text-xs text-muted-foreground">
          {t(($) => $.common.querySearch.issues.tooManyBranches)}
        </p>
      )}
    </div>
  );
}

const SOURCE_PANEL = "source-tree-v";
const OUTLINE_PANEL = "document-outline-v";
export const EXPLORER_ORDER_KEY = "simpleafy.sidebar.explorer.order";
const EXPLORER_SECTIONS = [SOURCE_PANEL, OUTLINE_PANEL];

export function FilesPanel() {
  const { t } = useTranslation(["workspace"]);
  const [sourceCollapsed, setSourceCollapsed] = useState(false);
  const [outlineCollapsed, setOutlineCollapsed] = useState(false);
  const [order, setOrder] = useSectionOrder(EXPLORER_ORDER_KEY, EXPLORER_SECTIONS);
  const resizeLabel = useCallback(
    (first: string, second: string) => t(($) => $.workspace.explorer.resizeSections, { first, second }),
    [t],
  );
  const sections: StackSection[] = [
    {
      id: SOURCE_PANEL,
      title: t(($) => $.workspace.files.title),
      handleId: "source-tree-resize",
      collapsed: sourceCollapsed,
      onCollapsedChange: setSourceCollapsed,
      render: (collapsed, toggle) => <SourceTree collapsed={collapsed} onCollapsedChange={toggle} />,
    },
    {
      id: OUTLINE_PANEL,
      title: t(($) => $.workspace.outline.title),
      handleId: "source-outline-resize",
      collapsed: outlineCollapsed,
      onCollapsedChange: setOutlineCollapsed,
      render: (collapsed, toggle) => (
        <Suspense fallback={<SidebarPanelFallback />}>
          <DocumentOutline collapsed={collapsed} onCollapsedChange={toggle} />
        </Suspense>
      ),
    },
  ];
  return (
    <SidebarSectionStack
      groupId={EXPLORER_GROUP_ID}
      fillerId="explorer-filler-v"
      fillerHandleId="explorer-filler-resize"
      sections={order.flatMap((id) => sections.filter((section) => section.id === id))}
      storageOrder={EXPLORER_SECTIONS}
      resizeLabel={resizeLabel}
      testId="explorer-stack"
      onReorder={setOrder}
    />
  );
}

function SidebarPanelFallback() {
  return (
    <div className="flex h-full items-center justify-center">
      <Spinner className="text-muted-foreground" />
    </div>
  );
}

function SidebarFooter() {
  const { t } = useTranslation(["workspace"]);
  const projectId = useFilesStore((s) => s.projectId);
  const languageService = useProjectAnalysisStore((s) => s.snapshot.languageService);
  const wordCount = useManuscriptMetaStore((s) =>
    projectId ? s.byProject[projectId]?.wordCount?.words : undefined,
  );
  const lspReady = languageService.readiness === "ready" && languageService.kind !== null;
  const hasWords = typeof wordCount === "number" && wordCount > 0;
  if (!lspReady && !hasWords) return null;
  return (
    <footer
      data-testid="sidebar-footer"
      className="mt-auto flex shrink-0 items-center justify-between gap-2 px-2 pt-1.5 pb-0.5 text-[0.6875rem] text-[#8A909E] dark:text-[#8991A0]"
    >
      {lspReady && languageService.kind ? (
        <span className="inline-flex min-w-0 items-center truncate">
          <span
            aria-hidden
            className="mr-[5px] inline-block size-[6px] shrink-0 rounded-full bg-[#0F8A5F] dark:bg-[#34D399]"
          />
          <span className="truncate">
            {t(($) => $.workspace.sidebarFooter.lspReady, { engine: languageService.kind })}
          </span>
        </span>
      ) : (
        <span />
      )}
      {hasWords ? (
        <span className="shrink-0 tabular-nums">
          {t(($) => $.workspace.sidebarFooter.words, { words: formatNumber(wordCount) })}
        </span>
      ) : null}
    </footer>
  );
}

export function Sidebar() {
  const railTab = useSettingsStore((s) => s.railTab);
  const aiEnabled = useAiEnabled();
  // A tab the rail no longer offers (the MCP activity log with AI off) shows
  // the files instead of an empty panel.
  const ActivePanel = registry.railTabs.find((t) => t.id === railTab && (t.id !== "mcp" || aiEnabled))?.panel ?? FilesPanel;
  return (
    <div
      data-testid="sidebar-root"
      className="flex h-full flex-col bg-[var(--workspace-shell)] pt-0 pr-2 pb-1 pl-1"
    >
      <div
        data-testid="s1-sidebar-top"
        className="mb-[10px] flex h-[40px] shrink-0 items-center border-b-[0.5px] border-[rgba(15,23,42,0.075)] dark:border-[rgba(255,255,255,0.075)]"
      >
        <SidebarViews />
      </div>
      <div className="min-h-0 flex-1">
        <Suspense fallback={<SidebarPanelFallback />}>
          <ActivePanel />
        </Suspense>
      </div>
      <SidebarFooter />
    </div>
  );
}
