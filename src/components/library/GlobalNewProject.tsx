import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { warmChoiceArt } from "@/components/library/choice-art";
import { NewProjectDialog } from "@/components/library/NewProjectDialog";
import { useSettingsStore } from "@/store/settings";
import { useFilesStore } from "@/store/files";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { closeAfterCrash } from "@/lib/close-after-crash";
import { notifyError } from "@/lib/toast";
import { useTourStore } from "@/store/tours";
import { finishHomeTourAfterProjectCreation } from "@/lib/tours/coordinator";

/** The only template that survives: an empty LaTeX document. */
const BLANK_TEMPLATE_ID = "blank";

function closeNewProject() {
  useTourStore.getState().stop();
  useSettingsStore.getState().setNewProjectOpen(false);
}

const onNewProjectCrash = () => closeAfterCrash(closeNewProject);

export function GlobalNewProject() {
  const open = useSettingsStore((s) => s.newProjectOpen);
  return (
    <ErrorBoundary fallback={null} resetKey={open} onError={onNewProjectCrash}>
      <NewProjectFlow />
    </ErrorBoundary>
  );
}

function NewProjectFlow() {
  const { t } = useTranslation(["library"]);
  const open = useSettingsStore((s) => s.newProjectOpen);
  const setOpen = useSettingsStore((s) => s.setNewProjectOpen);
  const createFromTemplate = useFilesStore((s) => s.createFromTemplate);
  const homeTourActive = useTourStore((state) => state.activeTourId === "home");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    warmChoiceArt();
  }, []);

  const create = async (rawName: string, color: string) => {
    setCreating(true);
    try {
      await createFromTemplate(
        rawName.trim() || t(($) => $.library.newProject.untitled),
        BLANK_TEMPLATE_ID,
        color,
      );
      setOpen(false);
      const tours = useTourStore.getState();
      finishHomeTourAfterProjectCreation(tours);
      let observer: MutationObserver | null = null;
      const timeout = window.setTimeout(() => observer?.disconnect(), 30_000);
      const chainWorkspace = () => {
        const state = useTourStore.getState();
        if (state.activeTourId === "workspace") {
          window.clearTimeout(timeout);
          observer?.disconnect();
          return;
        }
        const toolbar = document.querySelector<HTMLElement>(
          '[data-tour="project-toolbar"]',
        );
        if (
          useFilesStore.getState().projectId &&
          toolbar &&
          toolbar.getClientRects().length > 0 &&
          state.start("workspace")
        ) {
          window.clearTimeout(timeout);
          observer?.disconnect();
        }
      };
      observer = new MutationObserver(chainWorkspace);
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ["data-tour", "hidden", "style"],
        childList: true,
        subtree: true,
      });
      chainWorkspace();
    } catch (e) {
      notifyError("create project", e, t(($) => $.library.newProject.createFailed));
      useTourStore.getState().stop();
      setOpen(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <NewProjectDialog
      open={open}
      busy={creating}
      allowEnterSubmit={!homeTourActive}
      allowClose={!homeTourActive}
      onClose={() => {
        if (!homeTourActive) setOpen(false);
      }}
      onCreate={(n, c) => {
        void create(n, c);
      }}
      onProjectOpened={() => {
        finishHomeTourAfterProjectCreation(useTourStore.getState());
        setOpen(false);
      }}
    />
  );
}
