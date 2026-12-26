import { notifyError } from "@/lib/toast";
import { useTranslation } from "react-i18next";
import {
  ClipboardCheck,
  LockKeyhole,
  UnlockKeyhole,
  BookOpenText,
  Info,
  Search,
  Upload,
  X,
  Sparkles,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  IntelligenceTree,
  PanelBreadcrumb,
  PanelState,
  type IntelligenceTreeNode,
} from "@/components/layout/IntelligenceTree";
import { ImportReferenceLibraryDialog } from "@/components/layout/ImportReferenceLibraryDialog";
import { Button } from "@/components/ui/button";
import { useScrollMemory } from "@/hooks/use-scroll-memory";
import { useScrollTopOnChange } from "@/hooks/use-scroll-top-on-change";
import { useSidebarViewMemory } from "@/hooks/use-sidebar-view-memory";
import { readSidebarView } from "@/store/sidebar-view-state";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import { CleanLibraryDialog } from "@/components/layout/CleanLibraryDialog";
import { SidebarPanelHeader } from "@/components/layout/SidebarSection";
import {
  buildCitationNodes,
  citationIssueCount,
} from "@/components/layout/project-intelligence-view";
import { navigateToProjectRange } from "@/lib/project-intelligence/navigation";
import { acceptedProjectSnapshot } from "@/lib/project-intelligence/current";
import type { ProjectIntelligenceState } from "@/lib/project-intelligence/types";
import { loadBibliographyFreeze, toggleBibliographyFreeze, verifyProjectBibliography } from "@/lib/citation/verification";
import { useFilesStore } from "@/store/files";
import { useProjectFolderReadOnly } from "@/store/folder-access";
import { useIndexStore } from "@/store/project-index";
import { useReferencesStore } from "@/store/references";
import {
  projectIntelligenceFailureText,
  projectIntelligenceReasonText,
} from "@/lib/project-intelligence/reason";

function ReferencesUnavailable({
  projectId,
}: Readonly<{
  projectId: string | null;
}>) {
  const { t } = useTranslation(["references"]);
  const status = useIndexStore((state) => state.intelligenceState.status);
  const reasonText = useIndexStore((state) =>
    projectIntelligenceReasonText(state.intelligenceState.reason),
  );
  const failureText = useIndexStore((state) =>
    projectIntelligenceFailureText(state.intelligenceState),
  );
  if (!projectId) {
    return (
      <PanelState
        state="empty"
        title={t(($) => $.references.unavailable.noProject.title)}
        detail={t(($) => $.references.unavailable.noProject.detail)}
      />
    );
  }
  switch (status) {
    case "running":
    case "not_run":
      return (
        <PanelState
          state="pending"
          title={t(($) => $.references.unavailable.indexing.title)}
          detail={t(($) => $.references.unavailable.indexing.detail)}
        />
      );
    case "unsupported":
      return (
        <PanelState
          state="unsupported"
          title={t(($) => $.references.unavailable.unsupported.title)}
          detail={reasonText ?? t(($) => $.references.unavailable.unsupported.detail)}
        />
      );
    case "unavailable":
      return (
        <PanelState
          state="error"
          title={t(($) => $.references.unavailable.offline.title)}
          detail={reasonText ?? t(($) => $.references.unavailable.offline.detail)}
        />
      );
    case "error":
      return (
        <PanelState
          state="error"
          title={t(($) => $.references.unavailable.failed.title)}
          detail={failureText ?? t(($) => $.references.unavailable.failed.detail)}
        />
      );
    default:
      return (
        <PanelState
          state="pending"
          title={t(($) => $.references.unavailable.waiting.title)}
          detail={t(($) => $.references.unavailable.waiting.detail)}
        />
      );
  }
}

type AnalysisNotice = "stale" | "partial" | null;

function analysisNotice(state: ProjectIntelligenceState): AnalysisNotice {
  if (state.stale) return "stale";
  if (state.status === "partial" || state.data?.status === "partial") return "partial";
  return null;
}

function useAnalysisNotice(): string | null {
  const { t } = useTranslation(["references"]);
  const notice = useIndexStore((state) => analysisNotice(state.intelligenceState));
  if (notice === "stale") {
    return t(($) => $.references.notice.stale);
  }
  if (notice === "partial") {
    return t(($) => $.references.notice.partial);
  }
  return null;
}

export function ReferencesPanel() {
  const { t } = useTranslation(["references"]);
  const projectId = useFilesStore((state) => state.projectId);
  const projectName = useFilesStore((state) => state.projectName);
  const activePath = useFilesStore((state) => state.activePath);
  const [importOpen, setImportOpen] = useState(false);
  const [cleanOpen, setCleanOpen] = useState(false);
  const [remembered] = useState(() => readSidebarView(projectId, "references"));
  const readOnly = useProjectFolderReadOnly(projectId);
  const importButton = useRef<HTMLButtonElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState(remembered?.filter ?? "");
  useSidebarViewMemory(projectId, "references", { filter });
  const [filterEdits, setFilterEdits] = useState(0);
  const editFilter = (value: string) => {
    setFilter(value);
    setFilterEdits((count) => count + 1);
  };
  const bodyRef = useScrollTopOnChange(filterEdits);

  const snapshot = useIndexStore((state) =>
    acceptedProjectSnapshot(state.intelligenceState, projectId),
  );
  const analysisRunning = useIndexStore(
    (state) => state.intelligenceState.status === "running",
  );
  const notice = useAnalysisNotice();
  const verified = useReferencesStore(s => s.verifiedProjectId === projectId ? s.verified : undefined);
  const bibliographyFrozen = useReferencesStore(state => state.frozenProjectId === projectId && state.bibliographyFrozen);
  useEffect(() => {
    if (projectId) void loadBibliographyFreeze(projectId).catch(error => notifyError("load bibliography freeze", error));
  }, [projectId]);
  const citationNodes = useMemo(
    () => (snapshot ? buildCitationNodes(snapshot, verified) : []),
    [snapshot, verified],
  );
  const showFilter = citationNodes.length > 0 || filter !== "";
  const issues = snapshot ? citationIssueCount(snapshot) : 0;
  const scrollMemory = useScrollMemory({
    scrollRef: bodyRef,
    projectId,
    slot: "references.citations",
    ready: snapshot !== null,
  });

  const previousProjectId = useRef(projectId);
  useEffect(() => {
    if (previousProjectId.current === projectId) return;
    previousProjectId.current = projectId;
    const next = readSidebarView(projectId, "references");
    setFilter(next?.filter ?? "");
  }, [projectId]);

  const navigate = useCallback((node: IntelligenceTreeNode) => {
    if (!node.target) return;
    void navigateToProjectRange({
      path: node.target.path,
      range: { from: node.target.from, to: node.target.to },
      source: "references",
    });
  }, []);

  const renderPanelBody = () => {
    if (!snapshot) {
      return <ReferencesUnavailable projectId={projectId} />;
    }
    return citationNodes.length ? (
      <IntelligenceTree
        label={t(($) => $.references.trees.citations)}
        nodes={citationNodes}
        query={filter}
        onActivate={navigate}
        memoryProjectId={projectId}
        memorySlot="references.citations"
        scrollMemory={scrollMemory}
        emptyMessage={
          filter
            ? t(($) => $.references.filter.noCitation, { query: filter.trim() })
            : t(($) => $.references.trees.noCitations)
        }
      />
    ) : (
      <output className="block px-2 py-3 text-xs text-muted-foreground">
        {readOnly ? t(($) => $.references.empty.readOnly)
          : bibliographyFrozen ? t(($) => $.references.verification.frozenMessage)
          : t(($) => $.references.empty.citations)}
      </output>
    );
  };

  const renderPanelBreadcrumbRow = () => (
    <div className="flex min-w-0 items-center gap-2 px-0.5">
      <div className="min-w-0 flex-1 overflow-hidden">
        <PanelBreadcrumb
          project={projectName || undefined}
          path={activePath}
        />
      </div>
      {notice ? (
        <Tooltip label={notice} side="bottom">
          <button
            type="button"
            aria-label={notice}
            data-testid="references-status-info"
            className="ml-auto flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
          >
            <Info aria-hidden className="size-3.5" />
          </button>
        </Tooltip>
      ) : null}
    </div>
  );

  return (
    <>
      <section
        aria-label={t(($) => $.references.panel.title)}
        aria-busy={analysisRunning}
        className="flex h-full min-h-0 flex-col"
      >
        <SidebarPanelHeader icon={BookOpenText} title={t(($) => $.references.panel.title)}>
          {projectId ? (
            <>
              <Tooltip label={t(bibliographyFrozen ? ($) => $.references.verification.unfreeze : ($) => $.references.verification.freeze)} side="bottom">
                <Button variant="ghost" size="icon" className="size-7" aria-pressed={bibliographyFrozen}
                  aria-label={t(bibliographyFrozen ? ($) => $.references.verification.unfreeze : ($) => $.references.verification.freeze)}
                  onClick={() => void toggleBibliographyFreeze(projectId)}>
                  {bibliographyFrozen ? <LockKeyhole aria-hidden className="size-3.5" /> : <UnlockKeyhole aria-hidden className="size-3.5" />}
                </Button>
              </Tooltip>

              <Tooltip label={t(($) => $.references.verification.action)} side="bottom">
                <Button variant="ghost" size="icon" className="size-7" aria-label={t(($) => $.references.verification.action)} onClick={() => void verifyProjectBibliography(projectId)}>
                  <ClipboardCheck aria-hidden className="size-3.5" />
                </Button>
              </Tooltip>

              <Tooltip label={t(($) => $.references.panel.cleanLibrary)} side="bottom">
                <button
                  type="button"
                  aria-label={t(($) => $.references.panel.cleanLibrary)}
                  data-testid="clean-library-button"
                  onClick={() => setCleanOpen(true)}
                  className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
                >
                  <Sparkles aria-hidden className="size-3.5" />
                </button>
              </Tooltip>

              <Tooltip label={t(($) => $.references.panel.importAriaLabel)} side="bottom">
                <button
                  type="button"
                  ref={importButton}
                  aria-label={t(($) => $.references.panel.importAriaLabel)}
                  onClick={() => setImportOpen(true)}
                  className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
                >
                  <Upload aria-hidden className="size-3.5" />
                </button>
              </Tooltip>
            </>
          ) : null}
          {issues > 0 ? (
            <output
              aria-label={t(($) => $.references.panel.issues, { count: issues })}
              className="rounded-sm bg-amber-500/12 px-1 font-mono text-[0.5625rem] text-amber-700 dark:text-amber-300"
            >
              {issues}
            </output>
          ) : null}
        </SidebarPanelHeader>

        {(showFilter || notice) && (
          <div className="shrink-0 space-y-2 border-b border-sidebar-border/65 px-2 py-1.5">
            {showFilter && (
              <div className="relative">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  ref={filterInput}
                  type="search"
                  value={filter}
                  onChange={(event) => editFilter(event.target.value)}
                  aria-label={t(($) => $.references.filter.ariaLabelCitations)}
                  placeholder={t(($) => $.references.filter.placeholderCitations)}
                  className="h-8 pl-8 pr-8 text-xs"
                />
                {filter ? (
                  <button
                    type="button"
                    aria-label={t(($) => $.references.filter.clear)}
                    onClick={() => {
                      editFilter("");
                      (citationNodes.length ? filterInput : importButton).current?.focus();
                    }}
                    className="absolute right-0 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
                  >
                    <X aria-hidden className="size-3" />
                  </button>
                ) : null}
              </div>
            )}
            {renderPanelBreadcrumbRow()}
          </div>
        )}

        {notice ? (
          <output className="sr-only">{notice}</output>
        ) : null}

        <div
          ref={bodyRef}
          className="isolate min-h-0 flex-1 overflow-auto px-1"
        >
          {renderPanelBody()}
        </div>
      </section>
      <CleanLibraryDialog open={cleanOpen} onClose={() => setCleanOpen(false)} />
      <ImportReferenceLibraryDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => editFilter("")}
      />
    </>
  );
}
