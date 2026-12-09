import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type CloudNoticeTone = "signal" | "muted" | "danger";

const TONE_CLASS: Readonly<Record<CloudNoticeTone, string>> = {
  signal: "border-l-[var(--signal)] bg-muted/30 text-foreground",
  muted: "border-l-[var(--scope-boundary-muted)] bg-muted/20 text-muted-foreground",
  danger: "border-l-destructive bg-destructive/5 text-destructive",
};

const ICON_CLASS: Readonly<Record<CloudNoticeTone, string>> = {
  signal: "text-[var(--signal)]",
  muted: "text-muted-foreground",
  danger: "text-destructive",
};

const MESSAGE_CLASS = "block min-w-0 flex-1 basis-48 leading-relaxed";

export function CloudNotice({
  tone,
  icon: Icon,
  testId,
  className,
  actions,
  details,
  children,
}: Readonly<{
  tone: CloudNoticeTone;
  icon: ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;
  testId?: string;
  className?: string;
  actions?: ReactNode;
  details?: ReactNode;
  children: ReactNode;
}>) {
  return (
    <div
      data-testid={testId}
      className={cn("border-l-2 px-3 py-2.5 text-xs", TONE_CLASS[tone], className)}
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <Icon aria-hidden strokeWidth={1.75} className={cn("mt-0.5 size-3.5 shrink-0", ICON_CLASS[tone])} />
        {tone === "danger" ? (
          <div role="alert" className={MESSAGE_CLASS}>
            {children}
          </div>
        ) : (
          <output className={MESSAGE_CLASS}>{children}</output>
        )}
        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-center">{actions}</div>
        ) : null}
      </div>
      {details}
    </div>
  );
}
