// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/locales/en/editor.json" with { type: "json" };
import { LATEX_ENGINE } from "@/lib/document-engine";
import { useFilesStore } from "@/store/files";
import { useSnippetStore } from "@/features/snippets/store";

const controller = vi.hoisted(() => ({
  editorFind: vi.fn(),
  editorRedo: vi.fn(),
  editorUndo: vi.fn(),
  getEditorView: vi.fn<() => unknown>(() => ({ id: "view" })),
}));

vi.mock("./cm/controller", () => controller);
vi.mock("@oleafly/preview", () => ({
  registerPdfView: vi.fn(),
  clearPdfView: vi.fn(),
  gotoRect: vi.fn(),
  pageClickToBp: vi.fn(),
  setPdfLogger: vi.fn(),
}));
vi.mock("@/components/editor/project-info-data", () => ({ collectProjectInfo: vi.fn() }));

import { EditorToolbar } from "./EditorToolbar";

const toolbar = en.toolbar;

describe("EditorToolbar overflow menu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    controller.getEditorView.mockReturnValue({ id: "view" });
    useFilesStore.setState({
      projectKind: "",
      engineLoaded: true,
      engine: LATEX_ENGINE,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("names the heading and list groups as menu rows and omits the removed code intelligence menu", () => {
    render(<EditorToolbar />);

    fireEvent.click(screen.getByLabelText(toolbar.moreOptions));

    expect(screen.getByText(toolbar.heading)).toBeInTheDocument();
    expect(screen.getByText(toolbar.list)).toBeInTheDocument();
    expect(screen.queryByLabelText(toolbar.codeIntelligence)).toBeNull();
    expect(screen.queryByText(toolbar.code)).toBeNull();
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

  it("ticks Fast math in the overflow menu when it is on, and turns it off from there", async () => {
    const initial = useSnippetStore.getState();
    const setCollectionEnabled = vi.fn(async (collection: string, enabled: boolean) => {
      useSnippetStore.setState({ state: { ...initial.state, disabledCollections: enabled ? [] : [collection] } });
    });
    useSnippetStore.setState({ status: "ready", state: { ...initial.state, disabledCollections: [] }, setCollectionEnabled });
    try {
      render(<EditorToolbar />);
      fireEvent.click(screen.getByLabelText(toolbar.moreOptions));
      const item = screen.getByRole("menuitemcheckbox", { name: toolbar.fastMath });
      expect(item).toHaveAttribute("aria-checked", "true");
      fireEvent.click(item);
      await vi.waitFor(() => expect(setCollectionEnabled).toHaveBeenCalledWith("fast-math-latex", false));
      fireEvent.click(screen.getByLabelText(toolbar.moreOptions));
      expect(screen.getByRole("menuitemcheckbox", { name: toolbar.fastMath })).toHaveAttribute("aria-checked", "false");
    } finally {
      useSnippetStore.setState(initial, true);
    }
  });
});
