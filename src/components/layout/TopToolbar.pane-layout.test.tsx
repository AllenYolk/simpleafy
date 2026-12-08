// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isMaximized: () => Promise.resolve(false),
    onResized: () => Promise.resolve(() => {}),
    minimize: () => Promise.resolve(),
    toggleMaximize: () => Promise.resolve(),
    close: () => Promise.resolve(),
  }),
}));

import { TopToolbar } from "./TopToolbar";
import { useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { usePreviewDetachedStore } from "@/store/preview-detached";
import { DEFAULT_PANE_LAYOUT, movePaneToEdge, usePaneLayoutStore } from "@/store/pane-layout";
import { useSavedLayoutsStore } from "@/store/saved-layouts";
import { useZenStore } from "@/store/zen";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { ThemeProvider } from "@/lib/theme";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };

const toolbar = enShell.toolbar;
const saved = toolbar.savedLayouts;
const resetName = toolbar.resetPaneLayout;

async function openLayoutMenu() {
  render(
    <ThemeProvider>
      <TopToolbar />
    </ThemeProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByTestId("workspace-menu"));
  await user.click(screen.getByRole("menuitem", { name: toolbar.layout }));
  const menu = (await screen.findAllByRole("menu")).at(-1);
  if (!menu) throw new Error("layout menu did not open");
  return { user, menu };
}

beforeEach(() => {
  useZenStore.getState().end();
  usePreviewDetachedStore.setState({ projectId: null });
  usePaneLayoutStore.setState({ layout: DEFAULT_PANE_LAYOUT });
  useSavedLayoutsStore.setState({ layouts: [], activeId: null, naming: null });
  localStorage.clear();
  useFilesStore.setState({
    projectId: "p1",
    projectName: "Retrieval study",
    projectKind: "",
    projects: [],
    engine: LATEX_ENGINE,
    engineError: null,
    files: { "main.tex": { content: "\\documentclass{article}" } },
    mainDoc: "main.tex",
    activePath: "main.tex",
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useCompileStore.setState({ status: "success", pdfBytes: new Uint8Array([1]) });
  useSettingsStore.setState({ viewMode: "split", assistantOpen: false, workspaceHidden: false, showTree: true, terminalOpen: false });
});

afterEach(() => {
  usePaneLayoutStore.setState({ layout: DEFAULT_PANE_LAYOUT });
  vi.restoreAllMocks();
});

describe("Reset pane layout in the layout menu", () => {
  it("is hidden while the panes are in their default layout", async () => {
    const { menu } = await openLayoutMenu();
    expect(within(menu).queryByRole("menuitem", { name: resetName })).toBeNull();
    expect(within(menu).getAllByRole("menuitem").at(-1)).toHaveAccessibleName(toolbar.layouts.zenMode);
  });

  it("ends the menu after the panes moved and puts them back", async () => {
    movePaneToEdge("terminal", "right");
    const { menu } = await openLayoutMenu();
    const items = within(menu).getAllByRole("menuitem");
    const reset = within(menu).getByRole("menuitem", { name: resetName });
    expect(items.at(-1)).toBe(reset);
    expect(reset.querySelector("svg.lucide-rotate-ccw")).not.toBeNull();
    fireEvent.mouseEnter(reset);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(toolbar.resetPaneLayoutHint);
    fireEvent.click(reset);
    await waitFor(() => expect(usePaneLayoutStore.getState().layout).toBe(DEFAULT_PANE_LAYOUT));
  });
});

describe("Saved layouts in the layout menu", () => {
  it("omits saved layout actions from the Layout submenu without clearing stored layouts", async () => {
    useSavedLayoutsStore.getState().save("Focus");
    const { menu } = await openLayoutMenu();
    expect(within(menu).queryByTestId("layout-save")).toBeNull();
    expect(within(menu).queryByTestId("layout-manage")).toBeNull();
    expect(within(menu).queryAllByTestId("saved-layout")).toHaveLength(0);
    expect(within(menu).getByRole("menuitem", { name: toolbar.layouts.zenMode })).toBeInTheDocument();
    expect(useSavedLayoutsStore.getState().layouts.map((layout) => layout.name)).toEqual(["Focus"]);
  });

  it("still opens the naming dialog when triggered from the command palette store action", async () => {
    useSavedLayoutsStore.getState().save("Bringa");
    render(
      <ThemeProvider>
        <TopToolbar />
      </ThemeProvider>,
    );
    act(() => useSavedLayoutsStore.getState().startNaming(null));
    expect(await screen.findByRole("alert")).toHaveTextContent(saved.duplicate.replace("{{name}}", "Bringa"));
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: saved.name }), "Poke{Enter}");
    expect(useSavedLayoutsStore.getState().layouts.map((layout) => layout.name)).toEqual(["Bringa"]);
  });
});
