// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import enLibrary from "@/i18n/locales/en/library.json" with { type: "json" };
import { showInFileManagerLabel } from "@/lib/file-manager-label";
import type { ManuscriptMeta } from "@/lib/manuscript-meta";
import type { ProjectInfo } from "@/lib/tauri";
import { useLibrarySelectionStore } from "@/store/library-selection";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";
import {
  ProjectList,
  projectKindLabel,
  type ManuscriptSortColumn,
  type ManuscriptTableSort,
  type ProjectCardActions,
  type ProjectCardData,
} from "./ProjectCollection";

function project(index: number, overrides: Partial<ProjectInfo> = {}): ProjectInfo {
  return {
    id: `project-${index}`,
    name: `Project ${index}`,
    main_doc: "main.tex",
    engine: "tectonic",
    kind: "document",
    created_at: 100,
    updated_at: 1000,
    has_preview: false,
    exports: [],
    forked_from: null,
    recovery_pending: false,
    ...overrides,
  };
}

function makeActions(overrides: Partial<ProjectCardActions> = {}): ProjectCardActions {
  const noop = () => {};
  return {
    open: vi.fn(),
    openById: vi.fn(),
    toggleFavorite: vi.fn(),
    showPreview: vi.fn(),
    reveal: noop,
    revealFolder: noop,
    repair: noop,
    copyIntoLibrary: noop,
    remove: noop,
    details: noop,
    history: noop,
    exportZip: noop,
    fork: noop,
    trash: noop,
    ...overrides,
  };
}

function ListHarness({
  projects,
  actions = makeActions(),
  favorites = new Set<string>(),
  metaByProject,
  sort = null,
  onSort,
}: Readonly<{
  projects: ProjectInfo[];
  actions?: ProjectCardActions;
  favorites?: ReadonlySet<string>;
  metaByProject?: Readonly<Record<string, ManuscriptMeta>>;
  sort?: ManuscriptTableSort | null;
  onSort?: (col: ManuscriptSortColumn) => void;
}>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const data: ProjectCardData = {
    folderStateOf: () => null,
    updatedAtOf: (item) => item.updated_at,
    favorites,
    metaByProject,
    actions,
  };
  return (
    <div ref={scrollRef} style={{ overflowY: "auto" }}>
      <ProjectList projects={projects} data={data} scrollRef={scrollRef} sort={sort} onSort={onSort} />
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  useLibrarySelectionStore.getState().clear();
  useManuscriptMetaStore.getState().reset();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
});

describe("ManuscriptList semantic table & windowing (#126, #242)", () => {
  it("renders a semantic 3-column table without a Deadline column and windows large lists", () => {
    const projects = Array.from({ length: 300 }, (_, i) => project(i));
    render(<ListHarness projects={projects} />);
    const card = screen.getByTestId("project-list-card");
    expect(card).toHaveClass(
      "rounded-[11px]",
      "bg-[var(--surface-card)]",
      "border-[var(--surface-card-border)]",
      "shadow-[var(--surface-card-shadow)]",
    );
    const table = screen.getByTestId("project-list");
    expect(table.tagName).toBe("TABLE");
    expect(table.querySelector("thead")).toHaveClass("bg-[var(--surface-card)]");
    expect(screen.queryByTestId("project-grid")).toBeNull();
    expect(within(table).getByText("Title")).toBeInTheDocument();
    expect(within(table).getByText("Status")).toBeInTheDocument();
    expect(within(table).getByText("Words")).toBeInTheDocument();
    expect(within(table).queryByText("Deadline")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Open Project \d+$/ })).toHaveLength(16);
  });

  it("displays fresh, stale, and unset word counts", () => {
    const projects = [
      project(1, { id: "p-fresh", name: "Fresh Paper", updated_at: 1000 }),
      project(2, { id: "p-stale", name: "Stale Draft", updated_at: 2000 }),
      project(3, { id: "p-empty", name: "Empty Manuscript", updated_at: 1000 }),
    ];
    const meta: Record<string, ManuscriptMeta> = {
      "p-fresh": {
        status: "revising",
        wordCount: { words: 6420, updatedAt: 1, projectUpdatedAt: 1000, scope: "document_tree" },
      },
      "p-stale": {
        status: "drafting",
        wordCount: { words: 4100, updatedAt: 1, projectUpdatedAt: 1500, scope: "document_tree" },
      },
    };
    render(<ListHarness projects={projects} metaByProject={meta} />);

    expect(screen.getByTestId("manuscript-words-p-fresh")).toHaveTextContent("6,420");
    expect(screen.getByTestId("manuscript-words-p-stale")).toHaveTextContent("4,100 · stale");
    expect(screen.getByTestId("manuscript-words-p-empty")).toHaveTextContent("\u2014");
  });

  it("renders linear monochrome bookmarks without fill-current or amber, and does not open project from status triggers", () => {
    const actions = makeActions();
    render(<ListHarness projects={[project(1, { id: "p1", name: "Paper" })]} actions={actions} favorites={new Set(["p1"])} />);

    const bookmark = screen.getByTestId("manuscript-bookmark-p1");
    expect(bookmark).toHaveClass("text-foreground");
    expect(bookmark.querySelector(".fill-current")).toBeNull();
    expect(bookmark.getAttribute("style")).toBeNull();

    fireEvent.click(screen.getByTestId("manuscript-status-trigger-p1"));
    expect(actions.open).not.toHaveBeenCalled();
  });

  it("exposes sortable column headers with aria-sort and supports middle-click / new window menu item", () => {
    const onSort = vi.fn();
    const openInNewWindow = vi.fn();
    const actions = makeActions({ openInNewWindow });
    render(
      <ListHarness
        projects={[project(1, { id: "p1", name: "Paper" })]}
        actions={actions}
        sort={{ column: "words", direction: "desc" }}
        onSort={onSort}
      />,
    );

    const wordsHeader = screen.getByRole("columnheader", { name: "Words" });
    expect(wordsHeader).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(within(wordsHeader).getByRole("button", { name: "Words" }));
    expect(onSort).toHaveBeenCalledWith("words");

    const openBtn = screen.getByRole("button", { name: "Open Paper" });
    fireEvent(openBtn, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(openInNewWindow).toHaveBeenCalledTimes(1);
    expect(projectKindLabel(i18n.t.bind(i18n) as never, "note")).toBe(enLibrary.projects.kind.note);
  });

  it("renders narrow-viewport metadata subtitle for available linked folder projects", () => {
    const linkedProject = project(3, {
      id: "p-linked",
      name: "Diffusion Priors for Inverse Imaging",
      updated_at: 2000,
      location: { kind: "linked", display_path: "~/papers/diffusion", availability: "ok" },
    });
    const meta: Record<string, ManuscriptMeta> = {
      "p-linked": {
        status: "ready",
        wordCount: { words: 8910, updatedAt: 2000, projectUpdatedAt: 2000, scope: "document_tree" },
      },
    };
    render(<ListHarness projects={[linkedProject]} metaByProject={meta} />);

    const narrowMeta = screen.getByTestId("manuscript-narrow-meta");
    expect(narrowMeta).toHaveTextContent("Ready");
    expect(narrowMeta).toHaveTextContent("8,910");
  });
});

describe("unreadable library folders", () => {
  const unreadable = project(9, {
    id: "invalid.project",
    name: "invalid.project",
    unreadable: { kind: "invalid_folder_name", detail: "illegal project id: invalid.project" },
  });

  it("shows the reason, keeps the row out of selection, and offers reveal and repair", async () => {
    const actions = makeActions({ repair: vi.fn(), revealFolder: vi.fn() });
    render(<ListHarness projects={[unreadable]} actions={actions} />);

    expect(
      screen.getByText(enLibrary.projects.unreadable.kind.invalidFolderName),
    ).toBeInTheDocument();
    expect(screen.getByText(enLibrary.projects.unreadable.status)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();

    const openButton = screen.getByRole("button", {
      name: enLibrary.projects.unreadable.rowLabel.replace("{{name}}", "invalid.project"),
    });
    fireEvent.click(openButton);
    expect(actions.open).not.toHaveBeenCalled();

    fireEvent.pointerDown(
      screen.getByRole("button", {
        name: enLibrary.projects.actions.replace("{{name}}", "invalid.project"),
      }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(await screen.findByText(enLibrary.projects.unreadable.repair));
    expect(actions.repair).toHaveBeenCalledWith(unreadable);
  });

  it("never opens or selects the row from the keyboard", () => {
    const actions = makeActions();
    render(<ListHarness projects={[unreadable]} actions={actions} />);
    const row = screen.getByRole("row", { name: /invalid\.project/ });

    fireEvent.keyDown(row, { key: "Enter" });
    fireEvent.keyDown(row, { key: " " });
    expect(actions.open).not.toHaveBeenCalled();
    expect(useLibrarySelectionStore.getState().ids.size).toBe(0);
  });

  it("shows the technical detail in a tooltip on the reason", async () => {
    render(<ListHarness projects={[unreadable]} />);
    fireEvent.mouseOver(
      screen.getByText(enLibrary.projects.unreadable.kind.invalidFolderName),
    );
    expect(await screen.findByText("illegal project id: invalid.project")).toBeInTheDocument();
  });

  it("offers only the linked reveal for an unreadable opened folder", async () => {
    const actions = makeActions({ repair: vi.fn(), reveal: vi.fn(), revealFolder: vi.fn() });
    const linked = project(8, {
      id: "p-busy",
      name: "Busy folder",
      location: { kind: "linked", display_path: "~/papers/busy", availability: "unknown" },
      unreadable: { kind: "busy", detail: "project read lock was busy for 750ms" },
    });
    render(<ListHarness projects={[linked]} actions={actions} />);

    expect(screen.getByText(enLibrary.projects.unreadable.kind.busy)).toBeInTheDocument();
    fireEvent.pointerDown(
      screen.getByRole("button", {
        name: enLibrary.projects.actions.replace("{{name}}", "Busy folder"),
      }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(await screen.findByText(showInFileManagerLabel()));

    expect(actions.reveal).toHaveBeenCalledWith("p-busy");
    expect(actions.revealFolder).not.toHaveBeenCalled();
    expect(actions.repair).not.toHaveBeenCalled();
    expect(screen.queryByText(enLibrary.projects.unreadable.repair)).toBeNull();
  });
});
