// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  navigateToProjectRange: vi.fn(),
}));

vi.mock("@/lib/project-intelligence/navigation", () => ({
  navigateToProjectRange: mocks.navigateToProjectRange,
}));
vi.mock("@/components/layout/ImportReferenceLibraryDialog", () => ({
  ImportReferenceLibraryDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="import-dialog" /> : null,
}));

import { analyzeProjectFile } from "@/lib/project-intelligence/analyze-file";
import { assembleProjectIntelligence } from "@/lib/project-intelligence/assemble";
import type { ProjectIntelligenceState } from "@/lib/project-intelligence/types";
import enReferences from "@/i18n/locales/en/references.json" with { type: "json" };
import { useFolderAccessStore } from "@/store/folder-access";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { ReferencesPanel } from "./ReferencesPanel";

const copy = enReferences;

const SOURCES = {
  "main.tex": String.raw`\section{Overview}
\label{sec:overview}
\cite{smith2020}`,
  "refs.bib": "@article{smith2020, title={A title}, author={Smith}, year={2020}, journal={J}}",
};

function snapshot(sources: Record<string, string> = SOURCES) {
  const files = Object.fromEntries(
    Object.entries(sources).map(([path, source]) => [
      path,
      analyzeProjectFile(path, source, 1),
    ]),
  );
  return assembleProjectIntelligence({
    identity: { projectId: "project", projectRevision: 1, requestGeneration: 1 },
    files,
    knownFiles: Object.keys(sources),
    mainDocument: "main.tex",
    stats: {
      fileCount: Object.keys(files).length,
      characterCount: 0,
      parsedFileCount: Object.keys(files).length,
      reusedFileCount: 0,
      durationMs: 0,
    },
  });
}

function setState(state: Partial<ProjectIntelligenceState>) {
  useIndexStore.setState({
    intelligenceState: {
      status: "not_run",
      identity: null,
      data: null,
      stale: false,
      ...state,
    },
  } as unknown as ReturnType<typeof useIndexStore.getState>);
}

function openProject() {
  useFilesStore.setState({
    projectId: "project",
    projectName: "Paper",
    activePath: "main.tex",
    files: {},
    tree: [],
  } as unknown as ReturnType<typeof useFilesStore.getState>);
}

function ready(sources?: Record<string, string>) {
  const data = snapshot(sources);
  openProject();
  setState({ status: "success", identity: data.identity, data, stale: false });
  return data;
}

beforeEach(() => {
  mocks.navigateToProjectRange.mockClear();
  openProject();
  setState({});
});

afterEach(() => {
  cleanup();
  useIndexStore.getState().reset();
  useFilesStore.setState({
    projectId: null,
    projectName: "",
    activePath: null,
    tree: [],
    files: {},
  });
});

describe("ReferencesPanel unavailable states", () => {
  it("asks for a project first", () => {
    useFilesStore.setState({ projectId: null });
    render(<ReferencesPanel />);
    expect(screen.getByText(copy.unavailable.noProject.title)).toBeInTheDocument();
  });

  it("reports the indexing pass", () => {
    setState({ status: "running" });
    render(<ReferencesPanel />);
    expect(screen.getByText(copy.unavailable.indexing.title)).toBeInTheDocument();
    expect(screen.getByLabelText(copy.panel.title)).toHaveAttribute(
      "aria-busy",
      "true",
    );
  });

  it("reports an unsupported project", () => {
    setState({ status: "unsupported" });
    render(<ReferencesPanel />);
    expect(
      screen.getByText(copy.unavailable.unsupported.title),
    ).toBeInTheDocument();
    expect(
      screen.getByText(copy.unavailable.unsupported.detail),
    ).toBeInTheDocument();
  });

  it("reports an unavailable service", () => {
    setState({ status: "unavailable" });
    render(<ReferencesPanel />);
    expect(screen.getByText(copy.unavailable.offline.title)).toBeInTheDocument();
    expect(screen.getByText(copy.unavailable.offline.detail)).toBeInTheDocument();
  });

  it("waits for a snapshot that has not arrived", () => {
    setState({ status: "success", identity: null, data: null });
    render(<ReferencesPanel />);
    expect(screen.getByText(copy.unavailable.waiting.title)).toBeInTheDocument();
  });
});

describe("ReferencesPanel citations", () => {
  it("navigates to the citation the reader activates", async () => {
    ready();
    render(<ReferencesPanel />);
    const user = userEvent.setup();
    await user.click(screen.getByText("smith2020"));
    await waitFor(() => expect(mocks.navigateToProjectRange).toHaveBeenCalled());
    expect(mocks.navigateToProjectRange.mock.calls[0][0]).toMatchObject({
      source: "references",
    });
  });

  it("says no citation matches the filter", async () => {
    ready();
    render(<ReferencesPanel />);
    const user = userEvent.setup();
    await user.type(
      screen.getByRole("searchbox", { name: copy.filter.ariaLabelCitations }),
      "zzzq",
    );
    expect(
      await screen.findByText(copy.filter.noCitation.replace("{{query}}", "zzzq")),
    ).toBeInTheDocument();
  });

  it("offers an import when the project has no bibliography", async () => {
    ready({ "main.tex": String.raw`\section{Overview}` });
    render(<ReferencesPanel />);
    expect(screen.getByRole("status")).toHaveTextContent(copy.empty.citations);
    expect(screen.queryByRole("searchbox")).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: copy.panel.importAriaLabel }));
    expect(await screen.findByTestId("import-dialog")).toBeInTheDocument();
  });

  it("keeps a clearable filter as citations disappear and restores search with the data", async () => {
    const user = userEvent.setup();
    ready();
    render(<ReferencesPanel />);
    await user.type(screen.getByRole("searchbox"), "smith");
    act(() => { ready({ "main.tex": "" }); });
    expect(screen.getByRole("status")).toHaveTextContent(copy.empty.citations);
    await user.click(screen.getByRole("button", { name: copy.filter.clear }));
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getByRole("button", { name: copy.panel.importAriaLabel })).toHaveFocus();
    act(() => { ready(); });
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByText("smith2020")).toBeVisible();
  });

  it("does not suggest editing an empty read-only folder", () => {
    ready({ "main.tex": "" });
    const previous = useFolderAccessStore.getState();
    useFolderAccessStore.setState({ projectId: "project", status: { read_only: true, synced_with: null } });
    try {
      render(<ReferencesPanel />);
      expect(screen.getByRole("status")).toHaveTextContent(copy.empty.readOnly);
    } finally {
      useFolderAccessStore.setState(previous);
    }
  });

  it("opens the import dialog from the header action", async () => {
    ready();
    render(<ReferencesPanel />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(copy.panel.importAriaLabel));
    expect(await screen.findByTestId("import-dialog")).toBeInTheDocument();
  });

  it("does not render a self-promotional Cite Simpleafy row in the citation list", () => {
    ready();
    render(<ReferencesPanel />);
    expect(screen.queryByTestId("cite-simpleafy-row")).toBeNull();
  });

  it("notes a stale analysis with a muted app tooltip", async () => {
    const data = snapshot();
    openProject();
    setState({ status: "success", identity: data.identity, data, stale: true });
    render(<ReferencesPanel />);
    const info = screen.getByTestId("references-status-info");
    expect(info).toHaveClass("ml-auto", "text-muted-foreground");
    expect(info).toHaveAccessibleName(copy.notice.stale);
    expect(info).not.toHaveClass("text-amber-600", "dark:text-amber-400");
    const user = userEvent.setup();
    await user.hover(info);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      copy.notice.stale,
    );
    await user.unhover(info);
    await waitFor(() =>
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument(),
    );
    for (let step = 0; step < 12 && document.activeElement !== info; step += 1) {
      await user.tab();
    }
    expect(info).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      copy.notice.stale,
    );
    expect(screen.getAllByText(copy.notice.stale).length).toBeGreaterThan(0);
  });

  it("notes a partial analysis", () => {
    const data = snapshot();
    openProject();
    setState({ status: "partial", identity: data.identity, data, stale: false });
    render(<ReferencesPanel />);
    expect(screen.getAllByText(copy.notice.partial).length).toBeGreaterThan(0);
  });
});
