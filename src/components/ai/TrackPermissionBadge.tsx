import { FilePenLine, Highlighter, MessageSquareText, Replace, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/tooltip";
import { TRACK_PERMISSIONS, type TrackPermission } from "@/lib/track-permissions";
import { cn } from "@/lib/utils";

export const TRACK_PERMISSION_VISUALS: Record<TrackPermission, { icon: LucideIcon; className: string }> = {
  structure: { icon: FilePenLine, className: "border-solid border-border text-foreground" },
  paragraph: { icon: Replace, className: "border-dashed border-border text-foreground" },
  sentence_suggest: { icon: MessageSquareText, className: "border-solid border-border/70 text-muted-foreground" },
  sentence_annotate: { icon: Highlighter, className: "border-solid border-border/70 text-muted-foreground" },
};

export function TrackPermissionBadge({ permission, className }: Readonly<{ permission: TrackPermission; className?: string }>) {
  const { label, description } = TRACK_PERMISSIONS[permission];
  const { icon: Icon, className: tone } = TRACK_PERMISSION_VISUALS[permission];
  return (
    <Tooltip label={description} className={cn("shrink-0", className)}>
      <Badge role="note" aria-label={description} variant="outline" size="sm" className={cn("gap-1", tone)}>
        <Icon aria-hidden className="size-3.5" strokeWidth={1.75} />
        {label}
      </Badge>
    </Tooltip>
  );
}
