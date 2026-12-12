import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { bibliographyTargetForProject } from "@/features/citation";
import { useFilesStore } from "@/store/files";
import type { ProjectStateChanged } from "@/lib/tauri";
import { familyNames, prepareCitation, scorePrepared } from "@/lib/zotero/ranking";

export interface SharedEntry {
  key: string;
  title: string;
  author: string;
  year: string;
  doi: string | null;
  bibtex: string;
}

export interface SharedBibliography {
  exists: boolean;
  content: string;
  contentHash: string;
  entries: SharedEntry[];
}

export const useSharedBibliographyStore = create<{
  data: SharedBibliography | null;
  error: string | null;
  open: boolean;
}>(() => ({ data: null, error: null, open: false }));

let pending: Promise<SharedBibliography> | null = null;

export function loadSharedBibliography(): Promise<SharedBibliography> {
  if (pending) return pending;
  const read = invoke<SharedBibliography>("read_shared_bibliography").then(data => {
    useSharedBibliographyStore.setState({ data, error: null });
    return data;
  }).catch(error => {
    useSharedBibliographyStore.setState({ error: String(error) });
    throw error;
  });
  pending = read;
  return read.finally(() => { if (pending === read) pending = null; });
}

export function saveSharedBibliography(content: string, expectedHash: string) {
  const previous = pending;
  const save = (async () => {
    await previous;
    const data = await invoke<SharedBibliography>("write_shared_bibliography", { content, expectedHash });
    useSharedBibliographyStore.setState({ data, error: null });
    return data;
  })();
  pending = save;
  return save.finally(() => { if (pending === save) pending = null; });
}

export function sharedBibliographyHits(query: string, entries = useSharedBibliographyStore.getState().data?.entries ?? []) {
  return entries.map(entry => ({
    entry,
    score: scorePrepared(prepareCitation({
      key: entry.key, title: entry.title, authors: familyNames(entry.author), year: entry.year,
    }), query),
  })).filter((hit): hit is { entry: SharedEntry; score: number } => hit.score !== null)
    .sort((a, b) => b.score - a.score);
}

export async function addSharedEntry(entry: SharedEntry): Promise<string> {
  const files = useFilesStore.getState();
  const projectId = files.projectId;
  if (!projectId) throw new Error("Open a project before adding a reference.");
  const target = await bibliographyTargetForProject();
  if (!target) throw new Error("Choose a project bibliography.");
  const result = await files.runExternalProjectMutation(projectId, expectedGeneration =>
    invoke<{ key: string; projectState: ProjectStateChanged }>("import_shared_entry", {
      projectId, key: entry.key, target: target.path, expectedGeneration,
    }));
  if (useFilesStore.getState().projectId !== projectId) throw new Error("The open project changed.");
  return result.key;
}
