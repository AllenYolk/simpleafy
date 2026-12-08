import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { useFrozenScopeHintStore } from "./frozen-scope";

export function FrozenScopeHint() {
  const { t } = useTranslation(["editor"]);
  const visible = useFrozenScopeHintStore((state) => state.visible);
  const scopeLabel = useFrozenScopeHintStore((state) => state.scopeLabel);
  const descId = useId();

  if (!visible) return null;

  const detail = scopeLabel
    ? t(($) => $.editor.frozenScope.activeRange, { label: scopeLabel })
    : t(($) => $.editor.frozenScope.outsideHint);

  return (
    <div
      data-testid="frozen-scope-hint"
      className="pointer-events-none absolute top-2 right-3 z-20 flex items-center"
    >
      <Tooltip label={detail}>
        <span
          role="status"
          aria-live="polite"
          aria-describedby={descId}
          className="pointer-events-auto inline-flex h-6 select-none items-center rounded-[4px] border border-border bg-popover px-2 text-[0.6875rem] leading-none text-muted-foreground shadow-xs"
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
