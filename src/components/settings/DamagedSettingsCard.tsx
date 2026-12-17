import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { isTauri } from "@tauri-apps/api/core";
import { AlertTriangle, FolderOpen, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { invalidateConfigCache } from "@/lib/config-cache";
import { showInFileManagerLabel } from "@/lib/file-manager-label";
import { logError } from "@/lib/log";
import { useAiGateStore } from "@/store/ai-gate";
import {
  damagedConfigCopies,
  deleteDamagedConfig,
  getConfig,
  restoreDamagedConfig,
  revealInDir,
  type DamagedConfigCopy,
} from "@/lib/tauri";
import { notifyError, toast } from "@/lib/toast";

export function DamagedSettingsCard() {
  const { t } = useTranslation(["shell"]);
  const [copies, setCopies] = useState<DamagedConfigCopy[]>([]);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DamagedConfigCopy | null>(null);

  const refresh = useCallback(() => {
    if (!isTauri()) return;
    void (async () => {
      try {
        const listed = await damagedConfigCopies();
        setCopies(Array.isArray(listed) ? listed : []);
      } catch (error) {
        void logError("list damaged settings copies", error);
      }
    })();
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const restore = async (copy: DamagedConfigCopy) => {
    setBusyPath(copy.path);
    try {
      await restoreDamagedConfig(copy.path);
      try {
        // The settings every window cached are the recovery defaults until
        // they are read again.
        const next = await getConfig();
        invalidateConfigCache();
        window.dispatchEvent(new CustomEvent("simpleafy:ai-config-changed", { detail: next }));
        await useAiGateStore.getState().load();
      } catch (error) {
        void logError("reload settings after restore", error);
      }
      toast.success(t(($) => $.shell.settings.data.damagedConfig.restored));
    } catch (error) {
      notifyError("restore settings", error);
    } finally {
      setBusyPath(null);
      refresh();
    }
  };

  const remove = async (copy: DamagedConfigCopy) => {
    setDeleteTarget(null);
    setBusyPath(copy.path);
    try {
      await deleteDamagedConfig(copy.path);
      toast.success(t(($) => $.shell.settings.data.damagedConfig.deleted));
    } catch (error) {
      notifyError("remove the kept settings copy", error);
    } finally {
      setBusyPath(null);
      refresh();
    }
  };

  if (copies.length === 0) return null;

  return (
    <section
      aria-labelledby="damaged-settings-title"
      data-testid="damaged-settings-card"
      className="overflow-hidden rounded-xl border border-destructive/40 bg-card/60"
    >
      <div className="flex items-start gap-2.5 border-b border-destructive/25 px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
          <AlertTriangle aria-hidden className="size-4" />
        </span>
        <div className="min-w-0">
          <h3 id="damaged-settings-title" className="font-medium">
            {t(($) => $.shell.settings.data.damagedConfig.title)}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t(($) => $.shell.settings.data.damagedConfig.description)}
          </p>
        </div>
      </div>
      <ul className="divide-y">
        {copies.map((copy) => (
          <li key={copy.path} className="space-y-2 px-4 py-3">
            <code className="block break-all text-xs">{copy.path}</code>
            {copy.reason ? (
              <p className="text-xs text-muted-foreground">{copy.reason}</p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyPath !== null}
                onClick={() => {
                  void (async () => {
                    try {
                      await revealInDir(copy.path);
                    } catch (error) {
                      notifyError("reveal the kept settings copy", error);
                    }
                  })();
                }}
              >
                <FolderOpen aria-hidden className="size-3.5" />
                {showInFileManagerLabel()}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyPath !== null}
                onClick={() => void restore(copy)}
              >
                <RotateCcw aria-hidden className="size-3.5" />
                {t(($) => $.shell.settings.data.damagedConfig.restore)}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-destructive"
                disabled={busyPath !== null}
                onClick={() => setDeleteTarget(copy)}
              >
                <Trash2 aria-hidden className="size-3.5" />
                {t(($) => $.shell.settings.data.damagedConfig.delete)}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <ConfirmationDialog
        open={deleteTarget !== null}
        title={t(($) => $.shell.settings.data.damagedConfig.confirmDeleteTitle)}
        description={t(($) => $.shell.settings.data.damagedConfig.confirmDeleteDescription)}
        confirmLabel={t(($) => $.shell.settings.data.damagedConfig.confirmDeleteAction)}
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) void remove(deleteTarget);
        }}
      />
    </section>
  );
}
