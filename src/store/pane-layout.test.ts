// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PANE_LAYOUT,
  PANE_LAYOUT_KEY,
  insertAtEdge,
  isDefaultPaneLayout,
  layoutKey,
  moveChanges,
  movePane,
  movePaneToEdge,
  nodeShown,
  normalizeSizes,
  panelIdOf,
  paneLayoutIsDefault,
  paneSide,
  paneTreeFrom,
  parsePaneLayout,
  removePane,
  renderedChildren,
  reportSplitSizes,
  resetPaneLayout,
  separatorIdAfter,
  splitsOf,
  storageOrder,
  swapEditorAndPreview,
  swapPanes,
  usePaneLayoutStore,
  withLiveSizes,
  type PaneNode,
  type PaneShown,
  type PaneSplit,
} from "./pane-layout";

const DEFAULT_KEY = "column(row(sidebar,editor,column(pdf,assistant)),terminal)";
const ALL_SHOWN: PaneShown = { sidebar: true, editor: true, pdf: true, terminal: true, assistant: true };

function key(node: PaneNode): string {
  return layoutKey(node);
}

function sizesAddUp(node: PaneNode): void {
  if ("pane" in node) return;
  expect(node.sizes).toHaveLength(node.children.length);
  expect(node.sizes.reduce((sum, size) => sum + size, 0)).toBeCloseTo(100, 1);
  for (const child of node.children) sizesAddUp(child);
}

function noCollinearNesting(node: PaneNode): void {
  if ("pane" in node) return;
  for (const child of node.children) {
    if (!("pane" in child)) {
      expect(child.direction).not.toBe(node.direction);
      noCollinearNesting(child);
    }
  }
}

function parentSplitOf(layout: PaneSplit, pane: string): PaneSplit | undefined {
  return splitsOf(layout).find((node) => node.children.some((child) => "pane" in child && child.pane === pane));
}

function band(layout: PaneSplit): PaneSplit {
  return layout.children[0] as PaneSplit;
}

beforeEach(() => {
  localStorage.clear();
  usePaneLayoutStore.setState({ layout: DEFAULT_PANE_LAYOUT });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("default layout", () => {
  it("is today's flattened arrangement with no collinear nested splits", () => {
    expect(key(DEFAULT_PANE_LAYOUT)).toBe(DEFAULT_KEY);
    expect(isDefaultPaneLayout(DEFAULT_PANE_LAYOUT)).toBe(true);
    sizesAddUp(DEFAULT_PANE_LAYOUT);
    noCollinearNesting(DEFAULT_PANE_LAYOUT);
  });

  it("keeps the released group, panel and separator ids", () => {
    const horizontal = band(DEFAULT_PANE_LAYOUT);
    const preview = horizontal.children[2] as PaneSplit;
    expect(splitsOf(DEFAULT_PANE_LAYOUT).map((node) => node.id)).toEqual(["vertical", "horizontal", "preview"]);
    expect([panelIdOf(horizontal), panelIdOf(preview)]).toEqual(["content-band", "preview"]);
    expect(storageOrder(horizontal.children.map(panelIdOf))).toEqual(["sidebar", "editor", "preview"]);
    expect(storageOrder(["terminal", "content-band"])).toEqual(["content-band", "terminal"]);
    expect(storageOrder(["pdf", "editor"])).toEqual(["editor", "pdf"]);
    expect(separatorIdAfter(DEFAULT_PANE_LAYOUT, horizontal)).toBe("v-terminal");
    expect(separatorIdAfter(horizontal, horizontal.children[0] as PaneNode)).toBe("h-tree");
    expect(separatorIdAfter(horizontal, horizontal.children[1] as PaneNode)).toBe("sep-editor-preview");
    expect(separatorIdAfter(preview, preview.children[0] as PaneNode)).toBe("sep-pdf-assistant");
  });

  it("gives a split made by a move the smallest free short id and keeps the ids of splits that survive", () => {
    const stacked = movePane(DEFAULT_PANE_LAYOUT, "terminal", { kind: "pane", pane: "pdf", side: "bottom" });
    expect(splitsOf(stacked).map((node) => node.id)).toEqual(["horizontal", "preview"]);
    const stack = parentSplitOf(stacked, "terminal") as PaneSplit;
    expect(panelIdOf(stack)).toBe("preview");
    expect(separatorIdAfter(stack, stack.children[0] as PaneNode)).toBe("sep-pdf-terminal");
    const second = movePane(stacked, "assistant", { kind: "pane", pane: "editor", side: "bottom" });
    expect(splitsOf(second).map((node) => node.id)).toEqual(["horizontal", "s1", "preview"]);
    const back = movePane(second, "terminal", { kind: "edge", side: "bottom" });
    expect(splitsOf(back).map((node) => node.id)).toEqual(["s2", "horizontal", "s1"]);
  });

  it("keeps the default ids when a move ends in the default arrangement", () => {
    const moved = movePane(DEFAULT_PANE_LAYOUT, "terminal", { kind: "pane", pane: "pdf", side: "bottom" });
    usePaneLayoutStore.getState().setLayout(moved);
    usePaneLayoutStore.getState().move("terminal", { kind: "edge", side: "bottom" });
    expect(usePaneLayoutStore.getState().layout).toBe(DEFAULT_PANE_LAYOUT);
  });

  it("orders panels for storage the same way whatever their order on screen", () => {
    const reordered = movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "sidebar", side: "right" });
    const horizontal = band(reordered);
    expect(horizontal.id).toBe("horizontal");
    expect(horizontal.children.map(panelIdOf)).toEqual(["sidebar", "assistant", "editor", "pdf"]);
    expect(storageOrder(horizontal.children.map(panelIdOf))).toEqual(["sidebar", "editor", "pdf", "assistant"]);
    expect(separatorIdAfter(horizontal, horizontal.children[0] as PaneNode)).toBe("sep-sidebar-assistant");
  });
});

describe("moving a pane", () => {
  it.each([
    ["assistant", "editor", "left", "column(row(sidebar,assistant,editor,pdf),terminal)"],
    ["assistant", "pdf", "right", "column(row(sidebar,editor,pdf,assistant),terminal)"],
    ["terminal", "pdf", "bottom", "row(sidebar,editor,column(pdf,terminal,assistant))"],
    ["terminal", "editor", "top", "row(sidebar,column(terminal,editor),column(pdf,assistant))"],
    ["assistant", "sidebar", "right", "column(row(sidebar,assistant,editor,pdf),terminal)"],
    ["editor", "assistant", "top", "column(row(sidebar,column(pdf,editor,assistant)),terminal)"],
    ["assistant", "terminal", "left", "column(row(sidebar,editor,pdf),row(assistant,terminal))"],
  ] as const)("puts %s beside %s on the %s without collinear nesting", (pane, target, side, expected) => {
    const moved = movePane(DEFAULT_PANE_LAYOUT, pane, { kind: "pane", pane: target, side });
    expect(key(moved)).toBe(expected);
    sizesAddUp(moved);
    noCollinearNesting(moved);
  });

  it.each([
    ["assistant", "left", "column(row(sidebar,assistant,editor,pdf),terminal)"],
    ["assistant", "right", "row(column(row(sidebar,editor,pdf),terminal),assistant)"],
    ["assistant", "bottom", "column(row(sidebar,editor,pdf),terminal,assistant)"],
    ["terminal", "top", "column(terminal,row(sidebar,editor,column(pdf,assistant)))"],
    ["terminal", "bottom", DEFAULT_KEY],
  ] as const)("puts %s along the %s window edge without collinear nesting", (pane, side, expected) => {
    const moved = movePane(DEFAULT_PANE_LAYOUT, pane, { kind: "edge", side });
    expect(key(moved)).toBe(expected);
    sizesAddUp(moved);
    noCollinearNesting(moved);
  });

  it("gives an edge pane a quarter and keeps the rest in proportion", () => {
    const moved = movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "edge", side: "bottom" });
    expect(moved.sizes).toEqual([54, 21, 25]);
    const wrapped = insertAtEdge({ pane: "editor" }, "left", { pane: "pdf" });
    expect(wrapped.sizes).toEqual([25, 75]);
  });

  it("splits the target's share in half and flattens into the parent row", () => {
    const moved = movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "pdf", side: "right" });
    expect(band(moved).sizes).toEqual([20, 40, 20, 20]);
  });

  it("reorders inside the same split without breaking it up", () => {
    const withoutAssistant = removePane(DEFAULT_PANE_LAYOUT, "assistant") as PaneSplit;
    const swapped = movePane(withoutAssistant, "editor", { kind: "pane", pane: "pdf", side: "right" });
    expect(key(swapped)).toBe("column(row(sidebar,pdf,editor),terminal)");
    const back = movePane(swapped, "editor", { kind: "pane", pane: "pdf", side: "left" });
    expect(key(back)).toBe(key(withoutAssistant));
    expect(movePane(withoutAssistant, "editor", { kind: "pane", pane: "pdf", side: "left" })).toBe(
      withoutAssistant,
    );
  });

  it("stacks two siblings in place and flattens into the existing column", () => {
    const stacked = movePane(DEFAULT_PANE_LAYOUT, "editor", { kind: "pane", pane: "pdf", side: "top" });
    expect(key(stacked)).toBe("column(row(sidebar,column(editor,pdf,assistant)),terminal)");
    const document = band(stacked).children[1] as PaneSplit;
    expect([document.id, panelIdOf(document)]).toEqual(["preview", "preview"]);
  });

  it("tells whether a move would change the arrangement", () => {
    expect(moveChanges(DEFAULT_PANE_LAYOUT, "terminal", { kind: "edge", side: "bottom" })).toBe(false);
    expect(moveChanges(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "pdf", side: "bottom" })).toBe(false);
    expect(moveChanges(DEFAULT_PANE_LAYOUT, "editor", { kind: "edge", side: "top" })).toBe(true);
  });

  it("ignores drops on the pane itself or on unknown panes", () => {
    expect(movePane(DEFAULT_PANE_LAYOUT, "editor", { kind: "pane", pane: "editor", side: "left" })).toBe(
      DEFAULT_PANE_LAYOUT,
    );
    const noEditor = removePane(DEFAULT_PANE_LAYOUT, "editor") as PaneSplit;
    expect(movePane(noEditor, "editor", { kind: "edge", side: "left" })).toBe(noEditor);
    expect(movePane(noEditor, "pdf", { kind: "pane", pane: "editor", side: "left" })).toBe(noEditor);
  });

  it("collapses a split left with one pane and renormalizes what stays", () => {
    const rest = removePane(DEFAULT_PANE_LAYOUT, "pdf") as PaneSplit;
    expect(key(rest)).toBe("column(row(sidebar,editor,assistant),terminal)");
    sizesAddUp(rest);
    const alone = removePane({ id: "s1", direction: "row", children: [{ pane: "editor" }], sizes: [100] }, "editor");
    expect(alone).toBeNull();
  });

  it("refuses to move, swap, or dislodge the sidebar from the left", () => {
    for (const side of ["left", "right", "top", "bottom"] as const) {
      expect(movePane(DEFAULT_PANE_LAYOUT, "sidebar", { kind: "edge", side })).toBe(DEFAULT_PANE_LAYOUT);
      expect(moveChanges(DEFAULT_PANE_LAYOUT, "sidebar", { kind: "edge", side })).toBe(false);
    }
    expect(movePane(DEFAULT_PANE_LAYOUT, "sidebar", { kind: "pane", pane: "assistant", side: "right" })).toBe(
      DEFAULT_PANE_LAYOUT,
    );
    for (const side of ["left", "top", "bottom"] as const) {
      expect(movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "sidebar", side })).toBe(
        DEFAULT_PANE_LAYOUT,
      );
      expect(moveChanges(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "sidebar", side })).toBe(false);
    }
    expect(swapPanes(DEFAULT_PANE_LAYOUT, "sidebar", "terminal")).toBe(DEFAULT_PANE_LAYOUT);
    expect(swapPanes(DEFAULT_PANE_LAYOUT, "assistant", "sidebar")).toBe(DEFAULT_PANE_LAYOUT);
  });

  it("swaps two movable panes in place", () => {
    expect(key(swapPanes(DEFAULT_PANE_LAYOUT, "editor", "pdf"))).toBe(
      "column(row(sidebar,pdf,column(editor,assistant)),terminal)",
    );
    expect(key(swapPanes(DEFAULT_PANE_LAYOUT, "assistant", "terminal"))).toBe(
      "column(row(sidebar,editor,column(pdf,terminal)),assistant)",
    );
  });
});

describe("reading a saved layout", () => {
  it("falls back to the default for missing or broken values", () => {
    for (const raw of [null, "", "nope", "null", "[]", "42", '{"direction":"diagonal","children":[]}']) {
      expect(parsePaneLayout(raw)).toBe(DEFAULT_PANE_LAYOUT);
    }
  });

  it("keeps a valid tree with its ids and version", () => {
    const moved = movePane(DEFAULT_PANE_LAYOUT, "terminal", { kind: "pane", pane: "pdf", side: "bottom" });
    expect(parsePaneLayout(JSON.stringify({ version: 2, root: moved }))).toEqual(moved);
  });

  it("falls back to the default for a version it does not know", () => {
    const moved = movePane(DEFAULT_PANE_LAYOUT, "terminal", { kind: "edge", side: "top" });
    expect(parsePaneLayout(JSON.stringify({ version: 3, root: moved }))).toBe(DEFAULT_PANE_LAYOUT);
    expect(parsePaneLayout(JSON.stringify({ version: 2 }))).toBe(DEFAULT_PANE_LAYOUT);
  });

  it("reads a tree saved without a version, flattens collinear nesting, and gives released ids to matching splits", () => {
    const legacy = {
      direction: "row",
      sizes: [20, 52, 28],
      children: [
        { pane: "sidebar" },
        { direction: "row", sizes: [50, 50], children: [{ pane: "editor" }, { direction: "column", sizes: [60, 40], children: [{ pane: "pdf" }, { pane: "terminal" }] }] },
        { pane: "assistant" },
      ],
    };
    const layout = parsePaneLayout(JSON.stringify(legacy));
    expect(key(layout)).toBe("row(sidebar,editor,column(pdf,terminal),assistant)");
    expect(layout.sizes).toEqual([20, 26, 26, 28]);
    noCollinearNesting(layout);
    const stacked = parsePaneLayout(
      JSON.stringify({
        direction: "column",
        children: [
          { direction: "row", children: [{ pane: "sidebar" }, { direction: "column", children: [{ pane: "editor" }, { pane: "pdf" }] }, { pane: "assistant" }] },
          { pane: "terminal" },
        ],
      }),
    );
    expect(splitsOf(stacked).map((node) => node.id)).toEqual(["vertical", "horizontal", "document"]);
  });

  it("replaces missing, repeated or unsafe split ids and pins sidebar to the left", () => {
    const tree = {
      id: "same",
      direction: "row",
      children: [
        { pane: "sidebar" },
        { id: "same", direction: "column", children: [{ pane: "editor" }, { pane: "pdf" }] },
        { id: "editor", direction: "column", children: [{ pane: "assistant" }, { pane: "terminal" }] },
      ],
    };
    expect(splitsOf(paneTreeFrom(tree) as PaneSplit).map((node) => node.id)).toEqual(["same", "s1", "s2"]);
    expect(paneTreeFrom("junk")).toBeNull();

    const movedSidebarRight = {
      version: 2,
      root: {
        id: "vertical",
        direction: "column",
        sizes: [72, 28],
        children: [
          {
            id: "horizontal",
            direction: "row",
            sizes: [52, 28, 20],
            children: [
              { id: "document", direction: "row", sizes: [50, 50], children: [{ pane: "editor" }, { pane: "pdf" }] },
              { pane: "assistant" },
              { pane: "sidebar" },
            ],
          },
          { pane: "terminal" },
        ],
      },
    };
    expect(key(parsePaneLayout(JSON.stringify(movedSidebarRight)))).toBe(
      "column(row(sidebar,editor,pdf,assistant),terminal)",
    );

    const assistantLeftOfSidebar = {
      version: 2,
      root: {
        id: "s1",
        direction: "row",
        sizes: [25, 75],
        children: [
          { pane: "assistant" },
          {
            id: "vertical",
            direction: "column",
            sizes: [72, 28],
            children: [
              {
                id: "horizontal",
                direction: "row",
                sizes: [25, 75],
                children: [
                  { pane: "sidebar" },
                  { id: "document", direction: "row", sizes: [50, 50], children: [{ pane: "editor" }, { pane: "pdf" }] },
                ],
              },
              { pane: "terminal" },
            ],
          },
        ],
      },
    };
    const normalized = parsePaneLayout(JSON.stringify(assistantLeftOfSidebar));
    expect(key(normalized)).toBe("row(sidebar,assistant,column(row(editor,pdf),terminal))");
  });

  it("drops unknown and repeated panes and adds the missing ones where they normally go", () => {
    const raw = JSON.stringify({
      direction: "row",
      children: [{ pane: "editor" }, { pane: "pdf" }, { pane: "pdf" }, { pane: "outline" }, "junk"],
      sizes: [1, 1, 1, 1, 1],
    });
    const layout = parsePaneLayout(raw);
    expect(key(layout)).toBe(DEFAULT_KEY);
    // Reading never hands back the default object in place of what was stored.
    expect(layout).not.toBe(DEFAULT_PANE_LAYOUT);

    const partial = parsePaneLayout(
      JSON.stringify({ direction: "column", children: [{ pane: "assistant" }, { pane: "terminal" }], sizes: [60, 40] }),
    );
    expect(key(partial)).toBe("column(row(sidebar,editor,pdf,assistant),terminal)");
    sizesAddUp(partial);
  });

  it("repairs bad sizes and collapses splits with one child", () => {
    const raw = JSON.stringify({
      direction: "column",
      sizes: ["a"],
      children: [
        {
          direction: "row",
          sizes: [-1, 2, 3],
          children: [{ pane: "sidebar" }, { direction: "row", children: [{ pane: "editor" }], sizes: [] }, { pane: "pdf" }],
        },
        { direction: "row", children: [], sizes: [] },
        { pane: "assistant" },
        { pane: "terminal" },
      ],
    });
    const layout = parsePaneLayout(raw);
    expect(key(layout)).toBe("column(row(sidebar,editor,pdf),assistant,terminal)");
    sizesAddUp(layout);
    expect(normalizeSizes([1, 3], 2)).toEqual([25, 75]);
    expect(normalizeSizes([1], 2)).toEqual([50, 50]);
  });

  it("places missing panes beside whatever is left", () => {
    expect(key(parsePaneLayout(JSON.stringify({ pane: "sidebar" })))).toBe(
      "column(row(sidebar,editor,column(pdf,assistant)),terminal)",
    );
    expect(key(parsePaneLayout(JSON.stringify({ pane: "terminal" })))).toBe(
      "row(sidebar,terminal,editor,column(pdf,assistant))",
    );
  });
});

describe("what shows on screen", () => {
  it("renders only the panes that are open, the terminal included", () => {
    const shown: PaneShown = { ...ALL_SHOWN, terminal: false, assistant: false };
    expect(renderedChildren(DEFAULT_PANE_LAYOUT, shown).map(panelIdOf)).toEqual(["content-band"]);
    expect(renderedChildren(band(DEFAULT_PANE_LAYOUT), shown).map(panelIdOf)).toEqual(["sidebar", "editor", "preview"]);
  });

  it("hides a split whose panes are all hidden", () => {
    const moved = movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "pane", pane: "terminal", side: "left" });
    const stack = parentSplitOf(moved, "assistant") as PaneSplit;
    const closed: PaneShown = { ...ALL_SHOWN, terminal: false, assistant: false };
    expect(nodeShown(stack, closed)).toBe(false);
    expect(nodeShown(stack, { ...closed, terminal: true })).toBe(true);
    expect(renderedChildren(moved, closed).map(panelIdOf)).toEqual(["content-band"]);
  });

  it("tells which side of the document the assistant sits on", () => {
    expect(paneSide(DEFAULT_PANE_LAYOUT, "assistant")).toBe("right");
    const movedLeft = movePane(DEFAULT_PANE_LAYOUT, "assistant", { kind: "edge", side: "left" });
    expect(paneSide(movedLeft, "assistant")).toBe("left");
    expect(paneSide(removePane(DEFAULT_PANE_LAYOUT, "assistant") as PaneSplit, "assistant")).toBe("right");
  });
});

describe("pane layout store", () => {
  it("saves a moved layout with its version and forgets it when the layout is back to default", () => {
    movePaneToEdge("assistant", "left");
    expect(paneLayoutIsDefault()).toBe(false);
    expect(JSON.parse(localStorage.getItem(PANE_LAYOUT_KEY) ?? "null")).toEqual({
      version: 2,
      root: usePaneLayoutStore.getState().layout,
    });
    expect(parsePaneLayout(localStorage.getItem(PANE_LAYOUT_KEY))).toEqual(usePaneLayoutStore.getState().layout);
    resetPaneLayout();
    expect(usePaneLayoutStore.getState().layout).toBe(DEFAULT_PANE_LAYOUT);
    expect(localStorage.getItem(PANE_LAYOUT_KEY)).toBeNull();
  });

  it("swaps the editor and the preview and skips changes that keep the layout", () => {
    swapEditorAndPreview();
    expect(key(usePaneLayoutStore.getState().layout)).toBe(
      "column(row(sidebar,pdf,column(editor,assistant)),terminal)",
    );
    const before = usePaneLayoutStore.getState().layout;
    usePaneLayoutStore.getState().setLayout(before);
    expect(usePaneLayoutStore.getState().layout).toBe(before);
    swapEditorAndPreview();
    expect(usePaneLayoutStore.getState().layout).toBe(DEFAULT_PANE_LAYOUT);
  });

  it("keeps working in memory when storage refuses writes", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    movePaneToEdge("terminal", "top");
    expect(key(usePaneLayoutStore.getState().layout)).toBe(
      "column(terminal,row(sidebar,editor,column(pdf,assistant)))",
    );
    resetPaneLayout();
    expect(usePaneLayoutStore.getState().layout).toBe(DEFAULT_PANE_LAYOUT);
  });

  it("starts the moved panes from the sizes on screen and leaves the store alone for a move that changes nothing", () => {
    reportSplitSizes("horizontal", { sidebar: 30, editor: 49, preview: 21 });
    const before = usePaneLayoutStore.getState().layout;
    usePaneLayoutStore.getState().move("terminal", { kind: "edge", side: "bottom" });
    expect(usePaneLayoutStore.getState().layout).toBe(before);
    usePaneLayoutStore.getState().move("terminal", { kind: "pane", pane: "pdf", side: "bottom" });
    const moved = usePaneLayoutStore.getState().layout;
    expect(moved.sizes).toEqual([30, 49, 21]);
    reportSplitSizes("horizontal", null);
  });

  it("scales sizes on screen into the share the visible panes hold", () => {
    reportSplitSizes("horizontal", { sidebar: 40, editor: 30, preview: 30 });
    const sized = withLiveSizes(DEFAULT_PANE_LAYOUT);
    expect(band(sized).sizes).toEqual([40, 30, 30]);
    reportSplitSizes("vertical", { "content-band": 100 });
    expect(withLiveSizes(DEFAULT_PANE_LAYOUT).sizes).toEqual([72, 28]);
    reportSplitSizes("horizontal", { stale: 100 });
    expect(band(withLiveSizes(DEFAULT_PANE_LAYOUT)).sizes).toEqual([20, 40, 40]);
    reportSplitSizes("horizontal", null);
    reportSplitSizes("vertical", null);
  });

  it("starts from the saved layout and keeps a legacy sidebar move pinned to the left", async () => {
    const moved = movePane(DEFAULT_PANE_LAYOUT, "terminal", { kind: "edge", side: "right" });
    localStorage.setItem(PANE_LAYOUT_KEY, JSON.stringify({ version: 2, root: moved }));
    vi.resetModules();
    let fresh = await import("./pane-layout");
    expect(fresh.layoutKey(fresh.usePaneLayoutStore.getState().layout)).toBe(key(moved));

    const legacyMovedSidebar = {
      version: 2,
      root: {
        id: "vertical",
        direction: "column",
        sizes: [72, 28],
        children: [
          {
            id: "horizontal",
            direction: "row",
            sizes: [52, 28, 20],
            children: [
              { id: "document", direction: "row", sizes: [50, 50], children: [{ pane: "editor" }, { pane: "pdf" }] },
              { pane: "assistant" },
              { pane: "sidebar" },
            ],
          },
          { pane: "terminal" },
        ],
      },
    };
    localStorage.setItem(PANE_LAYOUT_KEY, JSON.stringify(legacyMovedSidebar));
    vi.resetModules();
    fresh = await import("./pane-layout");
    expect(fresh.layoutKey(fresh.usePaneLayoutStore.getState().layout)).toBe(
      "column(row(sidebar,editor,pdf,assistant),terminal)",
    );
    expect(localStorage.getItem(PANE_LAYOUT_KEY)).not.toBeNull();
  });

  it("keeps a saved layout that matches the default shape (both flat and legacy nested), preserving sizes, ids and storage key", async () => {
    const savedFlat = {
      version: 2,
      root: {
        id: "s1",
        direction: "column",
        sizes: [61.5, 38.5],
        children: [
          {
            id: "s2",
            direction: "row",
            sizes: [18.25, 51.83, 29.92],
            children: [
              { pane: "sidebar" },
              { pane: "editor" },
              { id: "s3", direction: "column", sizes: [71.2, 28.8], children: [{ pane: "pdf" }, { pane: "assistant" }] },
            ],
          },
          { pane: "terminal" },
        ],
      },
    };
    localStorage.setItem(PANE_LAYOUT_KEY, JSON.stringify(savedFlat));
    vi.resetModules();
    let fresh = await import("./pane-layout");
    let layout = fresh.usePaneLayoutStore.getState().layout;
    expect(fresh.layoutKey(layout)).toBe(DEFAULT_KEY);
    expect(layout).not.toBe(fresh.DEFAULT_PANE_LAYOUT);
    expect(layout).toEqual(savedFlat.root);
    expect(splitsOf(layout).map((node) => node.id)).toEqual(["s1", "s2", "s3"]);
    expect(localStorage.getItem(PANE_LAYOUT_KEY)).toBe(JSON.stringify(savedFlat));

    // Also verify legacy nested v2 layout whose flattened shape equals DEFAULT_KEY keeps its storage key & proportional sizes
    const legacyNested = {
      version: 2,
      root: {
        id: "s1",
        direction: "column",
        sizes: [61.5, 38.5],
        children: [
          {
            id: "s2",
            direction: "row",
            sizes: [18.25, 81.75],
            children: [
              { pane: "sidebar" },
              {
                id: "s3",
                direction: "row",
                sizes: [63.4, 36.6],
                children: [
                  { pane: "editor" },
                  { id: "s4", direction: "column", sizes: [71.2, 28.8], children: [{ pane: "pdf" }, { pane: "assistant" }] },
                ],
              },
            ],
          },
          { pane: "terminal" },
        ],
      },
    };
    localStorage.setItem(PANE_LAYOUT_KEY, JSON.stringify(legacyNested));
    vi.resetModules();
    fresh = await import("./pane-layout");
    layout = fresh.usePaneLayoutStore.getState().layout;
    expect(fresh.layoutKey(layout)).toBe(DEFAULT_KEY);
    expect(layout).not.toBe(fresh.DEFAULT_PANE_LAYOUT);
    expect((layout.children[0] as PaneSplit).sizes).toEqual([18.25, 51.83, 29.921]);
    expect(localStorage.getItem(PANE_LAYOUT_KEY)).toBe(JSON.stringify(legacyNested));
  });

  it("starts from the default when there is nothing to read", async () => {
    vi.resetModules();
    let fresh = await import("./pane-layout");
    expect(fresh.usePaneLayoutStore.getState().layout).toBe(fresh.DEFAULT_PANE_LAYOUT);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.resetModules();
    fresh = await import("./pane-layout");
    expect(fresh.usePaneLayoutStore.getState().layout).toBe(fresh.DEFAULT_PANE_LAYOUT);
  });
});
