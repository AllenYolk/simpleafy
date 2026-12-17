// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/library/HomeDock", () => ({
  HomeDock: () => null,
}));
vi.mock("@/components/layout/WindowControls", () => ({
  WindowControls: () => null,
}));
vi.mock("@/components/layout/AppLogo", () => ({
  AppLogo: ({ monochrome }: { monochrome?: boolean }) => (
    <span data-testid="leaf-logo" data-monochrome={monochrome ? "true" : "false"} />
  ),
}));
vi.mock("@/components/pdf/PdfViewer", () => ({
  PdfViewer: ({ data }: { data: Uint8Array | null }) => (
    <div data-testid="library-pdf-viewer">{data?.byteLength ?? 0}</div>
  ),
}));
vi.mock("@/components/library/ProjectImportMenu", () => ({
  ProjectImportMenu: ({
    trigger,
  }: {
    trigger: (busy: boolean) => ReactNode;
  }) => trigger(false),
}));
vi.mock("@/components/library/Book", () => ({
  Book: () => <div>{"Project card"}</div>,
  BOOK_COLOR_OPTIONS: [{ name: "Blue", hex: "#287fd1" }],
  DEFAULT_BOOK_COLOR: "#287fd1",
  useBookColorLabels: () => ({}),
}));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  isMissingCompiledPdf: (await importOriginal<typeof import("@/lib/tauri")>()).isMissingCompiledPdf,
  appendAppLog: vi.fn(async () => {}),
  recycleProject: vi.fn(),
  duplicateProject: vi.fn(),
  readCompiledPdf: vi.fn(async () => new Uint8Array([1])),
  setProjectColor: vi.fn(async () => {}),
}));
vi.mock("@/lib/pdf-image", () => ({
  pdfPageToPng: vi.fn(async () => "data:image/png;base64,preview"),
}));

import enLibrary from "@/i18n/locales/en/library.json" with { type: "json" };
import { Library } from "./Library";
import { useFavoritesStore } from "@/store/favorites";
import { useFilesStore } from "@/store/files";
import { useHomeViewStore } from "@/store/home-view";
import { useSettingsStore } from "@/store/settings";

beforeEach(() => {
  localStorage.clear();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();

  useHomeViewStore.setState({ page: "library" });
  useFavoritesStore.setState({ favs: ["paper"] });
  useSettingsStore.setState({
    bgPattern: "none",
    hoverPreview: false,
    homeProjectLayout: "grid",
  });
  useFilesStore.setState({
    projectsLoaded: true,
    projects: [
      {
        id: "paper",
        name: "Research paper",
        main_doc: "main.tex",
        engine: "tectonic",
        kind: "document",
        created_at: 1,
        updated_at: 1,
        has_preview: true,
        exports: [],
        forked_from: null,
        recovery_pending: false,
      },
    ],
    refreshProjects: vi.fn(async () => {}),
    openProject: vi.fn(async () => {}),
  });
});

describe("Library bookmark filters", () => {
  it("shows the current product scope and the header import action when empty", () => {
    useFilesStore.setState({ projects: [], projectsLoaded: true });

    render(<Library />);

    const brandIcon = screen.getByRole("img", { name: "Simpleafy app icon" });
    expect(brandIcon.querySelector("img")).toBeNull();
    expect(brandIcon.querySelector("[data-testid=leaf-logo]")).toHaveAttribute("data-monochrome", "true");
    expect(
      screen.getByText(/Write, compile, and proofread LaTeX\./),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /^Simpleafy$/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("import-project-button")).toBeInTheDocument();
    expect(screen.getByTestId("open-folder-button")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Import an existing project" }),
    ).not.toBeInTheDocument();
  });

  it("filters projects from the library header search", () => {
    render(<Library />);

    const search = screen.getByRole("combobox", { name: "Search projects" });
    expect(search).toHaveAttribute(
      "placeholder",
      "Search 1 project by name, ID, main file, color, or export",
    );
    fireEvent.change(search, {
      target: { value: "missing project" },
    });

    expect(screen.getByText("No matches")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear project search" }));
    expect(screen.getByTestId("project-list")).toBeInTheDocument();
  });

  it("shows a new search's results from the top of the list", () => {
    render(<Library />);
    const list = screen.getByTestId("project-list").closest(".overflow-auto") as HTMLElement;
    list.scrollTop = 240;

    fireEvent.change(screen.getByRole("combobox", { name: "Search projects" }), {
      target: { value: "research" },
    });

    expect(screen.getByTestId("project-list")).toBeInTheDocument();
    expect(list.scrollTop).toBe(0);
  });

  it("keeps bookmark filtering in the advanced filter panel", async () => {
    render(<Library />);

    fireEvent.click(
      screen.getByRole("button", { name: "Advanced project filters" }),
    );
    expect(screen.queryByText("Project metadata")).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing \d+ of \d+ projects/)).not.toBeInTheDocument();
    fireEvent.pointerDown(screen.getByLabelText("Bookmark"), {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });
    fireEvent.click(await screen.findByRole("option", { name: "Bookmarked" }));

    expect(screen.getByLabelText("Bookmark")).toHaveTextContent("Bookmarked");
    expect(
      screen.queryByRole("button", { name: "Show all projects" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the search text and the filter panel in sync", async () => {
    render(<Library />);
    const search = screen.getByRole("combobox", { name: "Search projects" });

    fireEvent.change(search, { target: { value: "research no:preview" } });
    expect(screen.getByText("No matches")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Advanced project filters" }));
    expect(screen.getByLabelText("PDF preview")).toHaveTextContent("Not available");

    fireEvent.pointerDown(screen.getByLabelText("PDF preview"), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: "Available" }));
    expect(search).toHaveValue("research has:preview");
    expect(screen.getByTestId("project-list")).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByLabelText("Sort by"), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: "Name, A to Z" }));
    expect(search).toHaveValue("research has:preview sort:name-asc");

    fireEvent.change(search, { target: { value: "research created:>2020-01-01" } });
    expect(screen.getByLabelText("Created")).toHaveTextContent("Custom");

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(search).toHaveValue("research");
  });

  it("closes advanced filters on an outside click", async () => {
    render(<Library />);

    fireEvent.click(
      screen.getByRole("button", { name: "Advanced project filters" }),
    );
    expect(
      screen.getByRole("heading", { name: "Advanced filters" }),
    ).toBeInTheDocument();
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    fireEvent.pointerDown(screen.getByRole("heading", { name: "Simpleafy" }), {
      button: 0,
      pointerType: "mouse",
    });

    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "Advanced filters" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("keeps advanced filters open when a click only closes one of its dropdowns", async () => {
    render(<Library />);

    fireEvent.click(
      screen.getByRole("button", { name: "Advanced project filters" }),
    );
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    fireEvent.pointerDown(screen.getByLabelText("PDF preview"), {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });
    expect(await screen.findByRole("option", { name: "Available" })).toBeInTheDocument();
    expect(document.body.style.pointerEvents).toBe("none");

    fireEvent.pointerDown(document.documentElement, { button: 0, pointerType: "mouse" });
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    expect(
      screen.getByRole("heading", { name: "Advanced filters" }),
    ).toBeInTheDocument();
  });

  it("renders the minimalist semantic manuscript table in a Direction A floating card with centered search and no duplicate top-right new button (#126, #243)", () => {
    render(<Library />);

    expect(screen.getByTestId("library")).toHaveClass("bg-[var(--workspace-shell)]");
    const header = screen.getByTestId("library-header");
    expect(header).toHaveClass("h-[42px]", "bg-[var(--workspace-shell)]", "grid");
    expect(header.className).not.toMatch(/\bborder-b\b/);

    // Search box sits alone in the centered middle column with advanced filters tucked inside it
    const searchSlot = screen.getByTestId("library-search-slot");
    expect(searchSlot).toHaveClass("col-start-2");
    expect(within(searchSlot).getByRole("combobox", { name: "Search projects" })).toBeInTheDocument();
    expect(within(searchSlot).getByRole("button", { name: "Advanced project filters" })).toBeInTheDocument();
    expect(within(searchSlot).queryByTestId("open-folder-button")).toBeNull();
    expect(within(searchSlot).queryByTestId("import-project-button")).toBeNull();

    // Lightweight open/import actions live in the right column; duplicate New manuscript button is removed
    const headerActions = screen.getByTestId("library-header-actions");
    expect(headerActions).toHaveClass("col-start-3");
    expect(within(headerActions).getByTestId("open-folder-button")).toBeInTheDocument();
    expect(within(headerActions).getByTestId("import-project-button")).toBeInTheDocument();
    expect(screen.queryByTestId("new-manuscript-button")).toBeNull();

    expect(screen.getByRole("heading", { name: "Simpleafy" })).toBeInTheDocument();
    expect(screen.queryByTestId("project-grid")).toBeNull();
    expect(screen.queryByRole("button", { name: "Grid view" })).toBeNull();
    expect(screen.queryByRole("button", { name: "List view" })).toBeNull();

    const listCard = screen.getByTestId("project-list-card");
    expect(listCard).toHaveClass(
      "rounded-[11px]",
      "bg-[var(--surface-card)]",
      "border-[var(--surface-card-border)]",
      "shadow-[var(--surface-card-shadow)]",
    );

    const table = screen.getByTestId("project-list");
    expect(table.tagName).toBe("TABLE");
    expect(screen.getByRole("button", { name: "Open Research paper" })).toBeInTheDocument();
    const favorite = screen.getByRole("button", { name: "Remove from favorites" });
    expect(favorite.querySelector(".lucide-bookmark-check")).not.toBeNull();
    expect(favorite.querySelector(".fill-current")).toBeNull();
    expect(favorite).toHaveClass("text-foreground");
    expect(favorite.getAttribute("style")).toBeNull();
  });

  it("does not trigger hover thumbnails on manuscript rows (#126)", () => {
    useSettingsStore.setState({ hoverPreview: true });
    render(<Library />);

    const projectButton = screen.getByRole("button", { name: "Open Research paper" });
    const projectList = screen.getByTestId("project-list");
    fireEvent.mouseEnter(projectButton);
    expect(projectList.querySelector("img")).toBeNull();
  });

  it("explains that forks copy Git history but start with no checkpoints", async () => {
    render(<Library />);

    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Actions for Research paper" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Fork project" }),
    );

    expect(await screen.findByRole("heading", { name: "Fork project" }))
      .toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Copies Research paper and its Git history into a new project. Checkpoints start empty.",
    );
  });

  it("keeps recovery-pending projects visible and exposes only opening them", () => {
    const openProject = vi.fn(async () => {});
    useFilesStore.setState((state) => ({
      projects: [
        ...state.projects,
        {
          ...state.projects[0],
          id: "recovery-project",
          name: "Recovery project",
          main_doc: "",
          engine: "",
          kind: "",
          created_at: 0,
          updated_at: 0,
          has_preview: false,
          exports: [],
          forked_from: null,
          recovery_pending: true,
        },
      ],
      openProject,
    }));
    render(<Library />);

    fireEvent.change(screen.getByRole("combobox", { name: "Search projects" }), {
      target: { value: "does not match any project" },
    });

    expect(screen.queryByRole("button", { name: "Open Research paper" })).toBeNull();
    const recover = screen.getByRole("button", {
      name: "Open to recover Recovery project",
    });
    expect(recover).toBeInTheDocument();
    expect(screen.getByText("Open to recover")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Preview Recovery project" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Actions for Recovery project" }),
    ).toBeNull();

    fireEvent.click(recover);
    expect(openProject).toHaveBeenCalledWith("recovery-project");

    fireEvent.contextMenu(recover);
    expect(
      screen.getByRole("menuitem", { name: "Open to recover" }),
    ).toBeInTheDocument();
    for (const unsafeAction of [
      "Project details",
      "Export history",
      "Fork project",
      "Delete project",
    ]) {
      expect(
        screen.queryByRole("menuitem", { name: unsafeAction }),
      ).toBeNull();
    }
  });

  it("opens the compiled PDF from the list preview action", async () => {
    render(<Library />);

    fireEvent.click(
      screen.getByRole("button", { name: "Preview Research paper" }),
    );

    expect(
      await screen.findByRole("heading", {
        name: enLibrary.projects.preview.title.replace("{{name}}", "Research paper"),
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveClass("max-w-[54rem]");
    expect(await screen.findByTestId("library-pdf-viewer")).toHaveTextContent(
      "1",
    );
  });
});
