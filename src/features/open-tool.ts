import { useFilesStore } from "@/store/files";
import { useHomeViewStore, type HomePage } from "@/store/home-view";

export async function openHomePage(page: HomePage): Promise<void> {
  const files = useFilesStore.getState();
  const home = useHomeViewStore.getState();
  if (!files.projectId) {
    home.goTo(page);
    return;
  }

  home.queuePageAfterProjectClose(page);
  await files.closeProject();
  if (useFilesStore.getState().projectId) {
    useHomeViewStore.getState().clearQueuedPageAfterProjectClose();
  }
}
