// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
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
vi.mock("./DocumentInsightsDialog", () => ({
  DocumentInsightsDialog: () => <div role="dialog">{"Document insights"}</div>,
}));
vi.mock("./DocumentSettingsDialog", () => ({
  DocumentSettingsDialog: () => <div role="dialog">{"Document settings"}</div>,
}));

vi.mock("@oleafly/preview", () => ({
  registerPdfView: vi.fn(),
  clearPdfView: vi.fn(),
  gotoRect: vi.fn(),
  pageClickToBp: vi.fn(),
  setPdfLogger: vi.fn(),
}));

vi.mock("@/components/editor/project-info-data", () => ({
  collectProjectInfo: collectProjectInfoMock,
}));

import { EditorToolbar, HeadingDropdown, IconBtn } from "./EditorToolbar";
import { HEADING_LEVELS } from "./latex-commands";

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

describe("EditorToolbar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    collectProjectInfoMock.mockResolvedValue(SNAPSHOT);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1600);
    useFilesStore.setState({ projectKind: "", activePath: "main.tex", engineLoaded: true, engine: LATEX_ENGINE });
  });

  afterEach(() => vi.restoreAllMocks());

  it("keeps only Undo and Redo on the left and right-aligns tools, overflow and SyncTeX on one row", () => {
    render(<EditorToolbar />);
    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "Undo", "Redo", "Cite from project", "Insert figure", "Insert table", "Insert symbol",
      "More formatting options", "Go to PDF (SyncTeX)",
    ]);
    const left = screen.getByTestId("editor-toolbar-left");
    expect(within(left).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "Undo",
      "Redo",
    ]);
    const actions = screen.getByTestId("editor-toolbar-actions");
    expect(actions.className.split(/\s+/u)).toContain("justify-end");
    expect(actions.className.split(/\s+/u)).toContain("ml-auto");
    expect(within(actions).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "Cite from project",
      "Insert figure",
      "Insert table",
      "Insert symbol",
      "More formatting options",
    ]);
    const trailing = screen.getByTestId("editor-toolbar-trailing");
    expect(within(trailing).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "Go to PDF (SyncTeX)",
    ]);
    expect(screen.queryByTestId("editor-breadcrumbs")).toBeNull();
    fireEvent.click(screen.getByLabelText("More formatting options"));
    for (const label of [
      "Heading level", "Bold", "Italic", "Underline", "Inline code", "Insert link",
      "Insert cross-reference", "Insert footnote", "Insert blockquote", "Insert list",
      "Align environment", "Equation environment", "Fraction",
      "LaTeX packages", "Document insights", "Document settings", "Find",
    ]) {
      expect(screen.getByRole("menuitem", { name: label })).toBeInTheDocument();
    }
    expect(screen.queryByRole("menuitem", { name: "Code intelligence" })).toBeNull();
    expect(screen.getByRole("menuitemcheckbox", { name: "Fast math" })).toBeInTheDocument();
    expect(screen.getByLabelText("Project info")).toBeInTheDocument();
  });

  it.each([
    ["Find", actions.find], ["LaTeX packages", actions.packages],
  ])("runs %s from overflow", (label, action) => {
    render(<EditorToolbar />);
    fireEvent.click(screen.getByLabelText("More formatting options"));
    fireEvent.click(screen.getByRole("menuitem", { name: label }));
    expect(action).toHaveBeenCalledOnce();
  });

  it.each(["Document insights", "Document settings"])("opens %s from overflow", (label) => {
    render(<EditorToolbar />);
    fireEvent.click(screen.getByLabelText("More formatting options"));
    fireEvent.click(screen.getByRole("menuitem", { name: label }));
    expect(screen.getByRole("dialog")).toHaveTextContent(label);
  });

  it("counts the document only when the panel is opened", async () => {
    render(<EditorToolbar />);
    expect(collectProjectInfoMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText("More formatting options"));
    fireEvent.click(screen.getByLabelText("Project info"));

    expect(collectProjectInfoMock).toHaveBeenCalledOnce();
    expect(await screen.findByText("81,028")).toBeInTheDocument();
    expect(screen.getByText("book.tex · 3 files")).toBeInTheDocument();
  });

  it("breaks the word total down into text, headers, and outside-text rows", async () => {
    render(<EditorToolbar />);
    fireEvent.click(screen.getByLabelText("More formatting options"));
    fireEvent.click(screen.getByLabelText("Project info"));

    expect(await screen.findByText("11,960")).toBeInTheDocument();
    for (const label of ["In text", "In headers", "Outside text", "Figures", "Math displayed"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("adds a Selection row only when the editor has a selection", async () => {
    collectProjectInfoMock.mockResolvedValue({ ...SNAPSHOT, selectionWords: 12 });
    const { unmount } = render(<EditorToolbar />);
    fireEvent.click(screen.getByLabelText("More formatting options"));
    fireEvent.click(screen.getByLabelText("Project info"));
    expect(await screen.findByText("Selection")).toBeInTheDocument();
    unmount();

    collectProjectInfoMock.mockResolvedValue(SNAPSHOT);
    render(<EditorToolbar />);
    fireEvent.click(screen.getByLabelText("More formatting options"));
    fireEvent.click(screen.getByLabelText("Project info"));
    await waitFor(() => expect(screen.getByText("Words")).toBeInTheDocument());
    expect(screen.queryByText("Selection")).not.toBeInTheDocument();
  });

  it("falls back to empty statistics when project counting fails", async () => {
    collectProjectInfoMock.mockRejectedValue(new Error("count failed"));
    render(<EditorToolbar />);

    fireEvent.click(screen.getByLabelText("More formatting options"));
    fireEvent.click(screen.getByLabelText("Project info"));

    await waitFor(() => expect(screen.getByText("Words")).toBeInTheDocument());
    expect(screen.getAllByText("0").length).toBeGreaterThan(1);
  });

  it("embeds clickable LaTeX section navigation inside the single toolbar row without repeating the filename", () => {
    const doc = ["\\section{Introduction}", "Body text.", "\\subsection{Scope}", "More text."].join("\n");
    const view = new EditorView({
      state: EditorState.create({ doc, selection: { anchor: doc.indexOf("More") } }),
      parent: document.body,
    });
    setEditorView(view);
    try {
      render(<EditorToolbar />);
      const toolbar = screen.getByTestId("editor-toolbar");
      const nav = within(toolbar).getByTestId("editor-breadcrumbs");
      expect(within(nav).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
        "Introduction",
        "Scope",
      ]);
      expect(nav).not.toHaveTextContent("main.tex");
      fireEvent.click(within(nav).getByRole("button", { name: "Introduction" }));
      expect(view.state.selection.main.head).toBe(doc.indexOf("Introduction"));
    } finally {
      setEditorView(null);
      view.destroy();
    }
  });
});

describe("EditorToolbar focus", () => {
  it("keeps the caret where it was when a toolbar button is pressed", () => {
    const onClick = vi.fn();
    const probeTitle = "Undo probe";
    const probeChild = "undo";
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

  it("labels the toolbar so focus assertions can scope to it", () => {
    render(<EditorToolbar />);
    expect(screen.getByTestId("editor-toolbar")).toBeInTheDocument();
  });

});

describe("HeadingDropdown", () => {
  it("checks the level the caret is in when the editor reports one, and picks another", () => {
    const insert = vi.fn();
    render(<HeadingDropdown variant="bar" levels={HEADING_LEVELS} insert={insert} checked={(level) => level.cmd === "chapter"} />);
    const trigger = screen.getByRole("button", { name: "Heading level" });
    expect(trigger).toHaveClass("bg-primary/10");
    fireEvent.click(trigger);
    const rows = screen.getAllByRole("menuitemcheckbox");
    expect(rows.map((row) => [row.textContent, row.getAttribute("aria-checked")])).toEqual(
      HEADING_LEVELS.map((level) => [`${level.hLabel}${level.label()}`, String(level.cmd === "chapter")]),
    );
    fireEvent.click(rows[3]);
    expect(insert).toHaveBeenCalledWith(HEADING_LEVELS[3]);
  });

  it("leaves the levels unchecked and the trigger untinted outside a heading", () => {
    render(<HeadingDropdown variant="bar" levels={HEADING_LEVELS} insert={vi.fn()} checked={() => false} />);
    const trigger = screen.getByRole("button", { name: "Heading level" });
    expect(trigger).not.toHaveClass("bg-primary/10");
    fireEvent.click(trigger);
    expect(screen.getAllByRole("menuitemcheckbox").map((row) => row.getAttribute("aria-checked"))).toEqual(HEADING_LEVELS.map(() => "false"));
  });

  it("keeps LaTeX's heading popover, which tracks no level, as plain buttons", () => {
    render(<HeadingDropdown variant="bar" levels={HEADING_LEVELS} insert={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Heading level" }));
    expect(screen.queryAllByRole("menuitemcheckbox")).toEqual([]);
    expect(screen.getByRole("button", { name: /Section/u })).toBeInTheDocument();
  });
});
