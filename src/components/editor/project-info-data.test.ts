import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_DOCUMENT_STATS } from "@/lib/document-stats";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";

const bridge = vi.hoisted(() => ({
  documentStats: vi.fn<typeof import("@/lib/tauri").documentStats>(),
  readDocumentSources: vi.fn(),
  selection: null as string | null,
}));

vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  documentStats: bridge.documentStats,
}));

vi.mock("@/components/editor/selection-text", () => ({
  activeSelectionText: () => bridge.selection,
}));

vi.mock("@/lib/document-sources", () => ({
  readDocumentSources: (...args: unknown[]) => bridge.readDocumentSources(...args),
}));

import { collectProjectInfo } from "./project-info-data";

const NATIVE = {
  root: "main.tex",
  fileCount: 2,
  unreadable: ["chapters/missing.tex"],
  stats: {
    ...EMPTY_DOCUMENT_STATS,
    words: 12,
    wordsInText: 10,
    wordsInHeaders: 2,
    headers: 1,
    characters: 70,
    lines: 4,
  },
  files: [
    {
      path: "main.tex",
      stats: {
        ...EMPTY_DOCUMENT_STATS,
        words: 7,
        wordsInText: 5,
        wordsInHeaders: 2,
        headers: 1,
        characters: 40,
        lines: 2,
      },
    },
    {
      path: "chapters/one.tex",
      stats: {
        ...EMPTY_DOCUMENT_STATS,
        words: 5,
        wordsInText: 5,
        characters: 30,
        lines: 2,
      },
    },
  ],
};

function openProject(): void {
  useFilesStore.setState({
    projectId: "project-1",
    mainDoc: "main.tex",
    activePath: null,
    tree: [],
    files: {
      "main.tex": { content: "\\section{Root}\nClean words.\n", dirty: false },
      "chapters/one.tex": { content: "Unsaved words here.", dirty: true },
    },
  });
  useIndexStore.setState({ index: null });
}

describe("collectProjectInfo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bridge.documentStats.mockResolvedValue(NATIVE);
    bridge.selection = null;
    bridge.readDocumentSources.mockResolvedValue({
      paths: ["main.tex", "chapters/one.tex"],
      texts: ["\\section{Root}\nClean words.\n", "Unsaved words here."],
      unreadable: [],
    });
  });

  it("counts in Rust when the binding exists, preserves per-file stats, and sends only dirty buffers", async () => {
    openProject();

    const snapshot = await collectProjectInfo();

    expect(bridge.documentStats).toHaveBeenCalledWith("project-1", {
      mainDocument: "main.tex",
      overrides: { "chapters/one.tex": "Unsaved words here." },
    });
    expect(bridge.readDocumentSources).not.toHaveBeenCalled();
    expect(snapshot).toEqual({
      root: "main.tex",
      fileCount: 2,
      unreadable: ["chapters/missing.tex"],
      stats: NATIVE.stats,
      files: NATIVE.files,
      selectionWords: null,
    });
  });

  it("counts in TypeScript when the backend has no document_stats command and populates per-file breakdown", async () => {
    openProject();
    bridge.documentStats.mockRejectedValueOnce(new Error("unknown command document_stats"));

    const snapshot = await collectProjectInfo();

    expect(bridge.readDocumentSources).toHaveBeenCalledWith("project-1", null, "main.tex");
    expect(snapshot.fileCount).toBe(2);
    expect(snapshot.stats.words).toBe(6);
    expect(snapshot.stats.headers).toBe(1);
    expect(snapshot.files.map((entry) => [entry.path, entry.stats.words])).toEqual([
      ["main.tex", 3],
      ["chapters/one.tex", 3],
    ]);
    expect(snapshot.unreadable).toEqual([]);
  });

  it("falls back to TypeScript when the Rust call fails", async () => {
    openProject();
    bridge.documentStats.mockRejectedValueOnce(new Error("lock held"));

    const snapshot = await collectProjectInfo();

    expect(bridge.readDocumentSources).toHaveBeenCalledOnce();
    expect(snapshot.stats.words).toBe(6);
    expect(snapshot.files).toHaveLength(2);
  });

  it("does not replace the cached count with zero when the main file is unreadable", async () => {
    const { useManuscriptMetaStore } = await import("@/store/manuscript-meta");
    openProject();
    useManuscriptMetaStore.getState().setWordCount("project-1", 42, 1);
    bridge.documentStats.mockResolvedValueOnce({
      root: "main.tex", fileCount: 0, stats: EMPTY_DOCUMENT_STATS, unreadable: ["main.tex"], files: [],
    });
    await expect(collectProjectInfo()).rejects.toThrow("main.tex");
    expect(useManuscriptMetaStore.getState().getMeta("project-1")?.wordCount?.words).toBe(42);
  });

  it("counts the active buffer alone without a project and never calls Rust", async () => {
    useFilesStore.setState({
      projectId: null,
      activePath: "scratch.tex",
      files: { "scratch.tex": { content: "Alpha beta gamma.", dirty: true } },
    });

    const snapshot = await collectProjectInfo();

    expect(bridge.documentStats).not.toHaveBeenCalled();
    expect(bridge.readDocumentSources).not.toHaveBeenCalled();
    expect(snapshot.root).toBe("scratch.tex");
    expect(snapshot.fileCount).toBe(1);
    expect(snapshot.stats.words).toBe(3);
    expect(snapshot.files).toHaveLength(1);
    expect(snapshot.files[0].path).toBe("scratch.tex");
  });

  it("skips writing stale counts into useManuscriptMetaStore when shouldCommit returns false", async () => {
    const { useManuscriptMetaStore } = await import("@/store/manuscript-meta");
    useManuscriptMetaStore.getState().reset();
    openProject();

    await collectProjectInfo({ shouldCommit: () => false });
    expect(useManuscriptMetaStore.getState().getMeta("project-1")).toBeUndefined();

    await collectProjectInfo({ shouldCommit: () => true });
    expect(useManuscriptMetaStore.getState().getMeta("project-1")?.wordCount?.words).toBe(12);
  });

  it("reports the selection word count alongside either path", async () => {
    openProject();
    bridge.selection = "one two three";

    const snapshot = await collectProjectInfo();

    expect(snapshot.selectionWords).toBe(3);
  });
});
