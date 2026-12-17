import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { lazy } from "@/lib/preloadable";
import { Trans, useTranslation } from "react-i18next";
import {
  BookmarkX,
  Clock3,
  FolderInput,
  SearchX,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { isImeEnter } from "@/components/ai/composer/ime";
import { Button } from "@/components/ui/button";
import { TooltipIconButton } from "@/components/ui/tooltip-icon-button";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { Input } from "@/components/ui/input";
import { Popover } from "@/components/ui/popover";
import { QuerySearch, queryIssueMessage } from "@/components/ui/query-search";
import {
  analyze,
  clearQualifiers,
  compile,
  readFacet,
  sortItems,
  writeFacet,
} from "@simpleafy/search-query";
import {
  buildProjectSearchSchema,
  DEFAULT_PROJECT_SORT,
  PROJECT_FACETS,
  PROJECT_ENGINE_LABEL,
  type ProjectFacet,
} from "@/components/library/project-search";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HomeDock } from "@/components/library/HomeDock";
import {
  HOME_CARD_SURFACE,
  HOME_HEADER_GRID_MAC,
  HOME_HEADER_GRID_WINDOW_CONTROLS,
} from "@/components/library/home-chrome";
import { AppLogo } from "@/components/layout/AppLogo";
import { markBootStage } from "@/lib/boot-telemetry";
import { useOverlayScrollbar } from "@/hooks/use-overlay-scrollbar";
import { useScrollTopOnChange } from "@/hooks/use-scroll-top-on-change";
import { WindowControls } from "@/components/layout/WindowControls";
import { Tooltip } from "@/components/ui/tooltip";
import { ModalShell } from "@/components/ui/modal-shell";
import {
  ProjectList,
  projectKindLabel,
  type ManuscriptSortColumn,
  type ManuscriptTableSort,
  type ProjectCardActions,
  type ProjectCardData,
} from "@/components/library/ProjectCollection";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useFavoritesStore } from "@/store/favorites";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";
import {
  manuscriptStatusSortWeight,
  resolveManuscriptWordCount,
} from "@/lib/manuscript-meta";
import { decodeAppError, PROJECT_NOT_FOUND } from "@/lib/app-error";
import { useDisplayPath } from "@/lib/display-path";
import { logError } from "@/lib/log";
import { notifyError, toast } from "@/lib/toast";
import { useFilesStore } from "@/store/files";
import { useHomeViewStore } from "@/store/home-view";
import { useSettingsStore } from "@/store/settings";
import { cn, isLinux, isMac, isWindows } from "@/lib/utils";
import { useFullscreen } from "@/lib/use-fullscreen";
import {
  recycleProject,
  duplicateProject,
  isMissingCompiledPdf,
  readCompiledPdf,
  removeLinkedProject,
  repairLibraryProject,
  revealLibraryFolder,
  revealProject,
  type ProjectAvailability,
  type ProjectInfo,
} from "@/lib/tauri";
import {
  folderAvailability,
  isFolderProject,
  libraryProjects,
  projectUpdatedAt,
} from "@/lib/library-projects";
import {
  asUnavailable,
  type UnavailableFolder,
} from "@/components/library/folder-state";
import { FolderUnavailableDialog } from "@/components/library/FolderUnavailableDialog";
import { copyIntoLibrary } from "@/store/copy-into-library";
import { useLibraryAvailabilityStore } from "@/store/library-availability";
import { formatNumber } from "@/lib/intl";
import { projectDateTime, shortProjectName } from "@/lib/project-format";
import { ProjectImportMenu } from "@/components/library/ProjectImportMenu";
import { useMarqueeSelection } from "@/components/library/marquee-selection";
import { useWindowDragHoverGuard } from "@/components/library/window-drag-guard";
import { useLibrarySelectionStore } from "@/store/library-selection";
import { LibraryStartChoices } from "@/components/library/LibraryStartChoices";
import { OpenFolderButton } from "@/components/library/OpenFolderButton";
import { selectCloudOnlyProjects } from "@/components/cloud/cloud-status";
import { LibraryCloudOnlySection } from "@/components/cloud/LibraryCloudOnlySection";
import { OpenFolderNotice } from "@/components/library/OpenFolderNotice";
import { useCloudStore } from "@/store/cloud";
import { Spinner } from "@/components/ui/spinner";
import { openProjectInNewWindow } from "@/features/open-folder";
import { exportProjectZip } from "@/features/export";

const DIALOG_NAME_CLASS = "[overflow-wrap:anywhere]";

const ALL_FILTER = "all";
const CUSTOM_FILTER = "custom";

function keyedExports(exports: ProjectInfo["exports"]) {
  const occurrences = new Map<string, number>();
  return [...(exports ?? [])].reverse().map((item) => {
    const base = `${item.path}:${item.date}:${item.filename}:${item.format}`;
    const occurrence = occurrences.get(base) ?? 0;
    occurrences.set(base, occurrence + 1);
    return { item, key: `${base}:${occurrence}` };
  });
}

function latestProject(projects: readonly ProjectInfo[], project: ProjectInfo | null): ProjectInfo | null {
  return (project && projects.find((item) => item.id === project.id)) || project;
}



const BulkDeleteButton = lazy(() =>
  import("@/components/library/BulkDeleteButton").then((module) => ({ default: module.BulkDeleteButton })),
);

function BulkDeleteSlot({
  projects,
  className,
}: Readonly<{ projects: readonly ProjectInfo[]; className?: string }>) {
  const active = useLibrarySelectionStore((state) => state.ids.size > 0);
  if (!active) return null;
  return (
    <Suspense fallback={null}>
      <BulkDeleteButton projects={projects} className={className} />
    </Suspense>
  );
}

function FilterSelect({
  name,
  label,
  value,
  options,
  onChange,
  customLabel,
  className,
}: Readonly<{
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  customLabel: string;
  className?: string;
}>) {
  const id = `project-filter-${name}`;
  const shown = value === CUSTOM_FILTER || options.some((option) => option.value === value) ? value : CUSTOM_FILTER;
  return (
    <label
      htmlFor={id}
      className={cn("flex min-w-0 flex-col gap-1 text-xs font-medium", className)}
    >
      {label}
      <Select value={shown} onValueChange={onChange}>
        <SelectTrigger
          id={id}
          className="h-9 rounded-[4px] border-border bg-background text-sm"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
            {shown === CUSTOM_FILTER ? (
              <SelectItem value={CUSTOM_FILTER} disabled>
                {customLabel}
              </SelectItem>
            ) : null}
          </SelectGroup>
        </SelectContent>
      </Select>
    </label>
  );
}

export function Library() {
  const { t } = useTranslation(["common", "library"]);
  const displayPath = useDisplayPath();
  const page = useHomeViewStore((s) => s.page);
  const allProjects = useFilesStore((s) => s.projects);
  const cloudStatus = useCloudStore((s) => s.status);
  const cloudState = useCloudStore((s) => s.state);
  const cloudRemote = useCloudStore((s) => s.remote);
  const watchCloudDetails = useCloudStore((s) => s.watchDetails);
  const projects = useMemo(() => libraryProjects(allProjects), [allProjects]);
  const projectsLoaded = useFilesStore((s) => s.projectsLoaded);
  const refreshProjects = useFilesStore((s) => s.refreshProjects);
  const openProject = useFilesStore((s) => s.openProject);
  const favs = useFavoritesStore((s) => s.favs);
  const toggleFav = useFavoritesStore((s) => s.toggle);
  const setNewProjectOpen = useSettingsStore((s) => s.setNewProjectOpen);
  const dockPlacement = useSettingsStore((s) => s.dockPlacement);
  const fullscreen = useFullscreen();
  const metaByProject = useManuscriptMetaStore((s) => s.byProject);
  const [tableSort, setTableSort] = useState<ManuscriptTableSort | null>(null);
  const [forkTarget, setForkTarget] = useState<{ id: string; name: string } | null>(null);
  const [forkName, setForkName] = useState("");
  const [forkBusy, setForkBusy] = useState(false);
  const forkBusyRef = useRef(false);
  const [query, setQuery] = useState("");
  const scrollRef = useScrollTopOnChange(query);
  useOverlayScrollbar(scrollRef);
  useMarqueeSelection(scrollRef, page === "library" && projects.length > 0);
  useWindowDragHoverGuard(scrollRef, page === "library");
  const [detailsProject, setDetailsProject] = useState<ProjectInfo | null>(null);
  const [historyProject, setHistoryProject] = useState<ProjectInfo | null>(null);
  const [previewProject, setPreviewProject] = useState<ProjectInfo | null>(null);
  const [previewBytes, setPreviewBytes] = useState<Uint8Array | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewRequestRef = useRef(0);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ProjectInfo | null>(null);
  const [unavailableTarget, setUnavailableTarget] = useState<{
    project: ProjectInfo;
    state: UnavailableFolder;
  } | null>(null);
  const checkedFolders = useLibraryAvailabilityStore((s) => s.checked);
  const modifiedFolders = useLibraryAvailabilityStore((s) => s.modified);
  const checkFolders = useLibraryAvailabilityStore((s) => s.check);
  const folderKey = useMemo(
    () => projects.filter(isFolderProject).map((project) => project.id).join("\n"),
    [projects],
  );
  const hasFolders = folderKey.length > 0;
  const availabilityOf = (project: ProjectInfo): ProjectAvailability =>
    folderAvailability(project, checkedFolders);
  const updatedAtOf = (project: ProjectInfo) => projectUpdatedAt(project, modifiedFolders);
  const searchSchema = useMemo(
    () =>
      buildProjectSearchSchema(t, {
        favorites: favs,
        modified: modifiedFolders,
      }),
    [t, favs, modifiedFolders],
  );
  const analyzedQuery = useMemo(
    () => analyze(query, searchSchema, { now: Date.now() }),
    [query, searchSchema],
  );
  const facetValue = (facet: ProjectFacet, fallback = ALL_FILTER) => {
    const state = readFacet(analyzedQuery, PROJECT_FACETS[facet]);
    if (state.kind === "option") return state.id;
    return state.kind === "custom" ? CUSTOM_FILTER : fallback;
  };
  const writeLocation = (id: string | null) =>
    writeFacet(query, analyzedQuery, PROJECT_FACETS.location, id);
  const hasLocations = hasFolders;
  const [hadLocations, setHadLocations] = useState(hasLocations);
  if (hadLocations !== hasLocations) {
    setHadLocations(hasLocations);
    if (!hasLocations) setQuery(writeLocation(null));
  }
  const setFacet = (facet: ProjectFacet, id: string, fallback = ALL_FILTER) => {
    if (id === CUSTOM_FILTER) return;
    const option = id === fallback ? null : id;
    setQuery(
      facet === "location" ? writeLocation(option) : writeFacet(query, analyzedQuery, PROJECT_FACETS[facet], option),
    );
  };
  const openWhenReachable = (project: ProjectInfo, open: (id: string) => Promise<void>) => {
    const state = asUnavailable(availabilityOf(project));
    if (state) {
      window.setTimeout(() => setUnavailableTarget({ project, state }), 0);
      return;
    }
    void open(project.id);
  };
  const openFromLibrary = (project: ProjectInfo) => openWhenReachable(project, openProject);
  const currentDetailsProject = latestProject(projects, detailsProject);
  const currentHistoryProject = latestProject(projects, historyProject);

  const releasePointerLock = () => {
    const release = (observer?: MutationObserver) => {
      const overlay = document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
      );
      if (overlay) return;
      observer?.disconnect();
      document.body.style.removeProperty("pointer-events");
    };
    const observer = new MutationObserver(() => release(observer));
    observer.observe(document.body, { childList: true, subtree: true });
    requestAnimationFrame(() => release(observer));
  };
  const closeFork = () => {
    setForkTarget(null);
    setForkName("");
  };
  const openProjectPreview = async (project: ProjectInfo) => {
    const request = ++previewRequestRef.current;
    setPreviewProject(project);
    setPreviewBytes(null);
    setPreviewError(null);
    try {
      const bytes = new Uint8Array(await readCompiledPdf(project.id));
      if (previewRequestRef.current !== request) return;
      setPreviewBytes(bytes);
    } catch (error) {
      if (previewRequestRef.current !== request) return;
      if (!isMissingCompiledPdf(error)) void logError("library PDF preview", error);
      setPreviewError(t(($) => $.library.projects.preview.failed));
    }
  };
  const closeProjectPreview = () => {
    previewRequestRef.current += 1;
    setPreviewProject(null);
    setPreviewBytes(null);
    setPreviewError(null);
    releasePointerLock();
  };

  const repairUnreadableProject = async (project: ProjectInfo) => {
    try {
      const result = await repairLibraryProject(project.id);
      await refreshProjects().catch((error: unknown) => {
        void logError("refresh projects after repair", error);
      });
      toast.success(t(($) => $.library.projects.unreadable.repaired, { name: project.name }));
      if (result.renamed) {
        toast.info(t(($) => $.library.projects.unreadable.repairedRenamed, { id: result.id }));
      }
      if (result.keptMetadata) {
        toast.info(
          t(($) => $.library.projects.unreadable.repairedKeptMetadata, { file: result.keptMetadata }),
        );
      }
    } catch (error) {
      notifyError(
        "repair project",
        error,
        decodeAppError(error)
          ? undefined
          : t(($) => $.library.projects.unreadable.repairFailed, { name: project.name }),
      );
    }
  };

  const cardHandlers = useRef<ProjectCardActions | null>(null);
  cardHandlers.current = {
    open: openFromLibrary,
    openById: (id) => void openProject(id),
    openInNewWindow: (project) => openWhenReachable(project, openProjectInNewWindow),
    toggleFavorite: toggleFav,
    showPreview: (project) => void openProjectPreview(project),
    reveal: (id) => {
      void revealProject(id).catch((error: unknown) => notifyError("reveal folder", error));
    },
    revealFolder: (id) => {
      void revealLibraryFolder(id).catch((error: unknown) => notifyError("reveal folder", error));
    },
    repair: (project) => {
      void repairUnreadableProject(project);
    },
    copyIntoLibrary: (project) => void copyIntoLibrary(project.id, project.name),
    remove: (project) => {
      window.setTimeout(() => setRemoveTarget(project), 0);
    },
    details: (project) => {
      window.setTimeout(() => setDetailsProject(project), 0);
    },
    history: (project) => {
      window.setTimeout(() => setHistoryProject(project), 0);
    },
    exportZip: (project) => {
      void exportProjectZip({ projectId: project.id, projectName: project.name });
    },
    fork: (project) => {
      setForkName(t(($) => $.library.projects.forkDialog.copySuffix, { name: project.name }));
      setForkTarget({ id: project.id, name: project.name });
    },
    trash: (project) => {
      window.setTimeout(() => setDeleteTarget({ id: project.id, name: project.name }), 0);
    },
  };
  const cardActions = useMemo<ProjectCardActions>(
    () => ({
      open: (project) => cardHandlers.current?.open(project),
      openById: (id) => cardHandlers.current?.openById(id),
      toggleFavorite: (id) => cardHandlers.current?.toggleFavorite(id),
      showPreview: (project) => cardHandlers.current?.showPreview(project),
      reveal: (id) => cardHandlers.current?.reveal(id),
      revealFolder: (id) => cardHandlers.current?.revealFolder(id),
      repair: (project) => cardHandlers.current?.repair(project),
      copyIntoLibrary: (project) => cardHandlers.current?.copyIntoLibrary(project),
      remove: (project) => cardHandlers.current?.remove(project),
      details: (project) => cardHandlers.current?.details(project),
      history: (project) => cardHandlers.current?.history(project),
      exportZip: (project) => cardHandlers.current?.exportZip(project),
      fork: (project) => cardHandlers.current?.fork(project),
      trash: (project) => cardHandlers.current?.trash(project),
      openInNewWindow: isTauri() ? (project) => cardHandlers.current?.openInNewWindow?.(project) : undefined,
    }),
    [],
  );
  const confirmProjectDeletion = async () => {
    const target = deleteTarget;
    if (!target) return;

    setDeleteTarget(null);
    try {
      await recycleProject(target.id);
    } catch (error) {
      const typed = decodeAppError(error);
      if (typed?.code === PROJECT_NOT_FOUND) {
        await refreshProjects().catch((refreshError: unknown) => {
          void logError("refresh projects after delete", refreshError);
        });
      }
      notifyError(
        "delete project",
        error,
        typed
          ? undefined
          : t(($) => $.library.projects.deleteDialog.failed, { name: target.name }),
      );
      return;
    }
    useManuscriptMetaStore.getState().removeProject(target.id);
    try {
      await refreshProjects();
    } catch (error) {
      void logError("refresh projects after delete", error);
    }
    toast.success(
      t(($) => $.library.projects.deleteDialog.moved, { name: target.name }),
    );
  };
  const confirmFolderRemoval = async () => {
    const target = removeTarget;
    if (!target) return;
    setRemoveTarget(null);
    try {
      await removeLinkedProject(target.id);
    } catch (error) {
      notifyError(
        "remove folder from library",
        error,
        decodeAppError(error)
          ? undefined
          : t(($) => $.library.folder.remove.failed, { name: target.name }),
      );
      return;
    }
    useManuscriptMetaStore.getState().removeProject(target.id);
    try {
      await refreshProjects();
    } catch (error) {
      void logError("refresh projects after removing a folder", error);
    }
    toast.success(t(($) => $.library.folder.remove.done, { name: target.name }));
  };

  const sortOptions = (searchSchema.field("sort")?.options ?? []).map((option) => ({
    value: option.value,
    label: option.meta?.label ?? option.value,
  }));
  const hasQualifiers = analyzedQuery.terms.some((term) => term.role !== "text");
  const hasActiveFilters = analyzedQuery.terms.some((term) => term.role !== "text" && term.valid);
  const bookmarkIsOnlyActiveFilter =
    analyzedQuery.terms.length === 1 && facetValue("bookmark") === "yes";
  const handleTableSort = (column: ManuscriptSortColumn) => {
    setTableSort((current) => {
      if (!current || current.column !== column) {
        return { column, direction: column === "words" ? "desc" : "asc" };
      }
      return { column, direction: current.direction === "asc" ? "desc" : "asc" };
    });
  };

  const visibleProjects = useMemo(() => {
    const compiled = compile(analyzedQuery, searchSchema, { now: Date.now() });
    const ordered = [...projects].sort((a, b) => a.id.localeCompare(b.id));
    const filtered = sortItems(
      ordered.filter(
        (project) => project.recovery_pending || project.unreadable || compiled.test(project),
      ),
      compiled.sort,
    );
    if (!tableSort) return filtered;
    const dir = tableSort.direction === "asc" ? 1 : -1;
    return [...filtered].sort((left, right) => {
      if (tableSort.column === "title") {
        return left.name.localeCompare(right.name) * dir;
      }
      if (tableSort.column === "status") {
        const lw = left.recovery_pending ? -1 : manuscriptStatusSortWeight(metaByProject[left.id]?.status);
        const rw = right.recovery_pending ? -1 : manuscriptStatusSortWeight(metaByProject[right.id]?.status);
        return lw !== rw ? (lw - rw) * dir : left.name.localeCompare(right.name);
      }
      const lwc = resolveManuscriptWordCount(metaByProject[left.id]?.wordCount, projectUpdatedAt(left, modifiedFolders));
      const rwc = resolveManuscriptWordCount(metaByProject[right.id]?.wordCount, projectUpdatedAt(right, modifiedFolders));
      if (lwc.kind === "none" && rwc.kind === "none") return left.name.localeCompare(right.name);
      if (lwc.kind === "none") return 1;
      if (rwc.kind === "none") return -1;
      return lwc.words !== rwc.words ? (lwc.words - rwc.words) * dir : left.name.localeCompare(right.name);
    });
  }, [projects, analyzedQuery, searchSchema, tableSort, metaByProject, modifiedFolders]);
  const favoriteSet = useMemo(() => new Set(favs), [favs]);
  const cardData: ProjectCardData = {
    folderStateOf: (project) => asUnavailable(availabilityOf(project)),
    updatedAtOf,
    favorites: favoriteSet,
    metaByProject,
    actions: cardActions,
  };

  useEffect(() => {
    useLibrarySelectionStore.getState().retain(new Set(visibleProjects.map((project) => project.id)));
  }, [visibleProjects]);

  useEffect(() => {
    if (page !== "library") useLibrarySelectionStore.getState().clear();
  }, [page]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    if (page !== "library" || cloudStatus !== "connected") return;
    return watchCloudDetails();
  }, [page, cloudStatus, watchCloudDetails]);

  const visibleCloudOnlyProjects = useMemo(() => {
    if (cloudStatus !== "connected") return [];
    const cloudOnly = selectCloudOnlyProjects(cloudState, cloudRemote);
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return cloudOnly;
    if (hasQualifiers) return [];
    return cloudOnly.filter((project) => project.name.toLowerCase().includes(trimmed));
  }, [cloudStatus, cloudState, cloudRemote, query, hasQualifiers]);

  useEffect(() => {
    if (projectsLoaded) markBootStage("projects-loaded");
  }, [projectsLoaded]);

  useEffect(() => {
    if (page !== "library" || !projectsLoaded || !folderKey) return;
    const ids = folderKey.split("\n");
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => void checkFolders(ids), 0);
    });
    const recheck = () => void checkFolders(ids);
    window.addEventListener("focus", recheck);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener("focus", recheck);
    };
  }, [page, projectsLoaded, folderKey, checkFolders]);

  const submitFork = async () => {
    if (!forkTarget || forkBusyRef.current) return;
    forkBusyRef.current = true;
    setForkBusy(true);
    const n =
      forkName.trim() ||
      t(($) => $.library.projects.forkDialog.copySuffix, { name: forkTarget.name });
    try {
      await duplicateProject(forkTarget.id, n);
      await refreshProjects();
    } catch (e) {
      notifyError(
        "fork project",
        e,
        decodeAppError(e) ? undefined : t(($) => $.library.projects.forkDialog.failed),
      );
    } finally {
      forkBusyRef.current = false;
      setForkBusy(false);
    }
    setForkTarget(null);
    setForkName("");
  };

  if (page !== "library") return null;
  const drawsWindowControls = isWindows || isLinux;
  const renderHeaderActions = () => (
    <div
      data-tauri-drag-region
      data-testid="library-header-actions"
      className={cn(
        "col-start-3 flex h-[42px] min-w-0 items-center justify-end",
        drawsWindowControls ? "gap-0.5 pr-0" : "gap-1 pr-3 sm:pr-4",
      )}
    >
      {projects.length > 0 ? <BulkDeleteSlot projects={projects} className="shrink-0" /> : null}
      <OpenFolderButton className="size-8 shrink-0 rounded-[6px]" />
      <ProjectImportMenu
        align="end"
        triggerTooltip={t(($) => $.library.home.import)}
        trigger={(busy) => (
          <Button
            data-testid="import-project-button"
            variant="ghost"
            size="icon"
            disabled={busy}
            aria-label={t(($) => $.library.home.import)}
            className="size-8 shrink-0 rounded-[6px] p-0 text-muted-foreground hover:bg-[var(--nav-track)] hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
          >
            {busy ? (
              <Spinner />
            ) : (
              <FolderInput className="size-4" strokeWidth={1.75} />
            )}
          </Button>
        )}
      />
      <WindowControls />
    </div>
  );

  const renderProjectCollection = () => (
    projects.length > 0 && visibleProjects.length > 0 && (
      <ProjectList
        projects={visibleProjects}
        data={cardData}
        scrollRef={scrollRef}
        sort={tableSort}
        onSort={handleTableSort}
      />
    )
  );

  const renderPreviewDialog = () => (
    previewProject && (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) closeProjectPreview();
        }}
      >
        <DialogContent className="h-[min(88vh,56rem)] max-w-[54rem] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0">
          <DialogHeader className="px-5 py-4 pr-12">
            <DialogTitle>
              {t(($) => $.library.projects.preview.title, { name: previewProject.name })}
            </DialogTitle>
            <DialogDescription>
              {t(($) => $.library.projects.preview.description)}
            </DialogDescription>
          </DialogHeader>
          <div className="relative min-h-0 overflow-hidden border-t bg-sidebar">
            {previewError ? (
              <div
                role="alert"
                className="flex h-full select-text items-center justify-center p-8 text-sm text-destructive"
              >
                {previewError}
              </div>
            ) : null}
            {!previewError && (previewBytes ? (
              <section
                data-pdf-scroll-root
                aria-label={t(($) => $.library.projects.preview.region, {
                  name: previewProject.name,
                })}
                className="h-full overflow-auto focus-visible:bg-accent/20"
              >
                <PdfViewer
                  data={previewBytes}
                  documentIdentity={`library:${previewProject.id}:${previewProject.updated_at}`}
                  scale={1}
                  layout="single"
                />
              </section>
            ) : (
              <output
                aria-live="polite"
                className="flex h-full items-center justify-center gap-2 p-8 text-sm text-muted-foreground"
              >
                <Spinner />
                {t(($) => $.library.projects.preview.loading)}
              </output>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    )
  );

  const renderDetailsDialog = () => (
    detailsProject && <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          setDetailsProject(null);
          releasePointerLock();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(($) => $.library.projects.detailsDialog.title)}</DialogTitle>
          <DialogDescription>
            {t(($) => $.library.projects.detailsDialog.description)}
          </DialogDescription>
        </DialogHeader>
        {currentDetailsProject && (
          <dl className="grid select-text grid-cols-[auto_1fr] gap-x-4 gap-y-3 text-sm">
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.name)}
            </dt>
            <dd className="min-w-0 break-words font-medium">{currentDetailsProject.name}</dd>
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.id)}
            </dt>
            <dd className="min-w-0 break-all font-mono text-xs">{currentDetailsProject.id}</dd>
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.engine)}
            </dt>
            <dd>{PROJECT_ENGINE_LABEL}</dd>
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.kind)}
            </dt>
            <dd className="capitalize">{projectKindLabel(t, currentDetailsProject.kind)}</dd>
            {currentDetailsProject.forked_from && (
              <>
                <dt className="text-muted-foreground">
                  {t(($) => $.library.projects.detailsDialog.forkedFrom)}
                </dt>
                <dd className="min-w-0 break-words">{currentDetailsProject.forked_from}</dd>
              </>
            )}
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.mainDocument)}
            </dt>
            <dd className="min-w-0 break-all font-mono text-xs">
              {currentDetailsProject.main_doc}
            </dd>
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.created)}
            </dt>
            <dd>{projectDateTime(currentDetailsProject.created_at)}</dd>
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.modified)}
            </dt>
            <dd>{projectDateTime(currentDetailsProject.updated_at)}</dd>
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.bookmarked)}
            </dt>
            <dd>
              {favs.includes(currentDetailsProject.id)
                ? t(($) => $.common.actions.yes)
                : t(($) => $.common.actions.no)}
            </dd>
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.preview)}
            </dt>
            <dd>
              {currentDetailsProject.has_preview
                ? t(($) => $.library.projects.detailsDialog.previewAvailable)
                : t(($) => $.library.projects.detailsDialog.previewUnavailable)}
            </dd>
            <dt className="text-muted-foreground">
              {t(($) => $.library.projects.detailsDialog.exports)}
            </dt>
            <dd>{currentDetailsProject.exports.length}</dd>
          </dl>
        )}
      </DialogContent>
    </Dialog>
  );

  const renderHistoryDialog = () => (
    historyProject && <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          setHistoryProject(null);
          releasePointerLock();
        }
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t(($) => $.library.projects.exportsDialog.title)}</DialogTitle>
          <DialogDescription asChild>
            <p>
              {currentHistoryProject ? (
                <Trans
                  ns="library"
                  i18nKey={($) => $.library.projects.exportsDialog.from}
                  values={{ name: currentHistoryProject.name }}
                  components={{
                    name: <strong className="font-medium text-foreground" />,
                  }}
                />
              ) : (
                t(($) => $.library.projects.exportsDialog.fromUnknown)
              )}
            </p>
          </DialogDescription>
        </DialogHeader>
        {currentHistoryProject &&
          (currentHistoryProject.exports.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t(($) => $.library.projects.exportsDialog.empty)}
            </p>
          ) : (
            <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
              {keyedExports(currentHistoryProject.exports).map(({ item, key }) => (
                <div
                  key={key}
                  className="flex flex-col gap-1 rounded-lg border bg-card p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words text-sm font-medium">
                      {item.filename}
                    </span>
                    <span className="shrink-0 text-xs font-medium uppercase text-muted-foreground">
                      {item.format || t(($) => $.library.projects.exportsDialog.fallbackFormat)}
                    </span>
                  </div>
                  <span className="select-text break-all font-mono text-xs text-muted-foreground">
                    {displayPath(item.path)}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock3 className="size-3" />
                    {projectDateTime(item.date)}
                  </span>
                </div>
              ))}
            </div>
          ))}
      </DialogContent>
    </Dialog>
  );

  const renderFirstRunWelcome = () => (
    projects.length === 0 && (
      projectsLoaded ? (
      <div
        data-testid="library-welcome-card"
        className={cn("mx-auto w-full max-w-[40rem] p-6 sm:p-8", HOME_CARD_SURFACE)}
      >
      <Empty>
        <EmptyHeader className="max-w-2xl">
          <EmptyMedia className="size-12 rounded-[10px] border-[0.5px] border-[var(--surface-card-border)] bg-[var(--workspace-shell)] text-foreground">
            <span
              role="img"
              aria-label={t(($) => $.library.home.appIconAlt)}
              className="inline-flex items-center justify-center"
            >
              <AppLogo monochrome className="size-6" />
            </span>
          </EmptyMedia>
          <EmptyTitle>{t(($) => $.library.home.welcomeTitle)}</EmptyTitle>
          <EmptyDescription className="max-w-xl leading-relaxed">
            {t(($) => $.library.home.welcomeDescription)}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="max-w-2xl items-center">
          <LibraryStartChoices onNewProject={() => setNewProjectOpen(true)} />
        </EmptyContent>
      </Empty>
      </div>
      ) : (
        <div className="flex items-center justify-center">
          <output
            aria-live="polite"
            className="flex flex-col items-center gap-3"
          >
            <AppLogo monochrome className="size-8 text-foreground opacity-80" />
            <span className="ai-shimmer text-sm text-muted-foreground">
              {t(($) => $.library.home.loading)}
            </span>
          </output>
        </div>
      )
    )
  );

  const renderNoMatchesEmpty = () => (
    projects.length > 0 && visibleProjects.length === 0 ? (
      <div
        data-testid="library-empty-card"
        className={cn("px-6 py-12", HOME_CARD_SURFACE)}
      >
      <Empty className="min-h-[52vh]">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            {bookmarkIsOnlyActiveFilter ? (
              <BookmarkX className="size-6" />
            ) : (
              <SearchX className="size-6" />
            )}
          </EmptyMedia>
          <EmptyTitle>
            {bookmarkIsOnlyActiveFilter
              ? t(($) => $.library.home.noBookmarksTitle)
              : t(($) => $.library.home.noMatchesTitle)}
          </EmptyTitle>
          <EmptyDescription>
            {bookmarkIsOnlyActiveFilter
              ? t(($) => $.library.home.noBookmarksDescription)
              : t(($) => $.library.home.noMatchesDescription)}
          </EmptyDescription>
          {analyzedQuery.diagnostics.map((issue) => (
            <p
              key={`${issue.code}-${issue.span.start}`}
              className="text-xs text-[var(--destructive-text)]"
            >
              {queryIssueMessage(t, issue, query, searchSchema)}
            </p>
          ))}
        </EmptyHeader>
      </Empty>
      </div>
    ) : null
  );

  const advancedFiltersControl = (
    <Tooltip label={t(($) => $.library.home.advancedFilters)}>
      <Popover
        ariaLabel={t(($) => $.library.home.advancedFilters)}
        align="right"
        closeOnClick={false}
        className="flex w-96 flex-col gap-3 rounded-sm border border-border bg-popover p-4 shadow-md"
        triggerClassName="size-6 rounded-[6px] p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
        trigger={
          <span className="relative inline-flex">
            <SlidersHorizontal className="size-3.5" strokeWidth={1.75} />
            {hasActiveFilters && (
              <span className="absolute -right-1 -top-1 size-1.5 rounded-full bg-foreground" />
            )}
          </span>
        }
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-sm font-semibold">
              {t(($) => $.library.home.filtersTitle)}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t(($) => $.library.home.filtersHint)}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!hasQualifiers}
            onClick={() => setQuery(clearQualifiers(query, analyzedQuery))}
          >
            {t(($) => $.library.home.resetFilters)}
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {hasLocations ? (
            <FilterSelect
              name="location"
              className="col-span-2"
              label={t(($) => $.library.home.filters.location)}
              value={facetValue("location")}
              onChange={(value) => setFacet("location", value)}
              customLabel={t(($) => $.library.home.customFilter)}
              options={[
                { value: "all", label: t(($) => $.library.home.filters.locationAll) },
                { value: "library", label: t(($) => $.library.home.filters.locationLibrary) },
                ...(hasFolders
                  ? [{ value: "external", label: t(($) => $.library.home.filters.locationExternal) }]
                  : []),
              ]}
            />
          ) : null}
          <FilterSelect
            name="bookmark"
            label={t(($) => $.library.home.filters.bookmark)}
            value={facetValue("bookmark")}
            onChange={(value) => setFacet("bookmark", value)}
            customLabel={t(($) => $.library.home.customFilter)}
            options={[
              { value: "all", label: t(($) => $.library.home.filters.bookmarkAll) },
              { value: "yes", label: t(($) => $.library.home.filters.bookmarkYes) },
              { value: "no", label: t(($) => $.library.home.filters.bookmarkNo) },
            ]}
          />
          <FilterSelect
            name="preview"
            label={t(($) => $.library.home.filters.preview)}
            value={facetValue("preview")}
            onChange={(value) => setFacet("preview", value)}
            customLabel={t(($) => $.library.home.customFilter)}
            options={[
              { value: "all", label: t(($) => $.library.home.filters.previewAll) },
              { value: "yes", label: t(($) => $.library.home.filters.previewYes) },
              { value: "no", label: t(($) => $.library.home.filters.previewNo) },
            ]}
          />
          <FilterSelect
            name="created"
            label={t(($) => $.library.home.filters.created)}
            value={facetValue("created")}
            onChange={(value) => setFacet("created", value)}
            customLabel={t(($) => $.library.home.customFilter)}
            options={[
              { value: "all", label: t(($) => $.library.home.filters.anyTime) },
              { value: "7", label: t(($) => $.library.home.filters.last7Days) },
              { value: "30", label: t(($) => $.library.home.filters.last30Days) },
              { value: "365", label: t(($) => $.library.home.filters.lastYear) },
            ]}
          />
          <FilterSelect
            name="modified"
            label={t(($) => $.library.home.filters.modified)}
            value={facetValue("modified")}
            onChange={(value) => setFacet("modified", value)}
            customLabel={t(($) => $.library.home.customFilter)}
            options={[
              { value: "all", label: t(($) => $.library.home.filters.anyTime) },
              { value: "7", label: t(($) => $.library.home.filters.last7Days) },
              { value: "30", label: t(($) => $.library.home.filters.last30Days) },
              { value: "365", label: t(($) => $.library.home.filters.lastYear) },
            ]}
          />
          <FilterSelect
            name="sort"
            className="col-span-2"
            label={t(($) => $.library.home.sortBy)}
            value={facetValue("sort", DEFAULT_PROJECT_SORT)}
            onChange={(value) => setFacet("sort", value, DEFAULT_PROJECT_SORT)}
            customLabel={t(($) => $.library.home.customFilter)}
            options={sortOptions}
          />
        </div>
      </Popover>
    </Tooltip>
  );

  const renderLibrarySearch = () => (
    <div
      data-tauri-drag-region
      data-testid="library-search-slot"
      className="col-start-2 flex w-full min-w-0 items-center justify-center"
    >
      {projects.length > 0 ? (
        <QuerySearch
          value={query}
          onChange={setQuery}
          query={analyzedQuery}
          schema={searchSchema}
          ariaLabel={t(($) => $.library.home.searchLabel)}
          placeholder={t(($) => $.library.home.searchPlaceholder, {
            count: projects.length,
            total: formatNumber(projects.length),
          })}
          clearLabel={t(($) => $.library.home.clearSearch)}
          trailing={advancedFiltersControl}
          className="h-8 w-full rounded-[8px] border-[0.5px] border-[var(--surface-card-border)] bg-[var(--surface-card)] shadow-[0_1px_2px_rgba(15,23,42,0.03)] focus-within:bg-[var(--surface-card)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.3)]"
        />
      ) : null}
    </div>
  );


  return (
    <div
      data-testid="library"
      data-tour="home"
      data-projects-loaded={projectsLoaded ? "true" : "false"}
      className="relative flex h-full flex-row bg-[var(--workspace-shell)]"
    >
      <HomeDock />
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--workspace-shell)]">
        <header
          data-tauri-drag-region
          data-testid="library-header"
          className={cn(
            "grid h-[42px] shrink-0 items-center gap-x-2 bg-[var(--workspace-shell)]",
            drawsWindowControls ? HOME_HEADER_GRID_WINDOW_CONTROLS : HOME_HEADER_GRID_MAC,
          )}
        >
          <div
            data-tauri-drag-region
            className={cn(
              // The project toolbar draws the same brand from the same inset, so
              // the two pages line up when the window switches between them.
              "col-start-1 flex h-[42px] min-w-0 items-center",
              // macOS overlays the traffic lights on the window, so the brand has
              // to start right of them unless the window is fullscreen.
              isMac && !fullscreen ? "pl-[84px]" : "pl-4",
            )}
          >
            {projects.length > 0 ? (
              <div
                data-tauri-drag-region
                data-tour="home-brand"
                className="flex shrink-0 items-center gap-1.5"
              >
                <AppLogo className="size-[18px] shrink-0 rounded-[4px]" />
                <h1 className="hidden text-[0.78125rem] font-[550] tracking-tight text-foreground sm:inline">Simpleafy</h1>
              </div>
            ) : null}
          </div>
          {renderLibrarySearch()}
          {renderHeaderActions()}
        </header>

        <div
          ref={scrollRef}
          data-testid="library-scroll-container"
          className={cn(
            "relative flex-1 overflow-auto bg-[var(--workspace-shell)] pt-2",
            dockPlacement === "bottom"
              ? "px-4 pb-24 sm:px-6 lg:px-8"
              : dockPlacement === "right"
                ? "pl-4 pr-[4.75rem] pb-10 sm:pl-6 sm:pr-[5rem] lg:px-[5rem]"
                : "pl-[4.75rem] pr-4 pb-10 sm:pl-[5rem] sm:pr-6 lg:px-[5rem]",
          )}
        >
          <div className={cn(
            "mx-auto w-full max-w-6xl",
            projects.length === 0 && "flex min-h-full flex-col justify-center",
          )}>
            {renderFirstRunWelcome()}
            {projects.length > 0 ? <OpenFolderNotice className="mb-3" /> : null}
            {renderNoMatchesEmpty()}
            {renderProjectCollection()}
            <LibraryCloudOnlySection projects={visibleCloudOnlyProjects} />
          </div>
        </div>
      </div>
      {renderPreviewDialog()}

      {renderDetailsDialog()}

      {renderHistoryDialog()}

      {forkTarget && (
        <ModalShell
          open
          onClose={closeFork}
          closeLabel={t(($) => $.library.projects.forkDialog.close)}
          width="md"
          labelledBy="library-fork-title"
          className="p-5"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 id="library-fork-title" className="text-base font-semibold">
              {t(($) => $.library.projects.forkDialog.title)}
            </h2>
            <TooltipIconButton label={t(($) => $.library.projects.forkDialog.close)} onClick={closeFork}>
              <X className="size-4" />
            </TooltipIconButton>
          </div>
          <p className="mb-3 text-xs text-muted-foreground">
            <Trans
              ns="library"
              i18nKey={($) => $.library.projects.forkDialog.description}
              values={{ name: forkTarget.name }}
              components={{ name: <span className="font-medium text-foreground" /> }}
            />
          </p>
          <div className="flex items-center gap-2">
            <Input
              data-modal-initial-focus
              value={forkName}
              onChange={(e) => setForkName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat && !isImeEnter(e)) void submitFork(); }}
              placeholder={t(($) => $.library.projects.forkDialog.namePlaceholder)}
              className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
            <Button onClick={() => void submitFork()} disabled={forkBusy}>
              {t(($) => $.library.projects.forkDialog.confirm)}
            </Button>
          </div>
        </ModalShell>
      )}
      <ConfirmationDialog
        open={deleteTarget !== null}
        title={
          <Trans
            ns="library"
            i18nKey={($) => $.library.projects.deleteDialog.title}
            values={{
              name: shortProjectName(deleteTarget?.name ?? t(($) => $.library.projects.deleteDialog.fallbackName)),
            }}
            components={{ name: <span title={deleteTarget?.name} className={DIALOG_NAME_CLASS} /> }}
          />
        }
        description={t(($) => $.library.projects.deleteDialog.description)}
        confirmLabel={t(($) => $.library.projects.deleteDialog.confirm)}
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmProjectDeletion()}
      />
      <ConfirmationDialog
        open={removeTarget !== null}
        title={
          <Trans
            ns="library"
            i18nKey={($) => $.library.folder.remove.title}
            values={{ name: shortProjectName(removeTarget?.name ?? "") }}
            components={{ name: <span title={removeTarget?.name} className={DIALOG_NAME_CLASS} /> }}
          />
        }
        description={t(($) => $.library.folder.remove.description)}
        confirmLabel={t(($) => $.library.folder.remove.confirm)}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => void confirmFolderRemoval()}
      />
      <FolderUnavailableDialog
        key={unavailableTarget?.project.id ?? "closed"}
        project={unavailableTarget?.project ?? null}
        availability={unavailableTarget?.state ?? "missing"}
        reachable={
          unavailableTarget !== null && availabilityOf(unavailableTarget.project) === "ok"
        }
        onClose={() => {
          setUnavailableTarget(null);
          releasePointerLock();
        }}
        onOpen={(projectId) => {
          setUnavailableTarget(null);
          void openProject(projectId);
        }}
        onRemove={(project) => {
          setUnavailableTarget(null);
          window.setTimeout(() => setRemoveTarget(project), 0);
        }}
      />
    </div>
  );
}
