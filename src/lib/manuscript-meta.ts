export const MANUSCRIPT_META_STORAGE_KEY = "simpleafy:manuscript-meta:v1";

export const MANUSCRIPT_STATUSES = [
  "drafting",
  "revising",
  "ready",
  "submitted",
  "archived",
] as const;

export type ManuscriptStatus = (typeof MANUSCRIPT_STATUSES)[number];

const MANUSCRIPT_STATUS_SET = new Set<string>(MANUSCRIPT_STATUSES);

/** Lower number sorts first: revising > drafting > ready > submitted > archived > unset. */
export const MANUSCRIPT_STATUS_ORDER: Readonly<Record<ManuscriptStatus, number>> = {
  revising: 0,
  drafting: 1,
  ready: 2,
  submitted: 3,
  archived: 4,
};

export const UNSET_STATUS_SORT_WEIGHT = 5;

export function manuscriptStatusSortWeight(status: ManuscriptStatus | undefined): number {
  return status ? MANUSCRIPT_STATUS_ORDER[status] : UNSET_STATUS_SORT_WEIGHT;
}

export function isManuscriptStatus(value: unknown): value is ManuscriptStatus {
  return typeof value === "string" && MANUSCRIPT_STATUS_SET.has(value);
}

export interface WordCountCache {
  readonly words: number;
  readonly updatedAt: number;
  readonly projectUpdatedAt: number;
  readonly scope: "document_tree";
}

export interface ManuscriptMeta {
  readonly status?: ManuscriptStatus;
  readonly wordCount?: WordCountCache;
}

export type ManuscriptMetaMap = Readonly<Record<string, ManuscriptMeta>>;

export type ResolvedManuscriptWordCount =
  | { readonly kind: "none" }
  | { readonly kind: "fresh"; readonly words: number }
  | { readonly kind: "stale"; readonly words: number };

export function resolveManuscriptWordCount(
  cache: WordCountCache | undefined,
  projectUpdatedAt: number | undefined,
): ResolvedManuscriptWordCount {
  if (
    cache?.scope !== "document_tree" ||
    typeof cache.words !== "number" ||
    !Number.isFinite(cache.words) ||
    cache.words < 0
  ) {
    return { kind: "none" };
  }
  const words = Math.floor(cache.words);
  if (
    typeof projectUpdatedAt === "number" &&
    Number.isFinite(projectUpdatedAt) &&
    cache.projectUpdatedAt < projectUpdatedAt
  ) {
    return { kind: "stale", words };
  }
  return { kind: "fresh", words };
}

function sanitizeWordCount(value: unknown): WordCountCache | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (raw.scope !== "document_tree") return undefined;
  if (
    typeof raw.words !== "number" ||
    !Number.isFinite(raw.words) ||
    raw.words < 0 ||
    typeof raw.updatedAt !== "number" ||
    !Number.isFinite(raw.updatedAt) ||
    typeof raw.projectUpdatedAt !== "number" ||
    !Number.isFinite(raw.projectUpdatedAt)
  ) {
    return undefined;
  }
  return {
    words: Math.floor(raw.words),
    updatedAt: raw.updatedAt,
    projectUpdatedAt: raw.projectUpdatedAt,
    scope: "document_tree",
  };
}

export function sanitizeManuscriptMeta(value: unknown): ManuscriptMeta | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const status = isManuscriptStatus(raw.status) ? raw.status : undefined;
  const wordCount = sanitizeWordCount(raw.wordCount);
  // Tolerantly ignore any legacy persisted fields (such as removed conference/custom bindings).
  if (!status && !wordCount) return null;
  return {
    ...(status ? { status } : {}),
    ...(wordCount ? { wordCount } : {}),
  };
}

export function parseManuscriptMetaMap(raw: string | null): {
  map: Record<string, ManuscriptMeta>;
  degraded: boolean;
} {
  if (raw === null) return { map: {}, degraded: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { map: {}, degraded: true };
    }
    const map: Record<string, ManuscriptMeta> = {};
    for (const [projectId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!projectId) continue;
      const clean = sanitizeManuscriptMeta(entry);
      if (clean) map[projectId] = clean;
    }
    return { map, degraded: false };
  } catch {
    return { map: {}, degraded: true };
  }
}
