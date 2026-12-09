import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineDiffPreview } from "@/components/editor/diff/InlineDiffPreview";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { decodeAppError } from "@/lib/app-error";
import { isBinaryConflictPath, parseConflictOriginalPath } from "@/lib/cloud-conflicts";
import { diskHash } from "@/lib/disk-hash";
import { logError } from "@/lib/log";
import { deleteAskingWithoutTrash } from "@/lib/project-file-delete";
import { deleteFile, existingProjectFiles, readFileContent } from "@/lib/tauri";
import { notifyError } from "@/lib/toast";
import { useCloudStore } from "@/store/cloud";
import { useFilesStore } from "@/store/files";
import { VersionPickDialog } from "./VersionPickDialog";

export interface ConflictCopy {
  projectId: string;
  title: string;
  copies: readonly string[];
}

type ConflictPreview =
  | { kind: "diff"; copy: string; original: string; mine: string; theirs: string }
  | { kind: "binary"; copy: string; original: string | null }
  | { kind: "noOriginal"; copy: string }
  | { kind: "failed"; copy: string };

export default function ConflictCopyDialog({
  conflict,
  onClose,
}: Readonly<{ conflict: ConflictCopy; onClose: () => void }>) {
  const { t } = useTranslation(["cloud", "common"]);
  const { projectId, copies } = conflict;
  const [remaining, setRemaining] = useState<readonly string[] | null>(null);
  const [preview, setPreview] = useState<ConflictPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const [initialCount, setInitialCount] = useState<number>(copies.length);
  const copy = remaining?.[0] ?? null;
  const resolvedCount = remaining !== null ? Math.max(0, initialCount - remaining.length) : 0;
  const currentIndex = Math.min(resolvedCount + 1, Math.max(1, initialCount));
  const current = preview !== null && preview.copy === copy ? preview : null;

  useEffect(() => {
    let live = true;
    existingProjectFiles(projectId, [...copies]).then(
      (found) => {
        if (!live) return;
        const present = copies.filter((path) => found.includes(path));
        setInitialCount(present.length);
        setRemaining(present);
      },
      (error: unknown) => {
        void logError("check conflict copies", error);
        if (!live) return;
        setInitialCount(copies.length);
        setRemaining([...copies]);
      },
    );
    return () => {
      live = false;
    };
  }, [copies, projectId]);

  useEffect(() => {
    if (remaining === null || remaining.length > 0) return;
    void useCloudStore.getState().dismissConflicts(projectId);
    onClose();
  }, [onClose, projectId, remaining]);

  const loadCopy = useCallback(
    (copyPath: string, live: () => boolean) => {
      setPreview(null);
      const original = parseConflictOriginalPath(copyPath);
      if (isBinaryConflictPath(copyPath)) {
        if (live()) setPreview({ kind: "binary", copy: copyPath, original });
        return;
      }
      if (!original) {
        if (live()) setPreview({ kind: "noOriginal", copy: copyPath });
        return;
      }
      Promise.all([
        readFileContent(projectId, original),
        readFileContent(projectId, copyPath),
      ]).then(
        ([mine, theirs]) => {
          if (live()) {
            setPreview({ kind: "diff", copy: copyPath, original, mine, theirs });
          }
        },
        (error: unknown) => {
          void logError("read a conflict copy", error);
          if (live()) setPreview({ kind: "failed", copy: copyPath });
        },
      );
    },
    [projectId],
  );

  useEffect(() => {
    if (copy === null) return;
    let live = true;
    loadCopy(copy, () => live);
    return () => {
      live = false;
    };
  }, [copy, loadCopy]);

  const keep = async (useTheirs: boolean) => {
    if (!copy || !current || busy) return;
    if (useTheirs && current.kind !== "diff") return;
    setBusy(true);
    try {
      if (useTheirs && current.kind === "diff") {
        const { writeProjectFile } = useFilesStore.getState();
        await writeProjectFile(projectId, current.original, current.theirs, {
          closedProject: true,
          crlf: current.theirs.includes("\r\n"),
          expectedHash: diskHash(current.mine),
        });
        await writeProjectFile(projectId, current.copy, current.mine, {
          closedProject: true,
          crlf: current.mine.includes("\r\n"),
        });
      }
      const removed = await deleteAskingWithoutTrash(
        copy,
        () => deleteFile(projectId, copy, undefined, false),
        () => deleteFile(projectId, copy, undefined, true),
      );
      if (removed) {
        setRemaining((list) => (list ?? []).filter((path) => path !== copy));
      } else {
        loadCopy(copy, () => true);
      }
    } catch (error) {
      notifyError(
        "resolve a conflict copy",
        error,
        decodeAppError(error) ? undefined : t(($) => $.cloud.conflictCopy.resolveFailed),
      );
      loadCopy(copy, () => true);
    } finally {
      setBusy(false);
    }
  };

  const canUseTheirs = current?.kind === "diff" && !busy;
  const canKeepMine = current !== null && !busy;
  const matchedOriginal =
    current?.kind === "diff"
      ? current.original
      : current?.kind === "binary"
        ? current.original
        : copy
          ? parseConflictOriginalPath(copy)
          : null;

  const body = () => {
    if (current === null) {
      return (
        <div className="flex h-full items-center justify-center gap-2 p-4 text-xs text-muted-foreground">
          <Spinner size="sm" />
          {t(($) => $.cloud.conflictCopy.loading)}
        </div>
      );
    }
    if (current.kind === "failed") {
      return (
        <p className="p-4 text-xs leading-relaxed text-destructive">
          {t(($) => $.cloud.conflictCopy.readFailed)}
        </p>
      );
    }
    if (current.kind === "binary") {
      return (
        <p className="p-4 text-xs leading-relaxed text-muted-foreground">
          {t(($) => $.cloud.conflictCopy.binaryPreview)}
        </p>
      );
    }
    if (current.kind === "noOriginal") {
      return (
        <p className="p-4 text-xs leading-relaxed text-muted-foreground">
          {t(($) => $.cloud.conflictCopy.originalMissing)}
        </p>
      );
    }
    return (
      <InlineDiffPreview
        path={current.original}
        oldText={current.mine}
        newText={current.theirs}
        ariaLabel={t(($) => $.cloud.conflictCopy.diffLabel)}
        className="h-full"
      />
    );
  };

  return (
    <VersionPickDialog
      title={
        <span className="flex items-baseline justify-between gap-3">
          <span>{t(($) => $.cloud.conflictCopy.title, { name: conflict.title })}</span>
          {initialCount > 1 ? (
            <span className="text-[0.6875rem] font-normal tabular-nums text-muted-foreground">
              {t(($) => $.cloud.conflictCopy.progress, { current: currentIndex, total: initialCount })}
            </span>
          ) : null}
        </span>
      }
      description={t(($) => $.cloud.conflictCopy.description)}
      detail={
        copy !== null ? (
          <div className="space-y-1 border-y border-border/70 py-2 text-[0.6875rem]">
            {matchedOriginal ? (
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="w-20 shrink-0 text-muted-foreground">
                  {t(($) => $.cloud.conflictCopy.originalFile)}
                </span>
                <span className="min-w-0 select-text break-all font-mono text-foreground">
                  {matchedOriginal}
                </span>
              </div>
            ) : null}
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="w-20 shrink-0 text-muted-foreground">
                {t(($) => $.cloud.conflictCopy.conflictFile)}
              </span>
              <span className="min-w-0 select-text break-all font-mono text-muted-foreground">
                {copy}
              </span>
            </div>
          </div>
        ) : null
      }
      onClose={onClose}
      actions={
        current?.kind === "diff" ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="cloud-conflict-keep-mine"
              disabled={!canKeepMine}
              onClick={() => void keep(false)}
            >
              {t(($) => $.cloud.conflictCopy.keepMine)}
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="cloud-conflict-use-copy"
              disabled={!canUseTheirs}
              onClick={() => void keep(true)}
            >
              {busy ? <Spinner size="sm" /> : null}
              {t(($) => $.cloud.conflictCopy.useCopy)}
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="cloud-conflict-delete-copy"
            disabled={!canKeepMine}
            onClick={() => void keep(false)}
          >
            {busy ? <Spinner size="sm" /> : null}
            {t(($) => $.cloud.conflictCopy.deleteCopyOnly)}
          </Button>
        )
      }
    >
      {body()}
    </VersionPickDialog>
  );
}
