import { describe, expect, it } from "vitest";
import {
  manuscriptStatusSortWeight,
  parseManuscriptMetaMap,
  resolveManuscriptWordCount,
} from "./manuscript-meta";

describe("manuscript-meta pure contract (#130, #242)", () => {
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

  it("sanitizes corrupted JSON, rejects non-document_tree scopes, and tolerantly ignores removed legacy fields", () => {
    expect(parseManuscriptMetaMap("{bad-json")).toEqual({ map: {}, degraded: true });
    expect(parseManuscriptMetaMap("[]")).toEqual({ map: {}, degraded: true });

    const parsed = parseManuscriptMetaMap(
      JSON.stringify({
        p1: {
          status: "revising",
          wordCount: { words: 500, updatedAt: 1, projectUpdatedAt: 1, scope: "main_doc" },
          legacyField: { kind: "venue", venueId: "iclr-2027" },
        },
        p2: {
          status: "invalid_status",
          wordCount: { words: 4200, updatedAt: 2, projectUpdatedAt: 100, scope: "document_tree" },
          legacyField: { kind: "custom", label: "Submission", at: "2026-10-01 23:59:59", timezone: "AoE" },
        },
        p3: { status: "bogus" },
        p4: { legacyOnly: { kind: "venue", venueId: "neurips-2026" } },
      }),
    );
    expect(parsed.degraded).toBe(false);
    expect(parsed.map.p1).toEqual({ status: "revising" });
    expect(parsed.map.p2).toEqual({
      wordCount: { words: 4200, updatedAt: 2, projectUpdatedAt: 100, scope: "document_tree" },
    });
    expect(parsed.map.p3).toBeUndefined();
    expect(parsed.map.p4).toBeUndefined();
  });
});
