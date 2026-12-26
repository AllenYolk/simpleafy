// @vitest-environment jsdom
import { Profiler } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enEditor from "@/i18n/locales/en/editor.json" with { type: "json" };
import { EMPTY_DOCUMENT_STATS } from "@/lib/document-stats";
import { useFilesStore } from "@/store/files";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";
import {
  bumpEditorDocChangeRevision,
  bumpEditorSelectionRevision,
} from "./cm/cursor-signal";
import type { CollectProjectInfoOptions, ProjectInfoSnapshot } from "./project-info-data";

const mocks = vi.hoisted(() => ({
  collectProjectInfo: vi.fn<(options?: CollectProjectInfoOptions) => Promise<ProjectInfoSnapshot>>(),
  selectionText: null as string | null,
}));

vi.mock("@/components/editor/project-info-data", () => ({
  collectProjectInfo: (options?: CollectProjectInfoOptions) => mocks.collectProjectInfo(options),
}));

vi.mock("@/components/editor/selection-text", () => ({
  activeSelectionText: () => mocks.selectionText,
}));

import {
  DOCUMENT_STATS_DEBOUNCE_MS,
  EditorWordCountBar,
  SELECTION_DEBOUNCE_MS,
} from "./EditorWordCountBar";

function makeSnapshot(words: number, overrides: Partial<ProjectInfoSnapshot> = {}): ProjectInfoSnapshot {
  return {
    root: "main.tex",
    fileCount: 2,
    unreadable: [],
    stats: {
      ...EMPTY_DOCUMENT_STATS,
      words,
      wordsInText: Math.max(0, words - 20),
      wordsInHeaders: 12,
      wordsOutsideText: 8,
      headers: 4,
      figures: 2,
      mathInline: 6,
      mathDisplayed: 3,
      characters: words * 5,
      lines: 80,
    },
    files: [
      {
        path: "main.tex",
        stats: {
          ...EMPTY_DOCUMENT_STATS,
          words: 800,
          wordsInText: 785,
          wordsInHeaders: 10,
          wordsOutsideText: 5,
          headers: 3,
          figures: 1,
          mathInline: 4,
          mathDisplayed: 2,
          characters: 4000,
          lines: 50,
        },
      },
      {
        path: "chapters/intro.tex",
        stats: {
          ...EMPTY_DOCUMENT_STATS,
          words: 440,
          wordsInText: 435,
          wordsInHeaders: 2,
          wordsOutsideText: 3,
          headers: 1,
          figures: 1,
          mathInline: 2,
          mathDisplayed: 1,
          characters: 2200,
          lines: 30,
        },
      },
    ],
    selectionWords: null,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("EditorWordCountBar (#236)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mocks.selectionText = null;
    useManuscriptMetaStore.getState().reset();
    useFilesStore.setState({
      projectId: "proj-1",
      mainDoc: "main.tex",
      activePath: "chapters/intro.tex",
      docVersion: 1,
      files: {
        "main.tex": { content: "root words", dirty: false, edits: 0 } as never,
        "chapters/intro.tex": { content: "intro words", dirty: false, edits: 0 } as never,
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("displays total document-tree words by default, switches to selection/total on selection, and restores immediately on clear", async () => {
    mocks.collectProjectInfo.mockResolvedValue(makeSnapshot(1240));
    render(<EditorWordCountBar />);

    await act(async () => {
      await Promise.resolve();
    });

    const label = screen.getByTestId("editor-word-count-label");
    expect(label).toHaveTextContent("1,240 words");

    // Non-empty selection updates after SELECTION_DEBOUNCE_MS
    mocks.selectionText = "alpha beta gamma delta";
    act(() => {
      bumpEditorSelectionRevision(false);
    });
    expect(label).toHaveTextContent("1,240 words");

    act(() => {
      vi.advanceTimersByTime(SELECTION_DEBOUNCE_MS);
    });
    expect(label).toHaveTextContent("4 / 1,240 words");
    // Selection movement alone must not trigger a document_stats recomputation
    expect(mocks.collectProjectInfo).toHaveBeenCalledOnce();

    // Clearing selection immediately restores total count without waiting for debounce
    mocks.selectionText = null;
    act(() => {
      bumpEditorSelectionRevision(false);
    });
    expect(label).toHaveTextContent("1,240 words");
  });

  it("coalesces store edits without rendering each keystroke, including edits made outside CodeMirror", async () => {
    mocks.collectProjectInfo.mockResolvedValueOnce(makeSnapshot(100)).mockResolvedValueOnce(makeSnapshot(120));
    const onRender = vi.fn();
    await act(async () => {
      render(<Profiler id="counts" onRender={onRender}><EditorWordCountBar /></Profiler>);
    });
    onRender.mockClear();
    for (let i = 1; i <= 20; i++) {
      act(() => useFilesStore.setState(({ files }) => ({
        files: { ...files, "chapters/intro.tex": { ...files["chapters/intro.tex"], content: "x".repeat(i), edits: i } },
      })));
    }
    expect(onRender).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(DOCUMENT_STATS_DEBOUNCE_MS));
    expect(screen.getByTestId("editor-word-count-label")).toHaveTextContent("120 words");
  });

  it("debounces rapid edits into a single document stats request", async () => {
    mocks.collectProjectInfo
      .mockResolvedValueOnce(makeSnapshot(100))
      .mockResolvedValueOnce(makeSnapshot(105));

    render(<EditorWordCountBar />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mocks.collectProjectInfo).toHaveBeenCalledTimes(1);

    act(() => {
      bumpEditorDocChangeRevision();
      vi.advanceTimersByTime(DOCUMENT_STATS_DEBOUNCE_MS - 100);
      bumpEditorDocChangeRevision();
      vi.advanceTimersByTime(DOCUMENT_STATS_DEBOUNCE_MS - 100);
      bumpEditorDocChangeRevision();
    });
    expect(mocks.collectProjectInfo).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(DOCUMENT_STATS_DEBOUNCE_MS);
      await Promise.resolve();
    });

    expect(mocks.collectProjectInfo).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("editor-word-count-label")).toHaveTextContent("105 words");
  });

  it.each(["edit", "project switch"])("discards stale counts after a newer %s", async (event) => {
    const first = deferred<ProjectInfoSnapshot>();
    const second = deferred<ProjectInfoSnapshot>();
    mocks.collectProjectInfo
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { unmount } = render(<EditorWordCountBar />);
    expect(mocks.collectProjectInfo).toHaveBeenCalledTimes(1);

    act(() => {
      if (event === "edit") {
        bumpEditorDocChangeRevision();
        vi.advanceTimersByTime(DOCUMENT_STATS_DEBOUNCE_MS);
      } else {
        useFilesStore.setState({ projectId: "proj-2" });
      }
    });
    expect(mocks.collectProjectInfo).toHaveBeenCalledTimes(2);
    const [[older], [newer]] = mocks.collectProjectInfo.mock.calls;

    // Request #2 resolves first
    await act(async () => {
      second.resolve(makeSnapshot(999));
      await Promise.resolve();
    });
    expect(screen.getByTestId("editor-word-count-label")).toHaveTextContent("999 words");
    expect(older?.shouldCommit?.()).toBe(false);
    expect(newer?.shouldCommit?.()).toBe(true);

    // Request #1 resolves late and must be ignored
    await act(async () => {
      first.resolve(makeSnapshot(111));
      await Promise.resolve();
    });
    expect(screen.getByTestId("editor-word-count-label")).toHaveTextContent("999 words");
    unmount();
    expect(newer?.shouldCommit?.()).toBe(false);
  });

  it("opens a stats-only popover with LaTeX breakdown, scope switch, per-file list, unreadable notice, and no project settings", async () => {
    mocks.selectionText = "one two";
    mocks.collectProjectInfo.mockResolvedValue(
      makeSnapshot(1240, { unreadable: ["chapters/locked.tex"] }),
    );
    render(<EditorWordCountBar />);

    await act(async () => {
      await Promise.resolve();
    });

    const trigger = screen.getByRole("button", { name: enEditor.wordCountBar.triggerAria });
    fireEvent.click(trigger);

    const popover = screen.getByTestId("word-count-popover");
    expect(within(popover).getByTestId("word-count-scope-summary")).toHaveTextContent(
      "main.tex · 2 files",
    );
    expect(within(popover).getByText(enEditor.projectInfo.selection)).toBeInTheDocument();
    expect(within(popover).getByText("1,240")).toBeInTheDocument();
    expect(within(popover).getByText(enEditor.projectInfo.inText)).toBeInTheDocument();
    expect(within(popover).getByText(enEditor.projectInfo.inHeaders)).toBeInTheDocument();
    expect(within(popover).getByText(enEditor.projectInfo.outsideText)).toBeInTheDocument();
    expect(within(popover).getByText(enEditor.projectInfo.mathInline)).toBeInTheDocument();
    expect(within(popover).getByText(enEditor.projectInfo.mathDisplayed)).toBeInTheDocument();

    // Per-file breakdown from document_stats.files
    const filesList = within(popover).getByTestId("word-count-files");
    expect(within(filesList).getByText("main.tex")).toBeInTheDocument();
    expect(within(filesList).getByText("800")).toBeInTheDocument();
    expect(within(filesList).getByText("chapters/intro.tex")).toBeInTheDocument();
    expect(within(filesList).getByText("440")).toBeInTheDocument();

    // Unreadable file notice
    expect(within(popover).getByText(/1 included file could not be read/u)).toBeInTheDocument();

    // Must not contain proofreading, spelling language, or shell-escape settings
    expect(within(popover).queryByText(enEditor.projectInfo.proofreading)).toBeNull();
    expect(within(popover).queryByText(enEditor.projectInfo.spellLanguage)).toBeNull();
    expect(within(popover).queryByTestId("project-code-settings")).toBeNull();

    // Switch scope to current file and compare
    fireEvent.click(
      within(popover).getByRole("tab", { name: enEditor.wordCountBar.scopeCurrentFile }),
    );
    expect(within(popover).getByTestId("word-count-scope-summary")).toHaveTextContent(
      "chapters/intro.tex · current file",
    );
    expect(within(popover).getByText("2,200")).toBeInTheDocument();
  });

  it("does not leave an unreadable project counting indefinitely", async () => {
    mocks.collectProjectInfo.mockRejectedValue(new Error("unreadable"));
    await act(async () => { render(<EditorWordCountBar />); });
    expect(screen.getByTestId("editor-word-count-label")).toHaveTextContent("—");
    fireEvent.click(screen.getByRole("button", { name: enEditor.wordCountBar.triggerAria }));
    expect(screen.getByRole("alert")).toHaveTextContent(enEditor.projectInfo.readFailed);
  });

  it("uses cached word count from useManuscriptMetaStore while the first refresh is still pending", () => {
    useManuscriptMetaStore.getState().setWordCount("proj-1", 512, 1000);
    const pending = deferred<ProjectInfoSnapshot>();
    mocks.collectProjectInfo.mockReturnValue(pending.promise);

    render(<EditorWordCountBar />);

    expect(screen.getByTestId("editor-word-count-label")).toHaveTextContent("512 words");
  });
});
