// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { createRef, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PANE_LAYOUT, movePane, type PaneId, type PaneShown, type PaneSplit } from "@/store/pane-layout";
import { PaneTreeGroup, PaneTreeProvider, type PaneTreeConfig } from "./PaneTree";

vi.mock("react-resizable-panels", () => ({
  useDefaultLayout: () => ({ defaultLayout: undefined, onLayoutChanged: () => undefined }),
  Group: ({
    children,
    orientation,
    elementRef,
  }: {
    children?: ReactNode;
    orientation: string;
    elementRef?: (element: HTMLDivElement | null) => void;
  }) => (
    <div ref={elementRef} data-group="" data-orientation={orientation}>
      {children}
    </div>
  ),
  Panel: ({
    children,
    id,
    minSize,
    maxSize,
    collapsible,
    defaultSize,
    groupResizeBehavior,
    className,
  }: {
    children?: ReactNode;
    id: string;
    minSize?: string;
    maxSize?: string;
    collapsible?: boolean;
    defaultSize?: string;
    groupResizeBehavior?: string;
    className?: string;
  }) => (
    <div
      data-panel=""
      id={id}
      data-min={minSize}
      data-max={maxSize}
      data-collapsible={String(collapsible)}
      data-size={defaultSize ?? ""}
      data-behavior={groupResizeBehavior ?? ""}
      data-class={className}
    >
      {children}
    </div>
  ),
  Separator: ({ id }: { id: string }) => <div data-separator="" id={id} />,
}));

const ALL: PaneShown = { sidebar: true, editor: true, pdf: true, terminal: true, assistant: true };

function hosts(): Record<PaneId, HTMLElement> {
  return {
    sidebar: document.createElement("div"),
    editor: document.createElement("div"),
    pdf: document.createElement("div"),
    terminal: document.createElement("div"),
    assistant: document.createElement("div"),
  };
}

function config(overrides: Partial<PaneTreeConfig> = {}): PaneTreeConfig {
  return {
    projectId: "p1",
    shown: ALL,
    workspaceHidden: false,
    appFontSize: 16,
    hosts: hosts(),
    separatorHitArea: { coarse: 36, fine: 16 },
    rootRef: createRef<HTMLDivElement>(),
    onAssistantDismiss: () => undefined,
    onTerminalDismiss: () => undefined,
    ...overrides,
  };
}

function renderTree(layout: PaneSplit, overrides: Partial<PaneTreeConfig> = {}) {
  return render(
    <PaneTreeProvider value={config(overrides)}>
      <PaneTreeGroup node={layout} root />
    </PaneTreeProvider>,
  );
}

function panel(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`${id} is not rendered`);
  return element;
}

function separators(): string[] {
  return [...document.querySelectorAll("[data-separator]")].map((element) => element.id);
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("PaneTreeGroup", () => {
  it("needs a provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<PaneTreeGroup node={DEFAULT_PANE_LAYOUT} root />)).toThrow();
  });

  it("gives the default panels their sizes and limits and lets the document take the rest", () => {
    renderTree(DEFAULT_PANE_LAYOUT);
    expect(panel("sidebar").dataset).toMatchObject({ min: "266px", max: "65%", size: "15%", behavior: "preserve-pixel-size" });
    expect(panel("assistant").dataset).toMatchObject({ min: "15%", max: "85%", collapsible: "true", size: "45%" });
    expect(panel("editorpdf").dataset).toMatchObject({ size: "", behavior: "" });
    expect(panel("editor").dataset).toMatchObject({ min: "15%", size: "" });
    expect(panel("preview").dataset).toMatchObject({ min: "8%", size: "50%" });
    expect(panel("pdf").dataset).toMatchObject({ min: "15%", size: "" });
    expect(panel("content-band").dataset).toMatchObject({ min: "25%", size: "" });
    expect(panel("terminal").dataset).toMatchObject({ min: "10%", collapsible: "true", size: "28%" });
    expect(separators()).toEqual(["h-tree", "sep-editor-preview", "sep-pdf-assistant", "v-terminal"]);
    expect(panel("content-band").parentElement?.dataset.orientation).toBe("vertical");
    expect(panel("preview").parentElement?.dataset.orientation).toBe("horizontal");
    expect(panel("pdf").parentElement?.dataset.orientation).toBe("vertical");
  });

  it("opens the terminal at the height the project remembers", () => {
    localStorage.setItem("simpleafy.panel-expand-sizes.simpleafy.workspace.p1.vertical", JSON.stringify({ terminal: 40 }));
    renderTree(DEFAULT_PANE_LAYOUT);
    expect(panel("terminal").dataset.size).toBe("40%");
  });

  it("leaves the closed terminal and its separator out", () => {
    renderTree(DEFAULT_PANE_LAYOUT, { shown: { ...ALL, terminal: false } });
    expect(document.getElementById("terminal")).toBeNull();
    expect(separators()).toEqual(["h-tree", "sep-editor-preview", "sep-pdf-assistant"]);
  });

  it("keeps the sidebar pinned as a left row pane and ignores stacking onto it", () => {
    const attempted = movePane(DEFAULT_PANE_LAYOUT, "terminal", { kind: "pane", pane: "sidebar", side: "bottom" });
    expect(attempted).toBe(DEFAULT_PANE_LAYOUT);
    renderTree(attempted);
    expect(panel("sidebar").dataset).toMatchObject({ min: "266px", max: "65%", behavior: "preserve-pixel-size" });
  });

  it("starts the assistant stacked under the preview, collapsible and sized from the tree's share", () => {
    renderTree(DEFAULT_PANE_LAYOUT);
    expect(panel("assistant").dataset).toMatchObject({ min: "15%", max: "85%", collapsible: "true", size: "45%" });
    expect(panel("pdf").parentElement?.dataset.orientation).toBe("vertical");
    expect(panel("assistant").parentElement).toBe(panel("pdf").parentElement);
  });

  it("applies the same small horizontal minimum to standalone assistant and assistant-with-PDF column", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe(target: Element) {
          this.callback([{ target, contentRect: { width: 1200, height: 800 } } as unknown as ResizeObserverEntry], this as never);
        }
        disconnect() {}
      },
    );
    const expectedMin = (120 / 1188) * 100;

    const besideTerminal = movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "terminal", side: "right" });
    const standalone = renderTree(besideTerminal);
    const standaloneMin = Number.parseFloat(panel("assistant").dataset.min ?? "");
    expect(standaloneMin).toBeCloseTo(expectedMin, 3);
    expect(panel("assistant").dataset.collapsible).toBe("true");
    expect(panel("assistant").dataset.size).toBe("50%");
    standalone.unmount();

    const stacked = renderTree(DEFAULT_PANE_LAYOUT);
    const pdfColumn = panel("pdf").parentElement?.parentElement as HTMLElement;
    expect(Number.parseFloat(pdfColumn.dataset.min ?? "")).toBeCloseTo(expectedMin, 3);
    expect(Number.parseFloat(pdfColumn.dataset.min ?? "")).toBeCloseTo(standaloneMin, 3);
    expect(Number.parseFloat(panel("sidebar").dataset.size ?? "")).toBeCloseTo((266 / 1188) * 100, 3);
    stacked.unmount();
  });

  it("lets a pane that is alone in its group take the whole group", () => {
    const paired = movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "terminal", side: "right" });
    renderTree(paired, { shown: { ...ALL, terminal: false } });
    expect(panel("assistant").dataset).toMatchObject({ max: "100%", size: "" });
    expect(document.getElementById("terminal")).toBeNull();
  });

  it("applies floating card chrome only to leaf work panels and recesses the sidebar without old assistant borders", () => {
    renderTree(DEFAULT_PANE_LAYOUT);
    for (const id of ["editor", "pdf", "assistant", "terminal"]) {
      expect(panel(id).dataset.class).toContain("workspace-card");
    }
    expect(panel("sidebar").dataset.class).toContain("bg-[var(--workspace-shell)]");
    expect(panel("sidebar").dataset.class).not.toContain("workspace-card");
    for (const groupId of ["editorpdf", "preview", "content-band"]) {
      expect(panel(groupId).dataset.class).not.toContain("workspace-card");
    }
    expect(panel("assistant").dataset.class).not.toMatch(/\bborder-(t|b|l|r|x|y)\b/);
  });

  it("preserves a non-default saved layout tree and custom proportions across view toggles", () => {
    const customTree: PaneSplit = {
      id: "vertical",
      direction: "column",
      sizes: [82, 18],
      children: [
        {
          id: "horizontal",
          direction: "row",
          sizes: [18, 82],
          children: [
            { pane: "sidebar" },
            {
              id: "document",
              direction: "row",
              sizes: [63, 37],
              children: [
                { pane: "pdf" },
                {
                  id: "editor-col",
                  direction: "column",
                  sizes: [68, 32],
                  children: [{ pane: "editor" }, { pane: "assistant" }],
                },
              ],
            },
          ],
        },
        { pane: "terminal" },
      ],
    };
    const view = renderTree(customTree);
    expect(panel("editor-col").dataset.size).toBe("37%");
    expect(panel("assistant").dataset.size).toBe("32%");
    expect(panel("terminal").dataset.size).toBe("18%");

    // Hide PDF (editor-only view), then restore split view
    view.rerender(
      <PaneTreeProvider value={config({ shown: { ...ALL, pdf: false } })}>
        <PaneTreeGroup node={customTree} root />
      </PaneTreeProvider>,
    );
    expect(document.getElementById("pdf")).toBeNull();
    expect(panel("assistant").dataset.size).toBe("32%");

    view.rerender(
      <PaneTreeProvider value={config({ shown: ALL })}>
        <PaneTreeGroup node={customTree} root />
      </PaneTreeProvider>,
    );
    expect(panel("editor-col").dataset.size).toBe("37%");
    expect(panel("assistant").dataset.size).toBe("32%");
    expect(panel("terminal").dataset.size).toBe("18%");
  });
});
