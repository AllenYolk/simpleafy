// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undo, redo } from "@codemirror/commands";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { useFilesStore } from "@/store/files";
import { setEditorView } from "./cm/controller";

const collectProjectInfoMock = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({ find: vi.fn(), packages: vi.fn() }));

vi.mock("./cm/controller", async (importOriginal) => ({
  ...await importOriginal<typeof import("./cm/controller")>(),
  editorFind: actions.find,
}));
vi.mock("@/components/packages/open", () => ({ openLatexPackages: actions.packages }));

vi.mock("@simpleafy/preview", () => ({
  registerPdfView: vi.fn(),
  clearPdfView: vi.fn(),
  gotoRect: vi.fn(),
  pageClickToBp: vi.fn(),
  setPdfLogger: vi.fn(),
}));

vi.mock("@/components/editor/project-info-data", () => ({
  collectProjectInfo: collectProjectInfoMock,
}));

import { WordCountModal } from "./WordCountModal";
import { EditorToolbar, IconBtn } from "./EditorToolbar";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

const SNAPSHOT = {
  root: "book.tex",
  fileCount: 3,
  unreadable: [],
  stats: {
    words: 11960,
    wordsInText: 11455,
    wordsInHeaders: 320,
    wordsOutsideText: 185,
    headers: 42,
    figures: 17,
    mathInline: 903,
    mathDisplayed: 128,
    characters: 81028,
    lines: 669,
  },
  selectionWords: null,
};

function openInsertMenu() {
  const trigger = screen.getByTestId("editor-insert-trigger");
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
}

describe("EditorToolbar (#222 consolidated header tools)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    collectProjectInfoMock.mockResolvedValue(SNAPSHOT);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1600);
    useFilesStore.setState({ projectKind: "", activePath: "main.tex", engineLoaded: true, engine: LATEX_ENGINE });
  });

  afterEach(() => vi.restoreAllMocks());

  it("renders + Insert chip, Find button, and Forward Sync button in one compact tool group", () => {
    render(<EditorToolbar />);
    expect(screen.getByTestId("editor-header-tools")).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "Insert",
      "Find",
      "Go to PDF (SyncTeX)",
    ]);
    fireEvent.click(screen.getByTestId("editor-find-button"));
    expect(actions.find).toHaveBeenCalledOnce();
  });

  it("hosts citation, figure, table, symbol, LaTeX packages, and Project info inside + Insert dropdown", () => {
    render(<EditorToolbar />);
    openInsertMenu();
    expect(screen.getByRole("menuitem", { name: "Insert figure" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "LaTeX packages" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Project info" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: "LaTeX packages" }));
    expect(actions.packages).toHaveBeenCalledOnce();
  });

  it("inserts into the preserved CodeMirror selection and restores editor focus without stealing selection", () => {
    const view = new EditorView({
      state: EditorState.create({
        doc: "Before After",
        selection: { anchor: 7 },
        extensions: [history()],
      }),
      parent: document.body,
    });
    const focusSpy = vi.spyOn(view, "focus");
    setEditorView(view);
    try {
      render(<EditorToolbar />);
      const trigger = screen.getByTestId("editor-insert-trigger");
      expect(fireEvent.mouseDown(trigger)).toBe(false);
      openInsertMenu();
      fireEvent.click(screen.getByLabelText("Insert table"));
      fireEvent.click(screen.getByRole("button", { name: /2.*2/u }));
      expect(view.state.doc.toString()).toContain("\\begin{table}");
      expect(view.state.doc.toString().startsWith("Before ")).toBe(true);
      expect(focusSpy).toHaveBeenCalled();

      // CodeMirror undo/redo history remains intact via command path
      expect(undo(view)).toBe(true);
      expect(view.state.doc.toString()).toBe("Before After");
      expect(redo(view)).toBe(true);
      expect(view.state.doc.toString()).toContain("\\begin{table}");
    } finally {
      setEditorView(null);
      view.destroy();
    }
  });

  it("hides write-only insert items when readOnly is true while keeping document actions", () => {
    render(<EditorToolbar readOnly />);
    openInsertMenu();
    expect(screen.queryByRole("menuitem", { name: "Insert figure" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "LaTeX packages" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Project info" })).toBeInTheDocument();
  });

  it("opens full project details from Insert and returns focus on Escape", async () => {
    render(<><EditorToolbar /><WordCountModal /></>);
    expect(collectProjectInfoMock).not.toHaveBeenCalled();
    openInsertMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Project info" }));
    expect(await screen.findByText("book.tex · 3 files")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Project info" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Close" })).toHaveFocus());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("editor-insert-trigger")).toHaveFocus();
  });
});

describe("EditorToolbar focus", () => {
  it("keeps the caret where it was when a toolbar button is pressed", () => {
    const onClick = vi.fn();
    const probeTitle = "Search probe";
    const probeChild = "find";
    render(
      <IconBtn onClick={onClick} title={probeTitle}>
        <span>{probeChild}</span>
      </IconBtn>,
    );
    const button = screen.getByLabelText(probeTitle);

    expect(fireEvent.mouseDown(button)).toBe(false);
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
