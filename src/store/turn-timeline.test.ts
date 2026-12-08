// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  paragraphTimelineId,
  sentenceTimelineId,
  TIMELINE_MAX_ENTRIES_PER_PROJECT,
  timelineStorageKey,
} from "@/lib/turn-timeline";
import { clearProjectTimelineStorage, useTurnTimelineStore } from "./turn-timeline";

beforeEach(() => {
  localStorage.clear();
  useTurnTimelineStore.getState().reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useTurnTimelineStore persistence & isolation (#129)", () => {
  it("persists writing-track entries under simpleafy:timeline:v1:<projectId> isolated per project", () => {
    const store = useTurnTimelineStore.getState();
    store.recordWritingEntry({
      id: paragraphTimelineId("p1"),
      projectId: "proj-a",
      track: "paragraph",
      createdAt: 1000,
      status: "pending",
      summary: "Clarify lemma 2",
    });
    store.recordWritingEntry({
      id: sentenceTimelineId("s1"),
      projectId: "proj-b",
      track: "sentence",
      sentenceMode: "suggest",
      createdAt: 2000,
      status: "applied",
      summary: "Tighten opening sentence",
    });

    expect(localStorage.getItem(timelineStorageKey("proj-a"))).toContain("inline:p1");
    expect(localStorage.getItem(timelineStorageKey("proj-a"))).not.toContain("sentence:s1");
    expect(localStorage.getItem(timelineStorageKey("proj-b"))).toContain("sentence:s1");

    // Reload from scratch hydrates each project cleanly
    useTurnTimelineStore.getState().reset();
    expect(useTurnTimelineStore.getState().loadProject("proj-a").map((e) => e.id)).toEqual(["inline:p1"]);
    expect(useTurnTimelineStore.getState().loadProject("proj-b").map((e) => e.id)).toEqual(["sentence:s1"]);

    // Status update persists cleanly
    const updated = useTurnTimelineStore.getState().updateWritingStatus("proj-a", "inline:p1", {
      status: "accepted",
      updatedAt: 1500,
    });
    expect(updated?.status).toBe("accepted");
    useTurnTimelineStore.getState().reset();
    expect(useTurnTimelineStore.getState().loadProject("proj-a")[0].status).toBe("accepted");

    // Annotation count persists for annotated sentence entries and clears on non-annotated transition
    useTurnTimelineStore.getState().recordWritingEntry({
      id: sentenceTimelineId("s-ann"),
      projectId: "proj-b",
      track: "sentence",
      sentenceMode: "annotate",
      annotationCount: 2,
      createdAt: 3000,
      status: "annotated",
      summary: "Two issues flagged",
    });
    useTurnTimelineStore.getState().reset();
    const reloaded = useTurnTimelineStore.getState().loadProject("proj-b").find((e) => e.id === "sentence:s-ann");
    expect(reloaded?.annotationCount).toBe(2);
    const switched = useTurnTimelineStore.getState().updateWritingStatus("proj-b", "sentence:s-ann", {
      status: "reviewed_kept",
      sentenceMode: "suggest",
    });
    expect(switched?.annotationCount).toBeUndefined();
  });

  it("enforces the 50-entry per-project cap by evicting oldest entries", () => {
    const store = useTurnTimelineStore.getState();
    for (let i = 1; i <= 55; i += 1) {
      store.recordWritingEntry({
        id: paragraphTimelineId(`item-${String(i).padStart(2, "0")}`),
        projectId: "proj-cap",
        track: "paragraph",
        createdAt: i * 100,
        status: "accepted",
        summary: `Edit ${i}`,
      });
    }
    const kept = useTurnTimelineStore.getState().byProject["proj-cap"] ?? [];
    expect(kept).toHaveLength(TIMELINE_MAX_ENTRIES_PER_PROJECT);
    expect(kept[0].id).toBe("inline:item-06");
    expect(kept.at(-1)?.id).toBe("inline:item-55");
  });

  it("degrades safely to memory on corrupted JSON or localStorage quota errors", () => {
    localStorage.setItem(timelineStorageKey("proj-bad"), "{not-valid-json");
    expect(useTurnTimelineStore.getState().loadProject("proj-bad")).toEqual([]);
    expect(useTurnTimelineStore.getState().storageDegraded).toBe(true);

    // Sanitizes stored arrays by dropping structure entries and foreign-project records
    localStorage.setItem(
      timelineStorageKey("proj-clean"),
      JSON.stringify([
        { id: "acp:s:t", projectId: "proj-clean", track: "structure", createdAt: 1, updatedAt: 1, status: "settled", summary: "ignore" },
        { id: "inline:other", projectId: "proj-foreign", track: "paragraph", createdAt: 2, updatedAt: 2, status: "accepted", summary: "ignore" },
        { id: "inline:ok", projectId: "proj-clean", track: "paragraph", createdAt: 3, updatedAt: 3, status: "accepted", summary: "keep" },
      ]),
    );
    expect(useTurnTimelineStore.getState().loadProject("proj-clean").map((e) => e.id)).toEqual(["inline:ok"]);

    useTurnTimelineStore.getState().reset();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    const entry = useTurnTimelineStore.getState().recordWritingEntry({
      id: sentenceTimelineId("q1"),
      projectId: "proj-quota",
      track: "sentence",
      sentenceMode: "annotate",
      createdAt: 5000,
      status: "annotated",
      summary: "1 annotation",
    });
    expect(entry.id).toBe("sentence:q1");
    expect(useTurnTimelineStore.getState().byProject["proj-quota"]).toHaveLength(1);
    expect(useTurnTimelineStore.getState().storageDegraded).toBe(true);
  });

  it("clears both in-memory cache and localStorage key on project deletion / explicit clear", () => {
    useTurnTimelineStore.getState().recordWritingEntry({
      id: paragraphTimelineId("del-1"),
      projectId: "proj-del",
      track: "paragraph",
      createdAt: 1000,
      status: "rejected",
      summary: "Rejected edit",
    });
    expect(localStorage.getItem(timelineStorageKey("proj-del"))).not.toBeNull();

    useTurnTimelineStore.getState().clearProject("proj-del");
    expect(useTurnTimelineStore.getState().byProject["proj-del"]).toBeUndefined();
    expect(localStorage.getItem(timelineStorageKey("proj-del"))).toBeNull();

    localStorage.setItem(timelineStorageKey("proj-del-2"), "[]");
    clearProjectTimelineStorage("proj-del-2");
    expect(localStorage.getItem(timelineStorageKey("proj-del-2"))).toBeNull();
  });
});
