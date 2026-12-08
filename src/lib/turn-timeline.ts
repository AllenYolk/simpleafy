import type { AcpEvent, AcpSessionStatus } from "@/lib/acp";
import type { SentenceTrackMode } from "@/lib/ai-sentence";
import { TextPositionIndex } from "@/lib/language-service/position";

export const TIMELINE_STORAGE_PREFIX = "simpleafy:timeline:v1:";
export const TIMELINE_MAX_ENTRIES_PER_PROJECT = 50;
export const TIMELINE_SUMMARY_MAX_CHARS = 180;
export const TIMELINE_EXCERPT_MAX_CHARS = 160;
const ANCHOR_RELOCATE_RADIUS = 4_000;
const ANCHOR_MIN_RELOCATE_EXCERPT = 4;

export type TimelineTrack = "structure" | "paragraph" | "sentence";
export type StructureTurnStatus = "running" | "settled" | "failed" | "cancelled";
export type ParagraphTurnStatus = "pending" | "accepted" | "rejected" | "withdrawn";
export type SentenceTurnStatus = "loading" | "reviewed_kept" | "applied" | "annotated" | "cancelled";
export type TimelineStatus = StructureTurnStatus | ParagraphTurnStatus | SentenceTurnStatus;

export const STRUCTURE_TURN_STATUSES: readonly StructureTurnStatus[] = [
  "running",
  "settled",
  "failed",
  "cancelled",
];
export const PARAGRAPH_TURN_STATUSES: readonly ParagraphTurnStatus[] = [
  "pending",
  "accepted",
  "rejected",
  "withdrawn",
];
export const SENTENCE_TURN_STATUSES: readonly SentenceTurnStatus[] = [
  "loading",
  "reviewed_kept",
  "applied",
  "annotated",
  "cancelled",
];

export interface TimelineAcpRef {
  readonly sessionId: string;
  readonly turnId: string;
  readonly snapshotId?: string | null;
}

export interface TimelineSourceAnchor {
  readonly path: string;
  readonly from: number;
  readonly to: number;
  readonly line: number;
  readonly excerptHash: string;
  readonly excerpt?: string;
  readonly sourceRevision?: number;
}

export interface TimelineEntry {
  readonly id: string;
  readonly projectId: string;
  readonly track: TimelineTrack;
  readonly sentenceMode?: SentenceTrackMode;
  readonly annotationCount?: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly status: TimelineStatus;
  readonly summary: string;
  readonly acpRef?: TimelineAcpRef;
  readonly anchor?: TimelineSourceAnchor;
}

export type AnchorResolution =
  | {
      readonly ok: true;
      readonly kind: "exact" | "relocated";
      readonly from: number;
      readonly to: number;
      readonly line: number;
    }
  | {
      readonly ok: false;
      readonly reason: "missing_source" | "stale";
    };

export function timelineStorageKey(projectId: string): string {
  return `${TIMELINE_STORAGE_PREFIX}${projectId}`;
}

export function structureTimelineId(sessionId: string, turnId: string): string {
  return `acp:${sessionId}:${turnId}`;
}

export function paragraphTimelineId(uuid: string): string {
  return `inline:${uuid}`;
}

export function sentenceTimelineId(uuid: string): string {
  return `sentence:${uuid}`;
}

export function compactTimelineSummary(raw: string, maxChars: number = TIMELINE_SUMMARY_MAX_CHARS): string {
  const normalized = raw.replace(/\s+/gu, " ").trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/gu, "\n");
}

/** Deterministic FNV-1a 64-bit hex fingerprint over normalized short source text. */
export function hashTimelineExcerpt(text: string): string {
  const normalized = normalizeNewlines(text);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= BigInt(normalized.charCodeAt(index));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

function boundExcerpt(raw: string): string {
  const normalized = normalizeNewlines(raw);
  if (normalized.length <= TIMELINE_EXCERPT_MAX_CHARS) return normalized;
  return normalized.slice(0, TIMELINE_EXCERPT_MAX_CHARS);
}

function oneBasedLineAt(source: string, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, source.length));
  return new TextPositionIndex(source).offsetToPosition(clamped).line + 1;
}

export function createTimelineAnchor(input: {
  path: string;
  source: string;
  from: number;
  to: number;
  sourceRevision?: number;
}): TimelineSourceAnchor {
  const from = Math.max(0, Math.min(input.from, input.source.length));
  const to = Math.max(from, Math.min(input.to, input.source.length));
  const slice = input.source.slice(from, to);
  const excerpt = boundExcerpt(slice);
  return {
    path: input.path,
    from,
    to,
    line: oneBasedLineAt(input.source, from),
    excerptHash: hashTimelineExcerpt(slice),
    ...(excerpt ? { excerpt } : {}),
    ...(input.sourceRevision !== undefined ? { sourceRevision: input.sourceRevision } : {}),
  };
}

interface NormalizedWindow {
  readonly text: string;
  readonly rawOffsets: readonly number[];
}

function normalizeWindowWithMap(source: string, start: number, end: number): NormalizedWindow {
  let windowStart = start;
  if (windowStart > 0 && source[windowStart - 1] === "\r" && source[windowStart] === "\n") {
    windowStart -= 1;
  }
  let windowEnd = end;
  if (windowEnd > windowStart && windowEnd < source.length && source[windowEnd - 1] === "\r" && source[windowEnd] === "\n") {
    windowEnd += 1;
  }
  const chars: string[] = [];
  const rawOffsets: number[] = [];
  let cursor = windowStart;
  while (cursor < windowEnd) {
    rawOffsets.push(cursor);
    const ch = source[cursor];
    if (ch === "\r") {
      chars.push("\n");
      cursor += cursor + 1 < windowEnd && source[cursor + 1] === "\n" ? 2 : 1;
    } else {
      chars.push(ch);
      cursor += 1;
    }
  }
  rawOffsets.push(windowEnd);
  return { text: chars.join(""), rawOffsets };
}

function findUniqueNormalizedHit(text: string, needle: string): number | null {
  if (!needle) return null;
  const first = text.indexOf(needle);
  if (first < 0) return null;
  if (text.indexOf(needle, first + 1) >= 0) return null;
  return first;
}

function crlfOriginNormalizedEnd(normalizedText: string, normFrom: number, rawSpan: number): number | null {
  let cursor = normFrom;
  let consumedRaw = 0;
  while (consumedRaw < rawSpan) {
    if (cursor >= normalizedText.length) return null;
    consumedRaw += normalizedText[cursor] === "\n" ? 2 : 1;
    cursor += 1;
  }
  return consumedRaw === rawSpan ? cursor : null;
}

export function resolveTimelineAnchor(
  anchor: TimelineSourceAnchor,
  currentSource: string | null | undefined,
): AnchorResolution {
  if (currentSource == null) {
    return { ok: false, reason: "missing_source" };
  }
  if (anchor.from >= 0 && anchor.to >= anchor.from && anchor.to <= currentSource.length) {
    const currentSlice = currentSource.slice(anchor.from, anchor.to);
    if (hashTimelineExcerpt(currentSlice) === anchor.excerptHash) {
      return {
        ok: true,
        kind: "exact",
        from: anchor.from,
        to: anchor.to,
        line: oneBasedLineAt(currentSource, anchor.from),
      };
    }
  }
  const rawNeedle = anchor.excerpt;
  if (!rawNeedle) {
    return { ok: false, reason: "stale" };
  }
  const needle = normalizeNewlines(rawNeedle);
  if (needle.trim().length < ANCHOR_MIN_RELOCATE_EXCERPT) {
    return { ok: false, reason: "stale" };
  }
  const windowStart = Math.max(0, anchor.from - ANCHOR_RELOCATE_RADIUS);
  const windowEnd = Math.min(currentSource.length, Math.max(anchor.to, anchor.from) + ANCHOR_RELOCATE_RADIUS);
  const normalizedWindow = normalizeWindowWithMap(currentSource, windowStart, windowEnd);
  const normFrom = findUniqueNormalizedHit(normalizedWindow.text, needle);
  if (normFrom === null) {
    return { ok: false, reason: "stale" };
  }
  const matchedFrom = normalizedWindow.rawOffsets[normFrom];
  const rawSpan = Math.max(0, anchor.to - anchor.from);
  const candidateNormEnds = new Set<number>();
  if (rawSpan >= needle.length) {
    candidateNormEnds.add(normFrom + rawSpan);
  }
  candidateNormEnds.add(normFrom + needle.length);
  if (rawSpan > needle.length) {
    const crlfOriginEnd = crlfOriginNormalizedEnd(normalizedWindow.text, normFrom, rawSpan);
    if (crlfOriginEnd !== null && crlfOriginEnd >= normFrom + needle.length) {
      candidateNormEnds.add(crlfOriginEnd);
    }
  }
  for (const normTo of candidateNormEnds) {
    if (normTo > normalizedWindow.text.length) continue;
    const matchedTo = normalizedWindow.rawOffsets[normTo];
    if (hashTimelineExcerpt(currentSource.slice(matchedFrom, matchedTo)) === anchor.excerptHash) {
      return {
        ok: true,
        kind: "relocated",
        from: matchedFrom,
        to: matchedTo,
        line: oneBasedLineAt(currentSource, matchedFrom),
      };
    }
  }
  return { ok: false, reason: "stale" };
}

function stripScopeHeader(rawPrompt: string): string {
  if (!rawPrompt.startsWith("Requested edit scope:\n")) return rawPrompt;
  const sep = rawPrompt.indexOf("\n\n");
  return sep >= 0 ? rawPrompt.slice(sep + 2) : rawPrompt;
}

function validTime(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export function projectAcpTimelineEntries(
  projectId: string,
  sessionId: string,
  events: readonly AcpEvent[],
  sessionStatus?: AcpSessionStatus,
): TimelineEntry[] {
  interface TurnAcc {
    turnId: string;
    createdAt: number;
    updatedAt: number;
    summary: string;
    snapshotId: string | null;
    completed: boolean;
    stopReason: string | null;
    terminalStatus: AcpSessionStatus | null;
    hadError: boolean;
  }
  const turns = new Map<string, TurnAcc>();
  const order: string[] = [];

  for (const event of events) {
    if (event.sessionId !== sessionId || event.projectId !== projectId) continue;
    const turnId = event.turnId ?? (typeof event.data.turnId === "string" && event.data.turnId ? event.data.turnId : null);
    if (!turnId) continue;
    const ts = validTime(event.timestamp) ?? 0;
    let acc = turns.get(turnId);
    if (!acc) {
      acc = {
        turnId,
        createdAt: ts,
        updatedAt: ts,
        summary: "",
        snapshotId: null,
        completed: false,
        stopReason: null,
        terminalStatus: null,
        hadError: false,
      };
      turns.set(turnId, acc);
      order.push(turnId);
    } else {
      if (ts > 0 && (acc.createdAt === 0 || ts < acc.createdAt)) acc.createdAt = ts;
      if (ts > acc.updatedAt) acc.updatedAt = ts;
    }

    if (event.kind === "user_message" && !acc.summary) {
      const rawText = typeof event.data.text === "string" ? event.data.text : "";
      acc.summary = compactTimelineSummary(stripScopeHeader(rawText));
    } else if (event.kind === "turn_changes") {
      if (typeof event.data.snapshotId === "string" && event.data.snapshotId) {
        acc.snapshotId = event.data.snapshotId;
      }
    } else if (event.kind === "turn_complete") {
      acc.completed = true;
      acc.stopReason = typeof event.data.stopReason === "string" ? event.data.stopReason : acc.stopReason;
      if (typeof event.data.error === "string" && event.data.error.trim()) acc.hadError = true;
    } else if (event.kind === "status") {
      const next = typeof event.data.status === "string" ? (event.data.status as AcpSessionStatus) : null;
      if (next === "cancelled" || next === "failed" || next === "disconnected") {
        acc.terminalStatus = next;
      }
    }
  }

  const lastTurnId = order.at(-1) ?? null;
  const isSessionRunning = sessionStatus === "running" || sessionStatus === "cancelling";

  return order.flatMap((turnId): TimelineEntry[] => {
    const acc = turns.get(turnId);
    if (!acc) return [];
    let status: StructureTurnStatus;
    if (acc.stopReason === "cancelled" || acc.terminalStatus === "cancelled") {
      status = "cancelled";
    } else if (acc.terminalStatus === "failed" || acc.terminalStatus === "disconnected" || acc.hadError) {
      status = "failed";
    } else if (acc.completed) {
      status = "settled";
    } else if (isSessionRunning && turnId === lastTurnId) {
      status = "running";
    } else {
      status = "settled";
    }
    return [{
      id: structureTimelineId(sessionId, turnId),
      projectId,
      track: "structure",
      createdAt: acc.createdAt,
      updatedAt: Math.max(acc.createdAt, acc.updatedAt),
      status,
      summary: acc.summary || "Agent turn",
      acpRef: {
        sessionId,
        turnId,
        ...(acc.snapshotId !== null ? { snapshotId: acc.snapshotId } : {}),
      },
    }];
  });
}

function compareTimelineEntries(left: TimelineEntry, right: TimelineEntry): number {
  if (left.createdAt !== right.createdAt) return left.createdAt - right.createdAt;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return 0;
}

export function selectProjectTimeline(
  projectId: string,
  acpTurns: readonly TimelineEntry[],
  writingEntries: readonly TimelineEntry[],
): TimelineEntry[] {
  if (!projectId) return [];
  const byId = new Map<string, TimelineEntry>();
  for (const entry of [...acpTurns, ...writingEntries]) {
    if (entry.projectId !== projectId) continue;
    const existing = byId.get(entry.id);
    if (!existing || entry.updatedAt >= existing.updatedAt) {
      byId.set(entry.id, entry);
    }
  }
  return [...byId.values()].sort(compareTimelineEntries);
}
