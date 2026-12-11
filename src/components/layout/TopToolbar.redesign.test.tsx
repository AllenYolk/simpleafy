// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ isMac: true, fullscreen: false }));

vi.mock("@/lib/utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/utils")>();
  return {
    ...actual,
    get isMac() {
      return env.isMac;
    },
    get isWindows() {
      return !env.isMac;
    },
  };
});

vi.mock("@/lib/use-fullscreen", () => ({
  useFullscreen: () => env.fullscreen,
}));

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: vi.fn(async () => []),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isMaximized: () => Promise.resolve(false),
    isFullscreen: () => Promise.resolve(env.fullscreen),
    onResized: () => Promise.resolve(() => {}),
    minimize: () => Promise.resolve(),
    toggleMaximize: () => Promise.resolve(),
    close: () => Promise.resolve(),
  }),
}));

vi.mock("@/components/library/HomeDock", () => ({ HomeDock: () => null }));
vi.mock("@/components/library/ProjectCollection", () => ({ ProjectList: () => null, ProjectGrid: () => null }));
vi.mock("@/components/library/LibraryFilterPopover", () => ({ LibraryFilterPopover: () => null }));
vi.mock("@/components/library/ProjectImportMenu", () => ({ ProjectImportMenu: () => null }));
vi.mock("@/components/library/OpenFolderEntry", () => ({ OpenFolderButton: () => null }));
vi.mock("@/components/library/LibraryStartChoices", () => ({ LibraryStartChoices: () => null }));
vi.mock("@/components/library/NewProjectDialog", () => ({ NewProjectDialog: () => null }));
vi.mock("@/components/library/CleanLibraryDialog", () => ({ CleanLibraryDialog: () => null }));
vi.mock("@/components/library/FolderUnavailableDialog", () => ({ FolderUnavailableDialog: () => null }));
vi.mock("@/components/library/LibraryCloudBanner", () => ({ LibraryCloudBanner: () => null }));

import { TopToolbar } from "./TopToolbar";
import { Library } from "@/components/library/Library";
import { useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { useHomeViewStore } from "@/store/home-view";
import { useSettingsStore } from "@/store/settings";
import { ThemeProvider } from "@/lib/theme";
import { LATEX_ENGINE } from "@/lib/document-engine";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };

beforeEach(() => {
  env.isMac = true;
  env.fullscreen = false;
  useHomeViewStore.setState({ page: "library" });
  useFilesStore.setState({
    projectId: "p1",
    projectName: "Paper",
    projectKind: "",
    projectsLoaded: true,
    projects: [
      {
        id: "p1",
        name: "Paper",
        created_at: 1,
        updated_at: 1,
        kind: "",
        folder_id: null,
        bookmarked: false,
        storage: "app",
      },
    ],
    engine: LATEX_ENGINE,
    engineLoaded: true,
    engineError: null,
    files: { "main.tex": { content: "\\documentclass{article}", dirty: false } },
    mainDoc: "main.tex",
    activePath: "main.tex",
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useCompileStore.setState({ status: "idle" });
  useSettingsStore.setState({ viewMode: "split", assistantOpen: true, workspaceHidden: false, terminalOpen: false });
});

describe("TopToolbar Direction A redesign & Library brand alignment (#220)", () => {
  it("recesses into Layer 0 at 42px without a bottom border and renders compact icon view pills (#220/#240)", () => {
    const { container } = render(
      <ThemeProvider>
        <TopToolbar />
      </ThemeProvider>,
    );
    const header = container.querySelector('[data-tour="project-toolbar"]') as HTMLElement;
    expect(header).toHaveClass("min-h-[42px]", "bg-[var(--workspace-shell)]");
    expect(header.className).not.toMatch(/\bborder-b\b/);

    const switcher = screen.getByTestId("view-mode-switch");
    expect(switcher).toHaveClass("bg-[var(--nav-track)]", "rounded-[8px]");

    const splitBtn = screen.getByRole("button", { name: enShell.toolbar.views.split });
    expect(splitBtn).toHaveTextContent("");
    expect(splitBtn.querySelector("svg.lucide-columns-2")).not.toBeNull();
    expect(splitBtn).toHaveAttribute("aria-pressed", "true");
    expect(splitBtn).toHaveClass("bg-[var(--nav-item-active)]", "shadow-[var(--nav-item-active-shadow)]");

    const editorBtn = screen.getByRole("button", { name: enShell.toolbar.views.editor });
    expect(editorBtn).toHaveTextContent("");
    expect(editorBtn.querySelector("svg.lucide-square-pen")).not.toBeNull();
    expect(editorBtn).toHaveAttribute("aria-pressed", "false");
    expect(editorBtn).toHaveAttribute("aria-keyshortcuts");

    const pdfBtn = screen.getByRole("button", { name: enShell.toolbar.views.pdf });
    expect(pdfBtn).toHaveTextContent("");
    expect(pdfBtn.querySelector("svg.lucide-file-text")).not.toBeNull();
    expect(pdfBtn).toHaveAttribute("aria-pressed", "false");
  });

  it("matches Library and TopToolbar brand height (42px), color 18px logo, and macOS traffic-light safe inset (#203/#217/#218)", () => {
    const toolbarView = render(
      <ThemeProvider>
        <TopToolbar />
      </ThemeProvider>,
    );
    const leading = toolbarView.container.querySelector('[data-toolbar-part="leading"]') as HTMLElement;
    const homeButton = toolbarView.container.querySelector('[data-toolbar-part="home"]') as HTMLElement;
    const toolbarLogo = homeButton.querySelector("svg") as SVGElement;
    // 78px container padding + 6px (px-1.5) HomeBrandButton padding = 84px brand left inset
    expect(leading).toHaveClass("min-h-[42px]", "pl-[78px]");
    expect(homeButton).toHaveClass("px-1.5");
    expect(toolbarLogo).toHaveClass("size-[18px]", "rounded-[4px]");
    expect(toolbarLogo.querySelector("linearGradient")).not.toBeNull();
    toolbarView.unmount();

    const libraryView = render(
      <ThemeProvider>
        <Library />
      </ThemeProvider>,
    );
    const homeBrand = libraryView.container.querySelector('[data-tour="home-brand"]') as HTMLElement;
    const libraryBar = homeBrand.parentElement as HTMLElement;
    const libraryLogo = homeBrand.querySelector("svg") as SVGElement;
    expect(libraryBar).toHaveClass("h-[42px]", "pl-[84px]");
    expect(libraryLogo).toHaveClass("size-[18px]", "rounded-[4px]");
    expect(libraryLogo.querySelector("linearGradient")).not.toBeNull();
    libraryView.unmount();
  });

  it("aligns fullscreen and non-macOS brand inset at 16px across Library and TopToolbar", () => {
    env.fullscreen = true;
    const toolbarView = render(
      <ThemeProvider>
        <TopToolbar />
      </ThemeProvider>,
    );
    const leading = toolbarView.container.querySelector('[data-toolbar-part="leading"]') as HTMLElement;
    // 10px (pl-2.5) + 6px (px-1.5) = 16px
    expect(leading).toHaveClass("pl-2.5");
    toolbarView.unmount();

    const libraryView = render(
      <ThemeProvider>
        <Library />
      </ThemeProvider>,
    );
    const homeBrand = libraryView.container.querySelector('[data-tour="home-brand"]') as HTMLElement;
    const libraryBar = homeBrand.parentElement as HTMLElement;
    // pl-4 = 16px
    expect(libraryBar).toHaveClass("pl-4");
    libraryView.unmount();
  });
});
