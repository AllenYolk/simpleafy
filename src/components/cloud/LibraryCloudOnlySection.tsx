import { Cloud, Download } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { formatCompactTransfer } from "@/components/cloud/cloud-status";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { CloudProject } from "@/lib/cloud";
import { HOME_CARD_SURFACE } from "@/components/library/home-chrome";
import { formatBytes } from "@/lib/format-bytes";
import { cn } from "@/lib/utils";
import { remoteBusyKey, useCloudProviderName, useCloudStore } from "@/store/cloud";

function remoteSubtitle(
  t: ReturnType<typeof useTranslation<["cloud"]>>["t"],
  project: CloudProject,
  provider: string,
): string {
  if (project.recycled) return t(($) => $.cloud.row.recycled);
  if (project.pendingFiles === null) return t(($) => $.cloud.row.onlyInCloud, { provider });
  return project.uploadingFrom
    ? t(($) => $.cloud.row.stillUploading, { device: project.uploadingFrom })
    : t(($) => $.cloud.row.stillUploadingUnknown);
}

function CloudOnlyRow({ project }: Readonly<{ project: CloudProject }>) {
  const { t } = useTranslation(["cloud"]);
  const provider = useCloudProviderName();
  const downloadingThis = useCloudStore((s) => s.downloading.includes(project.cloudId));
  const anyDownload = useCloudStore(
    (s) => s.downloading.length > 0 || s.downloadProgress !== null,
  );
  const removing = useCloudStore((s) => s.busyProjects.includes(remoteBusyKey(project.cloudId)));
  const progress = useCloudStore((s) => s.progress[project.cloudId]);
  const downloadProject = useCloudStore((s) => s.downloadProject);

  const actionLabel = project.recycled
    ? t(($) => $.cloud.library.restoreAction)
    : t(($) => $.cloud.library.downloadAction);
  const ariaLabel = project.recycled
    ? t(($) => $.cloud.row.restore, { name: project.name })
    : t(($) => $.cloud.row.download, { name: project.name });

  const statusText = downloadingThis
    ? progress
      ? formatCompactTransfer(t, progress)
      : t(($) => $.cloud.library.downloading)
    : remoteSubtitle(t, project, provider);

  return (
    <li
      data-testid={`library-cloud-only-${project.cloudId}`}
      className="flex items-center justify-between gap-3 py-2.5"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <Cloud
          aria-hidden="true"
          strokeWidth={1.75}
          className="size-4 shrink-0 text-muted-foreground"
        />
        <div className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">
            {project.name}
          </span>
          <span className="block truncate text-xs tabular-nums text-muted-foreground">
            {statusText}
            {project.sizeBytes > 0 ? ` · ${formatBytes(project.sizeBytes)}` : ""}
          </span>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid={`library-cloud-download-${project.cloudId}`}
        aria-label={ariaLabel}
        disabled={anyDownload || removing}
        onClick={() => void downloadProject(project.cloudId)}
        className="h-7 shrink-0 gap-1.5 rounded-[4px] px-2.5 text-xs"
      >
        {downloadingThis ? (
          <Spinner size="sm" strokeWidth={1.75} />
        ) : (
          <Download aria-hidden="true" strokeWidth={1.75} className="size-3.5" />
        )}
        <span>{actionLabel}</span>
      </Button>
    </li>
  );
}

export function LibraryCloudOnlySection({
  projects,
}: Readonly<{
  projects: readonly CloudProject[];
}>) {
  const { t } = useTranslation(["cloud"]);
  const headingId = useId();
  const provider = useCloudProviderName();

  if (projects.length === 0) return null;

  return (
    <section
      data-testid="library-cloud-only-section"
      aria-labelledby={headingId}
      className={cn("mt-4", HOME_CARD_SURFACE)}
    >
      <div className="flex items-center justify-between gap-2 border-b-[0.5px] border-[var(--surface-card-border)] px-4 py-2.5">
        <h2
          id={headingId}
          className="flex items-center gap-1.5 text-[0.6875rem] font-medium uppercase tracking-[0.06em] text-muted-foreground"
        >
          <Cloud aria-hidden="true" strokeWidth={1.75} className="size-3.5 shrink-0" />
          <span>{t(($) => $.cloud.library.cloudOnlyTitle, { provider })}</span>
          <span className="tabular-nums text-muted-foreground/80">{projects.length}</span>
        </h2>
      </div>
      <ul
        aria-label={t(($) => $.cloud.library.cloudOnlyListLabel, { provider })}
        className="divide-y divide-border/50 px-4"
      >
        {projects.map((project) => (
          <CloudOnlyRow key={project.cloudId} project={project} />
        ))}
      </ul>
    </section>
  );
}
