// @vitest-environment jsdom

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pickSavePath: vi.fn(async () => "/tmp/out.zip"),
  duplicateProject: vi.fn(async () => "p2"),
  revealInDir: vi.fn(async () => {}),
  exportCurrentPdf: vi.fn(async () => {}),
  exportCurrentImagePng: vi.fn(async () => {}),
  exportProjectZip: vi.fn(async () => {}),
  success: vi.fn(),
  notifyError: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isMaximized: () => Promise.resolve(false),
    onResized: () => Promise.resolve(() => {}),
    minimize: () => Promise.resolve(),
    toggleMaximize: () => Promise.resolve(),
    close: () => Promise.resolve(),
  }),
}));
vi.mock("@/lib/native-file-dialog", () => ({ pickSavePath: mocks.pickSavePath }));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  duplicateProject: mocks.duplicateProject,
  revealInDir: mocks.revealInDir,
}));
vi.mock("@/features/export", () => ({
  exportCurrentPdf: mocks.exportCurrentPdf,
  exportCurrentImagePng: mocks.exportCurrentImagePng,
  exportProjectZip: mocks.exportProjectZip,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: mocks.success, error: vi.fn(), info: vi.fn() },
  notifyError: mocks.notifyError,
}));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));

import { TopToolbar } from "./TopToolbar";
import { useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { usePreviewDetachedStore } from "@/store/preview-detached";
import { bindingKey, useShortcutStore } from "@/store/shortcuts";
import { ariaKeyShortcuts, keyTokens } from "@/lib/keyboard";

import { useZenStore } from "@/store/zen";
import { exitZenMode } from "@/lib/zen-mode";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { ThemeProvider } from "@/lib/theme";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import enCommon from "@/i18n/locales/en/common.json" with { type: "json" };
import { i18n } from "@/i18n";

function keyChips(item: HTMLElement): string[] {
  return [...item.querySelectorAll("kbd")].map((chip) => chip.textContent ?? "");
}

const toolbar = enShell.toolbar;

function renderToolbar() {
  return render(
    <ThemeProvider>
      <TopToolbar />
    </ThemeProvider>,
  );
}

function forkButton(): HTMLElement {
  return screen.getByRole("menuitem", { name: toolbar.forkProject });
}

const renameProject = vi.fn(async (_name: string) => {});
const refreshProjects = vi.fn(async () => {});
const openProject = vi.fn(async () => {});
const closeProject = vi.fn(async () => {});

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockClear();
  mocks.pickSavePath.mockResolvedValue("/tmp/out.zip");
  mocks.duplicateProject.mockResolvedValue("p2");
  renameProject.mockReset().mockResolvedValue(undefined);
  refreshProjects.mockReset().mockResolvedValue(undefined);
  openProject.mockClear();
  useZenStore.getState().end();
  usePreviewDetachedStore.setState({ projectId: null });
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
    renameProject,
    refreshProjects,
    openProject,
    closeProject,
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useCompileStore.setState({ status: "success", pdfBytes: new Uint8Array([1]) });
  useSettingsStore.setState({
    viewMode: "split",
    assistantOpen: false,
    workspaceHidden: false,
  });
});

describe("TopToolbar title", () => {
  it("renames the project from the title field and lets the title show it", async () => {
    renameProject.mockImplementation(async (name: string) => {
      useFilesStore.setState({ projectName: name });
    });
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("project-title"));
    const field = await screen.findByLabelText(toolbar.projectName);
    await user.clear(field);
    await user.type(field, "New name{Enter}");
    await waitFor(() => expect(renameProject).toHaveBeenCalledWith("New name"));
    await waitFor(() =>
      expect(screen.getByTestId("project-title")).toHaveTextContent("New name"),
    );
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });

  it("saves the name from its own button", async () => {
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("project-title"));
    const field = await screen.findByLabelText(toolbar.projectName);
    await user.clear(field);
    await user.type(field, "Second name");
    await user.click(screen.getByLabelText(toolbar.saveNameAriaLabel));
    await waitFor(() => expect(renameProject).toHaveBeenCalledWith("Second name"));
  });

  it("abandons the rename on escape and on cancel", async () => {
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("project-title"));
    await user.type(await screen.findByLabelText(toolbar.projectName), "{Escape}");
    await waitFor(() =>
      expect(screen.queryByLabelText(toolbar.projectName)).not.toBeInTheDocument(),
    );
    await user.click(screen.getByTestId("project-title"));
    await user.click(
      await screen.findByLabelText(enCommon.actions.cancel),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText(toolbar.projectName)).not.toBeInTheDocument(),
    );
    expect(renameProject).not.toHaveBeenCalled();
  });

  it("lets a coded rename failure explain itself", async () => {
    const failure = `@simpleafy/error:${JSON.stringify({
      code: "project.linked_missing",
      params: { folder: "Retrieval study" },
      detail: null,
    })}`;
    renameProject.mockRejectedValueOnce(failure);
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("project-title"));
    const field = await screen.findByLabelText(toolbar.projectName);
    await user.clear(field);
    await user.type(field, "Clash{Enter}");
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith("rename project", failure, undefined),
    );
  });

  it("keeps the old name when the rename fails", async () => {
    const failure = new Error("project rename task failed: taken");
    renameProject.mockRejectedValueOnce(failure);
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("project-title"));
    const field = await screen.findByLabelText(toolbar.projectName);
    await user.clear(field);
    await user.type(field, "Clash{Enter}");
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "rename project",
        failure,
        i18n.t(($) => $.shell.toolbar.renameFailed),
      ),
    );
    expect(screen.getByTestId("project-title")).toHaveTextContent("Retrieval study");
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it("logs a list refresh that failed after the rename went through", async () => {
    const failure = new Error("list unavailable");
    renameProject.mockImplementationOnce(async (name: string) => {
      useFilesStore.setState({ projectName: name });
      throw failure;
    });
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("project-title"));
    const field = await screen.findByLabelText(toolbar.projectName);
    await user.clear(field);
    await user.type(field, "Renamed{Enter}");
    await waitFor(() =>
      expect(mocks.logError).toHaveBeenCalledWith("refresh projects after rename", failure),
    );
    expect(mocks.notifyError).not.toHaveBeenCalled();
    expect(screen.getByTestId("project-title")).toHaveTextContent("Renamed");
  });

  it("falls back to an untitled label", () => {
    useFilesStore.setState({ projectName: "" });
    renderToolbar();
    expect(screen.getByTestId("project-title")).toHaveTextContent(
      toolbar.untitledProject,
    );
  });
});

describe("TopToolbar view and layout", () => {
  it("keeps compile and its options visible while the preview is detached", () => {
    usePreviewDetachedStore.setState({ projectId: "p1" });
    renderToolbar();
    expect(screen.getByTestId("compile-button")).toBeVisible();
    expect(screen.getByTestId("compile-options-button")).toBeVisible();
  });

  it("switches the view mode", async () => {
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(toolbar.views.pdf));
    expect(useSettingsStore.getState().viewMode).toBe("pdf");
    await user.click(screen.getByLabelText(toolbar.views.editor));
    expect(useSettingsStore.getState().viewMode).toBe("editor");
  });

  it("keeps fork, versioning, layout, and theme in the workspace menu rather than as direct toolbar buttons", async () => {
    useSettingsStore.setState({ versioningOpen: false });
    renderToolbar();
    const user = userEvent.setup();
    expect(screen.queryByRole("button", { name: toolbar.forkProject })).toBeNull();
    expect(screen.queryByRole("button", { name: toolbar.versioning })).toBeNull();
    expect(screen.queryByRole("button", { name: /^layout$/i })).toBeNull();
    expect(screen.queryByTestId("theme-menu")).toBeNull();
    expect(screen.queryByLabelText(toolbar.export)).toBeNull();
    expect(screen.getByTestId("rail-terminal-toggle")).toBeVisible();
    expect(screen.getByTestId("rail-assistant-toggle")).toBeVisible();
    expect(screen.getByTestId("open-settings")).toBeVisible();

    await user.click(screen.getByTestId("workspace-menu"));
    await user.click(screen.getByRole("menuitem", { name: toolbar.versioning }));
    expect(useSettingsStore.getState().versioningOpen).toBe(true);
  });

  it("triggers source zip export from the workspace menu", async () => {
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("workspace-menu"));
    await user.click(screen.getByRole("menuitem", { name: toolbar.exportSourceZip }));
    expect(mocks.exportProjectZip).toHaveBeenCalledOnce();
  });

  it("flattens the workspace menu without a Layout submenu, drag hint, saved layouts, or presets", async () => {
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("workspace-menu"));
    const menu = await screen.findByRole("menu");
    expect(within(menu).queryByRole("menuitem", { name: /^layout$/i })).toBeNull();
    expect(menu).not.toHaveTextContent(toolbar.dragPanesHint);
    for (const label of Object.values(toolbar.layouts).filter((label) => label !== toolbar.layouts.zenMode)) {
      expect(within(menu).queryByRole("menuitem", { name: label })).toBeNull();
    }
    expect(within(menu).queryByRole("menuitem", { name: toolbar.savedLayouts.save })).toBeNull();
    expect(within(menu).queryByRole("menuitem", { name: toolbar.savedLayouts.manage })).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: toolbar.versioning })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: toolbar.layouts.zenMode })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: toolbar.forkProject })).toBeInTheDocument();
  });
});

describe("TopToolbar workspace menu and Zen mode", () => {
  async function openWorkspaceMenu() {
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("workspace-menu"));
    const menu = await screen.findByRole("menu");
    return { user, menu };
  }

  it("shows Zen mode as a top-level menu item alongside Versioning and Fork project, with its shortcut on the right", async () => {
    const { menu } = await openWorkspaceMenu();
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((item) => item.getAttribute("data-testid") || item.textContent)).toHaveLength(4);
    const zen = within(menu).getByRole("menuitem", { name: toolbar.layouts.zenMode });
    const binding = useShortcutStore.getState().bindings.toggleZenMode;
    expect(keyChips(zen)).toEqual(keyTokens(bindingKey(binding)));
    expect(zen).toHaveAttribute("aria-keyshortcuts", ariaKeyShortcuts(bindingKey(binding)));
    expect(zen.querySelector("svg.lucide-focus")).not.toBeNull();
  });

  it("shows the shortcut the user chose", async () => {
    useShortcutStore.getState().setBinding("toggleZenMode", { key: "z", mod: true, alt: true });
    try {
      const { menu } = await openWorkspaceMenu();
      const zen = within(menu).getByRole("menuitem", { name: toolbar.layouts.zenMode });
      expect(keyChips(zen)).toEqual(keyTokens("Mod-Alt-z"));
    } finally {
      useShortcutStore.getState().resetBinding("toggleZenMode");
    }
  });

  it("never marks Zen mode as the current layout", async () => {
    const { menu } = await openWorkspaceMenu();
    const zen = within(menu).getByRole("menuitem", { name: toolbar.layouts.zenMode });
    expect(zen.querySelector("svg.lucide-check")).toBeNull();
  });

  it("enters Zen mode from the menu and leaving restores the visible panes", async () => {
    useSettingsStore.setState({ viewMode: "split", assistantOpen: true, showTree: true });
    const { menu } = await openWorkspaceMenu();
    const zen = within(menu).getByRole("menuitem", { name: toolbar.layouts.zenMode });
    zen.click();
    await waitFor(() => expect(useZenStore.getState().active).toBe(true));
    expect(useSettingsStore.getState()).toMatchObject({ assistantOpen: false, showTree: false });

    exitZenMode();
    expect(useSettingsStore.getState()).toMatchObject({
      viewMode: "split",
      assistantOpen: true,
      showTree: true,
    });
  });
});

describe("TopToolbar export menu", () => {
  it("omits the standalone Export dropdown from the top toolbar and workspace overflow menu", async () => {
    renderToolbar();
    expect(screen.queryByLabelText(toolbar.export)).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("workspace-menu"));
    expect(screen.queryByRole("menuitem", { name: toolbar.export })).toBeNull();
  });
});

describe("TopToolbar fork dialog", () => {
  it("forks the project under a new name", async () => {
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("workspace-menu"));
    await user.click(forkButton());
    const field = await screen.findByPlaceholderText(toolbar.newProjectName);
    expect(field).toHaveValue("Retrieval study (copy)");
    await user.clear(field);
    await user.type(field, "Fork one{Enter}");
    await waitFor(() =>
      expect(mocks.duplicateProject).toHaveBeenCalledWith("p1", "Fork one"),
    );
    expect(refreshProjects).toHaveBeenCalled();
    expect(openProject).toHaveBeenCalledWith("p2");
  });

  it("opens the fork even when the library list fails to refresh", async () => {
    const failure = new Error("list unavailable");
    refreshProjects.mockRejectedValueOnce(failure);
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("workspace-menu"));
    await user.click(forkButton());
    await user.click(await screen.findByRole("button", { name: toolbar.fork }));
    await waitFor(() => expect(openProject).toHaveBeenCalledWith("p2"));
    expect(mocks.duplicateProject).toHaveBeenCalledOnce();
    expect(mocks.logError).toHaveBeenCalledWith("refresh projects after fork", failure);
    expect(mocks.notifyError).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByPlaceholderText(toolbar.newProjectName)).not.toBeInTheDocument(),
    );
  });

  it("reports a failed fork", async () => {
    mocks.duplicateProject.mockRejectedValueOnce(new Error("no space"));
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("workspace-menu"));
    await user.click(forkButton());
    await user.click(await screen.findByRole("button", { name: toolbar.fork }));
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "fork project",
        expect.anything(),
        toolbar.forkFailed,
      ),
    );
  });

  it("explains why the backend refused a fork", async () => {
    const refusal = `@simpleafy/error:${JSON.stringify({ code: "project.linked_not_duplicable", params: {}, detail: null })}`;
    mocks.duplicateProject.mockRejectedValueOnce(refusal as never);
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("workspace-menu"));
    await user.click(forkButton());
    await user.click(await screen.findByRole("button", { name: toolbar.fork }));
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith("fork project", refusal, undefined),
    );
    expect(openProject).not.toHaveBeenCalled();
  });

  it("closes the fork dialog from the backdrop", async () => {
    renderToolbar();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("workspace-menu"));
    await user.click(forkButton());
    await user.click(await screen.findByLabelText(toolbar.closeForkDialog, { selector: "button[aria-hidden]" }));
    await waitFor(() =>
      expect(
        screen.queryByPlaceholderText(toolbar.newProjectName),
      ).not.toBeInTheDocument(),
    );
  });
});

describe("TopToolbar engine error", () => {
  it("shows the engine error next to the compile controls", () => {
    useFilesStore.setState({
      engineError: { code: "@simpleafy/error:tex.no_host_binary" },
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    renderToolbar();
    const banner = document.querySelector(".text-destructive");
    expect(banner?.textContent?.length ?? 0).toBeGreaterThan(0);
  });
});

