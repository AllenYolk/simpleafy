import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, GitBranch, Link as LinkIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function RemoteMenu({
  webUrl,
  host,
  onOpen,
  onCopyLink,
}: Readonly<{
  webUrl: string | null;
  host: string;
  onOpen: () => void;
  onCopyLink: () => void;
}>) {
  const { t } = useTranslation(["shell"]);
  const [open, setOpen] = useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip label={host} side="bottom">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            data-testid="remote-menu-trigger"
            aria-label={t(($) => $.shell.remoteMenu.actions)}
            className="h-9 text-muted-foreground hover:text-foreground"
          >
            <GitBranch />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>

      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem data-testid="remote-menu-open" disabled={!webUrl} onSelect={onOpen}>
          <ExternalLink className="size-4 text-muted-foreground" />
          <span className="truncate">{t(($) => $.shell.remoteMenu.openOnHost, { host })}</span>
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="remote-menu-copy" disabled={!webUrl} onSelect={onCopyLink}>
          <LinkIcon className="size-4 text-muted-foreground" />
          <span className="truncate">{t(($) => $.shell.remoteMenu.copyRepositoryLink)}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
