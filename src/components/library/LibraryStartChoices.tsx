import { useId } from "react";
import { ArrowRight, FilePlus2, FolderOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { OpenFolderNotice } from "@/components/library/OpenFolderNotice";
import { Spinner } from "@/components/ui/spinner";
import { openFolderWithPicker } from "@/features/open-folder";
import { cn } from "@/lib/utils";
import { useOpenFolderFlowStore } from "@/store/open-folder-flow";

function StartChoiceCard({
  testId,
  tour,
  icon,
  title,
  description,
  disabled = false,
  busy = false,
  onClick,
}: Readonly<{
  testId: string;
  tour?: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
}>) {
  const descriptionId = useId();
  return (
    <button
      type="button"
      data-testid={testId}
      data-tour={tour}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-describedby={descriptionId}
      onClick={onClick}
      className={cn(
        "group flex h-full select-none flex-col gap-2 rounded-sm border border-border bg-card p-4 text-left transition-colors",
        "enabled:hover:bg-muted/50 disabled:cursor-default disabled:opacity-60",
      )}
    >
      <span className="flex items-center gap-2 text-foreground">
        <span className="shrink-0 text-muted-foreground">{icon}</span>
        <span className="min-w-0 flex-1 text-sm font-medium">{title}</span>
        {busy ? (
          <Spinner size="sm" className="text-muted-foreground" />
        ) : (
          <ArrowRight
            aria-hidden="true"
            strokeWidth={1.75}
            className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-enabled:group-hover:translate-x-0.5 group-enabled:group-hover:text-foreground"
          />
        )}
      </span>
      <span id={descriptionId} className="text-xs leading-relaxed text-muted-foreground">
        {description}
      </span>
    </button>
  );
}

export function LibraryStartChoices({ onNewProject }: Readonly<{ onNewProject: () => void }>) {
  const { t } = useTranslation(["library"]);
  const opening = useOpenFolderFlowStore((state) => state.opening);
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <div className="grid w-full gap-3 sm:grid-cols-2">
        <StartChoiceCard
          testId="create-first-project"
          tour="new-project"
          icon={<FilePlus2 aria-hidden="true" className="size-4" strokeWidth={1.75} />}
          title={t(($) => $.library.start.newProjectTitle)}
          description={t(($) => $.library.start.newProjectDescription)}
          onClick={onNewProject}
        />
        <StartChoiceCard
          testId="open-first-folder"
          disabled={opening}
          busy={opening}
          icon={<FolderOpen aria-hidden="true" className="size-4" strokeWidth={1.75} />}
          title={t(($) => $.library.start.openFolderTitle)}
          description={t(($) => $.library.start.openFolderDescription)}
          onClick={() => void openFolderWithPicker()}
        />
      </div>
      <OpenFolderNotice />
    </div>
  );
}
