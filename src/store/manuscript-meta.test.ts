// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCustomManuscriptDeadline,
  MANUSCRIPT_META_STORAGE_KEY,
} from "@/lib/manuscript-meta";
import { installStorageSync } from "@/lib/storage-sync";
import { useManuscriptMetaStore } from "./manuscript-meta";

beforeEach(() => {
  localStorage.clear();
  useManuscriptMetaStore.getState().reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useManuscriptMetaStore (#130)", () => {
  it("reads/writes status, document_tree wordCount, and deadline under simpleafy:manuscript-meta:v1 and cleans on remove", () => {
    const store = useManuscriptMetaStore.getState();
    expect(store.getMeta("p1")?.status).toBeUndefined();

    store.setStatus("p1", "revising");
    store.setWordCount("p1", 6420, 1700);
    store.setDeadline("p1", createCustomManuscriptDeadline({ label: "ICLR", at: "2026-10-01" }));

    const raw = localStorage.getItem(MANUSCRIPT_META_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(raw).toContain("document_tree");
    expect(raw).toContain("AoE");

    // Reload hydrates exact state
    useManuscriptMetaStore.getState().reset();
    useManuscriptMetaStore.getState().reload();
    expect(useManuscriptMetaStore.getState().getMeta("p1")).toMatchObject({
      status: "revising",
      wordCount: { words: 6420, projectUpdatedAt: 1700, scope: "document_tree" },
      deadline: { kind: "custom", label: "ICLR", timezone: "AoE" },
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
