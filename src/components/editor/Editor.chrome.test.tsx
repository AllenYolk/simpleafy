// @vitest-environment jsdom
import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { useDiffStore } from "@/store/diff";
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
vi.mock("./EditorOutlineRail", () => ({
  EditorOutlineRail: () => null,
}));
vi.mock("./ChangedOnDiskBanner", () => ({
  ChangedOnDiskBanner: () => null,
}));
vi.mock("./ProofreadingNotifications", () => ({
  ProofreadingNotifications: () => null,
}));
vi.mock("@/components/layout/WorkspaceControls", () => ({
  SidebarCollapseToggle: () => null,
}));
vi.mock("@/components/layout/pane-reorder", () => ({
  PANE_BAR_CLASS: "",
  PaneDragGrip: () => null,
  usePaneBar: () => ({}),
}));
vi.mock("@oleafly/preview", () => ({
  registerPdfView: vi.fn(),
  clearPdfView: vi.fn(),
  gotoRect: vi.fn(),
  pageClickToBp: vi.fn(),
  setPdfLogger: vi.fn(),
}));
vi.mock("@/components/editor/project-info-data", () => ({
  collectProjectInfo: vi.fn(),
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

describe("Editor chrome layout", () => {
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

  it("removes the redundant filename row for a root-level LaTeX file", () => {
    render(<Editor />);
    expect(screen.getByText("main.tex")).toBeInTheDocument();
    expect(screen.getByTestId("editor-toolbar")).toBeInTheDocument();
    expect(screen.queryByTestId("editor-breadcrumbs")).toBeNull();
  });

  it("keeps section navigation inside the single toolbar row rather than adding a second row", () => {
    const doc = ["\\section{Methods}", "Body."].join("\n");
    mountEditor(doc, doc.indexOf("Body"));
    render(<Editor />);
    const toolbar = screen.getByTestId("editor-toolbar");
    const breadcrumbs = screen.getAllByTestId("editor-breadcrumbs");
    expect(breadcrumbs).toHaveLength(1);
    expect(toolbar).toContainElement(breadcrumbs[0]);
    expect(within(breadcrumbs[0]).getByRole("button", { name: "Methods" })).toBeInTheDocument();
    expect(breadcrumbs[0]).not.toHaveTextContent("main.tex");
  });

  it("shows only the nested directory prefix inside the toolbar for a file in a subdirectory", () => {
    useFilesStore.setState({
      activePath: "chapters/methods.tex",
      openTabs: ["chapters/methods.tex"],
      tabOrder: { "chapters/methods.tex": 1 },
      files: { "chapters/methods.tex": { content: "", dirty: false } },
    });
    render(<Editor />);
    const toolbar = screen.getByTestId("editor-toolbar");
    const breadcrumbs = within(toolbar).getByTestId("editor-breadcrumbs");
    expect(breadcrumbs).toHaveTextContent("chapters/");
    expect(breadcrumbs).not.toHaveTextContent("methods.tex");
    expect(screen.getByText("methods.tex")).toBeInTheDocument();
  });

  it("hides the tab strip, toolbar and breadcrumbs in Zen mode", () => {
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
    expect(screen.queryByTestId("editor-toolbar")).toBeNull();
    expect(screen.queryByTestId("editor-breadcrumbs")).toBeNull();
    expect(screen.queryByText("main.tex")).toBeNull();
  });
});
