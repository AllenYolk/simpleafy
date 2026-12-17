import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryRenamedEvent } from "@/store/files";
import { useFileReferencesStore } from "@/store/file-references";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";

const mocks = vi.hoisted(() => ({
  readProjectSources: vi.fn(),
  rebuildFromDisk: vi.fn(async () => {}),
  updateFile: vi.fn(),
  readFileContent: vi.fn(),
  writeProjectFile: vi.fn(async () => {}),
  setContent: vi.fn(() => true),
  editBackgroundDocument: vi.fn(() => true),
  getEditorView: vi.fn<() => unknown>(() => null),
  getEditorDocumentPath: vi.fn<() => string | null>(() => null),
  logError: vi.fn(),
  listeners: [] as Array<(event: EntryRenamedEvent) => void>,
}));

const filesState = {
  projectId: "p1" as string | null,
  activePath: null as string | null,
  manifestHome: "library",
  tree: [] as Array<{ path: string; is_dir: boolean }>,
  files: {} as Record<string, { content: string; dirty: boolean }>,
  setContent: mocks.setContent,
  writeProjectFile: mocks.writeProjectFile,
};

vi.mock("@/store/files", () => ({
  useFilesStore: {
    getState: () => filesState,
    subscribe: () => () => {},
  },
  onEntryRenamed: (listener: (event: EntryRenamedEvent) => void) => {
    mocks.listeners.push(listener);
    return () => {
      mocks.listeners.splice(mocks.listeners.indexOf(listener), 1);
    };
  },
}));
vi.mock("@/store/project-index", () => ({
  readProjectSources: mocks.readProjectSources,
  useIndexStore: { getState: () => ({ rebuildFromDisk: mocks.rebuildFromDisk, updateFile: mocks.updateFile, texts: {} }) },
}));
vi.mock("@/lib/tauri", () => ({ readFileContent: mocks.readFileContent }));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));
vi.mock("@simpleafy/editor", () => ({
  editBackgroundDocument: mocks.editBackgroundDocument,
  getEditorView: mocks.getEditorView,
  getEditorDocumentPath: mocks.getEditorDocumentPath,
}));

import {
  answerReferenceUpdate,
  applyReferencePlan,
  followRename,
  startFileReferenceUpdates,
} from "./follow-rename";

function entries(paths: readonly string[]) {
  return paths.map((path) => ({ path, is_dir: false }));
}

function renameEvent(from: string, to: string, before: readonly string[]): EntryRenamedEvent {
  const after = before.map((path) => (path === from ? to : path));
  filesState.tree = entries(after);
  return {
    projectId: "p1",
    from,
    to,
    previousTree: entries(before),
    tree: entries(after),
    previousMainDoc: "main.tex",
    mainDoc: "main.tex",
  };
}

function disk(texts: Record<string, string>) {
  mocks.readProjectSources.mockImplementation(async (_projectId: string, paths: readonly string[]) => ({
    texts: Object.fromEntries(
      paths.flatMap((path) => {
        const open = filesState.files[path];
        if (open) return [[path, open.content]];
        return texts[path] === undefined ? [] : [[path, texts[path].replaceAll("\r\n", "\n")]];
      }),
    ),
    unreadable: new Set<string>(),
  }));
  mocks.readFileContent.mockImplementation(async (_projectId: string, path: string) => texts[path]);
}

beforeEach(() => {
  filesState.projectId = "p1";
  filesState.activePath = null;
  filesState.files = {};
  mocks.getEditorView.mockReturnValue(null);
  mocks.getEditorDocumentPath.mockReturnValue(null);
  useFileReferencesStore.getState().clear();
  useSettingsStore.getState().setFileMoveReferences("ask");
  useToastStore.getState().reset();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("followRename", () => {
  it("stays silent when nothing points at the moved file", async () => {
    disk({ "main.tex": "\\input{chapters/a}", "chapters/a.tex": "" });
    await followRename(renameEvent("notes.txt", "old/notes.txt", ["main.tex", "chapters/a.tex", "notes.txt"]));
    expect(useFileReferencesStore.getState().queue).toEqual([]);
    expect(mocks.writeProjectFile).not.toHaveBeenCalled();
  });

  it("asks before touching anything when references exist", async () => {
    disk({ "main.tex": "\\input{chapters/a}\n\\include{chapters/a}", "chapters/a.tex": "" });
    await followRename(renameEvent("chapters/a.tex", "chapters/b.tex", ["main.tex", "chapters/a.tex"]));
    const [pending] = useFileReferencesStore.getState().queue;
    expect(pending).toMatchObject({ projectId: "p1", from: "chapters/a.tex", to: "chapters/b.tex" });
    expect(pending.plan.references).toBe(2);
    expect(pending.plan.files.map((file) => [file.path, file.references])).toEqual([["main.tex", 2]]);
    expect(mocks.writeProjectFile).not.toHaveBeenCalled();
  });

  it("updates without a prompt when set to always", async () => {
    useSettingsStore.getState().setFileMoveReferences("always");
    disk({ "main.tex": "\\input{chapters/a}", "chapters/a.tex": "" });
    await followRename(renameEvent("chapters/a.tex", "chapters/b.tex", ["main.tex", "chapters/a.tex"]));
    expect(useFileReferencesStore.getState().queue).toEqual([]);
    expect(mocks.writeProjectFile).toHaveBeenCalledWith("p1", "main.tex", "\\input{chapters/b}", { crlf: false });
    expect(mocks.rebuildFromDisk).toHaveBeenCalled();
  });

  it("never scans when set to never", async () => {
    useSettingsStore.getState().setFileMoveReferences("never");
    disk({ "main.tex": "\\input{chapters/a}", "chapters/a.tex": "" });
    await followRename(renameEvent("chapters/a.tex", "chapters/b.tex", ["main.tex", "chapters/a.tex"]));
    expect(mocks.readProjectSources).not.toHaveBeenCalled();
    expect(useFileReferencesStore.getState().queue).toEqual([]);
  });

  it("follows renames reported by the files store once started", async () => {
    disk({ "main.tex": "\\input{chapters/a}", "chapters/a.tex": "" });
    const stop = startFileReferenceUpdates();
    expect(mocks.listeners).toHaveLength(1);
    mocks.listeners[0](renameEvent("chapters/a.tex", "chapters/b.tex", ["main.tex", "chapters/a.tex"]));
    await vi.waitFor(() => expect(useFileReferencesStore.getState().queue).toHaveLength(1));
    stop();
    expect(mocks.listeners).toHaveLength(0);
  });
});

describe("always update notifications", () => {
  it("names the files it rewrote", async () => {
    useSettingsStore.getState().setFileMoveReferences("always");
    disk({ "main.tex": "\\input{chapters/a}", "chapters/a.tex": "" });
    await followRename(renameEvent("chapters/a.tex", "chapters/b.tex", ["main.tex", "chapters/a.tex"]));

    const [notice] = useToastStore.getState().toasts;
    expect(notice).toMatchObject({ kind: "info" });
    expect(notice.message).toBe(
      "Updated 1 reference in main.tex after moving chapters/a.tex to chapters/b.tex.",
    );
  });

  it("names files it could not update instead of only logging them", async () => {
    useSettingsStore.getState().setFileMoveReferences("always");
    disk({ "main.tex": "\\includegraphics{figs/a}", "figs/a.png": "" });
    mocks.readFileContent.mockResolvedValue("\\includegraphics{figs/a}\nnew text");
    await followRename(renameEvent("figs/a.png", "figs/b.png", ["main.tex", "figs/a.png"]));

    expect(mocks.writeProjectFile).not.toHaveBeenCalled();
    const [notice] = useToastStore.getState().toasts;
    expect(notice).toMatchObject({ kind: "error", sticky: true });
    expect(notice.message).toBe(
      "Nothing was updated after moving figs/a.png to figs/b.png. Not updated, may still use the old path: main.tex.",
    );
  });

  it("names reference sources it could not read", async () => {
    useSettingsStore.getState().setFileMoveReferences("always");
    disk({ "main.tex": "\\input{chapters/a}", "chapters/a.tex": "", "notes.tex": "\\input{chapters/a}" });
    mocks.readProjectSources.mockImplementation(async (_projectId: string, paths: readonly string[]) => ({
      texts: Object.fromEntries(
        paths.flatMap((path) => (path === "notes.tex" ? [] : [[path, path === "main.tex" ? "\\input{chapters/a}" : ""]])),
      ),
      unreadable: new Set(["notes.tex"]),
    }));
    await followRename(
      renameEvent("chapters/a.tex", "chapters/b.tex", ["main.tex", "chapters/a.tex", "notes.tex"]),
    );

    const [notice] = useToastStore.getState().toasts;
    expect(notice).toMatchObject({ kind: "error", sticky: true });
    expect(notice.message).toBe(
      "Updated 1 reference after moving chapters/a.tex to chapters/b.tex. Not updated, may still use the old path: notes.tex.",
    );
    expect(mocks.logError).toHaveBeenCalledWith("update file references", "not read: notes.tex");
  });

  it("logs every reference source it could not read, while the toast names the first few", async () => {
    useSettingsStore.getState().setFileMoveReferences("always");
    disk({
      "main.tex": "\\input{chapters/a}",
      "chapters/a.tex": "",
      "n1.tex": "",
      "n2.tex": "",
      "n3.tex": "",
      "n4.tex": "",
    });
    mocks.readProjectSources.mockImplementation(async (_projectId: string, paths: readonly string[]) => ({
      texts: Object.fromEntries(
        paths.flatMap((path) =>
          path.startsWith("n") ? [] : [[path, path === "main.tex" ? "\\input{chapters/a}" : ""]],
        ),
      ),
      unreadable: new Set(paths.filter((path) => path.startsWith("n"))),
    }));
    await followRename(
      renameEvent("chapters/a.tex", "chapters/b.tex", [
        "main.tex",
        "chapters/a.tex",
        "n1.tex",
        "n2.tex",
        "n3.tex",
        "n4.tex",
      ]),
    );

    expect(mocks.logError).toHaveBeenCalledWith("update file references", "not read: n1.tex, n2.tex, n3.tex, n4.tex");
    const [notice] = useToastStore.getState().toasts;
    expect(notice.message).toBe(
      "Updated 1 reference after moving chapters/a.tex to chapters/b.tex. Not updated, may still use the old path: n1.tex, n2.tex, n3.tex +1 more.",
    );
  });

  it("reports a scan that failed", async () => {
    useSettingsStore.getState().setFileMoveReferences("always");
    mocks.readProjectSources.mockRejectedValueOnce(new Error("read failed"));
    await followRename(renameEvent("chapters/a.tex", "chapters/b.tex", ["main.tex", "chapters/a.tex"]));

    const [notice] = useToastStore.getState().toasts;
    expect(notice).toMatchObject({ kind: "error", sticky: true });
    expect(notice.message).toBe(
      "Could not check references after moving chapters/a.tex to chapters/b.tex. Files may still use the old path.",
    );
  });

  it("says nothing while the author is still asked", async () => {
    disk({ "main.tex": "\\input{chapters/a}", "chapters/a.tex": "" });
    await followRename(renameEvent("chapters/a.tex", "chapters/b.tex", ["main.tex", "chapters/a.tex"]));

    expect(useFileReferencesStore.getState().queue).toHaveLength(1);
    expect(useToastStore.getState().toasts).toEqual([]);
  });
});

describe("answerReferenceUpdate", () => {
  async function pendingFor(texts: Record<string, string>, before: string[]) {
    disk(texts);
    await followRename(renameEvent("figs/a.png", "figs/b.png", before));
    expect(useFileReferencesStore.getState().queue).toHaveLength(1);
  }

  it("writes closed files to disk and keeps CRLF line endings", async () => {
    await pendingFor(
      { "main.tex": "\\includegraphics{figs/a}\r\nText\r\n", "figs/a.png": "" },
      ["main.tex", "figs/a.png"],
    );
    await answerReferenceUpdate(true, false);
    expect(mocks.writeProjectFile).toHaveBeenCalledWith("p1", "main.tex", "\\includegraphics{figs/b}\nText\n", {
      crlf: true,
    });
    expect(mocks.updateFile).toHaveBeenCalledWith("main.tex", "\\includegraphics{figs/b}\nText\n");
    expect(useFileReferencesStore.getState().queue).toEqual([]);
    expect(useSettingsStore.getState().fileMoveReferences).toBe("ask");
  });

  it("edits open background buffers instead of the disk", async () => {
    filesState.files = { "chapter.tex": { content: "\\includegraphics{figs/a}", dirty: true } };
    await pendingFor({ "figs/a.png": "" }, ["chapter.tex", "figs/a.png"]);
    await answerReferenceUpdate(true, false);
    expect(mocks.setContent).toHaveBeenCalledWith("chapter.tex", "\\includegraphics{figs/b}", { bumpVersion: false });
    expect(mocks.editBackgroundDocument).toHaveBeenCalledWith("chapter.tex", "\\includegraphics{figs/a}", [
      { from: 17, to: 23, insert: "figs/b" },
    ]);
    expect(mocks.writeProjectFile).not.toHaveBeenCalled();
  });

  it("edits the active file through its editor so undo works", async () => {
    const dispatch = vi.fn();
    filesState.activePath = "main.tex";
    filesState.files = { "main.tex": { content: "\\includegraphics{figs/a}", dirty: false } };
    mocks.getEditorView.mockReturnValue({ dispatch, state: { doc: { toString: () => "\\includegraphics{figs/a}" } } });
    mocks.getEditorDocumentPath.mockReturnValue("main.tex");
    await pendingFor({ "figs/a.png": "" }, ["main.tex", "figs/a.png"]);
    await answerReferenceUpdate(true, false);
    expect(dispatch).toHaveBeenCalledWith({ changes: [{ from: 17, to: 23, insert: "figs/b" }] });
    expect(mocks.setContent).not.toHaveBeenCalled();
    expect(mocks.writeProjectFile).not.toHaveBeenCalled();
  });

  it("leaves files alone when the user declines and remembers the choice", async () => {
    await pendingFor({ "main.tex": "\\includegraphics{figs/a}", "figs/a.png": "" }, ["main.tex", "figs/a.png"]);
    await answerReferenceUpdate(false, true);
    expect(mocks.writeProjectFile).not.toHaveBeenCalled();
    expect(useFileReferencesStore.getState().queue).toEqual([]);
    expect(useSettingsStore.getState().fileMoveReferences).toBe("never");
  });

  it("remembers always when the user updates and opts out of the prompt", async () => {
    await pendingFor({ "main.tex": "\\includegraphics{figs/a}", "figs/a.png": "" }, ["main.tex", "figs/a.png"]);
    await answerReferenceUpdate(true, true);
    expect(useSettingsStore.getState().fileMoveReferences).toBe("always");
  });

  it("reports files that changed after the scan instead of overwriting them", async () => {
    const texts = { "main.tex": "\\includegraphics{figs/a}", "figs/a.png": "" };
    await pendingFor(texts, ["main.tex", "figs/a.png"]);
    mocks.readFileContent.mockResolvedValue("\\includegraphics{figs/a}\nnew text");
    await answerReferenceUpdate(true, false);
    expect(mocks.writeProjectFile).not.toHaveBeenCalled();
    expect(useFileReferencesStore.getState()).toMatchObject({ phase: "failed", failed: ["main.tex"] });
  });

  it("reports a failed write", async () => {
    await pendingFor({ "main.tex": "\\includegraphics{figs/a}", "figs/a.png": "" }, ["main.tex", "figs/a.png"]);
    mocks.writeProjectFile.mockRejectedValueOnce(new Error("disk full"));
    await answerReferenceUpdate(true, false);
    expect(useFileReferencesStore.getState()).toMatchObject({ phase: "failed", failed: ["main.tex"] });
  });

  it("follows a pending plan through a later rename", async () => {
    await pendingFor({ "ch/a.tex": "\\includegraphics{figs/a}", "figs/a.png": "" }, ["ch/a.tex", "figs/a.png"]);
    useSettingsStore.getState().setFileMoveReferences("never");
    await followRename(renameEvent("ch/a.tex", "ch/b.tex", ["ch/a.tex", "figs/b.png"]));
    expect(useFileReferencesStore.getState().queue[0].plan.files[0].path).toBe("ch/b.tex");
    mocks.readFileContent.mockResolvedValue("\\includegraphics{figs/a}");
    await answerReferenceUpdate(true, false);
    expect(mocks.writeProjectFile).toHaveBeenCalledWith("p1", "ch/b.tex", "\\includegraphics{figs/b}", { crlf: false });
  });
});

describe("applyReferencePlan", () => {
  it("does nothing for another project", async () => {
    filesState.projectId = "p2";
    const failed = await applyReferencePlan("p1", {
      references: 1,
      files: [{ path: "main.tex", text: "", edits: [{ from: 0, to: 0, insert: "x" }], references: 1 }],
    });
    expect(failed).toEqual(["main.tex"]);
    expect(mocks.writeProjectFile).not.toHaveBeenCalled();
  });

  it("applies the files one at a time in plan order and lists failures in that order", async () => {
    mocks.readFileContent.mockImplementation(async (_projectId: string, path: string) =>
      path === "b.tex" || path === "d.tex" ? "changed" : "",
    );
    const file = (path: string) => ({ path, text: "", edits: [{ from: 0, to: 0, insert: "x" }], references: 1 });
    const failed = await applyReferencePlan("p1", {
      references: 4,
      files: [file("a.tex"), file("b.tex"), file("c.tex"), file("d.tex")],
    });
    expect(failed).toEqual(["b.tex", "d.tex"]);
    expect(mocks.readFileContent.mock.calls.map((call) => call[1])).toEqual(["a.tex", "b.tex", "c.tex", "d.tex"]);
    expect(mocks.writeProjectFile).toHaveBeenNthCalledWith(1, "p1", "a.tex", "x", { crlf: false });
    expect(mocks.writeProjectFile).toHaveBeenNthCalledWith(2, "p1", "c.tex", "x", { crlf: false });
    const reads = mocks.readFileContent.mock.invocationCallOrder;
    const writes = mocks.writeProjectFile.mock.invocationCallOrder;
    expect(writes[0]).toBeLessThan(reads[1]);
    expect(writes[1]).toBeLessThan(reads[3]);
    expect(mocks.rebuildFromDisk).toHaveBeenCalledTimes(1);
  });
});
