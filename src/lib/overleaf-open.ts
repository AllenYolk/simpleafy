import type { OverleafImportOutcome } from "@/lib/overleaf";
import { useFilesStore } from "@/store/files";
import { useOverleafImportStore } from "@/store/overleaf-import";

export async function importAndRefresh(ids?: readonly string[]): Promise<OverleafImportOutcome[]> {
  const outcomes = await useOverleafImportStore.getState().importSelected(ids);
  if (outcomes.some((outcome) => outcome.projectId)) {
    await useFilesStore.getState().refreshProjects();
  }
  return outcomes;
}
