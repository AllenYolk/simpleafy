import { useDiagramComposerStore, type DiagramComposerLanguage } from "@/store/diagram-composer";
import { useFilesStore } from "@/store/files";
import { useHomeViewStore, type HomePage } from "@/store/home-view";
import { useNotesViewStore } from "@/store/notes-view";

const OVERLAY_PAGES: ReadonlySet<HomePage> = new Set(["diagram-composer", "notes"]);

export async function openHomePage(page: HomePage): Promise<void> {
  const files = useFilesStore.getState();
  const home = useHomeViewStore.getState();
  if (!files.projectId || OVERLAY_PAGES.has(page)) {
    home.goTo(page);
    return;
  }

  home.queuePageAfterProjectClose(page);
  await files.closeProject();
  if (useFilesStore.getState().projectId) {
    useHomeViewStore.getState().clearQueuedPageAfterProjectClose();
  }
}

export function openNotes(noteId: string | null = null, fragment: string | null = null): Promise<void> {
  useNotesViewStore.getState().request(noteId, fragment);
  return openHomePage("notes");
}

export function openDiagramComposerChooser(): void {
  useDiagramComposerStore.getState().setChooserOpen(true);
}

export function openDiagramComposer(language: DiagramComposerLanguage): Promise<void> {
  const composer = useDiagramComposerStore.getState();
  composer.setChooserOpen(false);
  composer.requestLanguage(language);
  return openHomePage("diagram-composer");
}
