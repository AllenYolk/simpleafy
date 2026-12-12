import type { ProjectVerification, VerifiedEntry } from "@/lib/citation/verification";
import { create } from "zustand";

export type ReferenceQueryMode = "references" | "definitions";

export interface ReferenceLocation {
  path: string;
  from: number;
  to: number;
  line: number;
  column: number;
  preview: string;
}

export interface ReferenceQuery {
  projectId: string;
  projectRevision: number;
  requestGeneration: number;
  mode: ReferenceQueryMode;
  targetId: string;
  title: string;
  locations?: readonly ReferenceLocation[];
}

interface ReferencesStore {
  verifiedProjectId: string | null;
  verified: Record<string, Record<string, VerifiedEntry>>;
  receiveVerification: (report: ProjectVerification) => void;
  query: ReferenceQuery | null;
  focusRequest: number;
  show: (query: ReferenceQuery) => void;
  clear: () => void;
}

export const useReferencesStore = create<ReferencesStore>((set) => ({
  verifiedProjectId: null,
  verified: {},
  receiveVerification: (report) => set((state) => {
    const verified = report.full || state.verifiedProjectId !== report.projectId ? {} : { ...state.verified };
    for (const [path, lib] of Object.entries(report.libraries)) {
      verified[path] = { ...verified[path], ...Object.fromEntries(lib.entries.map((entry) => [entry.key, entry])) };
    }
    return { verifiedProjectId: report.projectId, verified };
  }),
  query: null,
  focusRequest: 0,
  show: (query) =>
    set((state) => ({
      query,
      focusRequest: state.focusRequest + 1,
    })),
  clear: () =>
    set((state) => ({
      query: null,
      focusRequest: state.focusRequest + 1,
    })),
}));
