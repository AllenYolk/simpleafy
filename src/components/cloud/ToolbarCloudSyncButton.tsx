import {
  AlertCircle,
  Cloud,
  CloudAlert,
  CloudOff,
  Copy,
  HardDrive,
  Pause,
  RefreshCw,
  Settings,
  ShieldAlert,
} from "lucide-react";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  compactStatusLabel,
  deriveProjectCloudStatus,
  formatCloudErrorReason,
  formatCompactRelativeTime,
  formatDetailedTransfer,
  formatRetryNotice,
  isCloudConfigured,
  openCloudSyncSettings,
  type ProjectCloudStatus,
} from "@/components/cloud/cloud-status";
import { ToolbarAction } from "@/components/layout/ToolbarAction";
import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { useNow } from "@/hooks/use-now";
import {
  cloudSyncSuspension,
  type CloudProviderKind,
  type CloudSyncSuspension,
} from "@/lib/cloud";
import { cloudProviderName } from "@/lib/cloud-providers";
import { lazy } from "@/lib/preloadable";
import { isLibraryProject } from "@/lib/project-location";
import { cn } from "@/lib/utils";
import { useCloudStore } from "@/store/cloud";
import { useFilesStore } from "@/store/files";

const ConflictCopyDialog = lazy(() => import("@/components/cloud/ConflictCopyDialog"));

function ProviderGlyph({ kind }: Readonly<{ kind: CloudProviderKind | null }>) {
  if (kind === "s3") {
    return (
      <HardDrive
        aria-hidden="true"
        strokeWidth={1.75}
        className="size-3.5 shrink-0 text-muted-foreground"
      />
    );
  }
  return (
    <Cloud
      aria-hidden="true"
      strokeWidth={1.75}
      className="size-3.5 shrink-0 text-muted-foreground"
    />
  );
}

function TriggerIcon({ status }: Readonly<{ status: ProjectCloudStatus }>) {
  switch (status.kind) {
    case "transferring":
    case "syncing":
      return <Spinner size="sm" strokeWidth={1.75} />;
    case "held":
      return (
        <ShieldAlert
          aria-hidden="true"
          strokeWidth={1.75}
          className="size-4 text-[var(--signal)]"
        />
      );
    case "conflict":
      return (
        <CloudAlert
          aria-hidden="true"
          strokeWidth={1.75}
          className="size-4 text-[var(--signal)]"
        />
      );
    case "revoked":
    case "quotaFull":
    case "error":
      return (
        <CloudOff
          aria-hidden="true"
          strokeWidth={1.75}
          className="size-4 text-[var(--destructive-text)]"
        />
      );
    case "pausedGlobal":
    case "pausedProject":
    case "retrying":
      return <CloudOff aria-hidden="true" strokeWidth={1.75} className="size-4" />;
    case "suspended":
      return <Pause aria-hidden="true" strokeWidth={1.75} className="size-4" />;
    case "quarantined":
      return (
        <ShieldAlert
          aria-hidden="true"
          strokeWidth={1.75}
          className="size-4 text-[var(--signal)]"
        />
      );
    default:
      return <Cloud aria-hidden="true" strokeWidth={1.75} className="size-4" />;
  }
}

export function ToolbarCloudSyncButton() {
  const projectId = useFilesStore((s) => s.projectId);
  const manifestHome = useFilesStore((s) => s.manifestHome);
  const currentProject = useFilesStore((s) =>
    s.projectId ? s.projects.find((entry) => entry.id === s.projectId) ?? null : null,
  );
  const cloudStatus = useCloudStore((s) => s.status);
  const cloudState = useCloudStore((s) => s.state);

  const isLibrary =
    projectId !== null &&
    (currentProject ? isLibraryProject(currentProject) : manifestHome === "library");

  if (!projectId || !isLibrary || !isCloudConfigured(cloudStatus) || !cloudState) {
    return null;
  }

  return <ConnectedToolbarCloudSyncButton projectId={projectId} />;
}

function ConnectedToolbarCloudSyncButton({ projectId }: Readonly<{ projectId: string }>) {
  const { t } = useTranslation(["cloud"]);
  const projectName = useFilesStore((s) => s.projectName);
  const cloudStatus = useCloudStore((s) => s.status);
  const cloudState = useCloudStore((s) => s.state);
  const progressMap = useCloudStore((s) => s.progress);
  const syncing = useCloudStore((s) => s.syncing);
  const syncError = useCloudStore((s) => s.syncError);
  const pendingProjects = useCloudStore((s) => s.pendingProjects);
  const suspendedProjects = useCloudStore((s) => s.suspendedProjects);
  const resumedAtMap = useCloudStore((s) => s.resumedAt);
  const nextRetryAtMs = useCloudStore((s) => s.nextRetryAtMs);
  const retryDelayMs = useCloudStore((s) => s.retryDelayMs);
  const autoSync = useCloudStore((s) => s.autoSync);
  const syncNow = useCloudStore((s) => s.syncNow);
  const setProjectMode = useCloudStore((s) => s.setProjectMode);
  const lastReport = useCloudStore((s) => s.lastReport);

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [suspension, setSuspension] = useState<CloudSyncSuspension | null>(null);
  const [resumeToken, setResumeToken] = useState(0);
  const [resuming, setResuming] = useState(false);
  const now = useNow(60_000);
  const enabled = cloudStatus === "connected" && cloudState?.enabled === true;

  // The backend owns why sync is held: ask it when the popover opens, after
  // every sync round, after a resume and when a project stops or starts being
  // held for a turn, so the bar never shows a stale reason.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the popover, the last round, a resume and the held projects are refresh triggers, not values the effect reads.
  useEffect(() => {
    if (!enabled) {
      setSuspension(null);
      return;
    }
    let current = true;
    cloudSyncSuspension(projectId)
      .then((value) => { if (current) setSuspension(value); })
      .catch(() => { if (current) setSuspension(null); });
    return () => { current = false; };
  }, [projectId, enabled, popoverOpen, lastReport, resumeToken, suspendedProjects]);

  const resume = async () => {
    setResuming(true);
    try {
      await setProjectMode(projectId, "sync");
    } finally {
      setResuming(false);
      setResumeToken((token) => token + 1);
    }
  };

  // What holds sync, in the author's words: the backend's reason when it has
  // one, and the turn copy for a session the frontend still sees running.
  const heldCopy = (() => {
    if (suspension?.reason === "interruptedTurn") {
      return {
        title: t(($) => $.cloud.toolbar.interruptedTitle),
        body: t(($) => $.cloud.toolbar.interruptedBody),
      };
    }
    if (suspension?.reason === "unsettledReconciliation") {
      return {
        title: t(($) => $.cloud.toolbar.quarantinedTitle),
        body: t(($) => $.cloud.toolbar.quarantinedBody),
      };
    }
    return {
      title: t(($) => $.cloud.toolbar.agentSuspendedTitle),
      body: t(($) => $.cloud.toolbar.agentSuspendedBody),
    };
  })();

  const status = useMemo(
    () =>
      deriveProjectCloudStatus({
        localId: projectId,
        linked: false,
        cloudStatus,
        cloudState,
        progressMap,
        syncing,
        syncError,
        pendingProjects,
        suspendedProjects,
        suspension,
        resumedAtMap,
        nextRetryAtMs,
        retryDelayMs,
        autoSync,
      }),
    [
      projectId,
      cloudStatus,
      cloudState,
      progressMap,
      syncing,
      syncError,
      pendingProjects,
      suspendedProjects,
      suspension,
      resumedAtMap,
      nextRetryAtMs,
      retryDelayMs,
      autoSync,
    ],
  );

  if (!cloudState) return null;

  const provider = cloudProviderName(cloudState.provider);
  const accountTarget = cloudState.email ?? cloudState.displayName ?? cloudState.lastEmail;
  const shortStatus = compactStatusLabel(t, status, now);
  const buttonLabel = t(($) => $.cloud.toolbar.buttonLabel, { status: shortStatus });
  const canSyncNow = cloudStatus === "connected" && cloudState.enabled && !syncing;
  const transfer = status.progress;
  const transferPercent =
    transfer && transfer.total > 0 ? Math.min(100, (transfer.done / transfer.total) * 100) : 0;

  const primaryLine = () => {
    if (cloudStatus === "revoked") {
      return (
        <p
          data-testid="toolbar-cloud-revoked"
          className="text-xs leading-relaxed text-[var(--destructive-text)]"
        >
          {t(($) => $.cloud.toolbar.revokedBody, { provider })}
        </p>
      );
    }
    if (!cloudState.enabled) {
      return (
        <p data-testid="toolbar-cloud-paused" className="text-xs text-muted-foreground">
          {t(($) => $.cloud.toolbar.pausedGlobal)}
        </p>
      );
    }
    if (cloudState.quotaFull) {
      return (
        <p
          data-testid="toolbar-cloud-quota-full"
          className="text-xs leading-relaxed text-[var(--destructive-text)]"
        >
          {t(($) => $.cloud.quotaFull, { provider })}
        </p>
      );
    }
    if (transfer) {
      const detail = formatDetailedTransfer(t, transfer);
      return (
        <div data-testid="toolbar-cloud-transfer" className="space-y-1.5">
          <p className="text-xs font-medium tabular-nums text-foreground">{detail}</p>
          <Progress
            value={transferPercent}
            label={detail}
            className="h-1 bg-muted"
            indicatorClassName="bg-foreground/70"
          />
        </div>
      );
    }
    if (status.projectMode === "pause") {
      return (
        <p data-testid="toolbar-cloud-project-paused" className="text-xs text-muted-foreground">
          {t(($) => $.cloud.toolbar.pausedProject)}
        </p>
      );
    }
    if (status.projectMode === "removed") {
      return (
        <p data-testid="toolbar-cloud-project-removed" className="text-xs text-muted-foreground">
          {status.removedBy
            ? t(($) => $.cloud.row.removed, { device: status.removedBy, provider })
            : t(($) => $.cloud.row.removedUnknown, { provider })}
        </p>
      );
    }
    if (syncing) {
      return (
        <p
          data-testid="toolbar-cloud-syncing"
          className="flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <Spinner size="sm" strokeWidth={1.75} />
          <span>{t(($) => $.cloud.toolbar.syncing, { provider })}</span>
        </p>
      );
    }
    return (
      <div data-testid="toolbar-cloud-last-synced" className="space-y-1">
        <p className="text-xs tabular-nums text-foreground">
          {status.lastSyncedMs > 0
            ? t(($) => $.cloud.projects.lastSynced, {
                time: formatCompactRelativeTime(t, status.lastSyncedMs, now),
              })
            : t(($) => $.cloud.projects.notSynced)}
        </p>
        {status.pendingChanges ? (
          <p data-testid="toolbar-cloud-pending" className="text-[0.6875rem] text-muted-foreground">
            {autoSync
              ? t(($) => $.cloud.toolbar.pendingDebounce)
              : t(($) => $.cloud.toolbar.pendingManual)}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <ToolbarAction name="cloud-sync">
        <Tooltip label={buttonLabel} side="bottom" suppressed={popoverOpen}>
          <Popover
            open={popoverOpen}
            onOpenChange={setPopoverOpen}
            align="right"
            closeOnClick={false}
            ariaLabel={buttonLabel}
            contentAriaLabel={t(($) => $.cloud.toolbar.popoverLabel)}
            triggerClassName={cn(
              "size-[26px] rounded-[7px] p-0 text-[#5F6572] hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2] [&_svg]:size-[14.5px]",
              popoverOpen && "bg-[var(--nav-item-active)] text-[#18191D] shadow-[var(--nav-item-active-shadow)] hover:bg-[var(--nav-item-active)] dark:text-[#ECEEF2]",
            )}
            className="w-80 rounded-sm border border-border bg-popover p-0 text-popover-foreground shadow-md"
            trigger={
              <span data-testid="toolbar-cloud-sync-button" className="inline-flex items-center justify-center">
                <TriggerIcon status={status} />
              </span>
            }
          >
            <div data-testid="toolbar-cloud-sync-popover" className="divide-y divide-border/70">
              <div className="flex items-start gap-2.5 px-3 py-2.5">
                <span className="mt-0.5">
                  <ProviderGlyph kind={cloudState.provider} />
                </span>
                <div className="min-w-0 flex-1">
                  <div
                    data-testid="toolbar-cloud-provider"
                    className="truncate text-xs font-medium text-foreground"
                  >
                    {provider}
                  </div>
                  {accountTarget ? (
                    <div
                      data-testid="toolbar-cloud-target"
                      className="truncate font-mono text-[0.6875rem] text-muted-foreground"
                    >
                      {accountTarget}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2.5 px-3 py-2.5">
                {primaryLine()}

                {(status.suspendedByAgent || suspension) && cloudStatus === "connected" && cloudState.enabled ? (
                  <div
                    data-testid="toolbar-cloud-agent-suspended"
                    className={cn(
                      "border-l-2 px-2.5 py-2 text-xs",
                      suspension && suspension.reason !== "turn"
                        ? "border-l-[var(--signal)] bg-muted/25"
                        : "border-l-[var(--scope-boundary-muted)] bg-muted/20 text-muted-foreground",
                    )}
                  >
                    <p className="font-medium text-foreground">{heldCopy.title}</p>
                    <p className="mt-0.5 leading-relaxed">{heldCopy.body}</p>
                    {suspension?.resumable ? (
                      <div className="mt-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid="toolbar-cloud-resume-sync"
                          disabled={resuming}
                          onClick={() => void resume()}
                          className="h-7 rounded-[4px] px-2.5 text-xs"
                        >
                          {t(($) => $.cloud.toolbar.quarantinedAction)}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {status.error && cloudStatus === "connected" && cloudState.enabled && !cloudState.quotaFull ? (() => {
                  const retryNotice = status.retryScheduled
                    ? formatRetryNotice(t, status.nextRetryAtMs, status.retryDelayMs, now, autoSync)
                    : null;
                  return (
                    <div
                      data-testid="toolbar-cloud-error"
                      className={cn(
                        "border-l-2 px-2.5 py-2 text-xs",
                        retryNotice
                          ? "border-l-[var(--scope-boundary-muted)] bg-muted/20"
                          : "border-l-destructive bg-destructive/5",
                      )}
                    >
                      <p className="flex items-start gap-1.5 leading-relaxed text-[var(--destructive-text)]">
                        <AlertCircle
                          aria-hidden="true"
                          strokeWidth={1.75}
                          className="mt-0.5 size-3.5 shrink-0"
                        />
                        <span>{formatCloudErrorReason(t, status.error, provider, Boolean(retryNotice))}</span>
                      </p>
                      {retryNotice ? (
                        <p
                          data-testid="toolbar-cloud-retry-hint"
                          className="mt-1 pl-5 text-[0.6875rem] tabular-nums text-muted-foreground"
                        >
                          {retryNotice}
                        </p>
                      ) : null}
                    </div>
                  );
                })() : null}

                {status.projectMode === "held" && cloudStatus === "connected" ? (
                  <div
                    data-testid="toolbar-cloud-held"
                    className="border-l-2 border-l-[var(--signal)] bg-muted/25 px-2.5 py-2 text-xs"
                  >
                    <p className="flex items-start gap-1.5 font-medium text-foreground">
                      <ShieldAlert
                        aria-hidden="true"
                        strokeWidth={1.75}
                        className="mt-0.5 size-3.5 shrink-0 text-[var(--signal)]"
                      />
                      <span>{t(($) => $.cloud.row.held)}</span>
                    </p>
                    <p className="mt-0.5 pl-5 leading-relaxed text-muted-foreground">
                      {t(($) => $.cloud.toolbar.heldBody)}
                    </p>
                  </div>
                ) : null}

                {status.conflictCopies.length > 0 ? (
                  <div
                    data-testid="toolbar-cloud-conflicts"
                    className="border-l-2 border-l-[var(--signal)] bg-muted/25 px-2.5 py-2 text-xs"
                  >
                    <p className="flex items-start gap-1.5 font-medium text-foreground">
                      <Copy
                        aria-hidden="true"
                        strokeWidth={1.75}
                        className="mt-0.5 size-3.5 shrink-0 text-[var(--signal)]"
                      />
                      <span>
                        {t(($) => $.cloud.row.conflicts, {
                          count: status.conflictCopies.length,
                        })}
                      </span>
                    </p>
                    <div className="mt-2 pl-5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-testid="toolbar-cloud-review-conflicts"
                        onClick={() => {
                          setPopoverOpen(false);
                          setConflictsOpen(true);
                        }}
                        className="h-7 rounded-[4px] px-2.5 text-xs"
                      >
                        {t(($) => $.cloud.toolbar.reviewConflicts)}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <Button
                  type="button"
                  size="sm"
                  data-testid="toolbar-cloud-sync-now"
                  disabled={!canSyncNow}
                  onClick={() => void syncNow(true)}
                  className="h-7 gap-1.5 rounded-[4px] px-2.5 text-xs"
                >
                  {syncing ? (
                    <Spinner size="sm" strokeWidth={1.75} />
                  ) : (
                    <RefreshCw aria-hidden="true" strokeWidth={1.75} className="size-3.5" />
                  )}
                  <span>{t(($) => $.cloud.projects.syncNow)}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-testid="toolbar-cloud-open-settings"
                  onClick={() => {
                    setPopoverOpen(false);
                    openCloudSyncSettings();
                  }}
                  className="h-7 gap-1.5 rounded-[4px] px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Settings aria-hidden="true" strokeWidth={1.75} className="size-3.5" />
                  <span>{t(($) => $.cloud.toolbar.openSettings)}</span>
                </Button>
              </div>
            </div>
          </Popover>
        </Tooltip>
      </ToolbarAction>

      {conflictsOpen && status.conflictCopies.length > 0 ? (
        <Suspense fallback={null}>
          <ConflictCopyDialog
            conflict={{
              projectId,
              title: projectName || projectId,
              copies: status.conflictCopies,
            }}
            onClose={() => setConflictsOpen(false)}
          />
        </Suspense>
      ) : null}
    </>
  );
}
