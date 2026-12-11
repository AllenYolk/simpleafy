import { ChevronDown, ChevronRight, MoreHorizontal, type LucideIcon } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
// S1 grounded section headers use dedicated pill styling.
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { type SectionReorder, useSectionReorder } from "./section-reorder";

export const SIDEBAR_TITLE_CLASS =
  "text-[0.6875rem] font-semibold tracking-[0.02em] text-muted-foreground";

export const SIDEBAR_SECTION_GUIDE_CLASS =
  "ml-[11.5px] border-l border-[var(--surface-card-border)] pl-2";

export function SidebarPanelHeader({
  icon: Icon,
  title,
  adornment,
  children,
  className,
}: Readonly<{
  icon: LucideIcon;
  title: string;
  adornment?: ReactNode;
  children?: ReactNode;
  className?: string;
}>) {
  return (
    <header
      className={cn(
        "mb-[3px] flex h-[24px] shrink-0 items-center gap-[5px] px-1.5",
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <h2 className={cn("min-w-0 truncate", SIDEBAR_TITLE_CLASS)}>
        <Tooltip label={title} className="inline">
          {title}
        </Tooltip>
      </h2>
      {adornment}
      {children ? (
        <>
          <span aria-hidden className="flex-1" />
          {children}
        </>
      ) : null}
    </header>
  );
}

function reorderToggleProps(reorder: SectionReorder | null, id: string) {
  if (!reorder) return {};
  return {
    "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
    onPointerDown: (event: Parameters<SectionReorder["begin"]>[1]) => reorder.begin(id, event),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault();
      reorder.step(id, event.key === "ArrowUp" ? -1 : 1, event.currentTarget);
    },
  };
}

export function SidebarSection({
  id,
  title,
  titleHint,
  icon,
  ariaLabel,
  ariaBusy,
  menuLabel,
  count,
  countLabel,
  titleAdornment,
  open,
  onOpenChange,
  actions,
  menu,
  children,
  className,
  contentClassName,
  indentGuide = false,
  headingLevel,
}: Readonly<{
  id: string;
  title: string;
  titleHint?: string;
  icon?: ReactNode;
  ariaLabel?: string;
  ariaBusy?: boolean;
  menuLabel?: string;
  count?: number;
  countLabel?: string;
  titleAdornment?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions?: ReactNode;
  menu?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  indentGuide?: boolean;
  headingLevel?: "h2" | "h3" | "h4";
}>) {
  const contentId = `${id}-content`;
  const reorder = useSectionReorder();
  const Heading = headingLevel;
  const toggle = (
    <button
      type="button"
      aria-label={title}
      aria-expanded={open}
      aria-controls={contentId}
      {...reorderToggleProps(reorder, id)}
      onClick={() => onOpenChange(!open)}
      className={cn(
        "flex h-full min-w-0 flex-1 items-center gap-[5px] text-left [&_svg]:shrink-0",
        SIDEBAR_TITLE_CLASS,
      )}
    >
      {open ? (
        <ChevronDown aria-hidden className="size-3 shrink-0 text-muted-foreground/85 transition-colors group-hover/section:text-foreground" />
      ) : (
        <ChevronRight aria-hidden className="size-3 shrink-0 text-muted-foreground/85 transition-colors group-hover/section:text-foreground" />
      )}
      {icon}
      <span className="truncate">
        <Tooltip label={titleHint ?? title} wide className="inline">
          {title}
        </Tooltip>
      </span>
      {typeof count === "number" ? (
        <output
          aria-label={countLabel}
          className="inline-flex h-4 items-center rounded-full bg-[rgba(15,23,42,0.06)] px-[5.5px] font-mono text-[0.625rem] font-normal tabular-nums tracking-normal text-[#5F6572] dark:bg-[rgba(255,255,255,0.07)] dark:text-[#9DA3B0]"
        >
          {count}
        </output>
      ) : null}
      {titleAdornment}
    </button>
  );
  return (
    <section
      data-testid={id}
      aria-label={ariaLabel ?? title}
      aria-busy={ariaBusy}
      className={cn(
        "group/section flex min-h-0 flex-col",
        className,
      )}
    >
      <div
        data-section-header={id}
        className={cn(
          "mb-[3px] flex h-[24px] shrink-0 items-center gap-[5px] rounded-[6px] px-1.5 transition-colors hover:bg-[var(--nav-track)] focus-within:bg-[var(--nav-track)]",
          reorder?.dragging === id && "bg-[var(--nav-track)]",
        )}
      >
        {Heading ? (
          <Heading aria-label={title} className="flex h-full min-w-0 flex-1">
            {toggle}
          </Heading>
        ) : (
          toggle
        )}
        {actions ? (
          <div
            data-testid={`${id}-actions`}
            className="ml-auto hidden shrink-0 items-center gap-0.5 text-[#5F6572] group-hover/section:flex group-focus-within/section:flex has-[[data-state=open]]:flex dark:text-[#9DA3B0]"
          >
            {actions}
          </div>
        ) : null}
        {menu ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="hidden size-5 rounded-[5px] text-[#5F6572] [&_svg]:size-[12.5px] group-hover/section:inline-flex group-focus-within/section:inline-flex data-[state=open]:inline-flex dark:text-[#9DA3B0]"
                aria-label={menuLabel ?? title}
              >
                <MoreHorizontal className="size-[12.5px]" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <div
        id={contentId}
        hidden={!open}
        data-indent-guide={indentGuide ? "true" : undefined}
        className={cn("min-h-0 pb-1", indentGuide && SIDEBAR_SECTION_GUIDE_CLASS, contentClassName)}
      >
        {open ? children : null}
      </div>
    </section>
  );
}
