// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import enLibrary from "@/i18n/locales/en/library.json" with { type: "json" };
import type { Venue } from "@/lib/deadlines";
import type { ManuscriptMeta } from "@/lib/manuscript-meta";
import type { ProjectInfo } from "@/lib/tauri";
import { useLibrarySelectionStore } from "@/store/library-selection";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";
import {
  ProjectList,
  projectKindLabel,
  type ManuscriptTableSort,
  type ProjectCardActions,
  type ProjectCardData,
} from "./ProjectCollection";

const NOW = new Date("2026-05-01T12:00:00Z");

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

const ICLR: Venue = {
  id: "iclr-2027",
  title: "ICLR",
  full_name: "ICLR 2027",
  sub: "ML",
  rank: "A*",
  link: "https://iclr.cc",
  timezone: "AoE",
  deadlines: [{ kind: "Submission", at: "2026-05-03 23:59:59" }],
  conf_date: "2027-04-20",
  place: "Vienna",
};

const NEURIPS: Venue = {
  ...ICLR,
  id: "neurips-2026",
  title: "NeurIPS",
  deadlines: [{ kind: "Submission", at: "2026-05-20 23:59:59" }],
};

function makeActions(overrides: Partial<ProjectCardActions> = {}): ProjectCardActions {
  const noop = () => {};
  return {
    open: vi.fn(),
    openById: vi.fn(),
    toggleFavorite: vi.fn(),
    showPreview: vi.fn(),
    reveal: noop,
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
  venues = [ICLR, NEURIPS],
  sort = null,
  onSort,
}: Readonly<{
  projects: ProjectInfo[];
  actions?: ProjectCardActions;
  favorites?: ReadonlySet<string>;
  metaByProject?: Readonly<Record<string, ManuscriptMeta>>;
  venues?: readonly Venue[] | null;
  sort?: ManuscriptTableSort | null;
  onSort?: (col: "title" | "status" | "words" | "deadline") => void;
}>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const data: ProjectCardData = {
    folderStateOf: () => null,
    updatedAtOf: (item) => item.updated_at,
    favorites,
    metaByProject,
    venues,
    now: NOW,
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
});

describe("ManuscriptList semantic table & windowing (#126)", () => {
  it("renders a semantic 4-column table with h-11 rows and windows large lists", () => {
    const projects = Array.from({ length: 300 }, (_, i) => project(i));
    render(<ListHarness projects={projects} />);
    const table = screen.getByTestId("project-list");
    expect(table.tagName).toBe("TABLE");
    expect(screen.queryByTestId("project-grid")).toBeNull();
    expect(within(table).getByText("Title")).toBeInTheDocument();
    expect(within(table).getByText("Status")).toBeInTheDocument();
    expect(within(table).getByText("Words")).toBeInTheDocument();
    expect(within(table).getByText("Deadline")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Open Project \d+$/ })).toHaveLength(16);
  });

  it("displays fresh, stale, and unset word counts and all 5 deadline states with --signal only on critical", () => {
    const projects = [
      project(1, { id: "p-crit", name: "Critical Paper", updated_at: 1000 }),
      project(2, { id: "p-soon", name: "Stale Draft", updated_at: 2000 }),
      project(3, { id: "p-pass", name: "Passed Paper", updated_at: 1000 }),
      project(4, { id: "p-miss", name: "Missing Venue", updated_at: 1000 }),
      project(5, { id: "p-empty", name: "Fresh Manuscript", updated_at: 1000 }),
    ];
    const meta: Record<string, ManuscriptMeta> = {
      "p-crit": {
        status: "revising",
        wordCount: { words: 6420, updatedAt: 1, projectUpdatedAt: 1000, scope: "document_tree" },
        deadline: { kind: "venue", venueId: "iclr-2027" },
      },
      "p-soon": {
        status: "drafting",
        wordCount: { words: 4100, updatedAt: 1, projectUpdatedAt: 1500, scope: "document_tree" },
        deadline: { kind: "venue", venueId: "neurips-2026" },
      },
      "p-pass": {
        deadline: { kind: "custom", label: "Old", at: "2026-04-01 23:59:59", timezone: "AoE" },
      },
      "p-miss": {
        deadline: { kind: "venue", venueId: "deleted-conf" },
      },
    };
    render(<ListHarness projects={projects} metaByProject={meta} />);

    expect(screen.getByTestId("manuscript-words-p-crit")).toHaveTextContent("6,420");
    expect(screen.getByTestId("manuscript-words-p-soon")).toHaveTextContent("4,100 · stale");
    expect(screen.getByTestId("manuscript-words-p-empty")).toHaveTextContent("\u2014");

    const critTrigger = screen.getByTestId("manuscript-deadline-trigger-p-crit");
    expect(critTrigger).toHaveTextContent("2d · ICLR");
    expect(critTrigger).toHaveClass("text-[var(--signal)]");

    const soonTrigger = screen.getByTestId("manuscript-deadline-trigger-p-soon");
    expect(soonTrigger).toHaveTextContent("19d · NeurIPS");
    expect(soonTrigger).not.toHaveClass("text-[var(--signal)]");

    expect(screen.getByTestId("manuscript-deadline-trigger-p-pass")).toHaveTextContent("Passed");
    expect(screen.getByTestId("manuscript-deadline-trigger-p-miss")).toHaveTextContent("Unavailable");
    expect(screen.getByTestId("manuscript-deadline-trigger-p-empty")).toHaveTextContent("\u2014");
  });

  it("renders linear monochrome bookmarks without fill-current or amber, and does not open project from status/deadline triggers", () => {
    const actions = makeActions();
    render(<ListHarness projects={[project(1, { id: "p1", name: "Paper" })]} actions={actions} favorites={new Set(["p1"])} />);

    const bookmark = screen.getByTestId("manuscript-bookmark-p1");
    expect(bookmark).toHaveClass("text-foreground");
    expect(bookmark.querySelector(".fill-current")).toBeNull();
    expect(bookmark.getAttribute("style")).toBeNull();

    fireEvent.click(screen.getByTestId("manuscript-status-trigger-p1"));
    fireEvent.click(screen.getByTestId("manuscript-deadline-trigger-p1"));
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
        sort={{ column: "deadline", direction: "asc" }}
        onSort={onSort}
      />,
    );

    const deadlineHeader = screen.getByRole("columnheader", { name: "Deadline" });
    expect(deadlineHeader).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(within(deadlineHeader).getByRole("button", { name: "Deadline" }));
    expect(onSort).toHaveBeenCalledWith("deadline");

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
        deadline: { kind: "custom", label: "Camera-ready", at: "2027-05-01 23:59:59", timezone: "AoE" },
      },
    };
    render(<ListHarness projects={[linkedProject]} metaByProject={meta} />);

    const narrowMeta = screen.getByTestId("manuscript-narrow-meta");
    expect(narrowMeta).toHaveTextContent("Ready");
    expect(narrowMeta).toHaveTextContent("8,910");
    expect(narrowMeta).toHaveTextContent("Camera-ready");
  });
});
