import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { ProjectInfoContent } from "@/components/editor/ProjectInfo";
import {
  collectProjectInfo,
  type ProjectInfoSnapshot,
} from "@/components/editor/project-info-data";
import { ModalShell } from "@/components/ui/modal-shell";

function ProjectDetails() {
  const [snapshot, setSnapshot] = useState<ProjectInfoSnapshot | "failed" | null>(null);

  useEffect(() => {
    if (snapshot !== null) return;
    let live = true;
    void collectProjectInfo({ shouldCommit: () => live })
      .then((next) => {
        if (live) setSnapshot(next);
      })
      .catch(() => {
        if (live) setSnapshot("failed");
      });
    return () => {
      live = false;
    };
  }, [snapshot]);

  return (
    <ProjectInfoContent
      snapshot={snapshot === "failed" ? null : snapshot}
      surface="source"
      retry={snapshot === "failed" ? () => setSnapshot(null) : undefined}
    />
  );
}

export function WordCountModal() {
  const { t } = useTranslation(["common", "editor"]);
  const open = useSettingsStore((s) => s.wordCountOpen);
  const setOpen = useSettingsStore((s) => s.setWordCountOpen);
  const projectId = useFilesStore((s) => s.projectId);

  if (!open) return null;

  return (
    <ModalShell
      open
      onClose={() => setOpen(false)}
      closeLabel={t(($) => $.editor.wordCount.close)}
      width="sm"
      labelledBy="project-info-title"
      className="max-h-full overflow-y-auto p-5"
    >
      <ProjectDetails key={projectId} />
      <div className="mt-4 flex justify-end">
        <Button data-modal-initial-focus size="sm" onClick={() => setOpen(false)}>
          {t(($) => $.common.actions.close)}
        </Button>
      </div>
    </ModalShell>
  );
}
