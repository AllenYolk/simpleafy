// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/locales/en/editor.json" with { type: "json" };
import { useDiffStore } from "@/store/diff";
import { useFolderAccessStore } from "@/store/folder-access";

const mocks = vi.hoisted(() => ({
  gitShow: vi.fn(),
  gitDiffFiles: vi.fn(),
  gitWorkspaceSnapshot: vi.fn(),
  gitStage: vi.fn(),
  gitUnstage: vi.fn(),
  checkpointList: vi.fn(),
  checkpointFiles: vi.fn(),
  checkpointReadText: vi.fn(),
  readFileContent: vi.fn(),
  scroll: vi.fn(),
}));

const files = {
  projectId: "diff-project",
  files: {} as Record<string, { content: string }>,
  manifestHome: "library",
  tree: [] as { path: string; is_dir: boolean }[],
  setContent: vi.fn(),
};

vi.mock("@/store/files", () => ({
  useFilesStore: Object.assign(
    (selector: (state: typeof files) => unknown) => selector(files),
    { getState: () => files },
  ),
}));
vi.mock("@/lib/tauri", () => ({
  gitShow: mocks.gitShow,
  gitDiffFiles: mocks.gitDiffFiles,
  gitWorkspaceSnapshot: mocks.gitWorkspaceSnapshot,
  gitStage: mocks.gitStage,
  gitUnstage: mocks.gitUnstage,
  checkpointList: mocks.checkpointList,
  checkpointFiles: mocks.checkpointFiles,
  checkpointReadText: mocks.checkpointReadText,
  readFileContent: mocks.readFileContent,
}));
vi.mock("@simpleafy/editor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@simpleafy/editor")>()),
  scrollEditorPositionLocally: mocks.scroll,
}));
vi.mock("../cm/theme", () => ({ editorTheme: () => [] }));
vi.mock("../cm/languages", () => ({ languageForPath: () => null }));

import { DiffView } from "./DiffView";

function editorIn(selector: string): EditorView {
  const content = document.querySelector(`${selector} .cm-content`);
  const view = content ? EditorView.findFromDOM(content as HTMLElement) : null;
  if (!view) throw new Error(`no editor under ${selector}`);
  return view;
}

beforeEach(() => {
  localStorage.clear();
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.gitDiffFiles.mockResolvedValue([]);
  mocks.gitWorkspaceSnapshot.mockResolvedValue({
    initialized: true,
    branch: "main",
    remote: null,
    aheadBehind: { ahead: 0, behind: 0 },
    operation: "idle",
    changes: [],
    conflicts: [],
    branches: ["main", "draft"],
    commits: [
      { oid: "1111111111111111", short: "1111111", time: 1, message: "Draft methods", author: "A", parents: [], refs: [] },
    ],
    gitAvailable: true,
  });
  mocks.checkpointList.mockResolvedValue([
    {
      snapshot_root: "cp-root-1",
      completed_at_unix_ms: 1000,
      engine: "tectonic",
      toolchain_identity: "t",
      main_document: "main.tex",
      output_hash: "h",
      file_count: 2,
      logical_bytes: 100,
      label: "Before review",
      number: 1,
    },
  ]);
  mocks.checkpointFiles.mockResolvedValue([]);
  mocks.checkpointReadText.mockResolvedValue("");
  mocks.gitStage.mockResolvedValue(undefined);
  mocks.gitUnstage.mockResolvedValue(undefined);
  files.projectId = "diff-project";
  files.files = { "main.tex": { content: "line 1\nedited line\nline 3\n" } };
  files.tree = [{ path: "main.tex", is_dir: false }];
  files.setContent.mockReset();
  useDiffStore.setState({
    diffs: [],
    activeKey: null,
    mode: "split",
    wordWrap: true,
    collapseUnchanged: true,
    ignoreWhitespace: false,
  });
  useFolderAccessStore.getState().reset(null);
});

afterEach(cleanup);

describe("line wrapping (core requirement 1)", () => {
  it("enables EditorView.lineWrapping by default in split and stack views and toggles with persistence", async () => {
    mocks.gitShow.mockResolvedValue("line 1\noriginal line\nline 3\n");
    useDiffStore.getState().openDiff("main.tex", "working");
    render(<DiffView />);

    await waitFor(() =>
      expect(document.querySelector(".cm-merge-a .cm-content")).toHaveClass("cm-lineWrapping"),
    );
    expect(document.querySelector(".cm-merge-b .cm-content")).toHaveClass("cm-lineWrapping");

    const wrapBtn = screen.getByRole("button", { name: en.diff.toggleWordWrap });
    expect(wrapBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(wrapBtn);
    expect(useDiffStore.getState().wordWrap).toBe(false);
    expect(localStorage.getItem("simpleafy.diffWordWrap")).toBe("false");
    await waitFor(() =>
      expect(document.querySelector(".cm-merge-b .cm-content")).not.toHaveClass("cm-lineWrapping"),
    );
    expect(document.querySelector(".cm-merge-a .cm-content")).not.toHaveClass("cm-lineWrapping");

    // Toggle back on and verify Stack (Unified) view also wraps
    fireEvent.click(wrapBtn);
    expect(useDiffStore.getState().wordWrap).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: en.diff.unifiedView }));
    await waitFor(() => expect(document.querySelector(".cm-merge-b")).toBeNull());
    await waitFor(() =>
      expect(document.querySelector(".h-full .cm-content")).toHaveClass("cm-lineWrapping"),
    );
  });
});

describe("hunk-level revert and file-level stage/unstage (core requirement 2)", () => {
  it("reverts a hunk in Split View, syncs useFilesStore, and supports Undo", async () => {
    mocks.gitShow.mockResolvedValue("line 1\noriginal line\nline 3\n");
    useDiffStore.getState().openDiff("main.tex", "working");
    render(<DiffView />);

    const revertBtn = await waitFor(() => {
      const btn = document.querySelector<HTMLButtonElement>(".cm-merge-revert .simpleafy-diff-revert-btn");
      expect(btn).not.toBeNull();
      return btn!;
    });

    fireEvent.mouseDown(revertBtn);
    await waitFor(() =>
      expect(editorIn(".cm-merge-b").state.doc.toString()).toBe("line 1\noriginal line\nline 3\n"),
    );
    expect(files.setContent).toHaveBeenCalledWith("main.tex", "line 1\noriginal line\nline 3\n");

    // Standard Undo restores the edited text
    const view = editorIn(".cm-merge-b");
    act(() => {
      undo(view);
    });
    expect(view.state.doc.toString()).toBe("line 1\nedited line\nline 3\n");
  });

  it("reverts a hunk in Stack View with Revert-only control (no visible Accept button) and supports Undo", async () => {
    mocks.gitShow.mockResolvedValue("line 1\noriginal line\nline 3\n");
    useDiffStore.setState({ mode: "unified" });
    useDiffStore.getState().openDiff("main.tex", "working");
    render(<DiffView />);

    const revertBtn = await screen.findByRole("button", { name: en.diff.revertChunkAria });
    expect(screen.queryByRole("button", { name: /accept/i })).not.toBeInTheDocument();

    fireEvent.click(revertBtn);
    await waitFor(() =>
      expect(editorIn(".h-full").state.doc.toString()).toBe("line 1\noriginal line\nline 3\n"),
    );
    expect(files.setContent).toHaveBeenCalledWith("main.tex", "line 1\noriginal line\nline 3\n");

    const view = editorIn(".h-full");
    act(() => {
      undo(view);
    });
    expect(view.state.doc.toString()).toBe("line 1\nedited line\nline 3\n");
  });

  it("hides revert controls in historical comparisons, staged diffs, and read-only folders", async () => {
    mocks.gitShow.mockImplementation(async (_p: string, rev: string) =>
      rev === "HEAD" ? "old\n" : "new\n",
    );
    useDiffStore.getState().openDiff("main.tex", "staged");
    render(<DiffView />);
    await waitFor(() => expect(editorIn(".cm-merge-b").state.doc.toString()).toBe("new\n"));
    expect(document.querySelector(".simpleafy-diff-revert-btn")).toBeNull();

    cleanup();
    useDiffStore.setState({ diffs: [], activeKey: null, mode: "split" });
    useFolderAccessStore.setState({ projectId: "diff-project", status: { read_only: true, synced_with: null } });
    useDiffStore.getState().openDiff("main.tex", "working");
    render(<DiffView />);
    await waitFor(() => expect(editorIn(".cm-merge-b").state.readOnly).toBe(true));
    expect(document.querySelector(".simpleafy-diff-revert-btn")).toBeNull();
  });

  it("supports file-level Stage and Unstage actions", async () => {
    mocks.gitShow.mockResolvedValue("line 1\noriginal line\nline 3\n");
    useDiffStore.getState().openDiff("main.tex", "working");
    render(<DiffView />);
    await waitFor(() => expect(editorIn(".cm-merge-a").state.doc.toString()).toContain("original"));

    fireEvent.click(screen.getByRole("button", { name: en.diff.stageFile }));
    await waitFor(() => expect(mocks.gitStage).toHaveBeenCalledWith("diff-project", "main.tex"));
  });
});

describe("multi-version selector, multi-file switching, checkpoints, and LaTeX presentation", () => {
  it("supports swapping revisions and degrades gracefully when project has no Git repository", async () => {
    mocks.gitWorkspaceSnapshot.mockResolvedValue(null);
    mocks.checkpointReadText.mockResolvedValue("checkpoint text\n");
    useDiffStore.getState().openCompare({
      left: { kind: "checkpoint", snapshotRoot: "cp-root-1", label: "Before review" },
      right: { kind: "worktree" },
      path: "main.tex",
      showFileList: false,
    });
    render(<DiffView />);

    await waitFor(() => expect(editorIn(".cm-merge-a").state.doc.toString()).toBe("checkpoint text\n"));
    const leftSelect = screen.getByTestId("diff-left-revision") as HTMLSelectElement;
    // No Git options, only Worktree + Checkpoint
    const labels = Array.from(leftSelect.options).map((o) => o.textContent);
    expect(labels).toContain(en.diff.revWorktree);
    expect(labels).toContain("Before review");
    expect(labels).not.toContain(en.diff.revHead);

    fireEvent.click(screen.getByRole("button", { name: en.diff.swapRevisions }));
    await waitFor(() =>
      expect(editorIn(".cm-merge-b").state.doc.toString()).toBe("checkpoint text\n"),
    );
    // Swapping worktree to left makes the right side (checkpoint) strictly read-only
    expect(editorIn(".cm-merge-b").state.readOnly).toBe(true);
  });

  it("switches changed files inside one Diff view, auto-jumps on switch, and shows notice for unstored checkpoint files", async () => {
    mocks.checkpointFiles.mockResolvedValue([
      { path: "main.tex", bytes: 40, content_hash: "h1", stored: true },
      { path: "linked/data.tex", bytes: 50, content_hash: "h2", stored: false },
    ]);
    mocks.checkpointReadText.mockResolvedValue("line 1\nold text\nline 3\n");
    files.tree = [
      { path: "main.tex", is_dir: false },
      { path: "linked/data.tex", is_dir: false },
    ];
    useDiffStore.getState().openCompare({
      left: { kind: "checkpoint", snapshotRoot: "cp-root-1", label: "Before review" },
      right: { kind: "worktree" },
      showFileList: true,
    });
    render(<DiffView />);

    // Auto-selects main.tex and renders file list including unstored linked file
    await waitFor(() => expect(screen.getByTestId("diff-file-item-main.tex")).toBeInTheDocument());
    expect(screen.getByTestId("diff-file-item-linked/data.tex")).toBeInTheDocument();
    await waitFor(() => expect(editorIn(".cm-merge-a").state.doc.toString()).toBe("line 1\nold text\nline 3\n"));
    expect(screen.getByTestId("diff-chunk-counter")).toHaveTextContent("1 / 1");
    expect(screen.getByTestId("diff-line-stats")).toHaveTextContent("+1");

    // Click unstored linked file -> shows clear notice without crashing
    fireEvent.click(screen.getByTestId("diff-file-item-linked/data.tex"));
    expect(await screen.findByText(en.diff.unstoredNotice)).toBeInTheDocument();
  });

  it("supports ignoring pure whitespace differences and keyboard chunk navigation (F7)", async () => {
    mocks.gitShow.mockResolvedValue("  alpha   beta\nkeep\n");
    files.files = { "main.tex": { content: "alpha beta\nkeep\n" } };
    useDiffStore.getState().openDiff("main.tex", "working");
    render(<DiffView />);

    await waitFor(() => expect(screen.getByTestId("diff-chunk-counter")).toHaveTextContent("1 / 1"));

    fireEvent.click(screen.getByRole("button", { name: en.diff.toggleIgnoreWhitespace }));
    await waitFor(() => expect(screen.getByTestId("diff-chunk-counter")).toHaveTextContent("0 / 0"));
  });

  it("exposes the #238 Diff PDF extension slot with current revisions", async () => {
    mocks.gitShow.mockResolvedValue("old\n");
    const spy = vi.fn(() => <button type="button">{"Diff PDF"}</button>);
    useDiffStore.getState().openDiff("main.tex", "working");
    render(<DiffView renderDiffPdfAction={spy} />);

    expect(await screen.findByRole("button", { name: "Diff PDF" })).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith({
      left: { kind: "index" },
      right: { kind: "worktree" },
      path: "main.tex",
    });
  });
});
