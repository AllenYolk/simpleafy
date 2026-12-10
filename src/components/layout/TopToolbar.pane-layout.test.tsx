// @vitest-environment jsdom

import { act, render, screen, within } from "@testing-library/react";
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

async function openWorkspaceMenu() {
  render(
    <ThemeProvider>
      <TopToolbar />
    </ThemeProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByTestId("workspace-menu"));
  const menu = await screen.findByRole("menu");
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

describe("Flattened workspace menu without Layout submenu", () => {
  it("does not render a Layout submenu or reset-pane-layout menu item even after panes moved", async () => {
    movePaneToEdge("terminal", "right");
    const { menu } = await openWorkspaceMenu();
    expect(within(menu).queryByRole("menuitem", { name: /^layout$/i })).toBeNull();
    expect(within(menu).queryByTestId("layout-reset-pane-layout")).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: toolbar.layouts.zenMode })).toBeInTheDocument();
  });
});

describe("Saved layouts in the workspace menu", () => {
  it("omits saved layout actions from the workspace menu without clearing stored layouts", async () => {
    useSavedLayoutsStore.getState().save("Focus");
    const { menu } = await openWorkspaceMenu();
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
