import { useTranslation } from "react-i18next";
import { FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { openFolderWithPicker } from "@/features/open-folder";
import { useOpenFolderFlowStore } from "@/store/open-folder-flow";
import { useShortcutKey } from "@/store/shortcuts";
import { ariaKeyShortcuts } from "@/lib/keyboard";
import { Spinner } from "@/components/ui/spinner";

export function OpenFolderButton({ className }: Readonly<{ className?: string }>) {
  const { t } = useTranslation(["library"]);
  const opening = useOpenFolderFlowStore((state) => state.opening);
  const keys = useShortcutKey("openFolder");
  return (
    <Tooltip label={t(($) => $.library.home.openFolder)} keys={keys} className={className}>
      <Button
        data-testid="open-folder-button"
        variant="ghost"
        size="icon"
        disabled={opening}
        aria-label={t(($) => $.library.home.openFolder)}
        aria-keyshortcuts={ariaKeyShortcuts(keys)}
        className="size-8 rounded-[6px] p-0 text-muted-foreground hover:bg-[var(--nav-track)] hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
        onClick={() => void openFolderWithPicker()}
      >
        {opening ? (
          <Spinner />
        ) : (
          <FolderOpen aria-hidden="true" className="size-4" strokeWidth={1.75} />
        )}
      </Button>
    </Tooltip>
  );
}
