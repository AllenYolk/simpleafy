import { countdown, deadlineInstant, nextDeadline, urgency, type Venue } from "@/lib/deadlines";

export const MANUSCRIPT_META_STORAGE_KEY = "simpleafy:manuscript-meta:v1";
export const DEFAULT_CUSTOM_DEADLINE_TIMEZONE = "AoE";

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

export type ManuscriptDeadline =
  | {
      readonly kind: "venue";
      readonly venueId: string;
      readonly cachedLabel?: string;
      readonly cachedAt?: string;
      readonly cachedTimezone?: string;
    }
  | {
      readonly kind: "custom";
      readonly label: string;
      readonly at: string;
      readonly timezone: string;
    };

export interface ManuscriptMeta {
  readonly status?: ManuscriptStatus;
  readonly wordCount?: WordCountCache;
  readonly deadline?: ManuscriptDeadline;
}

export type ManuscriptMetaMap = Readonly<Record<string, ManuscriptMeta>>;

export type ResolvedManuscriptWordCount =
  | { readonly kind: "none" }
  | { readonly kind: "fresh"; readonly words: number }
  | { readonly kind: "stale"; readonly words: number };

export type ManuscriptDeadlineUrgency = "critical" | "soon" | "comfortable";

export type ResolvedManuscriptDeadline =
  | { readonly kind: "none" }
  | { readonly kind: "loading"; readonly label?: string }
  | {
      readonly kind: "upcoming";
      readonly label: string;
      readonly at: Date;
      readonly daysLeft: number;
      readonly hoursLeft: number;
      readonly urgency: ManuscriptDeadlineUrgency;
      readonly source: "venue" | "custom" | "cached_venue";
    }
  | {
      readonly kind: "passed";
      readonly label: string;
      readonly at?: Date;
      readonly source: "venue" | "custom" | "cached_venue";
    }
  | {
      readonly kind: "missing_venue";
      readonly venueId: string;
      readonly label?: string;
    };

export function resolveManuscriptWordCount(
  cache: WordCountCache | undefined,
  projectUpdatedAt: number | undefined,
): ResolvedManuscriptWordCount {
  if (cache?.scope !== "document_tree" || typeof cache.words !== "number" || !Number.isFinite(cache.words) || cache.words < 0) {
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

export function normalizeDeadlineDateTime(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed} 23:59:59`;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
  return trimmed;
}

export function createCustomManuscriptDeadline(input: {
  label: string;
  at: string;
  timezone?: string;
}): Extract<ManuscriptDeadline, { kind: "custom" }> {
  const timezone = input.timezone?.trim() || DEFAULT_CUSTOM_DEADLINE_TIMEZONE;
  return {
    kind: "custom",
    label: input.label.trim(),
    at: normalizeDeadlineDateTime(input.at),
    timezone,
  };
}

export function createVenueManuscriptDeadline(
  venue: Venue,
  now: Date = new Date(),
): Extract<ManuscriptDeadline, { kind: "venue" }> {
  const upcoming = nextDeadline(venue, now);
  const fallbackEntry = venue.deadlines.at(-1);
  const cachedAt = upcoming
    ? venue.deadlines.find((entry) => deadlineInstant(entry.at, venue.timezone).getTime() === upcoming.when.getTime())?.at ?? fallbackEntry?.at
    : fallbackEntry?.at;
  return {
    kind: "venue",
    venueId: venue.id,
    cachedLabel: venue.title,
    ...(cachedAt ? { cachedAt } : {}),
    ...(venue.timezone ? { cachedTimezone: venue.timezone } : {}),
  };
}

function resolveInstant(
  at: string,
  timezone: string,
  label: string,
  source: "venue" | "custom" | "cached_venue",
  now: Date,
): Extract<ResolvedManuscriptDeadline, { kind: "upcoming" | "passed" }> | null {
  const when = deadlineInstant(normalizeDeadlineDateTime(at), timezone || DEFAULT_CUSTOM_DEADLINE_TIMEZONE);
  if (Number.isNaN(when.getTime())) return null;
  const remaining = countdown(when, now);
  if (!remaining) {
    return { kind: "passed", label, at: when, source };
  }
  return {
    kind: "upcoming",
    label,
    at: when,
    daysLeft: remaining.days,
    hoursLeft: remaining.hours,
    urgency: urgency(when, now),
    source,
  };
}

function latestVenueDeadlineDate(venue: Venue): Date | undefined {
  let latest: Date | undefined;
  for (const entry of venue.deadlines) {
    const when = deadlineInstant(entry.at, venue.timezone);
    if (Number.isNaN(when.getTime())) continue;
    if (!latest || when.getTime() > latest.getTime()) latest = when;
  }
  return latest;
}

export function resolveManuscriptDeadline(
  binding: ManuscriptDeadline | undefined,
  venues: readonly Venue[] | null | undefined,
  now: Date = new Date(),
): ResolvedManuscriptDeadline {
  if (!binding) return { kind: "none" };
  if (binding.kind === "custom") {
    return (
      resolveInstant(binding.at, binding.timezone, binding.label, "custom", now) ?? {
        kind: "none",
      }
    );
  }

  // Venue binding
  const cachedLabel = binding.cachedLabel?.trim() || binding.venueId;
  if (venues == null) {
    if (binding.cachedAt) {
      const cached = resolveInstant(
        binding.cachedAt,
        binding.cachedTimezone || DEFAULT_CUSTOM_DEADLINE_TIMEZONE,
        cachedLabel,
        "cached_venue",
        now,
      );
      if (cached) return cached;
    }
    return {
      kind: "loading",
      ...(binding.cachedLabel ? { label: binding.cachedLabel } : {}),
    };
  }

  const venue = venues.find((entry) => entry.id === binding.venueId);
  if (venue) {
    const next = nextDeadline(venue, now);
    if (next) {
      const remaining = countdown(next.when, now);
      return {
        kind: "upcoming",
        label: venue.title,
        at: next.when,
        daysLeft: remaining?.days ?? 0,
        hoursLeft: remaining?.hours ?? 0,
        urgency: urgency(next.when, now),
        source: "venue",
      };
    }
    const latest = latestVenueDeadlineDate(venue);
    return {
      kind: "passed",
      label: venue.title,
      ...(latest ? { at: latest } : {}),
      source: "venue",
    };
  }

  // Venue removed from catalog: degrade gracefully to cachedAt when available, otherwise missing_venue
  if (binding.cachedAt) {
    const cached = resolveInstant(
      binding.cachedAt,
      binding.cachedTimezone || DEFAULT_CUSTOM_DEADLINE_TIMEZONE,
      cachedLabel,
      "cached_venue",
      now,
    );
    if (cached) return cached;
  }
  return {
    kind: "missing_venue",
    venueId: binding.venueId,
    ...(binding.cachedLabel ? { label: binding.cachedLabel } : {}),
  };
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

function sanitizeDeadline(value: unknown): ManuscriptDeadline | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (raw.kind === "venue") {
    if (typeof raw.venueId !== "string" || !raw.venueId.trim()) return undefined;
    const cachedLabel = typeof raw.cachedLabel === "string" && raw.cachedLabel.trim() ? raw.cachedLabel.trim() : undefined;
    const cachedAt = typeof raw.cachedAt === "string" && raw.cachedAt.trim() ? raw.cachedAt.trim() : undefined;
    const cachedTimezone = typeof raw.cachedTimezone === "string" && raw.cachedTimezone.trim() ? raw.cachedTimezone.trim() : undefined;
    return {
      kind: "venue",
      venueId: raw.venueId.trim(),
      ...(cachedLabel ? { cachedLabel } : {}),
      ...(cachedAt ? { cachedAt } : {}),
      ...(cachedTimezone ? { cachedTimezone } : {}),
    };
  }
  if (raw.kind === "custom") {
    if (typeof raw.at !== "string" || !raw.at.trim()) return undefined;
    const label = typeof raw.label === "string" ? raw.label.trim() : "";
    const timezone = typeof raw.timezone === "string" && raw.timezone.trim() ? raw.timezone.trim() : DEFAULT_CUSTOM_DEADLINE_TIMEZONE;
    return {
      kind: "custom",
      label,
      at: normalizeDeadlineDateTime(raw.at),
      timezone,
    };
  }
  return undefined;
}

export function sanitizeManuscriptMeta(value: unknown): ManuscriptMeta | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const status = isManuscriptStatus(raw.status) ? raw.status : undefined;
  const wordCount = sanitizeWordCount(raw.wordCount);
  const deadline = sanitizeDeadline(raw.deadline);
  if (!status && !wordCount && !deadline) return null;
  return {
    ...(status ? { status } : {}),
    ...(wordCount ? { wordCount } : {}),
    ...(deadline ? { deadline } : {}),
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
