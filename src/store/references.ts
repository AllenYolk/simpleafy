import type { ProjectVerification, VerifiedEntry } from "@/lib/citation/verification";
import type { TurnChanges } from "@/lib/agent-turns";
import { create } from "zustand";

interface ReferencesStore {
  frozenProjectId: string | null;
  bibliographyFrozen: boolean;
  verifiedProjectId: string | null;
  verified: Record<string, Record<string, VerifiedEntry & { review?: { hash: string; changes: TurnChanges } }>>;
  recordReview: (project: string, path: string, entry: VerifiedEntry, changes: TurnChanges) => void;
  receiveVerification: (report: ProjectVerification) => void;
}

export const useReferencesStore = create<ReferencesStore>((set) => ({
  frozenProjectId: null,
  bibliographyFrozen: false,
  verifiedProjectId: null,
  verified: {},
  recordReview: (project, path, entry, changes) => set(state => {
    const key = entry.key;
    const library = state.verified[path];
    if (state.verifiedProjectId !== project || !library?.[key]) return state;
    return { verified: { ...state.verified, [path]: { ...library, [key]: { ...library[key], review: { hash: entry.contentHash, changes } } } } };
  }),
  receiveVerification: (report) => set((state) => {
    const verified = report.full || state.verifiedProjectId !== report.projectId ? {} : { ...state.verified };
    for (const [path, lib] of Object.entries(report.libraries)) {
      const previous = state.verifiedProjectId === report.projectId ? state.verified[path] : undefined;
      verified[path] = { ...verified[path], ...Object.fromEntries(lib.entries.map(entry =>
        [entry.key, { ...entry, review: previous?.[entry.key]?.review }])) };
    }
    return { verifiedProjectId: report.projectId, verified };
  }),
}));
