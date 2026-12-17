import { memo, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  AppWindow,
  ArrowDown,
  ArrowUp,
  Bookmark,
  BookmarkCheck,
  Clock3,
  Cloud,
  CloudOff,
  Copy,
  CopyPlus,
  Eye,
  FileArchive,
  FileText,
  Folder,
  FolderMinus,
  FolderOpen,
  GitFork,
  History,
  Info,
  MoreHorizontal,
  Pause,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wrench,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import {
  compactStatusLabel,
  compactStatusTooltip,
  deriveProjectCloudStatus,
  isCloudConfigured,
  type ProjectCloudStatus,
} from "@/components/cloud/cloud-status";
import { FolderStateLine, type UnavailableFolder } from "@/components/library/folder-state";
import { HOME_CARD_SURFACE } from "@/components/library/home-chrome";
import { LIBRARY_ITEM, LIBRARY_ITEM_LOCKED } from "@/components/library/marquee-selection";
import { useNow } from "@/hooks/use-now";
import { ROW_WINDOW_ITEM, useRowWindow } from "@/hooks/use-row-window";
import { showInFileManagerLabel } from "@/lib/file-manager-label";
import { formatNumber } from "@/lib/intl";
import { isFolderProject } from "@/lib/library-projects";
import {
  MANUSCRIPT_STATUSES,
  resolveManuscriptWordCount,
  type ManuscriptMeta,
  type ManuscriptStatus,
} from "@/lib/manuscript-meta";
import type { ProjectInfo, UnreadableProject } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useCloudProviderName, useCloudStore } from "@/store/cloud";
import { isSelectionModifier, useLibrarySelectionStore } from "@/store/library-selection";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";

type LibraryTranslate = ReturnType<typeof useTranslation<["common", "library"]>>["t"];

export const MANUSCRIPT_UNSET_DASH = "\u2014";

export type ManuscriptSortColumn = "title" | "status" | "words";
export interface ManuscriptTableSort {
  readonly column: ManuscriptSortColumn;
  readonly direction: "asc" | "desc";
}

export function projectKindLabel(t: LibraryTranslate, kind: string | undefined): string {
  switch (kind || "document") {
    case "document":
      return t(($) => $.library.projects.kind.document);
    case "image":
      return t(($) => $.library.projects.kind.image);
    case "diagram":
      return t(($) => $.library.projects.kind.diagram);
    case "note":
      return t(($) => $.library.projects.kind.note);
    default:
      return kind ?? "";
  }
}

export function manuscriptStatusLabel(
  t: LibraryTranslate,
  status: ManuscriptStatus | undefined,
): string {
  if (!status) return MANUSCRIPT_UNSET_DASH;
  return t(($) => $.library.home.manuscript.statuses[status]);
}

function projectOpenLabel(t: LibraryTranslate, project: ProjectInfo) {
  if (project.unreadable) {
    return t(($) => $.library.projects.unreadable.rowLabel, { name: project.name });
  }
  return project.recovery_pending
    ? t(($) => $.library.projects.openToRecoverNamed, { name: project.name })
    : t(($) => $.library.projects.open, { name: project.name });
}

export function unreadableProjectReason(
  t: LibraryTranslate,
  kind: UnreadableProject["kind"],
): string {
  switch (kind) {
    case "metadata_missing":
      return t(($) => $.library.projects.unreadable.kind.metadataMissing);
    case "metadata_unreadable":
      return t(($) => $.library.projects.unreadable.kind.metadataUnreadable);
    case "invalid_folder_name":
      return t(($) => $.library.projects.unreadable.kind.invalidFolderName);
    case "busy":
      return t(($) => $.library.projects.unreadable.kind.busy);
  }
}

function projectPreviewLabel(t: LibraryTranslate, project: ProjectInfo) {
  return project.has_preview
    ? t(($) => $.library.projects.previewPdf)
    : t(($) => $.library.projects.previewUnavailable);
}

function projectFavoriteLabels(t: LibraryTranslate) {
  return {
    add: t(($) => $.library.projects.favoriteAdd),
    remove: t(($) => $.library.projects.favoriteRemove),
  };
}

export type ProjectCardActions = Readonly<{
  open: (project: ProjectInfo) => void;
  openById: (id: string) => void;
  openInNewWindow?: (project: ProjectInfo) => void;
  toggleFavorite: (id: string) => void;
  showPreview: (project: ProjectInfo) => void;
  reveal: (id: string) => void;
  revealFolder: (id: string) => void;
  repair: (project: ProjectInfo) => void;
  copyIntoLibrary: (project: ProjectInfo) => void;
  remove: (project: ProjectInfo) => void;
  details: (project: ProjectInfo) => void;
  history: (project: ProjectInfo) => void;
  exportZip: (project: ProjectInfo) => void;
  fork: (project: ProjectInfo) => void;
  trash: (project: ProjectInfo) => void;
}>;

type MenuKit = Readonly<{
  Item: typeof ContextMenuItem;
  Separator: typeof ContextMenuSeparator;
}>;

const CONTEXT_MENU_KIT: MenuKit = {
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
};

const DROPDOWN_MENU_KIT: MenuKit = {
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
};

function ProjectMenuItems({
  project: p,
  reachable,
  kit,
  actions,
}: Readonly<{
  project: ProjectInfo;
  reachable: boolean;
  kit: MenuKit;
  actions: ProjectCardActions;
}>) {
  const { t } = useTranslation(["common", "library"]);
  const { Item, Separator } = kit;
  const openInNewWindow = actions.openInNewWindow;
  const newWindowItem = openInNewWindow ? (
    <Item disabled={!reachable} onClick={() => openInNewWindow(p)}>
      <AppWindow className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.openInNewWindow)}
    </Item>
  ) : null;
  if (p.unreadable) {
    const linked = isFolderProject(p);
    return (
      <>
        <Item onClick={() => (linked ? actions.reveal(p.id) : actions.revealFolder(p.id))}>
          <FolderOpen className="mr-2 size-4" strokeWidth={1.75} /> {showInFileManagerLabel()}
        </Item>
        {linked ? null : (
          <Item onClick={() => actions.repair(p)}>
            <Wrench className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.unreadable.repair)}
          </Item>
        )}
      </>
    );
  }
  if (p.recovery_pending) {
    return (
      <Item onClick={() => actions.openById(p.id)}>
        <FileText className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.openToRecover)}
      </Item>
    );
  }
  if (isFolderProject(p)) {
    return (
      <>
        <Item onClick={() => actions.open(p)}>
          <FileText className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.openProject)}
        </Item>
        {newWindowItem}
        <Item disabled={!reachable} onClick={() => actions.reveal(p.id)}>
          <FolderOpen className="mr-2 size-4" strokeWidth={1.75} /> {showInFileManagerLabel()}
        </Item>
        <Item disabled={!reachable} onClick={() => actions.copyIntoLibrary(p)}>
          <CopyPlus className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.folder.menu.copyToLibrary)}
        </Item>
        <Item disabled={!reachable} onClick={() => actions.exportZip(p)}>
          <FileArchive className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.exportSourceZip)}
        </Item>
        <Separator />
        <Item onClick={() => actions.remove(p)}>
          <FolderMinus className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.folder.menu.remove)}
        </Item>
      </>
    );
  }
  return (
    <>
      <Item onClick={() => actions.openById(p.id)}>
        <FileText className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.openProject)}
      </Item>
      {newWindowItem}
      <Item onClick={() => actions.details(p)}>
        <Info className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.details)}
      </Item>
      <Item onClick={() => actions.history(p)}>
        <History className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.exportHistory)}
      </Item>
      <Item onClick={() => actions.exportZip(p)}>
        <FileArchive className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.exportSourceZip)}
      </Item>
      <Item onClick={() => actions.fork(p)}>
        <GitFork className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.fork)}
      </Item>
      <Separator />
      <Item
        className="text-[var(--destructive-text)] focus:text-[var(--destructive-text)]"
        onClick={() => actions.trash(p)}
      >
        <Trash2 className="mr-2 size-4" strokeWidth={1.75} /> {t(($) => $.library.projects.delete)}
      </Item>
    </>
  );
}

function openOrSelect(
  event: Readonly<{ metaKey: boolean; ctrlKey: boolean }>,
  project: ProjectInfo,
  actions: ProjectCardActions,
): void {
  if (project.unreadable) return;
  if (!isSelectionModifier(event)) {
    actions.open(project);
    return;
  }
  if (!project.recovery_pending) useLibrarySelectionStore.getState().toggle(project.id);
}

function openInNewWindowOnMiddleClick(
  event: Readonly<{ button: number; preventDefault: () => void }>,
  project: ProjectInfo,
  actions: ProjectCardActions,
): void {
  if (event.button !== 1 || !actions.openInNewWindow || project.recovery_pending || project.unreadable) return;
  event.preventDefault();
  actions.openInNewWindow(project);
}

function selectionItem(project: ProjectInfo, selected: boolean) {
  return {
    [LIBRARY_ITEM]: project.id,
    [LIBRARY_ITEM_LOCKED]: project.recovery_pending || project.unreadable ? "" : undefined,
    "data-selected": selected ? "true" : undefined,
  };
}

export type ProjectCardData = Readonly<{
  folderStateOf: (project: ProjectInfo) => UnavailableFolder | null;
  updatedAtOf: (project: ProjectInfo) => number;
  favorites: ReadonlySet<string>;
  metaByProject?: Readonly<Record<string, ManuscriptMeta>>;
  actions: ProjectCardActions;
}>;

const LIST_UNMEASURED_ROWS = 16;

function SortHeaderButton({
  label,
  column,
  sort,
  onSort,
  align = "left",
}: Readonly<{
  label: string;
  column: ManuscriptSortColumn;
  sort: ManuscriptTableSort | null;
  onSort?: (column: ManuscriptSortColumn) => void;
  align?: "left" | "right";
}>) {
  const active = sort?.column === column;
  if (!onSort) {
    return <span>{label}</span>;
  }
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      className={cn(
        "inline-flex items-center gap-1 rounded-[4px] px-1 py-0.5 text-[0.6875rem] font-medium uppercase tracking-[0.06em] transition-colors hover:text-foreground",
        align === "right" ? "-mr-1 flex-row-reverse" : "-ml-1",
        active ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span>{label}</span>
      {active ? (
        sort.direction === "asc" ? (
          <ArrowUp aria-hidden="true" className="size-3 shrink-0" strokeWidth={1.75} />
        ) : (
          <ArrowDown aria-hidden="true" className="size-3 shrink-0" strokeWidth={1.75} />
        )
      ) : null}
    </button>
  );
}

function SyncStatusIcon({ status }: Readonly<{ status: ProjectCloudStatus }>) {
  switch (status.kind) {
    case "syncing":
      return <Spinner size="sm" strokeWidth={1.75} />;
    case "transferring":
      return status.progress?.phase === "uploading" ? (
        <ArrowUp aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />
      ) : (
        <ArrowDown aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />
      );
    case "held":
    case "quarantined":
      return <ShieldAlert aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />;
    case "conflict":
      return <Copy aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />;
    case "quotaFull":
    case "error":
      return <AlertCircle aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />;
    case "revoked":
    case "pausedGlobal":
    case "pausedProject":
      return <CloudOff aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />;
    case "retrying":
      return <RefreshCw aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />;
    case "suspended":
      return <Pause aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />;
    case "pending":
      return <Clock3 aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />;
    case "localOnly":
      return <FolderOpen aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />;
    case "synced":
      return <Cloud aria-hidden="true" strokeWidth={1.75} className="size-3 shrink-0" />;
    default:
      return null;
  }
}

function syncToneClass(tone: ProjectCloudStatus["tone"]): string {
  if (tone === "signal") return "font-medium text-[var(--signal)]";
  if (tone === "danger") return "font-medium text-[var(--destructive-text)]";
  return "text-muted-foreground";
}

function useRowCloudStatus(
  localId: string,
  linked: boolean,
  enabled: boolean,
): ProjectCloudStatus | null {
  const cloudStatus = useCloudStore((s) => (enabled ? s.status : "unknown"));
  const cloudState = useCloudStore((s) => (enabled ? s.state : null));
  const progressMap = useCloudStore((s) => (enabled ? s.progress : EMPTY_PROGRESS));
  const syncing = useCloudStore((s) => (enabled ? s.syncing : false));
  const syncError = useCloudStore((s) => (enabled ? s.syncError : null));
  const pendingProjects = useCloudStore((s) => (enabled ? s.pendingProjects : EMPTY_IDS));
  const suspendedProjects = useCloudStore((s) => (enabled ? s.suspendedProjects : EMPTY_IDS));
  const resumedAtMap = useCloudStore((s) => (enabled ? s.resumedAt : EMPTY_RESUMED));
  const nextRetryAtMs = useCloudStore((s) => (enabled ? s.nextRetryAtMs : null));
  const retryDelayMs = useCloudStore((s) => (enabled ? s.retryDelayMs : null));
  const autoSync = useCloudStore((s) => (enabled ? s.autoSync : true));
  if (!enabled) return null;
  return deriveProjectCloudStatus({
    localId,
    linked,
    cloudStatus,
    cloudState,
    progressMap,
    syncing,
    syncError,
    pendingProjects,
    suspendedProjects,
    resumedAtMap,
    nextRetryAtMs,
    retryDelayMs,
    autoSync,
  });
}

const EMPTY_PROGRESS: Readonly<Record<string, never>> = {};
const EMPTY_IDS: readonly string[] = [];
const EMPTY_RESUMED: Readonly<Record<string, number>> = {};

const ManuscriptRow = memo(function ManuscriptRow({
  project: p,
  folderState,
  updatedAt,
  starred,
  meta,
  syncNowMs,
  showCloudSync,
  actions,
}: Readonly<{
  project: ProjectInfo;
  folderState: UnavailableFolder | null;
  updatedAt: number;
  starred: boolean;
  meta: ManuscriptMeta | undefined;
  syncNowMs: number;
  showCloudSync: boolean;
  actions: ProjectCardActions;
}>) {
  const { t } = useTranslation(["common", "library"]);
  const { t: tCloud } = useTranslation(["cloud"]);
  const cloudProvider = useCloudProviderName();
  const autoSync = useCloudStore((s) => s.autoSync);
  const selected = useLibrarySelectionStore((state) => state.ids.has(p.id));
  const anySelected = useLibrarySelectionStore((state) => state.ids.size > 0);
  const setStatus = useManuscriptMetaStore((state) => state.setStatus);
  const recoveryPending = p.recovery_pending;
  const unreadable = p.unreadable ?? null;
  const locked = recoveryPending || unreadable !== null;
  const favoriteLabels = projectFavoriteLabels(t);
  const favoriteLabel = starred ? favoriteLabels.remove : favoriteLabels.add;
  const linked = isFolderProject(p);
  const wordCount = resolveManuscriptWordCount(meta?.wordCount, updatedAt);
  const statusText = recoveryPending
    ? t(($) => $.library.home.manuscript.recoveryNeeded)
    : manuscriptStatusLabel(t, meta?.status);
  const wordCountText =
    wordCount.kind === "none"
      ? MANUSCRIPT_UNSET_DASH
      : wordCount.kind === "stale"
        ? `${formatNumber(wordCount.words)} · ${t(($) => $.library.home.manuscript.stale)}`
        : formatNumber(wordCount.words);

  const cloudSyncStatus = useRowCloudStatus(p.id, linked, showCloudSync && !locked);
  const cloudSyncLabel = cloudSyncStatus
    ? compactStatusLabel(tCloud, cloudSyncStatus, syncNowMs)
    : "";
  const cloudSyncHint = cloudSyncStatus
    ? compactStatusTooltip(tCloud, cloudSyncStatus, cloudProvider, autoSync, syncNowMs)
    : null;

  const narrowMetaParts: Array<{ key: string; text: string; tone?: "signal" | "danger" }> = [];
  if (!locked && !folderState) {
    if (meta?.status) narrowMetaParts.push({ key: "status", text: statusText });
    if (wordCount.kind !== "none") narrowMetaParts.push({ key: "words", text: wordCountText });
    if (cloudSyncStatus && cloudSyncLabel) {
      narrowMetaParts.push({
        key: "sync",
        text: cloudSyncLabel,
        tone: cloudSyncStatus.tone === "muted" ? undefined : cloudSyncStatus.tone,
      });
    }
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <tr
          tabIndex={0}
          {...{ [ROW_WINDOW_ITEM]: "" }}
          {...selectionItem(p, selected)}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter") {
              event.preventDefault();
              if (!unreadable) actions.open(p);
            } else if (event.key === " " && !locked) {
              event.preventDefault();
              useLibrarySelectionStore.getState().toggle(p.id);
            }
          }}
          className={cn(
            "group h-11 border-b border-border/50 transition-colors last:border-b-0 hover:bg-muted/40",
            selected && "bg-muted/60 hover:bg-muted/70",
          )}
        >
          <td className="w-9 py-1.5 pl-3 pr-1.5 align-middle">
            {!locked ? (
              <span
                data-slot="row-checkbox"
                className={cn(
                  "inline-flex items-center justify-center transition-opacity",
                  selected || anySelected
                    ? "opacity-100"
                    : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                )}
              >
                <Checkbox
                  checked={selected}
                  aria-label={t(($) => $.library.home.manuscript.selectRow, { name: p.name })}
                  onClick={(event) => event.stopPropagation()}
                  onCheckedChange={() => useLibrarySelectionStore.getState().toggle(p.id)}
                />
              </span>
            ) : null}
          </td>

          <td className="min-w-0 py-1.5 pr-3 align-middle">
            <button
              type="button"
              aria-label={projectOpenLabel(t, p)}
              aria-disabled={unreadable ? true : undefined}
              onClick={(event) => openOrSelect(event, p, actions)}
              onAuxClick={(event) => openInNewWindowOnMiddleClick(event, p, actions)}
              className="flex w-full min-w-0 items-center gap-2.5 rounded-[4px] py-0.5 text-left"
            >
              {linked ? (
                <Folder
                  aria-hidden="true"
                  strokeWidth={1.75}
                  className={cn("size-4 shrink-0 text-muted-foreground", folderState && "opacity-55")}
                />
              ) : (
                <FileText
                  aria-hidden="true"
                  strokeWidth={1.75}
                  className="size-4 shrink-0 text-muted-foreground"
                />
              )}
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block truncate text-sm font-medium text-foreground",
                    folderState && "text-muted-foreground",
                  )}
                >
                  {p.name}
                </span>
                {unreadable ? (
                  <Tooltip label={unreadable.detail} side="top" className="block min-w-0">
                    <span className="block truncate text-[0.6875rem] font-medium text-[var(--destructive-text)]">
                      {unreadableProjectReason(t, unreadable.kind)}
                    </span>
                  </Tooltip>
                ) : recoveryPending ? (
                  <span className="block truncate text-[0.6875rem] font-medium text-[var(--destructive-text)]">
                    {t(($) => $.library.projects.openToRecover)}
                  </span>
                ) : folderState ? (
                  <FolderStateLine state={folderState} className="block truncate text-[0.6875rem]" />
                ) : narrowMetaParts.length > 0 ? (
                  <span
                    data-testid="manuscript-narrow-meta"
                    className="block truncate text-[0.6875rem] tabular-nums text-muted-foreground sm:hidden"
                  >
                    {narrowMetaParts.map((part, index) => (
                      <span key={part.key}>
                        {index > 0 ? " · " : ""}
                        <span
                          className={
                            part.tone === "signal"
                              ? "font-medium text-[var(--signal)]"
                              : part.tone === "danger"
                                ? "font-medium text-[var(--destructive-text)]"
                                : undefined
                          }
                        >
                          {part.text}
                        </span>
                      </span>
                    ))}
                  </span>
                ) : null}
              </span>
            </button>
          </td>

          <td className="hidden w-[8.25rem] py-1.5 pr-3 align-middle sm:table-cell">
            {unreadable ? (
              <span className="block truncate text-xs font-medium text-[var(--destructive-text)]">
                {t(($) => $.library.projects.unreadable.status)}
              </span>
            ) : recoveryPending ? (
              <span className="block truncate text-xs font-medium text-[var(--destructive-text)]">
                {statusText}
              </span>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    data-testid={`manuscript-status-trigger-${p.id}`}
                    aria-label={t(($) => $.library.home.manuscript.setStatusFor, { name: p.name })}
                    onClick={(event) => event.stopPropagation()}
                    className={cn(
                      "inline-flex h-7 max-w-full items-center rounded-[4px] px-1.5 -ml-1.5 text-xs transition-colors hover:bg-muted/70",
                      meta?.status ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className="truncate">{statusText}</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-40" onClick={(event) => event.stopPropagation()}>
                  {MANUSCRIPT_STATUSES.map((status) => (
                    <DropdownMenuItem
                      key={status}
                      onClick={() => setStatus(p.id, status)}
                      className={cn(meta?.status === status && "font-medium text-foreground")}
                    >
                      {manuscriptStatusLabel(t, status)}
                    </DropdownMenuItem>
                  ))}
                  {meta?.status ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setStatus(p.id, undefined)}
                        className="text-muted-foreground"
                      >
                        {t(($) => $.library.home.manuscript.statuses.clear)}
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </td>

          <td
            data-testid={`manuscript-words-${p.id}`}
            className="hidden w-[7.5rem] py-1.5 pr-3 text-right align-middle text-xs tabular-nums md:table-cell"
          >
            <span
              className={cn(
                "block truncate",
                wordCount.kind === "fresh" ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {wordCountText}
            </span>
          </td>

          {showCloudSync ? (
            <td
              data-testid={`manuscript-sync-${p.id}`}
              data-sync-kind={cloudSyncStatus?.kind ?? "off"}
              className="hidden w-[9.5rem] py-1.5 pr-3 text-right align-middle md:table-cell"
            >
              {locked || !cloudSyncStatus || !cloudSyncLabel ? (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {MANUSCRIPT_UNSET_DASH}
                </span>
              ) : cloudSyncHint ? (
                <Tooltip label={cloudSyncHint} side="top" className="inline-flex max-w-full justify-end">
                  <span
                    className={cn(
                      "inline-flex max-w-full items-center justify-end gap-1.5 truncate text-xs tabular-nums",
                      syncToneClass(cloudSyncStatus.tone),
                    )}
                  >
                    <SyncStatusIcon status={cloudSyncStatus} />
                    <span className="truncate">{cloudSyncLabel}</span>
                  </span>
                </Tooltip>
              ) : (
                <span
                  className={cn(
                    "inline-flex max-w-full items-center justify-end gap-1.5 truncate text-xs tabular-nums",
                    syncToneClass(cloudSyncStatus.tone),
                  )}
                >
                  <SyncStatusIcon status={cloudSyncStatus} />
                  <span className="truncate">{cloudSyncLabel}</span>
                </span>
              )}
            </td>
          ) : null}

          <td className="w-[4.75rem] py-1.5 pr-3 text-right align-middle sm:w-[6.5rem]">
            <div className="flex shrink-0 items-center justify-end gap-0.5">
              {!locked ? (
                <Tooltip label={projectPreviewLabel(t, p)}>
                  <button
                    type="button"
                    disabled={!p.has_preview || folderState !== null}
                    onClick={(event) => {
                      event.stopPropagation();
                      actions.showPreview(p);
                    }}
                    aria-label={t(($) => $.library.projects.previewNamed, { name: p.name })}
                    className="hidden size-7 shrink-0 items-center justify-center rounded-[4px] text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-0 group-hover:opacity-100 group-hover:disabled:opacity-30 group-focus-within:opacity-100 group-focus-within:disabled:opacity-30 sm:flex"
                  >
                    <Eye aria-hidden="true" className="size-4" strokeWidth={1.75} />
                  </button>
                </Tooltip>
              ) : null}
              {!locked ? (
                <Tooltip label={favoriteLabel}>
                  <button
                    type="button"
                    data-testid={`manuscript-bookmark-${p.id}`}
                    aria-pressed={starred}
                    onClick={(event) => {
                      event.stopPropagation();
                      actions.toggleFavorite(p.id);
                    }}
                    aria-label={favoriteLabel}
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-[4px] transition-opacity hover:bg-accent hover:text-foreground",
                      starred
                        ? "text-foreground opacity-100"
                        : "text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                    )}
                  >
                    {starred ? (
                      <BookmarkCheck aria-hidden="true" className="size-4" strokeWidth={1.75} />
                    ) : (
                      <Bookmark aria-hidden="true" className="size-4" strokeWidth={1.75} />
                    )}
                  </button>
                </Tooltip>
              ) : null}
              {!recoveryPending ? (
                <DropdownMenu>
                  <Tooltip label={t(($) => $.library.projects.actions, { name: p.name })}>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={t(($) => $.library.projects.actions, { name: p.name })}
                        onClick={(event) => event.stopPropagation()}
                        className="flex size-7 shrink-0 items-center justify-center rounded-[4px] text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100"
                      >
                        <MoreHorizontal aria-hidden="true" className="size-4" strokeWidth={1.75} />
                      </button>
                    </DropdownMenuTrigger>
                  </Tooltip>
                  <DropdownMenuContent align="end" className="w-52" onClick={(event) => event.stopPropagation()}>
                    <ProjectMenuItems
                      project={p}
                      reachable={folderState === null}
                      kit={DROPDOWN_MENU_KIT}
                      actions={actions}
                    />
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </td>
        </tr>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ProjectMenuItems
          project={p}
          reachable={folderState === null}
          kit={CONTEXT_MENU_KIT}
          actions={actions}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
});

export function ProjectList({
  projects,
  data,
  scrollRef,
  sort = null,
  onSort,
}: Readonly<{
  projects: readonly ProjectInfo[];
  data: ProjectCardData;
  scrollRef: RefObject<HTMLElement | null>;
  sort?: ManuscriptTableSort | null;
  onSort?: (column: ManuscriptSortColumn) => void;
}>) {
  const { t } = useTranslation(["common", "library"]);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const storeMeta = useManuscriptMetaStore((state) => state.byProject);
  const showCloudSync = useCloudStore((state) => isCloudConfigured(state.status));
  const syncNowMs = useNow(60_000);
  const metaByProject = data.metaByProject ?? storeMeta;
  const columnCount = showCloudSync ? 6 : 5;
  const rows = useRowWindow({
    count: projects.length,
    scrollRef,
    listRef: bodyRef,
    unmeasuredCount: LIST_UNMEASURED_ROWS,
  });

  const ariaSort = (column: ManuscriptSortColumn): "ascending" | "descending" | "none" => {
    if (sort?.column !== column) return "none";
    return sort.direction === "asc" ? "ascending" : "descending";
  };

  return (
    <div data-testid="project-list-card" className={HOME_CARD_SURFACE}>
    <table
      data-testid="project-list"
      className="w-full table-fixed border-collapse text-left"
    >
      <thead className="sticky top-0 z-10 bg-[var(--surface-card)]">
        <tr className="h-9 border-b-[0.5px] border-[var(--surface-card-border)] text-[0.6875rem] font-medium uppercase tracking-[0.06em] text-muted-foreground">
          <th scope="col" className="w-9 pl-3 pr-1.5">
            <span className="sr-only">{t(($) => $.library.home.columns.select)}</span>
          </th>
          <th scope="col" aria-sort={ariaSort("title")} className="min-w-0 pr-3">
            <SortHeaderButton
              label={t(($) => $.library.home.columns.title)}
              column="title"
              sort={sort}
              onSort={onSort}
            />
          </th>
          <th scope="col" aria-sort={ariaSort("status")} className="hidden w-[8.25rem] pr-3 sm:table-cell">
            <SortHeaderButton
              label={t(($) => $.library.home.columns.status)}
              column="status"
              sort={sort}
              onSort={onSort}
            />
          </th>
          <th scope="col" aria-sort={ariaSort("words")} className="hidden w-[7.5rem] pr-3 text-right md:table-cell">
            <SortHeaderButton
              label={t(($) => $.library.home.columns.words)}
              column="words"
              sort={sort}
              onSort={onSort}
              align="right"
            />
          </th>
          {showCloudSync ? (
            <th scope="col" className="hidden w-[9.5rem] pr-3 text-right md:table-cell">
              <span>{t(($) => $.library.home.columns.sync)}</span>
            </th>
          ) : null}
          <th scope="col" className="w-[4.75rem] pr-3 text-right sm:w-[6.5rem]">
            <span className="sr-only">{t(($) => $.library.home.columns.actions)}</span>
          </th>
        </tr>
      </thead>
      <tbody ref={bodyRef}>
        {rows.paddingTop > 0 ? (
          <tr>
            <td colSpan={columnCount} style={{ height: rows.paddingTop, padding: 0 }} />
          </tr>
        ) : null}
        {projects.slice(rows.start, rows.end).map((project) => (
          <ManuscriptRow
            key={project.id}
            project={project}
            folderState={data.folderStateOf(project)}
            updatedAt={data.updatedAtOf(project)}
            starred={data.favorites.has(project.id)}
            meta={metaByProject[project.id]}
            syncNowMs={syncNowMs}
            showCloudSync={showCloudSync}
            actions={data.actions}
          />
        ))}
        {rows.paddingBottom > 0 ? (
          <tr>
            <td colSpan={columnCount} style={{ height: rows.paddingBottom, padding: 0 }} />
          </tr>
        ) : null}
      </tbody>
    </table>
    </div>
  );
}
