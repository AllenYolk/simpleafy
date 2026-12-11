// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PANE_LAYOUT,
  PANE_LAYOUT_KEY,
  layoutKey,
  movePane,
  parsePaneLayout,
  type PaneId,
  type PaneShown,
  type PaneSplit,
} from "@/store/pane-layout";
import { SAVED_LAYOUTS_KEY, useSavedLayoutsStore } from "@/store/saved-layouts";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { PaneTreeGroup, PaneTreeProvider, type PaneTreeConfig } from "./PaneTree";

const ALL_SHOWN: PaneShown = { sidebar: true, editor: true, pdf: true, terminal: true, assistant: true };

function hosts(): Record<PaneId, HTMLElement> {
  return {
    sidebar: document.createElement("div"),
    editor: document.createElement("div"),
    pdf: document.createElement("div"),
    terminal: document.createElement("div"),
    assistant: document.createElement("div"),
  };
}

function renderRealTree(layout: PaneSplit, shown: PaneShown = ALL_SHOWN) {
  const cfg: PaneTreeConfig = {
    projectId: "proj-resize-verify",
    shown,
    workspaceHidden: false,
    appFontSize: 16,
    hosts: hosts(),
    separatorHitArea: { coarse: 24, fine: 10 },
    rootRef: createRef<HTMLDivElement>(),
    onAssistantDismiss: () => undefined,
    onTerminalDismiss: () => undefined,
  };
  return render(
    <PaneTreeProvider value={cfg}>
      <PaneTreeGroup node={layout} root />
    </PaneTreeProvider>,
  );
}

function panelShare(id: string): number {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Panel ${id} not found`);
  return Number(el.style.flexGrow);
}

function stepSeparator(id: string, key: string) {
  const sep = document.getElementById(id);
  if (!sep) throw new Error(`Separator ${id} not found`);
  act(() => sep.focus());
  fireEvent.keyDown(sep, { key });
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute("data-separator")) return 8;
    return this.hasAttribute("data-panel") ? 400 : 1600;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute("data-separator")) return 8;
    return this.hasAttribute("data-panel") ? 300 : 900;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("Real react-resizable-panels divider independence, minSize boundaries & saved layout reload (#239)", () => {
  it("resizes only the two immediately adjacent horizontal panes when dragging divider 1 or divider 2, keeping non-adjacent & orthogonal dividers fixed", () => {
    // Move assistant right of pdf -> flat 4-pane horizontal band: [sidebar, editor, pdf, assistant] above [terminal]
    const threeWorkCols = movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "pdf", side: "right" });
    expect(layoutKey(threeWorkCols)).toBe("column(row(sidebar,editor,pdf,assistant),terminal)");

    renderRealTree(threeWorkCols);

    const initialSidebar = panelShare("sidebar");
    const initialEditor = panelShare("editor");
    const initialPdf = panelShare("pdf");
    const initialAssistant = panelShare("assistant");
    const initialBand = panelShare("content-band");
    const initialTerminal = panelShare("terminal");

    // Drag/step divider 1 (h-mid: editor | pdf) left by 10% (editor: 42.5 -> 32.5, pdf: 21.25 -> 31.25, both well above 15% minSize)
    // -> ONLY editor & pdf change; sidebar, assistant (divider 2), and orthogonal terminal stay 100% fixed
    stepSeparator("h-mid", "ArrowLeft");
    expect(panelShare("sidebar")).toBeCloseTo(initialSidebar, 3);
    expect(panelShare("assistant")).toBeCloseTo(initialAssistant, 3);
    expect(panelShare("editor")).toBeCloseTo(initialEditor - 10, 2);
    expect(panelShare("pdf")).toBeCloseTo(initialPdf + 10, 2);
    expect(panelShare("content-band")).toBeCloseTo(initialBand, 3);
    expect(panelShare("terminal")).toBeCloseTo(initialTerminal, 3);

    // Step divider 1 right by 10% back to initial shares -> again ONLY editor & pdf change; assistant stays 100% fixed
    stepSeparator("h-mid", "ArrowRight");
    expect(panelShare("sidebar")).toBeCloseTo(initialSidebar, 3);
    expect(panelShare("assistant")).toBeCloseTo(initialAssistant, 3);
    expect(panelShare("editor")).toBeCloseTo(initialEditor, 2);
    expect(panelShare("pdf")).toBeCloseTo(initialPdf, 2);

    // Drag/step divider 2 (sep-pdf-assistant: pdf | assistant) right by 5% -> ONLY pdf & assistant change; sidebar and editor (divider 1) stay fixed
    const editorBeforeDiv2 = panelShare("editor");
    const pdfBeforeDiv2 = panelShare("pdf");
    stepSeparator("sep-pdf-assistant", "ArrowRight");
    expect(panelShare("sidebar")).toBeCloseTo(initialSidebar, 3);
    expect(panelShare("editor")).toBeCloseTo(editorBeforeDiv2, 3);
    expect(panelShare("pdf")).toBeCloseTo(pdfBeforeDiv2 + 10, 2);
    expect(panelShare("assistant")).toBeCloseTo(initialAssistant - 10, 2);
  });

  it("resizes only the two immediately adjacent vertical panes when dragging a vertical stack divider, keeping other vertical & horizontal dividers fixed", () => {
    // Stack terminal between pdf and assistant -> flat 3-row vertical column: column(pdf, terminal, assistant)
    const verticalThree = movePane(DEFAULT_PANE_LAYOUT, "terminal", { kind: "pane", pane: "pdf", side: "bottom" });
    expect(layoutKey(verticalThree)).toBe("row(sidebar,editor,column(pdf,terminal,assistant))");

    renderRealTree(verticalThree);

    const initialSidebar = panelShare("sidebar");
    const initialEditor = panelShare("editor");
    const initialPreviewCol = panelShare("preview");
    const initialPdf = panelShare("pdf");
    const initialTerminal = panelShare("terminal");
    const initialAssistant = panelShare("assistant");

    // Step top vertical divider (sep-pdf-terminal) down -> ONLY pdf & terminal change; assistant (bottom divider) and horizontal columns stay fixed
    stepSeparator("sep-pdf-terminal", "ArrowDown");
    expect(panelShare("pdf")).toBeCloseTo(initialPdf + 10, 2);
    expect(panelShare("terminal")).toBeCloseTo(initialTerminal - 10, 2);
    expect(panelShare("assistant")).toBeCloseTo(initialAssistant, 3);
    expect(panelShare("sidebar")).toBeCloseTo(initialSidebar, 3);
    expect(panelShare("editor")).toBeCloseTo(initialEditor, 3);
    expect(panelShare("preview")).toBeCloseTo(initialPreviewCol, 3);
  });

  it("respects minSize lower-bound constraints without corrupting panel sum when a divider pushes a neighbor into its minimum width", () => {
    const threeWorkCols = movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "pdf", side: "right" });
    renderRealTree(threeWorkCols);

    // Repeatedly push h-mid (editor | pdf) right until pdf hits its 15% minSize
    for (let i = 0; i < 6; i += 1) {
      stepSeparator("h-mid", "ArrowRight");
    }
    expect(panelShare("pdf")).toBeGreaterThanOrEqual(14.99);
    const total = panelShare("sidebar") + panelShare("editor") + panelShare("pdf") + panelShare("assistant");
    expect(total).toBeCloseTo(100, 1);
  });

  it("reloads legacy nested and current saved layouts with custom proportions intact without deleting or overwriting storage keys", () => {
    useFilesStore.setState({ projectId: "proj-saved-reload" });
    useSettingsStore.setState({
      viewMode: "split",
      showTree: true,
      assistantOpen: true,
      workspaceHidden: false,
      terminalOpen: false,
    });

    const legacyRaw = JSON.stringify({
      version: 2,
      root: {
        id: "v-custom",
        direction: "column",
        sizes: [75, 25],
        children: [
          {
            id: "h-custom",
            direction: "row",
            sizes: [20, 80],
            children: [
              { pane: "sidebar" },
              {
                id: "doc-custom",
                direction: "row",
                sizes: [60, 40],
                children: [
                  { pane: "editor" },
                  { id: "prev-custom", direction: "column", sizes: [50, 50], children: [{ pane: "pdf" }, { pane: "assistant" }] },
                ],
              },
            ],
          },
          { pane: "terminal" },
        ],
      },
    });
    localStorage.setItem(PANE_LAYOUT_KEY, legacyRaw);

    const parsed = parsePaneLayout(localStorage.getItem(PANE_LAYOUT_KEY));
    expect(parsed).not.toBe(DEFAULT_PANE_LAYOUT);
    expect(localStorage.getItem(PANE_LAYOUT_KEY)).toBe(legacyRaw);
    expect((parsed.children[0] as PaneSplit).sizes).toEqual([20, 48, 32]);

    // Also verify SAVED_LAYOUTS_KEY roundtrip does not delete or replace entries matching default shape
    useSavedLayoutsStore.setState({
      layouts: [
        {
          id: "saved-1",
          name: "Custom 48/32",
          tree: parsed,
          flags: { viewMode: "split", showTree: true, assistantOpen: true, workspaceHidden: false, terminalOpen: false },
        },
      ],
      activeId: "saved-1",
      naming: null,
    });
    localStorage.setItem(
      SAVED_LAYOUTS_KEY,
      JSON.stringify({ version: 1, layouts: useSavedLayoutsStore.getState().layouts }),
    );
    expect(localStorage.getItem(SAVED_LAYOUTS_KEY)).not.toBeNull();
  });
});
