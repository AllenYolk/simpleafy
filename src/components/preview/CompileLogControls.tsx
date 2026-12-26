import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import type { CompileState } from "@/store/compile";
import { useShortcutKey } from "@/store/shortcuts";
import { Tooltip } from "@/components/ui/tooltip";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export function CompileLogControls({
  active,
  onToggle,
  onFailure,
  status,
  errors,
  compileTimeMs,
  stale = false,
  hasDocument = false,
  onRecompile,
}: Readonly<
  Pick<CompileState, "status" | "errors" | "compileTimeMs"> & {
    active: boolean;
    onToggle: () => void;
    onFailure: () => void;
    stale?: boolean;
    hasDocument?: boolean;
    onRecompile?: () => void;
  }
>) {
  const { t } = useTranslation(["preview"]);
  const recompileKey = useShortcutKey("recompile");
  const compiling = status === "compiling";
  const hasError =
    status === "error" ||
    status === "unavailable" ||
    errors.some((error) => error.kind === "error");
  const hasWarning = !hasError && errors.some((e) => e.kind === "warning");
  const badgeSeverity: "error" | "warning" = hasError ? "error" : "warning";

  const renderStatusSlot = () => {
    // 1. compiling
    if (compiling) {
      return (
        <span
          data-testid="compile-status"
          data-severity="compiling"
          className="inline-flex h-[23px] shrink-0 items-center gap-[5px] rounded-full bg-[rgba(15,23,42,0.045)] px-[8px] text-[0.6875rem] font-medium whitespace-nowrap text-[#5F6572] dark:bg-[rgba(255,255,255,0.055)] dark:text-[#9DA3B0]"
        >
          <Spinner size="sm" />
          <span>{t(($) => $.preview.toolbar.compiling)}</span>
        </span>
      );
    }

    // 2. error / unavailable
    if (hasError) {
      const errorTitle = t(($) => $.preview.toolbar.openFirstError);
      const pill = (
        <button
          type="button"
          aria-label={errorTitle}
          onClick={onFailure}
          className="inline-flex h-6 items-center gap-1 rounded focus-visible:bg-focus text-[0.6875rem] font-medium tabular-nums text-red-600 dark:text-red-400"
          data-testid="compile-status"
          data-severity="error"
          data-stale-retained={stale && hasDocument ? "true" : undefined}
        >
          <XCircle className="size-3.5 shrink-0" />
          <span>{t(($) => $.preview.toolbar.failed)}</span>
        </button>
      );
      return (
        <Tooltip label={errorTitle} side="bottom">
          {pill}
        </Tooltip>
      );
    }

    if (stale && hasDocument) {
      const label = t(($) => $.preview.stale.badgeLabel);
      return (
        <Tooltip label={label} keys={recompileKey} side="bottom">
          <button
            type="button"
            onClick={onRecompile}
            data-testid="preview-stale-status"
            data-severity="stale"
            aria-label={label}
            className="inline-flex size-6 items-center justify-center rounded-full focus-visible:bg-focus"
          >
            <span aria-hidden className="size-2 rounded-full bg-amber-500 dark:bg-amber-400" />
          </button>
        </Tooltip>
      );
    }

    // 6. idle / no compile result yet
    if (status === "idle") return null;

    // 4. warning
    if (hasWarning) {
      const title = t(($) => $.preview.toolbar.compiledWithWarnings);
      const label =
        compileTimeMs == null
          ? title
          : t(($) => $.preview.toolbar.duration, { seconds: (compileTimeMs / 1000).toFixed(1) });
      return (
        <Tooltip label={title} side="bottom">
          <span
            className="inline-flex items-center gap-1 text-[0.6875rem] font-medium tabular-nums text-amber-600 dark:text-amber-400"
            data-testid="compile-status"
            data-severity="warning"
          >
            <AlertTriangle className="size-3.5 shrink-0" />
            <span>{label}</span>
          </span>
        </Tooltip>
      );
    }

    // 5. ok
    const okTitle = t(($) => $.preview.toolbar.compiledSuccessfully);
    const okLabel =
      compileTimeMs == null
        ? okTitle
        : t(($) => $.preview.toolbar.duration, { seconds: (compileTimeMs / 1000).toFixed(1) });
    return (
      <Tooltip label={okTitle} side="bottom">
        <span
          className="inline-flex items-center gap-1 text-[0.6875rem] font-medium tabular-nums text-[#0F8A5F] dark:text-[#34D399]"
          data-testid="compile-status"
          data-severity="ok"
        >
          <CheckCircle2 className="size-3.5 shrink-0" />
          <span>{okLabel}</span>
        </span>
      </Tooltip>
    );
  };

  return (
    <div
      data-tour="project-compile-logs"
      className="flex shrink-0 items-center gap-[6px] whitespace-nowrap"
    >
      <div
        data-testid="preview-mode-switch"
        className="inline-flex items-center gap-[2px] rounded-[7px] bg-[rgba(15,23,42,0.05)] p-[2px] dark:bg-[rgba(255,255,255,0.06)]"
      >
        <button
          type="button"
          onClick={() => {
            if (active) onToggle();
          }}
          aria-label={t(($) => $.preview.toolbar.showPdf)}
          aria-pressed={!active}
          className={cn(
            "inline-flex h-[22px] items-center rounded-[5px] px-[8px] text-[0.71875rem] font-medium transition-colors",
            !active
              ? "bg-white text-[#18191D] shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:bg-[#15171C] dark:text-[#ECEEF2] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
              : "text-[#5F6572] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]",
          )}
        >
          {t(($) => $.preview.toolbar.pdf)}
        </button>
        <button
          type="button"
          onClick={() => {
            if (!active) onToggle();
          }}
          aria-label={t(($) => $.preview.toolbar.showLogs)}
          aria-pressed={active}
          className={cn(
            "inline-flex h-[22px] items-center gap-1 rounded-[5px] px-[8px] text-[0.71875rem] font-medium transition-colors",
            active
              ? "bg-white text-[#18191D] shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:bg-[#15171C] dark:text-[#ECEEF2] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
              : "text-[#5F6572] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]",
          )}
        >
          <span>{t(($) => $.preview.toolbar.logs)}</span>
          {errors.length > 0 && (
            <span
              className={cn(
                "rounded-full px-1.5 text-[0.625rem] font-semibold text-white",
                badgeSeverity === "error" ? "bg-red-500" : "bg-amber-500",
              )}
            >
              {errors.length}
            </span>
          )}
        </button>
      </div>

      {renderStatusSlot()}
    </div>
  );
}
