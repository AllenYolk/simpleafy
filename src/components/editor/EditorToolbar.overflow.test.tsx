// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/locales/en/editor.json" with { type: "json" };
import { LATEX_ENGINE } from "@/lib/document-engine";
import { useFilesStore } from "@/store/files";

const controller = vi.hoisted(() => ({
  editorFind: vi.fn(),
  editorRedo: vi.fn(),
  editorUndo: vi.fn(),
  getEditorView: vi.fn<() => unknown>(() => ({ id: "view", focus: vi.fn() })),
}));

vi.mock("./cm/controller", () => controller);
vi.mock("@simpleafy/preview", () => ({
  registerPdfView: vi.fn(),
  clearPdfView: vi.fn(),
  gotoRect: vi.fn(),
  pageClickToBp: vi.fn(),
  setPdfLogger: vi.fn(),
}));
vi.mock("@/components/editor/project-info-data", () => ({ collectProjectInfo: vi.fn() }));

import { EditorToolbar } from "./EditorToolbar";

const toolbar = en.toolbar;

function openInsert() {
  const trigger = screen.getByTestId("editor-insert-trigger");
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
}

describe("EditorToolbar consolidated insert menu & conditional controls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    controller.getEditorView.mockReturnValue({ id: "view", focus: vi.fn() });
    useFilesStore.setState({
      projectKind: "",
      activePath: "main.tex",
      engineLoaded: true,
      engine: LATEX_ENGINE,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("keeps document actions in the + Insert menu and omits removed formatting groups", () => {
    render(<EditorToolbar />);

    openInsert();

    expect(screen.getByRole("menuitem", { name: toolbar.latexPackages })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Project info" })).toBeInTheDocument();
    expect(screen.getByTestId("editor-find-button")).toBeInTheDocument();

    expect(screen.queryByText(toolbar.heading)).toBeNull();
    expect(screen.queryByText(toolbar.list)).toBeNull();
    expect(screen.queryByText(toolbar.code)).toBeNull();
    expect(screen.queryByRole("menuitemcheckbox", { name: toolbar.fastMath })).toBeNull();
  });

  it("offers no PDF jump for a file the LaTeX engine does not compile", () => {
    useFilesStore.setState({ activePath: "notes.bib", engine: LATEX_ENGINE });
    render(<EditorToolbar />);
    expect(screen.queryByLabelText(toolbar.goToPdf)).not.toBeInTheDocument();
    cleanup();

    useFilesStore.setState({ activePath: "main.tex", engine: LATEX_ENGINE });
    render(<EditorToolbar />);
    expect(screen.getByLabelText(toolbar.goToPdf)).toBeInTheDocument();
  });
});
