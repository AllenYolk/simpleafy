// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectInfo } from "@/lib/tauri";

const platform = vi.hoisted(() => ({
  isMac: false,
  isWindows: true,
  isLinux: false,
}));

const appWindow = vi.hoisted(() => ({
  isMaximized: vi.fn(async () => false),
  onResized: vi.fn(async () => () => {}),
  minimize: vi.fn(async () => {}),
  toggleMaximize: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => false,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => appWindow,
}));
vi.mock("@/lib/utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/utils")>();
  return {
    ...actual,
    get isMac() {
      return platform.isMac;
    },
    get isWindows() {
      return platform.isWindows;
    },
    get isLinux() {
      return platform.isLinux;
    },
  };
});
vi.mock("@/components/library/HomeDock", () => ({ HomeDock: () => null }));
vi.mock("@/components/layout/AppLogo", () => ({ AppLogo: () => <svg data-testid="app-logo" /> }));
vi.mock("@/components/pdf/PdfViewer", () => ({ PdfViewer: () => null }));
vi.mock("@/components/library/ProjectImportMenu", () => ({
  ProjectImportMenu: ({ trigger }: { trigger: (busy: boolean) => ReactNode }) => trigger(false),
}));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  isMissingCompiledPdf: (await importOriginal<typeof import("@/lib/tauri")>()).isMissingCompiledPdf,
  appendAppLog: vi.fn(async () => {}),
  probeProjectAvailability: vi.fn(async () => []),
  revealProject: vi.fn(async () => {}),
  removeLinkedProject: vi.fn(async () => {}),
  recycleProject: vi.fn(async () => {}),
  duplicateProject: vi.fn(async () => "copy-1"),
  readCompiledPdf: vi.fn(async () => new Uint8Array([1])),
  setProjectColor: vi.fn(async () => {}),
  locateProjectFolder: vi.fn(async () => "cancelled"),
  adoptReplacedFolder: vi.fn(async () => "cancelled"),
}));

const MIN_WINDOW_WIDTH_PX = 900; // Matches src-tauri/tauri.conf.json app.windows[0].minWidth
const DEFAULT_WINDOW_WIDTH_PX = 1280;
const ICON_BUTTON_PX = 32; // size-8
const WINDOW_CONTROLS_DIVIDER_PX = 9; // w-px (1) + mx-1 (4 + 4)
const WINDOW_CONTROLS_BUTTON_PX = 46; // w-[46px] × 3

function makeProject(id: string, name: string): ProjectInfo {
  return {
    id,
    name,
    main_doc: "main.tex",
    engine: "tectonic",
    kind: "document",
    created_at: 100,
    updated_at: 1000,
    has_preview: false,
    exports: [],
    forked_from: null,
    recovery_pending: false,
  };
}

/**
 * Resolves Tailwind `grid-cols-[minmax(<side>px,1fr)_minmax(0,<center>rem)_minmax(<side>px,1fr)]`
 * with `gap-x-2` (8px) per CSS Grid Level 1 track sizing (§11.6–11.7).
 */
function resolveHeaderGrid(header: HTMLElement, viewportWidth: number) {
  const gridMatch = header.className.match(
    /grid-cols-\[minmax\((\d+)px,1fr\)_minmax\(0,(\d+(?:\.\d+)?)rem\)_minmax\((\d+)px,1fr\)\]/,
  );
  if (!gridMatch) {
    throw new Error(`Expected symmetric 3-column header grid class, got: ${header.className}`);
  }
  const leftMin = Number(gridMatch[1]);
  const centerMaxPx = Number(gridMatch[2]) * 16;
  const rightMin = Number(gridMatch[3]);
  expect(leftMin).toBe(rightMin);

  const gapPx = header.className.includes("gap-x-2") ? 8 : 12;
  const totalGaps = gapPx * 2;
  const freeAfterMin = viewportWidth - totalGaps - leftMin - rightMin;
  const centerWidth = Math.max(0, Math.min(centerMaxPx, freeAfterMin));
  const extraPerSide = Math.max(0, freeAfterMin - centerWidth) / 2;
  const leftWidth = leftMin + extraPerSide;
  const rightWidth = rightMin + extraPerSide;
  const centerMidpoint = leftWidth + gapPx + centerWidth / 2;

  return { leftMin, rightMin, centerMaxPx, leftWidth, centerWidth, rightWidth, centerMidpoint };
}

async function renderLibraryForPlatform(next: {
  isMac: boolean;
  isWindows: boolean;
  isLinux: boolean;
}) {
  platform.isMac = next.isMac;
  platform.isWindows = next.isWindows;
  platform.isLinux = next.isLinux;
  vi.resetModules();

  const [
    { Library },
    { useFavoritesStore },
    { useFilesStore },
    { useHomeViewStore },
    { useLibraryAvailabilityStore },
    { useLibrarySelectionStore },
    { useSettingsStore },
  ] = await Promise.all([
    import("@/components/library/Library"),
    import("@/store/favorites"),
    import("@/store/files"),
    import("@/store/home-view"),
    import("@/store/library-availability"),
    import("@/store/library-selection"),
    import("@/store/settings"),
  ]);

  useHomeViewStore.setState({ page: "library" });
  useFavoritesStore.setState({ favs: [] });
  useLibraryAvailabilityStore.setState({ checked: {}, modified: {} });
  useSettingsStore.setState({ dockPlacement: "left", newProjectOpen: false });
  useFilesStore.setState({
    projects: [makeProject("p1", "Paper One"), makeProject("p2", "Paper Two")],
    projectsLoaded: true,
    refreshProjects: vi.fn(async () => {}),
    openProject: vi.fn(async () => {}),
  });
  useLibrarySelectionStore.getState().replace(new Set(["p1"]));

  return render(<Library />);
}

afterEach(() => {
  cleanup();
});

describe("Library header narrow-window right-column fit & true-center search (#243)", () => {
  it.each([
    { label: "Windows", flags: { isMac: false, isWindows: true, isLinux: false } },
    { label: "Linux", flags: { isMac: false, isWindows: false, isLinux: true } },
  ])(
    "fits bulk-delete, open-folder, import, and WindowControls inside the right track at 900px without encroaching on the centered search bar on $label",
    async ({ flags }) => {
      await renderLibraryForPlatform(flags);

      const header = screen.getByTestId("library-header");
      const searchSlot = screen.getByTestId("library-search-slot");
      const rightSlot = screen.getByTestId("library-header-actions");

      // Search box + inline advanced filters live exclusively in the center column
      expect(searchSlot).toHaveClass("col-start-2");
      expect(within(searchSlot).getByRole("combobox", { name: "Search projects" })).toBeInTheDocument();
      expect(within(searchSlot).getByRole("button", { name: "Advanced project filters" })).toBeInTheDocument();

      // Multi-select bulk delete, open folder, import, and native WindowControls all live in col-start-3
      expect(rightSlot).toHaveClass("col-start-3", "gap-0.5", "pr-0");
      expect(await within(rightSlot).findByTestId("bulk-delete-button")).toBeInTheDocument();
      expect(within(rightSlot).getByTestId("open-folder-button")).toBeInTheDocument();
      expect(within(rightSlot).getByTestId("import-project-button")).toBeInTheDocument();
      const windowControls = within(rightSlot).getByRole("group");
      expect(within(windowControls).getAllByRole("button")).toHaveLength(3);

      // Required right-column width: 3 × 32px action buttons + 3 × 2px gaps + (9px divider + 3 × 46px caption buttons) = 249px
      const requiredRightWidthPx =
        ICON_BUTTON_PX * 3 + 2 * 3 + WINDOW_CONTROLS_DIVIDER_PX + WINDOW_CONTROLS_BUTTON_PX * 3;
      expect(requiredRightWidthPx).toBe(249);

      const atMin = resolveHeaderGrid(header, MIN_WINDOW_WIDTH_PX);
      expect(atMin.centerMaxPx).toBe(36 * 16);
      expect(atMin.rightWidth).toBeGreaterThanOrEqual(requiredRightWidthPx);
      expect(atMin.leftWidth).toBe(atMin.rightWidth);
      expect(atMin.centerMidpoint).toBe(MIN_WINDOW_WIDTH_PX / 2);
      expect(atMin.centerWidth).toBeGreaterThanOrEqual(360);

      const atDefault = resolveHeaderGrid(header, DEFAULT_WINDOW_WIDTH_PX);
      expect(atDefault.centerWidth).toBe(36 * 16);
      expect(atDefault.centerMidpoint).toBe(DEFAULT_WINDOW_WIDTH_PX / 2);
    },
  );

  it("keeps full-width centered search and macOS traffic-light clearance at 900px without rendering Windows captions", async () => {
    await renderLibraryForPlatform({ isMac: true, isWindows: false, isLinux: false });

    const header = screen.getByTestId("library-header");
    const rightSlot = screen.getByTestId("library-header-actions");
    expect(rightSlot).toHaveClass("col-start-3", "gap-1");
    expect(within(rightSlot).queryByRole("group")).toBeNull();

    // Right actions with bulk delete + pr-4 (16px): 3 × 32px + 2 × 4px + 16px = 120px; left brand needs ~166px
    const atMin = resolveHeaderGrid(header, MIN_WINDOW_WIDTH_PX);
    expect(atMin.leftWidth).toBe(atMin.rightWidth);
    expect(atMin.leftWidth).toBeGreaterThanOrEqual(176);
    expect(atMin.centerMidpoint).toBe(MIN_WINDOW_WIDTH_PX / 2);
    expect(atMin.centerWidth).toBeGreaterThanOrEqual(520);
  });
});
