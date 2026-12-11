import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { useFrozenScopeHintStore, useFrozenScopeModeStore } from "./frozen-scope";

export function FrozenScopeHint() {
  const { t } = useTranslation(["editor"]);
  const visible = useFrozenScopeHintStore((state) => state.visible);
  const hintLabel = useFrozenScopeHintStore((state) => state.scopeLabel);
  const mode = useFrozenScopeModeStore((state) => state.mode);
  const modeLabel = useFrozenScopeModeStore((state) => state.scopeLabel);
  const descId = useId();

  // In range mode, the inline scope divider is the primary indicator; only show the floating hint on hover/cursor in frozen lines.
  // In whole-file mode, there is no inline divider, so show the single whole-file frozen banner.
  const shown = mode === "whole-file" || visible;
  if (!shown) return null;

  const scopeLabel = hintLabel ?? modeLabel;
  const detail = scopeLabel
    ? t(($) => $.editor.frozenScope.activeRange, { label: scopeLabel })
    : t(($) => $.editor.frozenScope.outsideHint);

  return (
    <div
      data-testid="frozen-scope-hint"
      data-frozen-mode={mode}
      className="pointer-events-none absolute top-2 right-3 z-20 flex items-center"
    >
      <Tooltip label={detail}>
        <span
          role="status"
          aria-live="polite"
          aria-describedby={descId}
          className="pointer-events-auto inline-flex h-6 select-none items-center rounded-[6px] border border-[var(--surface-card-border)] bg-[var(--surface-card)] px-2 text-[0.6875rem] leading-none text-[#5F6572] shadow-xs dark:text-[#9DA3B0]"
        >
          {t(($) => $.editor.frozenScope.outsideHint)}
          <span id={descId} className="sr-only">
            {detail}
          </span>
        </span>
      </Tooltip>
    </div>
  );
}
