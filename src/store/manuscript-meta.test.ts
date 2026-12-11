// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MANUSCRIPT_META_STORAGE_KEY } from "@/lib/manuscript-meta";
import { installStorageSync } from "@/lib/storage-sync";
import { useManuscriptMetaStore } from "./manuscript-meta";

beforeEach(() => {
  localStorage.clear();
  useManuscriptMetaStore.getState().reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useManuscriptMetaStore (#130, #242)", () => {
  it("reads/writes status and document_tree wordCount under simpleafy:manuscript-meta:v1 and cleans on remove", () => {
    const store = useManuscriptMetaStore.getState();
    expect(store.getMeta("p1")?.status).toBeUndefined();

    store.setStatus("p1", "revising");
    store.setWordCount("p1", 6420, 1700);

    const raw = localStorage.getItem(MANUSCRIPT_META_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(raw).toContain("document_tree");

    // Reload hydrates exact state
    useManuscriptMetaStore.getState().reset();
    useManuscriptMetaStore.getState().reload();
    expect(useManuscriptMetaStore.getState().getMeta("p1")).toEqual({
      status: "revising",
      wordCount: {
        words: 6420,
        updatedAt: expect.any(Number),
        projectUpdatedAt: 1700,
        scope: "document_tree",
      },
    });

    // Clearing all fields or removing project cleans storage
    useManuscriptMetaStore.getState().removeProject("p1");
    expect(useManuscriptMetaStore.getState().getMeta("p1")).toBeUndefined();
    expect(localStorage.getItem(MANUSCRIPT_META_STORAGE_KEY)).toBeNull();
  });

  it("syncs across windows via storage events and degrades safely on bad JSON or quota errors", () => {
    const stop = installStorageSync(window);
    try {
      localStorage.setItem(
        MANUSCRIPT_META_STORAGE_KEY,
        JSON.stringify({ p2: { status: "submitted" } }),
      );
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: MANUSCRIPT_META_STORAGE_KEY,
          storageArea: localStorage,
        }),
      );
      expect(useManuscriptMetaStore.getState().getMeta("p2")?.status).toBe("submitted");
    } finally {
      stop();
    }

    // Legacy persisted fields are tolerated without losing status or wordCount
    localStorage.setItem(
      MANUSCRIPT_META_STORAGE_KEY,
      JSON.stringify({
        pLegacy: {
          status: "ready",
          wordCount: { words: 3200, updatedAt: 10, projectUpdatedAt: 10, scope: "document_tree" },
          legacySchedule: { kind: "custom", label: "Old", at: "2026-10-01 23:59:59", timezone: "AoE" },
        },
      }),
    );
    useManuscriptMetaStore.getState().reload();
    expect(useManuscriptMetaStore.getState().storageDegraded).toBe(false);
    expect(useManuscriptMetaStore.getState().getMeta("pLegacy")).toEqual({
      status: "ready",
      wordCount: { words: 3200, updatedAt: 10, projectUpdatedAt: 10, scope: "document_tree" },
    });

    // Corrupted JSON degrades safely
    localStorage.setItem(MANUSCRIPT_META_STORAGE_KEY, "{broken");
    useManuscriptMetaStore.getState().reload();
    expect(useManuscriptMetaStore.getState().byProject).toEqual({});
    expect(useManuscriptMetaStore.getState().storageDegraded).toBe(true);

    // Quota error keeps in-memory state without throwing
    useManuscriptMetaStore.getState().reset();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    useManuscriptMetaStore.getState().setStatus("p3", "ready");
    expect(useManuscriptMetaStore.getState().getMeta("p3")?.status).toBe("ready");
    expect(useManuscriptMetaStore.getState().storageDegraded).toBe(true);
  });
});
