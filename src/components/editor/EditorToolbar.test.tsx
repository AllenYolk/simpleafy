// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undo, redo } from "@codemirror/commands";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { useFilesStore } from "@/store/files";
import { setEditorView } from "./cm/controller";

const actions = vi.hoisted(() => ({ find: vi.fn() }));

vi.mock("./cm/controller", async (importOriginal) => ({
  ...await importOriginal<typeof import("./cm/controller")>(),
  editorFind: actions.find,
}));

vi.mock("@simpleafy/preview", () => ({
  registerPdfView: vi.fn(),
  clearPdfView: vi.fn(),
  gotoRect: vi.fn(),
  pageClickToBp: vi.fn(),
  setPdfLogger: vi.fn(),
}));

import { EditorToolbar, IconBtn } from "./EditorToolbar";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

function openInsertMenu() {
  const trigger = screen.getByTestId("editor-insert-trigger");
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
}

describe("EditorToolbar (#222 consolidated header tools)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it("keeps only insertion actions in Insert", () => {
    render(<EditorToolbar />);
    openInsertMenu();
    expect(screen.getByRole("menuitem", { name: "Insert figure" })).toBeInTheDocument();
    for (const name of ["Cite from project", "Insert table", "Insert symbol"]) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
    expect(screen.queryByRole("separator")).toBeNull();
    expect(screen.queryByText("Project info")).toBeNull();
    expect(screen.queryByText("LaTeX packages")).toBeNull();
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
