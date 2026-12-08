import { create } from "zustand";
import {
  MANUSCRIPT_META_STORAGE_KEY,
  parseManuscriptMetaMap,
  sanitizeManuscriptMeta,
  type ManuscriptDeadline,
  type ManuscriptMeta,
  type ManuscriptStatus,
} from "@/lib/manuscript-meta";
import { followStorage } from "@/lib/storage-sync";

interface ManuscriptMetaState {
  byProject: Record<string, ManuscriptMeta>;
  storageDegraded: boolean;
  setStatus: (projectId: string, status: ManuscriptStatus | undefined) => void;
  setWordCount: (projectId: string, words: number, projectUpdatedAt: number, updatedAt?: number) => void;
  setDeadline: (projectId: string, deadline: ManuscriptDeadline | undefined) => void;
  removeProject: (projectId: string) => void;
  getMeta: (projectId: string) => ManuscriptMeta | undefined;
  reload: () => void;
  reset: () => void;
}

function readStorage(): { map: Record<string, ManuscriptMeta>; degraded: boolean } {
  try {
    if (typeof localStorage === "undefined") return { map: {}, degraded: true };
    return parseManuscriptMetaMap(localStorage.getItem(MANUSCRIPT_META_STORAGE_KEY));
  } catch {
    return { map: {}, degraded: true };
  }
}

function writeStorage(map: Record<string, ManuscriptMeta>): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(MANUSCRIPT_META_STORAGE_KEY);
    } else {
      localStorage.setItem(MANUSCRIPT_META_STORAGE_KEY, JSON.stringify(map));
    }
    return true;
  } catch {
    return false;
  }
}

function updateProjectEntry(
  current: Record<string, ManuscriptMeta>,
  projectId: string,
  updater: (existing: ManuscriptMeta) => ManuscriptMeta,
): Record<string, ManuscriptMeta> {
  if (!projectId) return current;
  const nextEntry = sanitizeManuscriptMeta(updater(current[projectId] ?? {}));
  if (!nextEntry) {
    if (!(projectId in current)) return current;
    const { [projectId]: _dropped, ...rest } = current;
    return rest;
  }
  return { ...current, [projectId]: nextEntry };
}

const initial = readStorage();

export const useManuscriptMetaStore = create<ManuscriptMetaState>((set, get) => ({
  byProject: initial.map,
  storageDegraded: initial.degraded,

  setStatus: (projectId, status) => {
    const next = updateProjectEntry(get().byProject, projectId, (existing) => ({
      ...existing,
      status,
    }));
    const saved = writeStorage(next);
    set((state) => ({ byProject: next, storageDegraded: state.storageDegraded || !saved }));
  },

  setWordCount: (projectId, words, projectUpdatedAt, updatedAt = Date.now()) => {
    if (!Number.isFinite(words) || words < 0 || !Number.isFinite(projectUpdatedAt)) return;
    const next = updateProjectEntry(get().byProject, projectId, (existing) => ({
      ...existing,
      wordCount: {
        words: Math.floor(words),
        updatedAt,
        projectUpdatedAt,
        scope: "document_tree",
      },
    }));
    const saved = writeStorage(next);
    set((state) => ({ byProject: next, storageDegraded: state.storageDegraded || !saved }));
  },

  setDeadline: (projectId, deadline) => {
    const next = updateProjectEntry(get().byProject, projectId, (existing) => ({
      ...existing,
      deadline,
    }));
    const saved = writeStorage(next);
    set((state) => ({ byProject: next, storageDegraded: state.storageDegraded || !saved }));
  },

  removeProject: (projectId) => {
    if (!projectId || !(projectId in get().byProject)) return;
    const { [projectId]: _removed, ...next } = get().byProject;
    const saved = writeStorage(next);
    set((state) => ({ byProject: next, storageDegraded: state.storageDegraded || !saved }));
  },

  getMeta: (projectId) => get().byProject[projectId],

  reload: () => {
    const fresh = readStorage();
    set({ byProject: fresh.map, storageDegraded: fresh.degraded });
  },

  reset: () => {
    set({ byProject: {}, storageDegraded: false });
  },
}));

followStorage([MANUSCRIPT_META_STORAGE_KEY], () => {
  useManuscriptMetaStore.getState().reload();
});
