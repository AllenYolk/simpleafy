import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode, type Ref } from "react";
import { SEARCH_INPUT } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const COMMAND_ITEM =
  "flex cursor-default items-center gap-2.5 rounded-[4px] px-2 py-1.5 text-sm data-[selected=true]:bg-focus data-[selected=true]:text-focus-foreground data-[selected=true]:**:text-focus-foreground data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-55";
export const COMMAND_GROUP =
  "px-1 text-xs font-medium text-muted-foreground [&+[cmdk-group]]:mt-1.5 [&+[cmdk-group]]:border-t [&+[cmdk-group]]:border-border/60 [&+[cmdk-group]]:pt-1.5 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[0.6875rem] [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:uppercase";

type CommandProps = Omit<ComponentProps<typeof Command>, "children" | "className" | "label">;

export interface CommandDialogShellProps extends CommandProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  onCloseAutoFocus?: (event: Event) => void;
  query: string;
  onQueryChange: (query: string) => void;
  placeholder: string;
  placement?: string;
  className?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  listRef?: Ref<HTMLDivElement>;
  listClassName?: string;
  footer?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}

export function CommandDialogShell({
  open,
  onOpenChange,
  label,
  onCloseAutoFocus,
  query,
  onQueryChange,
  placeholder,
  placement = "top-[20%]",
  className,
  leading,
  trailing,
  listRef,
  listClassName = "max-h-[min(60vh,360px)]",
  footer,
  aside,
  children,
  ...commandProps
}: Readonly<CommandDialogShellProps>) {
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useLayoutEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement;
      previouslyFocusedRef.current = active instanceof HTMLElement ? active : null;
    }
    wasOpenRef.current = open;
  }, [open]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          cmdk-overlay=""
          className="fixed inset-0 z-[90] bg-black/50 backdrop-blur-[2px] motion-reduce:backdrop-blur-none"
        />
        <DialogPrimitive.Content
          ref={contentRef}
          cmdk-dialog=""
          aria-label={label}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            onCloseAutoFocus?.(event);
            const opener = previouslyFocusedRef.current;
            previouslyFocusedRef.current = null;
            if (event.defaultPrevented) return;
            const active = document.activeElement;
            const focusStillInsideOrLost =
              !active || active === document.body || Boolean(contentRef.current?.contains(active));
            if (focusStillInsideOrLost && opener?.isConnected) {
              event.preventDefault();
              opener.focus({ preventScroll: true });
            }
          }}
          className={cn(
            "fixed left-1/2 z-[90] w-[min(560px,92vw)] -translate-x-1/2",
            placement,
            className,
          )}
        >
          <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
          <Command
            {...commandProps}
            label={label}
            className="overflow-hidden rounded-sm border border-border bg-popover text-popover-foreground shadow-lg"
          >
            <div className={cn("flex items-center gap-2 border-b border-border py-1.5 transition-colors focus-within:border-[var(--signal)]", leading ? "px-3" : "px-2.5")}>
              {leading}
              <Command.Input
                ref={inputRef}
                value={query}
                onValueChange={onQueryChange}
                {...SEARCH_INPUT}
                placeholder={placeholder}
                className="flex h-8 w-full rounded-[4px] border-0 bg-transparent px-2 text-sm outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 placeholder:text-muted-foreground placeholder-shown:text-ellipsis"
              />
              {trailing}
            </div>
            <div className="flex min-h-0">
              <Command.List ref={listRef} className={cn("min-w-0 flex-1 overflow-auto p-1.5", listClassName)}>
                {children}
              </Command.List>
              {aside}
            </div>
            {footer}
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
