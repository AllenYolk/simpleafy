import { describe, expect, it } from "vitest";
import type { AcpEvent } from "@/lib/acp";
import {
  compactTimelineSummary,
  createTimelineAnchor,
  paragraphTimelineId,
  projectAcpTimelineEntries,
  resolveTimelineAnchor,
  selectProjectTimeline,
  sentenceTimelineId,
  structureTimelineId,
  TIMELINE_SUMMARY_MAX_CHARS,
  timelineStorageKey,
  type TimelineEntry,
} from "./turn-timeline";

function acpEv(
  sequence: number,
  kind: string,
  data: Record<string, unknown>,
  overrides: Partial<AcpEvent> = {},
): AcpEvent {
  return {
    sessionId: "sess-1",
    projectId: "proj-a",
    agentId: "claude",
    modelId: null,
    taskId: null,
    turnId: "turn-1",
    sequence,
    timestamp: 1_700_000_000_000 + sequence * 1000,
    kind,
    data,
    ...overrides,
  };
}

describe("turn-timeline pure model & projection (#129)", () => {
  it("builds deterministic IDs, storage keys, and bounded single-line summaries", () => {
    expect(timelineStorageKey("paper-1")).toBe("simpleafy:timeline:v1:paper-1");
    expect(structureTimelineId("s1", "t1")).toBe("acp:s1:t1");
    expect(paragraphTimelineId("abc")).toBe("inline:abc");
    expect(sentenceTimelineId("xyz")).toBe("sentence:xyz");

    const long = "word ".repeat(80);
    const summary = compactTimelineSummary(`Line 1\n\n  ${long}`);
    expect(summary).not.toContain("\n");
    expect(summary.length).toBeLessThanOrEqual(TIMELINE_SUMMARY_MAX_CHARS);
    expect(summary.endsWith("…")).toBe(true);
  });

  it("resolves source anchors on exact match, smooth unique relocation, and honest stale failure", () => {
    const original = "\\section{Intro}\nFirst claim here.\nSecond unique sentence about convergence.\nFooter.\n";
    const target = "Second unique sentence about convergence.";
    const from = original.indexOf(target);
    const to = from + target.length;
    const anchor = createTimelineAnchor({ path: "main.tex", source: original, from, to, sourceRevision: 3 });
    expect(anchor.line).toBe(3);
    expect(anchor.sourceRevision).toBe(3);

    // Exact match
    expect(resolveTimelineAnchor(anchor, original)).toEqual({
      ok: true,
      kind: "exact",
      from,
      to,
      line: 3,
    });

    // Shifted lines above -> smooth unique relocation
    const shifted = `% Added comment\n% Another line\n${original}`;
    const relocated = resolveTimelineAnchor(anchor, shifted);
    expect(relocated).toEqual({
      ok: true,
      kind: "relocated",
      from: shifted.indexOf(target),
      to: shifted.indexOf(target) + target.length,
      line: 5,
    });

    // CRLF shifted source -> relocates smoothly with accurate line number
    const crlfShifted = `% Header\r\n${original.replace(/\n/gu, "\r\n")}`;
    expect(resolveTimelineAnchor(anchor, crlfShifted)).toMatchObject({
      ok: true,
      kind: "relocated",
      line: 4,
    });

    // Ambiguous duplicate occurrence -> refuses blind jump (stale)
    const duplicated = `% Extra\n${target}\n${target}\n`;
    expect(resolveTimelineAnchor(anchor, duplicated)).toEqual({ ok: false, reason: "stale" });

    // Heavily rewritten source -> stale
    expect(resolveTimelineAnchor(anchor, "\\section{Intro}\nCompletely rewritten manuscript.\n")).toEqual({
      ok: false,
      reason: "stale",
    });

    // Missing file -> missing_source
    expect(resolveTimelineAnchor(anchor, null)).toEqual({ ok: false, reason: "missing_source" });
  });

  it("projects ACP events into idempotent structure entries with scope-header stripped summaries", () => {
    const events: AcpEvent[] = [
      acpEv(1, "user_message", {
        text: "Requested edit scope:\nKind: section\n\nTighten the Methods derivation.",
      }),
      acpEv(2, "turn_changes", { snapshotId: "snap-1", files: [] }),
      acpEv(3, "turn_complete", { stopReason: "end_turn" }),
      // Duplicate replay on reconnect should not produce duplicate turns
      acpEv(2, "turn_changes", { snapshotId: "snap-1", files: [] }),
      acpEv(4, "user_message", { text: "Check Table 2" }, { turnId: "turn-2" }),
      // Foreign project event must be ignored
      acpEv(5, "user_message", { text: "Leak" }, { projectId: "proj-other", turnId: "turn-x" }),
    ];
    const projected = projectAcpTimelineEntries("proj-a", "sess-1", events, "running");
    expect(projected).toHaveLength(2);
    expect(projected[0]).toMatchObject({
      id: "acp:sess-1:turn-1",
      projectId: "proj-a",
      track: "structure",
      status: "settled",
      summary: "Tighten the Methods derivation.",
      acpRef: { sessionId: "sess-1", turnId: "turn-1", snapshotId: "snap-1" },
    });
    expect(projected[1]).toMatchObject({
      id: "acp:sess-1:turn-2",
      status: "running",
      summary: "Check Table 2",
    });
  });

  it("merges cross-source tracks with deterministic timestamp + id tie-breaking, idempotent dedup, and project isolation", () => {
    const acpOlder: TimelineEntry = {
      id: structureTimelineId("s1", "t1"),
      projectId: "proj-a",
      track: "structure",
      createdAt: 1000,
      updatedAt: 1005,
      status: "running",
      summary: "Turn 1",
    };
    const acpNewer: TimelineEntry = {
      ...acpOlder,
      updatedAt: 1200,
      status: "settled",
    };
    const para: TimelineEntry = {
      id: paragraphTimelineId("b"),
      projectId: "proj-a",
      track: "paragraph",
      createdAt: 2000,
      updatedAt: 2010,
      status: "accepted",
      summary: "Tighten paragraph",
    };
    const sentSameTs: TimelineEntry = {
      id: sentenceTimelineId("a"),
      projectId: "proj-a",
      track: "sentence",
      sentenceMode: "annotate",
      createdAt: 2000,
      updatedAt: 2005,
      status: "annotated",
      summary: "2 annotations",
    };
    const foreign: TimelineEntry = {
      id: paragraphTimelineId("foreign"),
      projectId: "proj-b",
      track: "paragraph",
      createdAt: 500,
      updatedAt: 500,
      status: "pending",
      summary: "Other project",
    };

    const merged = selectProjectTimeline("proj-a", [acpOlder, acpNewer, foreign], [sentSameTs, para, foreign]);
    expect(merged.map((e) => e.id)).toEqual([
      "acp:s1:t1",
      "inline:b",
      "sentence:a",
    ]);
    expect(merged[0].status).toBe("settled");
  });
});
