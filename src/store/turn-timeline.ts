import { create } from "zustand";
import type { SentenceTrackMode } from "@/lib/ai-sentence";
import {
  compactTimelineSummary,
  PARAGRAPH_TURN_STATUSES,
  SENTENCE_TURN_STATUSES,
  TIMELINE_EXCERPT_MAX_CHARS,
  TIMELINE_MAX_ENTRIES_PER_PROJECT,
  timelineStorageKey,
  type ParagraphTurnStatus,
  type SentenceTurnStatus,
  type TimelineEntry,
  type TimelineSourceAnchor,
} from "@/lib/turn-timeline";

export type WritingTimelineTrack = "paragraph" | "sentence";
export type WritingTimelineStatus = ParagraphTurnStatus | SentenceTurnStatus;

export interface RecordWritingTimelineInput {
  readonly id: string;
  readonly projectId: string;
  readonly track: WritingTimelineTrack;
  readonly sentenceMode?: SentenceTrackMode;
  readonly annotationCount?: number;
  readonly createdAt: number;
  readonly updatedAt?: number;
  readonly status: WritingTimelineStatus;
  readonly summary: string;
  readonly anchor?: TimelineSourceAnchor;
}

export interface UpdateWritingTimelinePatch {
  readonly status: WritingTimelineStatus;
  readonly sentenceMode?: SentenceTrackMode;
  readonly annotationCount?: number;
  readonly summary?: string;
  readonly updatedAt?: number;
  readonly anchor?: TimelineSourceAnchor;
}

interface TurnTimelineState {
  byProject: Record<string, readonly TimelineEntry[]>;
  loadedProjects: Record<string, true>;
  storageDegraded: boolean;
  loadProject: (projectId: string) => readonly TimelineEntry[];
  recordWritingEntry: (input: RecordWritingTimelineInput) => TimelineEntry;
  updateWritingStatus: (projectId: string, id: string, patch: UpdateWritingTimelinePatch) => TimelineEntry | null;
  clearProject: (projectId: string) => void;
  reset: () => void;
}

const PARAGRAPH_STATUS_SET = new Set<string>(PARAGRAPH_TURN_STATUSES);
const SENTENCE_STATUS_SET = new Set<string>(SENTENCE_TURN_STATUSES);

function validAnnotationCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function validAnchor(value: unknown): TimelineSourceAnchor | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.path !== "string" ||
    !raw.path ||
    typeof raw.from !== "number" ||
    !Number.isFinite(raw.from) ||
    raw.from < 0 ||
    typeof raw.to !== "number" ||
    !Number.isFinite(raw.to) ||
    raw.to < raw.from ||
    typeof raw.line !== "number" ||
    !Number.isFinite(raw.line) ||
    raw.line < 1 ||
    typeof raw.excerptHash !== "string" ||
    !raw.excerptHash
  ) {
    return undefined;
  }
  const excerpt =
    typeof raw.excerpt === "string" && raw.excerpt.length > 0
      ? raw.excerpt.slice(0, TIMELINE_EXCERPT_MAX_CHARS)
      : undefined;
  const sourceRevision =
    typeof raw.sourceRevision === "number" && Number.isFinite(raw.sourceRevision)
      ? raw.sourceRevision
      : undefined;
  return {
    path: raw.path,
    from: Math.floor(raw.from),
    to: Math.floor(raw.to),
    line: Math.floor(raw.line),
    excerptHash: raw.excerptHash,
    ...(excerpt !== undefined ? { excerpt } : {}),
    ...(sourceRevision !== undefined ? { sourceRevision } : {}),
  };
}

function sanitizeStoredEntry(projectId: string, value: unknown): TimelineEntry | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const track = raw.track;
  if (track !== "paragraph" && track !== "sentence") return null;
  if (typeof raw.id !== "string" || !raw.id) return null;
  if (raw.projectId !== projectId) return null;
  if (typeof raw.createdAt !== "number" || !Number.isFinite(raw.createdAt)) return null;
  const updatedAt =
    typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
      ? Math.max(raw.createdAt, raw.updatedAt)
      : raw.createdAt;
  if (typeof raw.status !== "string") return null;
  const allowed = track === "paragraph" ? PARAGRAPH_STATUS_SET : SENTENCE_STATUS_SET;
  if (!allowed.has(raw.status)) return null;
  const sentenceMode =
    track === "sentence" && (raw.sentenceMode === "suggest" || raw.sentenceMode === "annotate")
      ? raw.sentenceMode
      : undefined;
  const annotationCount =
    track === "sentence" && raw.status === "annotated" ? validAnnotationCount(raw.annotationCount) : undefined;
  const summary = typeof raw.summary === "string" ? compactTimelineSummary(raw.summary) : "";
  const anchor = validAnchor(raw.anchor);
  return {
    id: raw.id,
    projectId,
    track,
    ...(sentenceMode ? { sentenceMode } : {}),
    ...(annotationCount !== undefined ? { annotationCount } : {}),
    createdAt: raw.createdAt,
    updatedAt,
    status: raw.status as WritingTimelineStatus,
    summary,
    ...(anchor ? { anchor } : {}),
  };
}

function compareByCreated(left: TimelineEntry, right: TimelineEntry): number {
  if (left.createdAt !== right.createdAt) return left.createdAt - right.createdAt;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return 0;
}

function normalizeList(entries: readonly TimelineEntry[]): TimelineEntry[] {
  const byId = new Map<string, TimelineEntry>();
  for (const entry of entries) {
    const prev = byId.get(entry.id);
    if (!prev || entry.updatedAt >= prev.updatedAt) byId.set(entry.id, entry);
  }
  const sorted = [...byId.values()].sort(compareByCreated);
  return sorted.length > TIMELINE_MAX_ENTRIES_PER_PROJECT
    ? sorted.slice(sorted.length - TIMELINE_MAX_ENTRIES_PER_PROJECT)
    : sorted;
}

function readProjectStorage(projectId: string): { entries: TimelineEntry[]; degraded: boolean } {
  try {
    if (typeof localStorage === "undefined") return { entries: [], degraded: true };
    const raw = localStorage.getItem(timelineStorageKey(projectId));
    if (raw === null) return { entries: [], degraded: false };
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { entries: [], degraded: true };
    const entries = parsed
      .map((item) => sanitizeStoredEntry(projectId, item))
      .filter((item): item is TimelineEntry => item !== null);
    return { entries: normalizeList(entries), degraded: false };
  } catch {
    return { entries: [], degraded: true };
  }
}

function writeProjectStorage(projectId: string, entries: readonly TimelineEntry[]): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(timelineStorageKey(projectId), JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

export function clearProjectTimelineStorage(projectId: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(timelineStorageKey(projectId));
    }
  } catch {
    // Best effort cleanup; degrade silently if storage is unavailable.
  }
}

function sanitizeAnchor(anchor: TimelineSourceAnchor | undefined): TimelineSourceAnchor | undefined {
  if (!anchor) return undefined;
  return {
    ...anchor,
    ...(anchor.excerpt !== undefined ? { excerpt: anchor.excerpt.slice(0, TIMELINE_EXCERPT_MAX_CHARS) } : {}),
  };
}

export const useTurnTimelineStore = create<TurnTimelineState>((set, get) => ({
  byProject: {},
  loadedProjects: {},
  storageDegraded: false,

  loadProject: (projectId) => {
    if (!projectId) return [];
    const state = get();
    if (state.loadedProjects[projectId]) {
      return state.byProject[projectId] ?? [];
    }
    const { entries, degraded } = readProjectStorage(projectId);
    set((current) => ({
      byProject: { ...current.byProject, [projectId]: entries },
      loadedProjects: { ...current.loadedProjects, [projectId]: true },
      storageDegraded: current.storageDegraded || degraded,
    }));
    return entries;
  },

  recordWritingEntry: (input) => {
    const base = get().loadedProjects[input.projectId]
      ? (get().byProject[input.projectId] ?? [])
      : get().loadProject(input.projectId);
    const annotationCount =
      input.track === "sentence" && input.status === "annotated"
        ? validAnnotationCount(input.annotationCount)
        : undefined;
    const entry: TimelineEntry = {
      id: input.id,
      projectId: input.projectId,
      track: input.track,
      ...(input.track === "sentence" && input.sentenceMode ? { sentenceMode: input.sentenceMode } : {}),
      ...(annotationCount !== undefined ? { annotationCount } : {}),
      createdAt: input.createdAt,
      updatedAt: Math.max(input.createdAt, input.updatedAt ?? input.createdAt),
      status: input.status,
      summary: compactTimelineSummary(input.summary),
      ...(input.anchor ? { anchor: sanitizeAnchor(input.anchor) } : {}),
    };
    const next = normalizeList([...base.filter((item) => item.id !== entry.id), entry]);
    const saved = writeProjectStorage(input.projectId, next);
    set((current) => ({
      byProject: { ...current.byProject, [input.projectId]: next },
      loadedProjects: { ...current.loadedProjects, [input.projectId]: true },
      storageDegraded: current.storageDegraded || !saved,
    }));
    return entry;
  },

  updateWritingStatus: (projectId, id, patch) => {
    const base = get().loadedProjects[projectId]
      ? (get().byProject[projectId] ?? [])
      : get().loadProject(projectId);
    const existing = base.find((item) => item.id === id);
    if (!existing) return null;
    const nextAnnotationCount =
      existing.track === "sentence" && patch.status === "annotated"
        ? (validAnnotationCount(patch.annotationCount) ?? validAnnotationCount(existing.annotationCount))
        : undefined;
    const { annotationCount: _prevCount, ...existingWithoutCount } = existing;
    const updated: TimelineEntry = {
      ...existingWithoutCount,
      status: patch.status,
      ...(existing.track === "sentence" && patch.sentenceMode ? { sentenceMode: patch.sentenceMode } : {}),
      ...(nextAnnotationCount !== undefined ? { annotationCount: nextAnnotationCount } : {}),
      updatedAt: Math.max(existing.updatedAt, patch.updatedAt ?? Date.now()),
      ...(patch.summary !== undefined ? { summary: compactTimelineSummary(patch.summary) } : {}),
      ...(patch.anchor !== undefined ? { anchor: sanitizeAnchor(patch.anchor) } : {}),
    };
    const next = normalizeList([...base.filter((item) => item.id !== id), updated]);
    const saved = writeProjectStorage(projectId, next);
    set((current) => ({
      byProject: { ...current.byProject, [projectId]: next },
      storageDegraded: current.storageDegraded || !saved,
    }));
    return updated;
  },

  clearProject: (projectId) => {
    clearProjectTimelineStorage(projectId);
    set((current) => {
      const { [projectId]: _droppedEntries, ...byProject } = current.byProject;
      const { [projectId]: _droppedLoaded, ...loadedProjects } = current.loadedProjects;
      return { byProject, loadedProjects };
    });
  },

  reset: () => set({ byProject: {}, loadedProjects: {}, storageDegraded: false }),
}));
