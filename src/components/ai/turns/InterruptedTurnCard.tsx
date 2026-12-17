import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  agentTurnRecoverRestore,
  agentTurnRecoverSettle,
  type InterruptedTurn,
  type PendingFile,
} from "@/lib/agent-turns";
import { describeError } from "@/lib/app-error";
import { useFilesStore } from "@/store/files";
import { LazyTurnChangesCard } from "./LazyTurnChangesCard";

export function InterruptedTurnCard({
  projectId,
  turn,
  onResolved,
}: Readonly<{
  projectId: string;
  turn: InterruptedTurn;
  onResolved: () => void;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await action();
      onResolved();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(null);
    }
  };

  const restore = (file: PendingFile) =>
    void run(`restore:${file.path}`, async () => {
      const outcome = await useFilesStore
        .getState()
        .runExternalProjectMutation(projectId, (generation) =>
          agentTurnRecoverRestore(projectId, turn.snapshotId, file.path, generation),
        );
      setNote(
        outcome.skipped > 0
          ? t(($) => $.ai.turnChanges.interrupted.restoredSkipped, {
              count: outcome.restored,
              skipped: outcome.skipped,
            })
          : t(($) => $.ai.turnChanges.interrupted.restored, { count: outcome.restored }),
      );
    });

  const keep = (file: PendingFile) =>
    void run(`keep:${file.path}`, async () => {
      await agentTurnRecoverSettle(projectId, turn.snapshotId, file.path);
    });

  const dismiss = () =>
    void run("dismiss", async () => {
      await agentTurnRecoverSettle(projectId, turn.snapshotId, null);
    });

  const reviewable =
    turn.changes.files.length > 0 ||
    turn.changes.moreFiles > 0 ||
    turn.changes.scopeReconciliation !== undefined;

  return (
    <section
      data-testid="interrupted-turn"
      data-snapshot={turn.snapshotId}
      className="mx-3 my-2 rounded-md border border-border p-3 text-xs"
    >
      <h3 className="text-sm font-medium text-foreground">
        {t(($) => $.ai.turnChanges.interrupted.title)}
      </h3>
      <p className="mt-1 text-muted-foreground">
        {turn.syncPaused
          ? t(($) => $.ai.turnChanges.interrupted.description)
          : t(($) => $.ai.turnChanges.interrupted.descriptionOpen)}
      </p>
      {turn.unrecoverable && (
        <div className="mt-2 space-y-2">
          <p className="text-foreground">
            {t(($) => $.ai.turnChanges.interrupted.unrecoverable)}
          </p>
          <p className="text-muted-foreground">{turn.unrecoverable}</p>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy !== null}
            onClick={dismiss}
          >
            {t(($) => $.ai.turnChanges.interrupted.dismiss)}
          </Button>
        </div>
      )}
      {turn.pending.length > 0 && (
        <div className="mt-2 space-y-2">
          <p className="font-medium text-foreground">
            {t(($) => $.ai.turnChanges.interrupted.pendingTitle)}
          </p>
          <p className="text-muted-foreground">
            {t(($) => $.ai.turnChanges.interrupted.pendingDescription)}
          </p>
          <ul className="space-y-2">
            {turn.pending.map((file) => (
              <li key={file.path} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-foreground">{file.path}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {file.restorable && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        title={t(($) => $.ai.turnChanges.interrupted.restoreHint)}
                        disabled={busy !== null}
                        onClick={() => restore(file)}
                      >
                        {t(($) => $.ai.turnChanges.interrupted.restore)}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => keep(file)}
                    >
                      {t(($) => $.ai.turnChanges.interrupted.keep)}
                    </Button>
                  </span>
                </div>
                {!file.restorable && (
                  <p className="text-muted-foreground">
                    {t(($) => $.ai.turnChanges.interrupted.notRestorable)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {reviewable && (
        <div className="mt-2">
          <LazyTurnChangesCard projectId={projectId} changes={turn.changes} />
        </div>
      )}
      {turn.review && turn.pending.length === 0 && (
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="mt-2"
          disabled={busy !== null}
          onClick={dismiss}
        >
          {t(($) => $.ai.turnChanges.interrupted.done)}
        </Button>
      )}
      {note && <p className="mt-2 text-muted-foreground">{note}</p>}
      {error && <p className="mt-2 text-destructive">{error}</p>}
    </section>
  );
}
