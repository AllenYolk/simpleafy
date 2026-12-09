import {
  AlertCircle,
  ChevronRight,
  CloudOff,
  Copy,
  Download,
  FileWarning,
  FolderOpen,
  MoreHorizontal,
  ShieldAlert,
} from "lucide-react";
import { Suspense, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CloudNotice } from "@/components/settings/cloud/CloudNotice";
import { SettingsSwitchIndicator } from "@/components/settings/SettingsToggleRow";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { useNow } from "@/hooks/use-now";
import { describeError } from "@/lib/app-error";
import type { CloudProgress, CloudProject, CloudState } from "@/lib/cloud";
import { formatBytes } from "@/lib/format-bytes";
import { formatList, formatNumber, formatRelativeTimeFrom } from "@/lib/intl";
import { lazy } from "@/lib/preloadable";
import { cn } from "@/lib/utils";
import {
  cloudErrorCode,
  remoteBusyKey,
  useCloudProviderName,
  useCloudStore,
} from "@/store/cloud";

const ConflictCopyDialog = lazy(() => import("@/components/cloud/ConflictCopyDialog"));

type CloudTranslate = ReturnType<typeof useTranslation<["cloud"]>>["t"];

type PendingConfirm = {
  kind: "remove" | "removeRemote" | "replace" | "deleteHeld";
  project: CloudProject;
};

type RemoteListState = "idle" | "loading" | "failed" | "ready";

function attentionRank(project: CloudProject): number {
  if (project.mode === "held") return 0;
  if (project.error || project.conflictCopies.length > 0) return 1;
  return 2;
}

function isUnreadable(project: CloudProject): boolean {
  return cloudErrorCode(project.error) === "cloud.remote_unreadable";
}

function relative(t: CloudTranslate, timestamp: number, now: number): string {
  return formatRelativeTimeFrom(timestamp, now, {
    justNow: t(($) => $.cloud.projects.justNow),
  });
}

function remoteStatus(t: CloudTranslate, project: CloudProject, provider: string): string {
  if (project.recycled) return t(($) => $.cloud.row.recycled);
  if (project.pendingFiles === null) return t(($) => $.cloud.row.onlyInCloud, { provider });
  return project.uploadingFrom
    ? t(($) => $.cloud.row.stillUploading, { device: project.uploadingFrom })
    : t(($) => $.cloud.row.stillUploadingUnknown);
}

function rowStatus(
  t: CloudTranslate,
  project: CloudProject,
  provider: string,
  now: number,
  resumedAt?: number,
): string {
  if (project.mode === "download") return remoteStatus(t, project, provider);
  if (project.mode === "held") return t(($) => $.cloud.row.held);
  if (project.mode === "pause") return t(($) => $.cloud.row.paused);
  if (project.mode === "removed") {
    return project.removedBy
      ? t(($) => $.cloud.row.removed, { device: project.removedBy, provider })
      : t(($) => $.cloud.row.removedUnknown, { provider });
  }
  if (resumedAt !== undefined && project.lastSyncedMs < resumedAt) {
    return t(($) => $.cloud.row.waitingToSync);
  }
  return project.lastSyncedMs > 0
    ? t(($) => $.cloud.row.synced, { time: relative(t, project.lastSyncedMs, now) })
    : t(($) => $.cloud.row.waiting, { provider });
}

function transferText(t: CloudTranslate, progress: CloudProgress): string {
  if (progress.phase === "fetching") {
    return t(($) => $.cloud.transfer.fetching, {
      done: formatBytes(progress.done),
      total: formatBytes(progress.total),
    });
  }
  const values = {
    count: progress.total,
    done: formatNumber(progress.done),
    total: formatNumber(progress.total),
  };
  return progress.phase === "uploading"
    ? t(($) => $.cloud.transfer.uploading, values)
    : t(($) => $.cloud.transfer.downloading, values);
}

function TransferLine({ progress }: Readonly<{ progress: CloudProgress }>) {
  const { t } = useTranslation(["cloud"]);
  const text = transferText(t, progress);
  const share = progress.total > 0 ? (progress.done / progress.total) * 100 : 0;
  return (
    <div data-testid="cloud-transfer" className="mt-1.5 space-y-1">
      <p aria-live="polite" className="text-[0.6875rem] font-medium tabular-nums text-[var(--signal)]">
        {text}
      </p>
      <Progress
        value={share}
        label={text}
        className="h-1 max-w-52 bg-muted"
        indicatorClassName="bg-[var(--signal)]"
      />
    </div>
  );
}

function summaryLine(
  t: CloudTranslate,
  provider: string,
  local: readonly CloudProject[],
  cloudOnly: number,
  remote: RemoteListState,
): string {
  const syncing = local.filter((project) => project.mode === "sync" || project.mode === "held");
  const synced = syncing.filter((project) => project.lastSyncedMs > 0).length;
  const waiting = syncing.length - synced;
  const paused = local.length - syncing.length;
  const parts = [
    synced > 0 ? t(($) => $.cloud.projects.synced, { count: synced }) : null,
    waiting > 0 ? t(($) => $.cloud.projects.waiting, { count: waiting }) : null,
    paused > 0 ? t(($) => $.cloud.projects.paused, { count: paused }) : null,
    cloudOnly > 0 ? t(($) => $.cloud.projects.onlyInCloud, { count: cloudOnly, provider }) : null,
  ].filter((part): part is string => part !== null);
  if (parts.length > 0) return formatList(parts, { type: "unit", style: "short" });
  if (remote === "loading") return t(($) => $.cloud.projects.checking, { provider });
  if (remote === "failed") return t(($) => $.cloud.projects.checkFailed, { provider });
  return t(($) => $.cloud.projects.none);
}

function statusLine(
  t: CloudTranslate,
  provider: string,
  state: CloudState,
  syncError: string | null,
  now: number,
): { text: string; problem: boolean } {
  if (!state.enabled) return { text: t(($) => $.cloud.projects.off), problem: false };
  const problem = syncError ?? state.lastError;
  const code = cloudErrorCode(problem);
  if (
    problem &&
    state.status === "connected" &&
    code !== "cloud.revoked" &&
    code !== "cloud.quota_full"
  ) {
    return {
      text:
        code === "cloud.network"
          ? t(($) => $.cloud.projects.offline, { provider })
          : describeError(problem),
      problem: true,
    };
  }
  if (state.lastSyncedMs > 0) {
    return {
      text: t(($) => $.cloud.projects.lastSynced, {
        time: relative(t, state.lastSyncedMs, now),
      }),
      problem: false,
    };
  }
  return { text: t(($) => $.cloud.projects.notSynced), problem: false };
}

function confirmCopy(
  t: CloudTranslate,
  provider: string,
  pending: PendingConfirm,
): { title: string; description: string; confirmLabel: string } {
  const name = pending.project.name;
  switch (pending.kind) {
    case "remove":
      return {
        title: t(($) => $.cloud.confirm.removeTitle, { name, provider }),
        description: t(($) => $.cloud.confirm.removeDescription, { provider }),
        confirmLabel: t(($) => $.cloud.confirm.removeAction, { provider }),
      };
    case "removeRemote":
      return {
        title: t(($) => $.cloud.confirm.removeTitle, { name, provider }),
        description: t(($) => $.cloud.confirm.removeRemoteDescription, { provider }),
        confirmLabel: t(($) => $.cloud.confirm.removeAction, { provider }),
      };
    case "replace":
      return {
        title: t(($) => $.cloud.confirm.replaceTitle, { name, provider }),
        description: t(($) => $.cloud.confirm.replaceDescription, { provider }),
        confirmLabel: t(($) => $.cloud.confirm.replaceAction),
      };
    case "deleteHeld": {
      const count = pending.project.hold?.count ?? 0;
      if (pending.project.hold?.kind === "remoteDelete") {
        return {
          title: t(($) => $.cloud.confirm.deleteHereTitle),
          description: t(($) => $.cloud.confirm.deleteHereDescription, {
            count,
            name,
            provider,
          }),
          confirmLabel: t(($) => $.cloud.confirm.deleteHereAction),
        };
      }
      return {
        title: t(($) => $.cloud.confirm.deleteTitle, { provider }),
        description: t(($) => $.cloud.confirm.deleteDescription, {
          count,
          name,
          provider,
        }),
        confirmLabel: t(($) => $.cloud.confirm.deleteAction, { provider }),
      };
    }
  }
}

function ProjectSwitch({ project }: Readonly<{ project: CloudProject }>) {
  const { t } = useTranslation(["cloud"]);
  const localId = project.localId as string;
  const busy = useCloudStore((s) => s.busyProjects.includes(localId));
  const setProjectMode = useCloudStore((s) => s.setProjectMode);
  const on = project.mode === "sync" || project.mode === "held";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={t(($) => $.cloud.row.syncSwitch, { name: project.name })}
      disabled={busy}
      onClick={() => void setProjectMode(localId, on ? "pause" : "sync")}
      className="inline-flex shrink-0 rounded-full p-1 transition-colors hover:bg-muted/60 focus-visible:bg-focus focus-visible:text-focus-foreground disabled:cursor-not-allowed disabled:opacity-50"
    >
      <SettingsSwitchIndicator checked={on} />
    </button>
  );
}

function DownloadButton({ project }: Readonly<{ project: CloudProject }>) {
  const { t } = useTranslation(["cloud"]);
  const downloadingThis = useCloudStore((s) => s.downloading.includes(project.cloudId));
  const anyDownload = useCloudStore(
    (s) => s.downloading.length > 0 || s.downloadProgress !== null,
  );
  const removing = useCloudStore((s) => s.busyProjects.includes(remoteBusyKey(project.cloudId)));
  const downloadProject = useCloudStore((s) => s.downloadProject);
  const label = project.recycled
    ? t(($) => $.cloud.row.restore, { name: project.name })
    : t(($) => $.cloud.row.download, { name: project.name });
  return (
    <Tooltip label={label} side="left">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label={label}
        data-testid="cloud-project-download"
        disabled={anyDownload || removing}
        onClick={() => void downloadProject(project.cloudId)}
      >
        {downloadingThis ? (
          <Spinner size="sm" />
        ) : (
          <Download aria-hidden strokeWidth={1.75} className="size-3.5" />
        )}
      </Button>
    </Tooltip>
  );
}

function RowMenu({
  project,
  busyKey,
  onRemove,
}: Readonly<{ project: CloudProject; busyKey: string; onRemove: () => void }>) {
  const { t } = useTranslation(["cloud"]);
  const provider = useCloudProviderName();
  const busy = useCloudStore(
    (s) => s.busyProjects.includes(busyKey) || s.downloading.includes(project.cloudId),
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          disabled={busy}
          aria-label={t(($) => $.cloud.row.more, { name: project.name })}
          data-testid="cloud-project-menu"
        >
          {busy && project.localId === null ? (
            <Spinner size="sm" />
          ) : (
            <MoreHorizontal aria-hidden strokeWidth={1.75} className="size-3.5" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="z-[100]">
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          data-testid="cloud-project-remove"
          onSelect={onRemove}
        >
          <CloudOff aria-hidden strokeWidth={1.75} className="size-3.5" />
          {t(($) => $.cloud.row.remove, { provider })}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HeldNotice({
  project,
  onDelete,
}: Readonly<{ project: CloudProject; onDelete: () => void }>) {
  const { t } = useTranslation(["cloud"]);
  const localId = project.localId as string;
  const busy = useCloudStore((s) => s.busyProjects.includes(localId));
  const resolveHold = useCloudStore((s) => s.resolveHold);
  const provider = useCloudProviderName();
  const hold = project.hold;
  if (!hold) return null;
  const remote = hold.kind === "remoteDelete";
  return (
    <CloudNotice
      tone="signal"
      icon={ShieldAlert}
      testId="cloud-project-held"
      className="mt-2"
      actions={
        <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            data-testid="cloud-project-hold-restore"
            onClick={() => void resolveHold(localId, "restore")}
          >
            {busy ? <Spinner size="sm" /> : null}
            {remote
              ? t(($) => $.cloud.row.putBackInCloud, { provider })
              : t(($) => $.cloud.row.putBack)}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            data-testid="cloud-project-hold-delete"
            onClick={onDelete}
            className="text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:bg-focus focus-visible:text-focus-foreground"
          >
            {remote
              ? t(($) => $.cloud.row.deleteHere)
              : t(($) => $.cloud.row.deleteToo, { provider })}
          </Button>
        </>
      }
    >
      {remote
        ? t(($) => $.cloud.row.heldRemoteMessage, {
            count: hold.count,
            total: hold.total,
            provider,
          })
        : t(($) => $.cloud.row.heldMessage, {
            count: hold.count,
            total: hold.total,
            provider,
          })}
    </CloudNotice>
  );
}

function UnreadableNotice({
  project,
  onReplace,
}: Readonly<{ project: CloudProject; onReplace: () => void }>) {
  const { t } = useTranslation(["cloud"]);
  const busy = useCloudStore((s) => s.busyProjects.includes(project.localId as string));
  return (
    <CloudNotice
      tone="danger"
      icon={FileWarning}
      testId="cloud-project-unreadable"
      className="mt-2"
      actions={
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          data-testid="cloud-project-replace"
          onClick={onReplace}
        >
          {busy ? <Spinner size="sm" /> : null}
          {t(($) => $.cloud.row.replace)}
        </Button>
      }
    >
      {describeError(project.error)}
    </CloudNotice>
  );
}

function ConflictNotice({ project }: Readonly<{ project: CloudProject }>) {
  const { t } = useTranslation(["cloud"]);
  const localId = project.localId as string;
  const busy = useCloudStore((s) => s.busyProjects.includes(localId));
  const dismissConflicts = useCloudStore((s) => s.dismissConflicts);
  const [comparing, setComparing] = useState<string | null>(null);
  const copies = project.conflictCopies;
  const conflict = useMemo(
    () =>
      comparing === null
        ? null
        : {
            projectId: localId,
            title: project.name,
            copies: [comparing, ...copies.filter((path) => path !== comparing)],
          },
    [comparing, copies, localId, project.name],
  );
  const count = project.conflictCopies.length || project.conflicts;
  return (
    <>
      <CloudNotice
        tone="signal"
        icon={Copy}
        testId="cloud-project-conflicts"
        className="mt-2"
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            data-testid="cloud-project-dismiss-conflicts"
            onClick={() => void dismissConflicts(localId)}
          >
            {t(($) => $.cloud.row.dismiss)}
          </Button>
        }
        details={
          project.conflictCopies.length > 0 ? (
            <ul
              aria-label={t(($) => $.cloud.row.conflictsLabel, { name: project.name })}
              className="mt-2 space-y-1 pl-5.5"
            >
              {project.conflictCopies.map((path) => (
                <li key={path} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 select-text break-all font-mono text-[0.6875rem] text-foreground">
                    {path}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={busy}
                    data-testid="cloud-project-review-conflict"
                    aria-label={t(($) => $.cloud.row.compareLabel, { path })}
                    onClick={() => setComparing(path)}
                  >
                    {t(($) => $.cloud.row.compare)}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null
        }
      >
        <span className="block font-medium text-foreground">
          {t(($) => $.cloud.row.conflicts, { count })}
        </span>
        <span className="block text-muted-foreground">
          {t(($) => $.cloud.row.conflictsHelp, { count })}
        </span>
      </CloudNotice>
      {conflict ? (
        <Suspense fallback={null}>
          <ConflictCopyDialog conflict={conflict} onClose={() => setComparing(null)} />
        </Suspense>
      ) : null}
    </>
  );
}

function SkippedFiles({ project }: Readonly<{ project: CloudProject }>) {
  const { t } = useTranslation(["cloud"]);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const label = t(($) => $.cloud.row.skipped, { count: project.skipped });
  if (project.skippedFiles.length === 0) {
    return <p className="mt-1 text-[0.6875rem] tabular-nums text-muted-foreground">{label}</p>;
  }
  const more = project.skipped - project.skippedFiles.length;
  return (
    <div className="mt-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        data-testid="cloud-project-skipped"
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1 rounded-sm text-[0.6875rem] tabular-nums text-muted-foreground transition-colors hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
      >
        <ChevronRight
          aria-hidden
          strokeWidth={1.75}
          className={cn(
            "size-3 shrink-0 motion-safe:transition-transform",
            open && "rotate-90",
          )}
        />
        {label}
      </button>
      {open ? (
        <ul
          id={listId}
          aria-label={t(($) => $.cloud.row.skippedLabel, { name: project.name })}
          className="mt-1.5 space-y-1 border-l border-border/70 pl-3 text-[0.6875rem]"
        >
          {project.skippedFiles.map((file) => (
            <li key={file.path} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span className="min-w-0 select-text break-all font-mono text-foreground">
                {file.path}
              </span>
              <span className="text-muted-foreground">
                {t(($) => $.cloud.row.skipReason[file.reason])}
              </span>
            </li>
          ))}
          {more > 0 ? (
            <li className="tabular-nums text-muted-foreground">
              {t(($) => $.cloud.row.skippedMore, { count: more })}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

function RowSize({ project }: Readonly<{ project: CloudProject }>) {
  const { t } = useTranslation(["cloud"]);
  if (project.sizeBytes <= 0) return null;
  const size = formatBytes(project.sizeBytes);
  return (
    <span className="shrink-0 text-[0.6875rem] tabular-nums text-muted-foreground">
      {project.mode === "download" && project.pendingFiles !== null
        ? t(($) => $.cloud.row.sizeSoFar, { size })
        : size}
    </span>
  );
}

function RowNotices({
  project,
  onConfirm,
}: Readonly<{ project: CloudProject; onConfirm: (pending: PendingConfirm) => void }>) {
  const conflicted = project.conflictCopies.length > 0 || project.conflicts > 0;
  const unreadable = project.localId !== null && isUnreadable(project);
  return (
    <>
      {project.mode === "held" && project.localId ? (
        <HeldNotice
          project={project}
          onDelete={() => onConfirm({ kind: "deleteHeld", project })}
        />
      ) : null}
      {unreadable ? (
        <UnreadableNotice
          project={project}
          onReplace={() => onConfirm({ kind: "replace", project })}
        />
      ) : null}
      {project.error && !unreadable ? (
        <CloudNotice tone="danger" icon={AlertCircle} testId="cloud-project-error" className="mt-2">
          {describeError(project.error)}
        </CloudNotice>
      ) : null}
      {conflicted && project.localId ? <ConflictNotice project={project} /> : null}
    </>
  );
}

function ProjectRow({
  project,
  now,
  onConfirm,
}: Readonly<{
  project: CloudProject;
  now: number;
  onConfirm: (pending: PendingConfirm) => void;
}>) {
  const { t } = useTranslation(["cloud"]);
  const provider = useCloudProviderName();
  const progress = useCloudStore(
    (s) => s.progress[project.localId ?? project.cloudId] ?? s.progress[project.cloudId],
  );
  const resumedAt = useCloudStore((s) =>
    project.localId ? s.resumedAt[project.localId] : undefined,
  );
  const canRemoveLocal = project.localId !== null && project.cloudId !== "" && project.mode !== "removed";
  const canRemoveRemote = project.localId === null && project.cloudId !== "";
  const busyKey = project.localId ?? remoteBusyKey(project.cloudId);

  return (
    <li
      data-testid={`cloud-project-${project.localId ?? project.cloudId}`}
      className="py-2.5"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <Tooltip label={project.name} className="min-w-0">
              <span className="block truncate text-[0.8125rem] font-medium text-foreground">
                {project.name}
              </span>
            </Tooltip>
          </div>
          <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
            {rowStatus(t, project, provider, now, resumedAt)}
          </p>
          {progress ? <TransferLine progress={progress} /> : null}
          {project.skipped > 0 ? <SkippedFiles project={project} /> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <RowSize project={project} />
          {project.localId !== null ? <ProjectSwitch project={project} /> : null}
          {project.mode === "download" ? <DownloadButton project={project} /> : null}
          {canRemoveLocal ? (
            <RowMenu
              project={project}
              busyKey={busyKey}
              onRemove={() => onConfirm({ kind: "remove", project })}
            />
          ) : null}
          {canRemoveRemote ? (
            <RowMenu
              project={project}
              busyKey={busyKey}
              onRemove={() => onConfirm({ kind: "removeRemote", project })}
            />
          ) : null}
        </div>
      </div>
      <RowNotices project={project} onConfirm={onConfirm} />
    </li>
  );
}

function RemoteListStatus({ state }: Readonly<{ state: RemoteListState }>) {
  const { t } = useTranslation(["cloud"]);
  const retryDetails = useCloudStore((s) => s.retryDetails);
  const provider = useCloudProviderName();
  if (state === "loading") {
    return (
      <li
        data-testid="cloud-remote-loading"
        className="flex items-center gap-2 py-2.5 text-xs text-muted-foreground"
      >
        <Spinner size="sm" />
        {t(($) => $.cloud.projects.checking, { provider })}
      </li>
    );
  }
  if (state !== "failed") return null;
  return (
    <li
      data-testid="cloud-remote-error"
      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
    >
      <span className="text-destructive">
        {t(($) => $.cloud.projects.checkFailed, { provider })}
      </span>
      <Button type="button" size="sm" variant="outline" onClick={() => void retryDetails()}>
        {t(($) => $.cloud.tryAgain)}
      </Button>
    </li>
  );
}

export function CloudProjectsLedger() {
  const { t } = useTranslation(["cloud"]);
  const headingId = useId();
  const state = useCloudStore((s) => s.state);
  const remote = useCloudStore((s) => s.remote);
  const syncError = useCloudStore((s) => s.syncError);
  const progress = useCloudStore((s) => s.downloadProgress);
  const anyDownload = useCloudStore((s) => s.downloading.length > 0);
  const downloadAll = useCloudStore((s) => s.downloadAll);
  const remoteList = useCloudStore((s): RemoteListState => {
    if (s.status !== "connected") return "idle";
    if (!s.detailsLoaded) return "loading";
    return s.detailsError ? "failed" : "ready";
  });
  const resolveHold = useCloudStore((s) => s.resolveHold);
  const removeProject = useCloudStore((s) => s.removeProject);
  const removeRemote = useCloudStore((s) => s.removeRemote);
  const replaceRemote = useCloudStore((s) => s.replaceRemote);
  const provider = useCloudProviderName();
  const now = useNow();
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);

  if (!state) return null;

  const local = [...state.projects].sort((a, b) => attentionRank(a) - attentionRank(b));
  const known = new Set(local.map((project) => project.cloudId).filter(Boolean));
  const cloudOnly = remote.filter(
    (project) => project.mode === "download" && !known.has(project.cloudId),
  );
  const downloadable = cloudOnly.filter((project) => !project.recycled).length;
  const status = statusLine(t, provider, state, syncError, now);
  const settled = remoteList === "ready" || remoteList === "idle";
  const empty = local.length === 0 && cloudOnly.length === 0 && settled;
  const copy = confirm ? confirmCopy(t, provider, confirm) : null;

  const confirmAction = () => {
    if (!confirm) return;
    const { kind, project } = confirm;
    setConfirm(null);
    if (kind === "removeRemote") {
      void removeRemote(project.cloudId);
      return;
    }
    if (!project.localId) return;
    if (kind === "remove") void removeProject(project.localId);
    else if (kind === "replace") void replaceRemote(project.localId);
    else void resolveHold(project.localId, "delete");
  };

  return (
    <section aria-labelledby={headingId} className="space-y-2.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2">
            <h4 id={headingId} className="text-sm font-medium text-foreground">
              {t(($) => $.cloud.projects.title)}
            </h4>
            <span className="text-xs tabular-nums text-muted-foreground">
              {summaryLine(t, provider, local, cloudOnly.length, remoteList)}
            </span>
          </div>
          <p
            data-testid="cloud-sync-status"
            className={cn(
              "mt-0.5 text-xs tabular-nums",
              status.problem ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {status.text}
          </p>
        </div>
        {downloadable > 0 || progress ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="cloud-download-all"
            disabled={progress !== null || anyDownload}
            onClick={() => void downloadAll()}
          >
            {progress ? (
              <Spinner size="sm" />
            ) : (
              <Download aria-hidden strokeWidth={1.75} className="size-3.5" />
            )}
            {progress
              ? t(($) => $.cloud.projects.downloading, {
                  current: Math.min(progress.done + 1, progress.total),
                  total: progress.total,
                })
              : t(($) => $.cloud.projects.downloadAll)}
          </Button>
        ) : null}
      </div>

      {empty ? (
        <p className="border-y border-border/70 py-4 text-xs text-muted-foreground">
          {t(($) => $.cloud.projects.empty, { provider })}
        </p>
      ) : (
        <ul
          aria-label={t(($) => $.cloud.projects.listLabel)}
          className="divide-y divide-border/60 border-y border-border/70"
        >
          {local.map((project) => (
            <ProjectRow
              key={project.localId ?? project.cloudId}
              project={project}
              now={now}
              onConfirm={setConfirm}
            />
          ))}
          {cloudOnly.map((project) => (
            <ProjectRow
              key={`cloud:${project.cloudId}`}
              project={project}
              now={now}
              onConfirm={setConfirm}
            />
          ))}
          <RemoteListStatus state={remoteList} />
        </ul>
      )}

      {state.linkedCount > 0 ? (
        <div
          data-testid="cloud-linked-note"
          className="flex items-start gap-2 pt-1 text-xs leading-relaxed text-muted-foreground"
        >
          <FolderOpen
            aria-hidden
            strokeWidth={1.75}
            className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
          />
          <span className="tabular-nums">
            {t(($) => $.cloud.projects.linkedNote, { count: state.linkedCount })}
          </span>
        </div>
      ) : null}

      <ConfirmationDialog
        open={copy !== null}
        destructive
        title={copy?.title ?? ""}
        description={copy?.description ?? ""}
        confirmLabel={copy?.confirmLabel ?? ""}
        onConfirm={confirmAction}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}
