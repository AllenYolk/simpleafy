import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useFilesStore } from "@/store/files";
import { bibliographyTargetForProject } from "@/features/citation";
import { addSharedEntry, loadSharedBibliography, sharedBibliographyHits, useSharedBibliographyStore } from "./shared-bibliography";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@/features/citation", () => ({ bibliographyTargetForProject: vi.fn() }));

const entry = { key: "sharedKey", title: "Graph models", author: "Ada Smith", year: "2024", doi: "10.1/example", bibtex: "@article{sharedKey,title={Graph models}}" };
beforeEach(() => {
  vi.clearAllMocks();
  useSharedBibliographyStore.setState({ data: null, error: null });
});

it("reads the missing-library state without changing project files", async () => {
  vi.mocked(invoke).mockResolvedValue({ exists: false, content: "", contentHash: "empty", entries: [] });
  const data = await loadSharedBibliography();
  expect(data.exists).toBe(false);
  expect(useSharedBibliographyStore.getState().error).toBeNull();
  expect(invoke).toHaveBeenCalledExactlyOnceWith("read_shared_bibliography");
});

it("ranks keys, authors, titles and years using the citation search scores", () => {
  const entries = [entry, { ...entry, key: "other", author: "John Jones", title: "Another topic", year: "2023" }];
  for (const query of ["sharedKey", "Smith", "Graph", "2024"]) {
    expect(sharedBibliographyHits(query, entries).map(hit => hit.entry.key)).toEqual(["sharedKey"]);
  }
});

it("copies to the selected project bibliography and returns its existing duplicate key", async () => {
  vi.mocked(bibliographyTargetForProject).mockResolvedValue({ path: "paper/refs.bib", content: "", exists: true, readOnly: false });
  const mutation: ReturnType<typeof useFilesStore.getState>["runExternalProjectMutation"] = async (_project, action) => action(7);
  useFilesStore.setState({ projectId: "paper", runExternalProjectMutation: mutation });
  vi.mocked(invoke).mockResolvedValue({ key: "projectKey", projectState: {} });
  await expect(addSharedEntry(entry)).resolves.toBe("projectKey");
  expect(invoke).toHaveBeenCalledWith("import_shared_entry", {
    projectId: "paper", key: "sharedKey", target: "paper/refs.bib", expectedGeneration: 7,
  });
});
