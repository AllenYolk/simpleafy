import { ChevronRight } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { DELEGATED_TOOLTIP_ATTRIBUTE } from "@/components/ui/delegated-tooltip";
import { cn } from "@/lib/utils";

export function TreeRow({
  depth,
  expanded,
  onToggle,
  toggleLabel,
  active = false,
  variant = "default",
  onSelect,
  label,
  labelRef,
  labelClassName,
  ariaLabel,
  tooltip,
  trailing,
}: Readonly<{
  depth: number;
  expanded?: boolean;
  onToggle?: () => void;
  toggleLabel?: string;
  active?: boolean;
  variant?: "default" | "floating";
  onSelect: () => void;
  label: ReactNode;
  labelRef?: Ref<HTMLButtonElement>;
  labelClassName?: string;
  ariaLabel?: string;
  tooltip?: string;
  trailing?: ReactNode;
}>) {
  const floating = variant === "floating";
  const paddingLeft = floating
    ? `${depth * 14 + 8}px`
    : `${depth * 12 + 12 - (active ? 2 : 0)}px`;
  return (
    <div
      style={{ paddingLeft }}
      className={cn(
        "relative",
        floating
          ? cn(
              "group flex h-[26px] w-full items-center gap-[6px] rounded-[7px] pr-2 whitespace-nowrap transition-colors hover:bg-[var(--nav-track)]",
              depth > 0 ? "text-[0.75rem]" : "text-[0.78125rem]",
              active
                ? "bg-[var(--nav-item-active)] font-[520] text-[#18191D] shadow-[var(--nav-item-active-shadow)] hover:bg-[var(--nav-item-active)] dark:text-[#ECEEF2]"
                : "text-[#5F6572] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]",
            )
          : cn(
              "group flex min-h-7 w-full items-center gap-1 py-1 pr-2 text-[0.8125rem] leading-5 hover:bg-sidebar-accent hover:text-sidebar-foreground",
              active
                ? "border-l-2 border-primary bg-sidebar-accent/60 font-medium text-sidebar-foreground"
                : "text-sidebar-foreground/80",
            ),
      )}
    >
      {floating && depth > 0
        ? Array.from({ length: depth }, (_, level) => level * 14 + 13).map((left) => (
            <span
              key={`indent-${left}`}
              aria-hidden
              data-tree-indent-guide
              style={{ left: `${left}px` }}
              className="pointer-events-none absolute inset-y-0 border-l border-[var(--surface-card-border)]"
            />
          ))
        : null}
      {expanded === undefined ? null : (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={toggleLabel}
          onClick={onToggle}
          className={cn(
            "flex shrink-0 items-center justify-center rounded focus-visible:bg-focus focus-visible:text-focus-foreground",
            floating
              ? "size-3 text-[#8A909E] hover:text-[#18191D] dark:text-[#8991A0] dark:hover:text-[#ECEEF2]"
              : "size-3.5 text-muted-foreground hover:text-sidebar-foreground",
          )}
        >
          <ChevronRight
            aria-hidden
            className={cn(
              floating ? "size-[11px]" : "size-3",
              "transition-transform motion-reduce:transition-none",
              expanded && "rotate-90",
            )}
          />
        </button>
      )}
      <button
        type="button"
        ref={labelRef}
        aria-current={active ? "location" : undefined}
        aria-label={ariaLabel}
        {...(tooltip ? { [DELEGATED_TOOLTIP_ATTRIBUTE]: tooltip } : {})}
        onClick={onSelect}
        className={cn(
          floating
            ? cn("flex min-w-0 flex-1 items-center gap-[6px] truncate text-left focus-visible:bg-focus focus-visible:text-focus-foreground", depth > 0 ? "text-[0.75rem]" : "text-[0.78125rem]")
            : "min-w-0 flex-1 truncate text-left text-[0.8125rem] leading-5 focus-visible:bg-focus focus-visible:text-focus-foreground",
          labelClassName,
        )}
      >
        {label}
      </button>
      {trailing}
    </div>
  );
}
