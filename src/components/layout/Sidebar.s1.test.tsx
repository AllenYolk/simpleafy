// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registry } from "@simpleafy/registry";
import { registerRailTabs } from "@/contributions/tabs";
import { Sidebar } from "./Sidebar";
import { DocumentOutline } from "./DocumentOutline";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";
import { useMcpActivityStore } from "@/store/mcp-activity";
import { useProjectAnalysisStore } from "@/store/project-analysis";
import { useSettingsStore } from "@/store/settings";
import { ThemeProvider } from "@/lib/theme";

vi.mock("@/components/files/FileTree", () => ({
  FileTree: () => <div data-testid="mock-file-tree" />,
}));

beforeEach(() => {
  registry.railTabs.length = 0;
  registerRailTabs();
  useSettingsStore.setState({ railTab: "files", showTree: true });
  useFilesStore.setState({
    projectId: "proj-s1",
    projectKind: "",
    activePath: "main.tex",
    mainDoc: "main.tex",
    files: {},
    tree: [],
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useMcpActivityStore.setState({ serverRunning: false });
  useManuscriptMetaStore.getState().reset();
  useProjectAnalysisStore.getState().setLanguageService({ kind: null, readiness: "unavailable" });
});

afterEach(() => {
  registry.railTabs.length = 0;
  useAcpSessionsStore.setState({ activeByProject: {}, activeTurnScopes: {}, composers: {} });
});

describe("Sidebar S1 redesign (#221)", () => {
  it("recesses into Layer 0 with a 40px top bar and distributes dynamic 4/5/6 rail tabs equally", () => {
    const view = render(
      <ThemeProvider>
        <Sidebar />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("sidebar-root")).toHaveClass("bg-[var(--workspace-shell)]", "pr-2", "pb-1", "pl-1");
    expect(screen.getByTestId("s1-sidebar-top")).toHaveClass("h-[40px]", "mb-[10px]");
    const track = screen.getByTestId("s1-rail-track");
    expect(track).toHaveClass("h-[30px]", "w-full", "bg-[var(--nav-track)]");

    // Without MCP running: 5 tabs (files, search, refs, preflight, source-control)
    const count5 = track.querySelectorAll('[data-tour^="rail-"]').length;
    expect(count5).toBeGreaterThanOrEqual(4);
    for (const btn of track.querySelectorAll('[data-tour^="rail-"]')) {
      expect(btn.parentElement).toHaveClass("flex-1");
    }

    // With MCP running: dynamically gains 1 more tab with equal flex
    useMcpActivityStore.setState({ serverRunning: true });
    view.rerender(
      <ThemeProvider>
        <Sidebar />
      </ThemeProvider>,
    );
    const count6 = track.querySelectorAll('[data-tour^="rail-"]').length;
    expect(count6).toBe(count5 + 1);
  });

  it("renders sidebar footer only from real state sources and omits missing items", () => {
    const view = render(
      <ThemeProvider>
        <Sidebar />
      </ThemeProvider>,
    );
    expect(screen.queryByTestId("sidebar-footer")).toBeNull();

    useProjectAnalysisStore.getState().setLanguageService({ kind: "texlab", readiness: "ready" });
    useManuscriptMetaStore.getState().setWordCount("proj-s1", 6420, 1);
    view.rerender(
      <ThemeProvider>
        <Sidebar />
      </ThemeProvider>,
    );
    const footer = screen.getByTestId("sidebar-footer");
    expect(footer).toHaveTextContent("texlab ready");
    expect(footer).toHaveTextContent("6,420 w");

    act(() => useProjectAnalysisStore.getState().setLanguageService({ readiness: "setup_required" }));
    expect(screen.queryByText("texlab ready")).toBeNull();
  });

  it("shows the 6px signal scope dot on the outline section matching the active Agent scope", () => {
    useIndexStore.setState({
      building: false,
      texts: { "main.tex": "\\section{Intro}\nHello\n\\section{Method}\nWorld" },
      index: {
        defs: [
          { kind: "section", name: "Intro", file: "main.tex", line: 1, from: 0, to: 15, nameFrom: 0, nameTo: 15, level: 1 },
          { kind: "section", name: "Method", file: "main.tex", line: 3, from: 22, to: 38, nameFrom: 22, nameTo: 38, level: 1 },
        ],
        uses: [],
      } as never,
    });
    useAcpSessionsStore.setState({
      activeByProject: { "proj-s1": "s1" },
      composers: {
        s1: {
          input: "",
          attachments: [],
          agentId: null,
          scope: { kind: "section", path: "main.tex", from: 22, to: 44, text: "\\section{Method}\nWorld", label: "Method" },
        },
      } as never,
    });
    render(<DocumentOutline />);
    expect(screen.getAllByTestId("outline-scope-dot")).toHaveLength(1);
    expect(screen.getByTestId("outline-scope-dot")).toHaveClass("size-[6px]", "bg-[var(--signal)]");
  });
});
