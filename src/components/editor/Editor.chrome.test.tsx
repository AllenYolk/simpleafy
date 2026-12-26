// @vitest-environment jsdom
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { EMPTY_DOCUMENT_STATS } from "@/lib/document-stats";
import { useDiffStore } from "@/store/diff";
import { useFolderAccessStore } from "@/store/folder-access";
import { useFilesStore } from "@/store/files";
import { useZenStore } from "@/store/zen";
import { setEditorView } from "./cm/controller";

vi.mock("./CodeMirrorEditor", () => ({
  CodeMirrorEditor: () => <div data-testid="mock-codemirror" />,
}));
vi.mock("./EditorContextMenu", () => ({
  EditorContextMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("./SelectionActionMenu", () => ({
  SelectionActionMenu: () => null,
}));
vi.mock("./ChangedOnDiskBanner", () => ({
  ChangedOnDiskBanner: () => null,
}));
vi.mock("./ProofreadingNotifications", () => ({
  ProofreadingNotifications: () => null,
}));
vi.mock("@/components/layout/WorkspaceControls", () => ({
  SidebarCollapseToggle: () => <button type="button" data-testid="mock-sidebar-toggle" />,
}));
vi.mock("@/components/layout/pane-reorder", () => ({
  PANE_BAR_CLASS: "",
  PaneDragGrip: () => <span data-testid="mock-pane-grip" />,
  usePaneBar: () => ({}),
}));
vi.mock("@simpleafy/preview", () => ({
  registerPdfView: vi.fn(),
  clearPdfView: vi.fn(),
  gotoRect: vi.fn(),
  pageClickToBp: vi.fn(),
  setPdfLogger: vi.fn(),
}));
vi.mock("@/components/editor/project-info-data", () => ({
  collectProjectInfo: async () => ({
    root: "main.tex", fileCount: 1, stats: EMPTY_DOCUMENT_STATS, files: [], unreadable: [], selectionWords: null,
  }),
}));
vi.mock("./diff/DiffView", () => ({
  DiffView: () => <div data-testid="mock-diff-view" />,
}));

import { Editor } from "./Editor";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

let view: EditorView | null = null;

function mountEditor(doc: string, head: number) {
  view = new EditorView({
    state: EditorState.create({ doc, selection: { anchor: head } }),
    parent: document.body,
  });
  setEditorView(view);
}

describe("Editor chrome layout (#222)", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
    useZenStore.getState().end();
    useDiffStore.setState({ diffs: [], activeKey: null });
    useFilesStore.setState({
      projectId: "proj-1",
      projectKind: "",
      mainDoc: "main.tex",
      activePath: "main.tex",
      openTabs: ["main.tex"],
      tabOrder: { "main.tex": 1 },
      assistantTabs: [],
      files: { "main.tex": { content: "", dirty: false } },
      tree: [],
      changedOnDisk: [],
      engineLoaded: true,
      engine: LATEX_ENGINE,
    });
  });

  afterEach(() => {
    setEditorView(null);
    view?.destroy();
    view = null;
    useZenStore.getState().end();
    vi.restoreAllMocks();
  });

  it("consolidates source files into a single 40px header with pill tabs, + Insert, Find, Forward Sync and no second toolbar row", () => {
    render(<Editor />);
    const header = screen.getByTestId("editor-card-header");
    expect(header).toHaveClass("h-[40px]", "bg-[var(--surface-card)]");
    expect(screen.queryByTestId("editor-toolbar")).toBeNull();
    expect(screen.queryByTestId("editor-breadcrumbs")).toBeNull();
    expect(screen.queryByTestId("editor-settings-button")).toBeNull();

    expect(screen.getByText("main.tex")).toBeInTheDocument();
    expect(screen.getByTestId("editor-tab-active-dot")).toHaveClass("size-[5px]", "bg-[var(--signal)]");
    expect(screen.getByTestId("editor-insert-trigger")).toBeInTheDocument();
    expect(screen.getByTestId("editor-find-button")).toBeInTheDocument();
    expect(screen.getByTestId("editor-forward-sync-button")).toBeInTheDocument();
  });

  it("keeps a single 40px header without source-only tools for non-source files, diffs, and empty state", () => {
    useFilesStore.setState({
      activePath: "figure.png",
      openTabs: ["figure.png"],
      tabOrder: { "figure.png": 1 },
      files: {},
    });
    const view1 = render(<Editor />);
    expect(screen.getByTestId("editor-card-header")).toHaveClass("h-[40px]");
    expect(screen.queryByTestId("editor-toolbar")).toBeNull();
    expect(screen.queryByTestId("editor-header-tools")).toBeNull();
    view1.unmount();

    useFilesStore.setState({
      activePath: null,
      openTabs: [],
      tabOrder: {},
      files: {},
    });
    const view2 = render(<Editor />);
    expect(screen.getByTestId("editor-card-header")).toHaveClass("h-[40px]");
    expect(screen.getByTestId("mock-sidebar-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("mock-pane-grip")).toBeInTheDocument();
    expect(screen.queryByTestId("editor-header-tools")).toBeNull();
    view2.unmount();
  });

  it("hides Insert in a read-only folder while leaving Find available", () => {
    const previous = useFolderAccessStore.getState();
    useFolderAccessStore.setState({ projectId: "proj-1", status: { read_only: true } as NonNullable<typeof previous.status> });
    try {
      render(<Editor />);
      expect(screen.queryByTestId("editor-insert-trigger")).toBeNull();
      expect(screen.getByTestId("editor-find-button")).toBeVisible();
    } finally {
      useFolderAccessStore.setState(previous);
    }
  });

  it("keeps the + Insert menu available on .bib and plain text source files (#222)", () => {
    for (const path of ["refs.bib", "notes.txt"]) {
      useFilesStore.setState({
        activePath: path,
        openTabs: [path],
        tabOrder: { [path]: 1 },
        files: { [path]: { content: "hello", dirty: false } },
      });
      const view = render(<Editor />);
      expect(screen.getByTestId("editor-card-header")).toHaveClass("h-[40px]");
      expect(screen.getByTestId("editor-insert-trigger")).toBeInTheDocument();
      expect(screen.getByTestId("editor-find-button")).toBeInTheDocument();
      view.unmount();
    }
  });

  it("shows the minimal word-count status bar for text/LaTeX files and hides it for non-source files, diffs, empty state, and Zen mode (#236)", () => {
    const texView = render(<Editor />);
    const bar = screen.getByTestId("editor-word-count-bar");
    expect(bar).toBeInTheDocument();
    expect(bar.querySelectorAll("button")).toHaveLength(1);
    texView.unmount();

    for (const nonSourcePath of ["paper.pdf", "figure.png", "archive.zip"]) {
      useFilesStore.setState({
        activePath: nonSourcePath,
        openTabs: [nonSourcePath],
        tabOrder: { [nonSourcePath]: 1 },
        files: {},
      });
      const v = render(<Editor />);
      expect(screen.queryByTestId("editor-word-count-bar")).toBeNull();
      v.unmount();
    }

    useFilesStore.setState({
      activePath: null,
      openTabs: [],
      tabOrder: {},
      files: {},
    });
    const emptyView = render(<Editor />);
    expect(screen.queryByTestId("editor-word-count-bar")).toBeNull();
    emptyView.unmount();

    useFilesStore.setState({
      activePath: "main.tex",
      openTabs: ["main.tex"],
      tabOrder: { "main.tex": 1 },
      files: { "main.tex": { content: "hello", dirty: false } },
    });
    useDiffStore.setState({
      diffs: [{ path: "main.tex", side: "working", order: 1 }],
      activeKey: "working:main.tex",
    });
    const diffView = render(<Editor />);
    expect(screen.queryByTestId("editor-word-count-bar")).toBeNull();
    diffView.unmount();
  });

  it("hides the single header and tools in Zen mode", () => {
    const doc = ["\\section{Methods}", "Body."].join("\n");
    mountEditor(doc, doc.indexOf("Body"));
    useZenStore.getState().begin({
      projectId: "proj-1",
      snapshot: {
        showTree: false,
        railTab: "source",
        assistantOpen: false,
        workspaceHidden: false,
        viewMode: "editor",
        terminalOpen: false,
      },
      pdfVisibleAtStart: false,
      fullscreen: "none",
    });
    render(<Editor />);
    expect(screen.queryByTestId("editor-card-header")).toBeNull();
    expect(screen.queryByTestId("editor-toolbar")).toBeNull();
    expect(screen.queryByTestId("editor-word-count-bar")).toBeNull();
    expect(screen.queryByText("main.tex")).toBeNull();
  });
});
