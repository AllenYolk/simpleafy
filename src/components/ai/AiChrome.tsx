import type { ComponentProps } from "react";
import { PenLine } from "lucide-react";
import { cn } from "@/lib/utils";

export function AiMark({ className }: Readonly<{ className?: string }>) {
  return (
    <span className={cn("inline-flex size-6 shrink-0 items-center justify-center text-foreground", className)} aria-hidden>
      <PenLine className="size-4" strokeWidth={1.75} />
    </span>
  );
}

export function AiChrome({ className, ...props }: Readonly<ComponentProps<"div">>) {
  return <div {...props} className={cn("rounded-sm border border-border bg-popover text-popover-foreground shadow-xs", className)} />;
}
