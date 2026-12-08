import { describe, expect, it } from "vitest";
import type { Venue } from "@/lib/deadlines";
import {
  createCustomManuscriptDeadline,
  createVenueManuscriptDeadline,
  DEFAULT_CUSTOM_DEADLINE_TIMEZONE,
  manuscriptStatusSortWeight,
  parseManuscriptMetaMap,
  resolveManuscriptDeadline,
  resolveManuscriptWordCount,
} from "./manuscript-meta";

const NOW = new Date("2026-05-01T12:00:00Z");

function venue(overrides: Partial<Venue> = {}): Venue {
  return {
    id: "iclr-2027",
    title: "ICLR 2027",
    full_name: "International Conference on Learning Representations",
    sub: "ML",
    rank: "A*",
    link: "https://iclr.cc",
    timezone: "AoE",
    deadlines: [{ kind: "Submission", at: "2026-05-03 23:59:59" }],
    conf_date: "2027-04-20",
    place: "Vienna",
    ...overrides,
  };
}

describe("manuscript-meta pure contract (#130)", () => {
  it("orders manuscript statuses cleanly and leaves unset at the bottom", () => {
    const ordered = [undefined, "archived", "submitted", "ready", "drafting", "revising"] as const;
    const sorted = [...ordered].sort((a, b) => manuscriptStatusSortWeight(a) - manuscriptStatusSortWeight(b));
    expect(sorted).toEqual(["revising", "drafting", "ready", "submitted", "archived", undefined]);
  });

  it("derives fresh, stale, and none word count states under document_tree scope only", () => {
    expect(resolveManuscriptWordCount(undefined, 1000)).toEqual({ kind: "none" });
    expect(
      resolveManuscriptWordCount(
        { words: 6420, updatedAt: 1_700_000_000_000, projectUpdatedAt: 1000, scope: "document_tree" },
        1000,
      ),
    ).toEqual({ kind: "fresh", words: 6420 });
    expect(
      resolveManuscriptWordCount(
        { words: 6420, updatedAt: 1_700_000_000_000, projectUpdatedAt: 1000, scope: "document_tree" },
        1050,
      ),
    ).toEqual({ kind: "stale", words: 6420 });
  });

  it("defaults custom deadlines to AoE and resolves cross-timezone upcoming/passed states without NaN", () => {
    const custom = createCustomManuscriptDeadline({ label: "Internal draft", at: "2026-05-03" });
    expect(custom.timezone).toBe(DEFAULT_CUSTOM_DEADLINE_TIMEZONE);
    expect(custom.at).toBe("2026-05-03 23:59:59");

    const upcoming = resolveManuscriptDeadline(custom, [], NOW);
    expect(upcoming).toMatchObject({ kind: "upcoming", label: "Internal draft", urgency: "critical", source: "custom" });
    if (upcoming.kind === "upcoming") {
      expect(Number.isNaN(upcoming.daysLeft)).toBe(false);
      expect(upcoming.daysLeft).toBe(2);
    }

    const utcCustom = createCustomManuscriptDeadline({ label: "Grant", at: "2026-04-20 12:00", timezone: "UTC+2" });
    expect(resolveManuscriptDeadline(utcCustom, [], NOW)).toMatchObject({
      kind: "passed",
      label: "Grant",
      source: "custom",
    });

    const malformed = createCustomManuscriptDeadline({ label: "Bad", at: "not-a-date" });
    expect(resolveManuscriptDeadline(malformed, [], NOW)).toEqual({ kind: "none" });
  });

  it("resolves all 5 venue deadline states: none, loading, upcoming, passed, and missing_venue fallback", () => {
    expect(resolveManuscriptDeadline(undefined, [], NOW)).toEqual({ kind: "none" });

    // Unloaded venues with no cachedAt -> loading
    expect(resolveManuscriptDeadline({ kind: "venue", venueId: "iclr-2027", cachedLabel: "ICLR 2027" }, null, NOW)).toEqual({
      kind: "loading",
      label: "ICLR 2027",
    });

    // Live venue upcoming (critical <= 3d)
    const v = venue();
    const binding = createVenueManuscriptDeadline(v, NOW);
    expect(resolveManuscriptDeadline(binding, [v], NOW)).toMatchObject({
      kind: "upcoming",
      label: "ICLR 2027",
      urgency: "critical",
      source: "venue",
    });

    // Live venue passed
    const oldVenue = venue({ id: "old", title: "OldConf", deadlines: [{ kind: "Paper", at: "2026-01-01 23:59:59" }] });
    expect(resolveManuscriptDeadline({ kind: "venue", venueId: "old" }, [oldVenue], NOW)).toMatchObject({
      kind: "passed",
      label: "OldConf",
      source: "venue",
    });

    // Removed venue with cachedAt degrades to cached_venue countdown
    expect(resolveManuscriptDeadline(binding, [], NOW)).toMatchObject({
      kind: "upcoming",
      label: "ICLR 2027",
      source: "cached_venue",
    });

    // Removed venue without cachedAt returns missing_venue
    expect(resolveManuscriptDeadline({ kind: "venue", venueId: "gone-conf", cachedLabel: "GoneConf" }, [], NOW)).toEqual({
      kind: "missing_venue",
      venueId: "gone-conf",
      label: "GoneConf",
    });
  });

  it("sanitizes corrupted JSON and rejects non-document_tree word count scopes", () => {
    expect(parseManuscriptMetaMap("{bad-json")).toEqual({ map: {}, degraded: true });
    expect(parseManuscriptMetaMap("[]")).toEqual({ map: {}, degraded: true });

    const parsed = parseManuscriptMetaMap(
      JSON.stringify({
        p1: {
          status: "revising",
          wordCount: { words: 500, updatedAt: 1, projectUpdatedAt: 1, scope: "main_doc" },
        },
        p2: {
          status: "invalid_status",
          wordCount: { words: 4200, updatedAt: 2, projectUpdatedAt: 100, scope: "document_tree" },
        },
        p3: { status: "bogus" },
      }),
    );
    expect(parsed.degraded).toBe(false);
    expect(parsed.map.p1).toEqual({ status: "revising" });
    expect(parsed.map.p2).toEqual({
      wordCount: { words: 4200, updatedAt: 2, projectUpdatedAt: 100, scope: "document_tree" },
    });
    expect(parsed.map.p3).toBeUndefined();
  });
});
