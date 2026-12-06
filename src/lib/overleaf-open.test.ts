import { beforeEach, describe, expect, it, vi } from "vitest";

const stores = vi.hoisted(() => ({
  overleaf: { importSelected: vi.fn() },
  files: { refreshProjects: vi.fn(async () => {}) },
}));

vi.mock("@/store/overleaf-import", () => ({ useOverleafImportStore: { getState: () => stores.overleaf } }));
vi.mock("@/store/files", () => ({ useFilesStore: { getState: () => stores.files } }));

import { importAndRefresh } from "./overleaf-open";

beforeEach(() => {
  stores.overleaf.importSelected.mockReset();
  stores.files.refreshProjects.mockClear();
});

describe("importing from Overleaf", () => {
  it("refreshes the library once something was imported and returns every outcome", async () => {
    const outcomes = [
      { remoteId: "a", projectId: "local-a", error: null },
      { remoteId: "b", projectId: null, error: "offline" },
    ];
    stores.overleaf.importSelected.mockResolvedValue(outcomes);
    expect(await importAndRefresh(["a", "b"])).toBe(outcomes);
    expect(stores.overleaf.importSelected).toHaveBeenCalledWith(["a", "b"]);
    expect(stores.files.refreshProjects).toHaveBeenCalledOnce();
  });

  it("imports the selection when no ids are given and leaves the library alone when nothing came in", async () => {
    stores.overleaf.importSelected.mockResolvedValue([{ remoteId: "a", projectId: null, error: "offline" }]);
    expect(await importAndRefresh()).toEqual([{ remoteId: "a", projectId: null, error: "offline" }]);
    expect(stores.overleaf.importSelected).toHaveBeenCalledWith(undefined);
    expect(stores.files.refreshProjects).not.toHaveBeenCalled();
  });
});
