import { useRef, useState, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { pickOpenPath } from "@/lib/native-file-dialog";
import {
  importPickerOptions,
  importSelectedFile,
  type ProjectImportFileKind,
} from "@/features/project-import";
import { notifyError } from "@/lib/toast";
import { ProjectImportDialog } from "./ProjectImportDialog";

export function ProjectImportMenu({
  align = "end",
  onImportSelected,
  trigger,
  triggerTooltip,
}: Readonly<{
  align?: "start" | "center" | "end";
  onImportSelected?: () => void;
  trigger: (busy: boolean) => ReactElement;
  triggerTooltip?: ReactNode;
}>) {
  const { t } = useTranslation(["library"]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [arxivOpen, setArxivOpen] = useState(false);
  const [overleafOpen, setOverleafOpen] = useState(false);
  const [gitDialogOpen, setGitDialogOpen] = useState(false);

  const importFile = async (kind: ProjectImportFileKind) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const selection = await pickOpenPath(importPickerOptions(kind));
      if (typeof selection !== "string") return;
      if (await importSelectedFile(selection)) onImportSelected?.();
    } catch (error) {
      notifyError("import", error);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <>
    <DropdownMenu
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen && busyRef.current) return;
        setOpen(nextOpen);
      }}
    >
      {triggerTooltip ? (
        <Tooltip label={triggerTooltip}>
          <DropdownMenuTrigger asChild>{trigger(busy)}</DropdownMenuTrigger>
        </Tooltip>
      ) : (
        <DropdownMenuTrigger asChild>{trigger(busy)}</DropdownMenuTrigger>
      )}
      <DropdownMenuContent align={align} className="min-w-56">
        <DropdownMenuLabel>{t(($) => $.library.import.menu.local)}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => void importFile("project")}>
          {t(($) => $.library.import.menu.project)}
        </DropdownMenuItem>
        <DropdownMenuLabel>{t(($) => $.library.import.menu.cloud)}</DropdownMenuLabel>
        <DropdownMenuItem data-testid="import-arxiv" onSelect={() => setArxivOpen(true)}>{t(($) => $.library.import.arxivPaper)}</DropdownMenuItem>
        <DropdownMenuItem data-testid="import-overleaf" onSelect={() => setOverleafOpen(true)}>{"Overleaf"}</DropdownMenuItem>
        <DropdownMenuItem data-testid="import-git" onSelect={() => setGitDialogOpen(true)}>
          {t(($) => $.library.import.menu.git)}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <ProjectImportDialog open={arxivOpen} initialView="arxiv" onClose={() => setArxivOpen(false)} onImported={onImportSelected} />
    <ProjectImportDialog open={overleafOpen} initialView="overleaf" onClose={() => setOverleafOpen(false)} onImported={onImportSelected} />
    <ProjectImportDialog open={gitDialogOpen} initialView="git" onClose={() => setGitDialogOpen(false)} onImported={onImportSelected} />
    </>
  );
}
