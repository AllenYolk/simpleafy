// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuxToc } from "@/lib/aux-numbers";
import { navigateToProjectRange } from "@/lib/project-intelligence/navigation";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { DocumentOutline } from "./DocumentOutline";

vi.mock("@/lib/project-intelligence/navigation", () => ({
  navigateToProjectRange: vi.fn(),
}));

const aux = vi.hoisted(() => ({ toc: null as AuxToc | null }));
vi.mock("@/lib/aux-numbers", () => ({
  currentAuxToc: () => aux.toc,
  subscribeAuxNumbers: () => () => undefined,
}));

function indexWith(
  sections: readonly {
    name: string;
    line: number;
    from: number;
    level: number;
    file?: string;
  }[],
) {
  return {
    defs: sections.map((section) => ({
      kind: "section" as const,
      name: section.name,
      file: section.file ?? "main.tex",
      line: section.line,
      from: section.from,
      to: section.from + section.name.length,
      nameFrom: section.from,
      nameTo: section.from + section.name.length,
      level: section.level,
    })),
    uses: [],
  };
}

function mount(
  index: ReturnType<typeof indexWith> | null,
  activePath: string,
  texts: Record<string, string> = {},
  projectId = "outline-project-a",
  mainDoc = "main.tex",
) {
  useIndexStore.setState({ index: index as never, texts });
  useFilesStore.setState({ projectId, activePath, mainDoc, files: {}, tree: [] } as never);
  return render(<DocumentOutline />);
}

function ControlledOutline() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="expand-controlled-outline"
        onClick={() => setCollapsed(false)}
      />
      <DocumentOutline
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
      />
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  aux.toc = null;
  useFilesStore.setState({ projectId: null, activePath: null, mainDoc: "main.tex", files: {}, tree: [] } as never);
});

describe("DocumentOutline", () => {
  it("lists the sections of the active document in order", () => {
    mount(
      indexWith([
        { name: "Introduction", line: 3, from: 10, level: 1 },
        { name: "Background", line: 9, from: 60, level: 1 },
        { name: "Attention", line: 14, from: 120, level: 2 },
      ]),
      "main.tex",
    );

    expect(screen.getByText("Introduction")).toBeInTheDocument();
    expect(screen.getByText("Background")).toBeInTheDocument();
    expect(screen.getByText("Attention")).toBeInTheDocument();
  });

  it("numbers headings as the last compile of the project did", () => {
    aux.toc = {
      projectId: "outline-project-a",
      mainDocument: "main.tex",
      entries: [
        { level: 2, number: "1", title: "Introduction", page: "1" },
        { level: 3, number: "1.1", title: "Scope", page: "2" },
      ],
    };
    const text = "\\section{Introduction}\n\\section*{Notation}\n\\subsection{Scope}";
    mount(
      indexWith([
        { name: "Introduction", line: 1, from: 0, level: 2 },
        { name: "Notation", line: 2, from: text.indexOf("\\section*"), level: 2 },
        { name: "Scope", line: 3, from: text.indexOf("\\subsection"), level: 3 },
      ]),
      "main.tex",
      { "main.tex": text },
    );

    expect(screen.getByRole("button", { name: "1 Introduction" })).toHaveAttribute(
      "data-tooltip",
      "1 Introduction · main.tex:1",
    );
    expect(screen.getByRole("button", { name: "Notation" })).toHaveAttribute(
      "data-tooltip",
      "Notation · main.tex:2",
    );
    expect(screen.getByRole("button", { name: "1.1 Scope" })).toHaveAttribute(
      "data-tooltip",
      "1.1 Scope · main.tex:3",
    );
    cleanup();

    mount(indexWith([{ name: "Introduction", line: 1, from: 0, level: 2 }]), "main.tex", { "main.tex": text }, "other");
    expect(screen.getByRole("button", { name: "Introduction" })).toHaveAttribute(
      "data-tooltip",
      "Introduction · main.tex:1",
    );
  });

  it("hides numbers after the current main document changes", () => {
    aux.toc = {
      projectId: "outline-project-a",
      mainDocument: "main.tex",
      entries: [{ level: 2, number: "1", title: "Introduction", page: "1" }],
    };
    const text = "\\section{Introduction}";
    mount(
      indexWith([{ name: "Introduction", line: 1, from: 0, level: 2 }]),
      "main.tex",
      { "main.tex": text },
      "outline-project-a",
      "other.tex",
    );

    expect(screen.getByRole("button", { name: "Introduction" })).toHaveAttribute(
      "data-tooltip",
      "Introduction · main.tex:1",
    );
  });

  it("presents escaped characters and project macros as readable titles", () => {
    mount(
      indexWith([
        {
          name: "Evaluation \\& Open-source Implementations",
          line: 3,
          from: 10,
          level: 1,
        },
        {
          name: "\\oursfull{} (\\oursabbrv{})",
          line: 9,
          from: 80,
          level: 2,
        },
        {
          name: "\\textbf{Results}: 100\\% of \\#1\\_rank costs \\$5",
          line: 12,
          from: 140,
          level: 2,
        },
        {
          name: "\\LaTeX{} systems vs.\\ alternatives",
          line: 15,
          from: 210,
          level: 2,
        },
      ]),
      "main.tex",
      {
        "main.tex": [
          "\\newcommand{\\oursfull}{Vision Transformer\\xspace}",
          "\\newcommand{\\oursabbrv}{ViT\\xspace}",
          "\\subsection{\\oursfull{} (\\oursabbrv{})}",
        ].join("\n"),
      },
    );

    expect(
      screen.getByText("Evaluation & Open-source Implementations"),
    ).toBeInTheDocument();
    expect(screen.getByText("Vision Transformer (ViT)"))
      .toBeInTheDocument();
    expect(
      screen.getByText("Results: 100% of #1_rank costs $5"),
    ).toBeInTheDocument();
    expect(screen.getByText("LaTeX systems vs. alternatives"))
      .toBeInTheDocument();
    expect(
      screen.getByText("LaTeX systems vs. alternatives").closest("button"),
    ).toHaveClass("text-[0.75rem]");
  });

  it("expands project macros from the indexed texts instead of every keystroke", () => {
    const sections = [{ name: "\\proj{} results", line: 2, from: 30, level: 1 }];
    mount(indexWith(sections), "main.tex", {
      "main.tex": "\\newcommand{\\proj}{Alpha}\n\\section{\\proj{} results}",
    });
    expect(screen.getByText("Alpha results")).toBeInTheDocument();

    act(() => {
      useIndexStore.setState({
        texts: { "main.tex": "\\newcommand{\\proj}{Beta}\n\\section{\\proj{} results}" },
      });
    });
    expect(screen.getByText("Alpha results")).toBeInTheDocument();

    act(() => {
      useIndexStore.setState({ index: indexWith(sections) as never });
    });
    expect(screen.getByText("Beta results")).toBeInTheDocument();
  });

  it("indents by heading depth so the shape reads without the titles", () => {
    mount(
      indexWith([
        { name: "Model Architecture", line: 3, from: 10, level: 1 },
        { name: "Attention", line: 6, from: 40, level: 2 },
      ]),
      "main.tex",
    );

    const parent = screen.getByText("Model Architecture").closest("div");
    const child = screen.getByText("Attention").closest("div");
    const indent = (element: Element | null | undefined) =>
      Number.parseFloat((element as HTMLElement | null)?.style.paddingLeft ?? "0");
    expect(indent(child)).toBeGreaterThan(indent(parent));
    expect(parent?.querySelectorAll("[data-tree-indent-guide]")).toHaveLength(0);
    const guides = child?.querySelectorAll("[data-tree-indent-guide]") ?? [];
    expect(guides).toHaveLength(1);
    expect(guides[0]).toHaveClass("border-l");
  });

  it("navigates through the shared project navigation, not a timed jump", () => {
    mount(
      indexWith([{ name: "Introduction", line: 3, from: 10, level: 1 }]),
      "main.tex",
    );

    fireEvent.click(screen.getByText("Introduction"));

    expect(navigateToProjectRange).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "main.tex",
        range: { from: 10, to: 22 },
      }),
    );
  });

  it("is expanded by default, because it answers the question you have while writing", () => {
    mount(
      indexWith([{ name: "Introduction", line: 3, from: 10, level: 1 }]),
      "main.tex",
    );

    const toggle = screen.getByRole("button", { name: /outline/i });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Introduction")).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Introduction")).toBeNull();
  });

  it("collapses descendant headings while keeping top-level headings visible", () => {
    mount(
      indexWith([
        { name: "Introduction", line: 3, from: 10, level: 1 },
        { name: "Motivation", line: 6, from: 40, level: 2 },
        { name: "Details", line: 9, from: 70, level: 3 },
        { name: "Results", line: 12, from: 100, level: 1 },
      ]),
      "main.tex",
    );

    const collapseAll = screen.getByRole("button", { name: "Collapse all headings" });
    expect(collapseAll).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Expand all headings" }),
    ).not.toBeInTheDocument();

    fireEvent.click(collapseAll);
    expect(screen.getByText("Introduction")).toBeInTheDocument();
    expect(screen.getByText("Results")).toBeInTheDocument();
    expect(screen.queryByText("Motivation")).not.toBeInTheDocument();
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Collapse all headings" }),
    ).not.toBeInTheDocument();
    const expandAll = screen.getByRole("button", { name: "Expand all headings" });
    expect(expandAll).toBe(collapseAll);
    expect(expandAll).toBeEnabled();

    fireEvent.click(expandAll);
    expect(screen.getByText("Motivation")).toBeInTheDocument();
    expect(screen.getByText("Details")).toBeInTheDocument();
  });

  it("toggles a heading branch without changing the navigation action", () => {
    mount(
      indexWith([
        { name: "Introduction", line: 3, from: 10, level: 1 },
        { name: "Motivation", line: 6, from: 40, level: 2 },
        { name: "Details", line: 9, from: 70, level: 3 },
      ]),
      "main.tex",
    );

    const branch = screen.getByRole("button", { name: "Collapse Motivation" });
    expect(branch).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(branch);
    expect(branch).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Details")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Motivation"));
    expect(navigateToProjectRange).toHaveBeenCalledWith(
      expect.objectContaining({ path: "main.tex", range: { from: 40, to: 50 } }),
    );
  });

  it("keeps a collapsed branch collapsed when an edit above it shifts every offset", () => {
    mount(
      indexWith([
        { name: "Introduction", line: 3, from: 10, level: 1 },
        { name: "Motivation", line: 6, from: 40, level: 2 },
        { name: "Details", line: 9, from: 70, level: 3 },
        { name: "Results", line: 12, from: 100, level: 1 },
      ]),
      "main.tex",
    );

    fireEvent.click(screen.getByRole("button", { name: "Collapse Motivation" }));
    expect(screen.queryByText("Details")).not.toBeInTheDocument();

    act(() => {
      useIndexStore.setState({
        index: indexWith([
          { name: "Introduction", line: 4, from: 17, level: 1 },
          { name: "Motivation", line: 7, from: 47, level: 2 },
          { name: "Details", line: 10, from: 77, level: 3 },
          { name: "Results", line: 13, from: 107, level: 1 },
        ]) as never,
      });
    });

    expect(
      screen.getByRole("button", { name: "Expand Motivation" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Details")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Motivation"));
    expect(navigateToProjectRange).toHaveBeenCalledWith(
      expect.objectContaining({ path: "main.tex", range: { from: 47, to: 57 } }),
    );
  });

  it("drops a collapsed branch once its heading is renamed", async () => {
    mount(
      indexWith([
        { name: "Motivation", line: 6, from: 40, level: 2 },
        { name: "Details", line: 9, from: 70, level: 3 },
      ]),
      "main.tex",
    );

    fireEvent.click(screen.getByRole("button", { name: "Collapse Motivation" }));
    expect(screen.queryByText("Details")).not.toBeInTheDocument();

    act(() => {
      useIndexStore.setState({
        index: indexWith([
          { name: "Rationale", line: 6, from: 40, level: 2 },
          { name: "Details", line: 9, from: 70, level: 3 },
        ]) as never,
      });
    });

    await waitFor(() =>
      expect(screen.getByText("Details")).toBeInTheDocument(),
    );
  });

  it("resets collapsed headings for a different project with an identical outline", async () => {
    const index = indexWith([
      { name: "Introduction", line: 3, from: 10, level: 1 },
      { name: "Motivation", line: 6, from: 40, level: 2 },
    ]);
    const { rerender } = mount(index, "main.tex", {}, "outline-project-a");

    fireEvent.click(screen.getByRole("button", { name: "Collapse all headings" }));
    expect(screen.queryByText("Motivation")).not.toBeInTheDocument();

    useFilesStore.setState({ projectId: "outline-project-b" } as never);
    rerender(<DocumentOutline />);

    await waitFor(() =>
      expect(screen.getByText("Motivation")).toBeInTheDocument(),
    );
  });

  it("keeps whole-section collapse controlled by its owner", () => {
    useIndexStore.setState({
      index: indexWith([{ name: "Introduction", line: 3, from: 10, level: 1 }]) as never,
    });
    useFilesStore.setState({ activePath: "main.tex" } as never);
    const onCollapsedChange = vi.fn();
    render(
      <DocumentOutline collapsed={false} onCollapsedChange={onCollapsedChange} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /outline/i }));
    expect(onCollapsedChange).toHaveBeenCalledWith(true);
    expect(screen.getByText("Introduction")).toBeInTheDocument();
  });

  it("starts empty outlines closed and shows one hint on expansion", async () => {
    mount(indexWith([]), "main.tex");
    const outlineToggle = screen.getByRole("button", { name: /outline/i });
    await waitFor(() =>
      expect(outlineToggle).toHaveAttribute(
        "aria-expanded",
        "false",
      ),
    );
    outlineToggle.focus();
    fireEvent.click(outlineToggle);
    expect(screen.getByRole("status")).toHaveTextContent("Add a section heading");
    expect(screen.queryByRole("button", { name: "Collapse all headings" })).toBeNull();
    expect(outlineToggle).toHaveFocus();
  });

  it("distinguishes indexing from an empty outline", () => {
    useIndexStore.setState({ building: true });
    mount(indexWith([]), "main.tex");
    expect(screen.getByRole("status")).toHaveTextContent("Mapping project structure");
    act(() => useIndexStore.setState({ building: false }));
    expect(screen.getByRole("button", { name: /outline/i })).toHaveAttribute("aria-expanded", "false");
  });

  it("does not collapse a failed analysis as an empty document", () => {
    const previous = useIndexStore.getState().intelligenceState;
    useIndexStore.setState({ intelligenceState: { ...previous, status: "error" } });
    try {
      mount(indexWith([]), "main.tex");
      expect(screen.getByRole("status")).toHaveTextContent("Structure could not be built");
    } finally {
      useIndexStore.setState({ intelligenceState: previous });
    }
  });

  it("reopens when the active empty document gains its first heading", async () => {
    useIndexStore.setState({ index: indexWith([]) as never, texts: {} });
    useFilesStore.setState({
      projectId: "outline-project-a",
      activePath: "main.tex",
    } as never);
    render(<ControlledOutline />);
    const outlineToggle = screen.getByRole("button", { name: /outline/i });

    await waitFor(() =>
      expect(outlineToggle).toHaveAttribute("aria-expanded", "false"),
    );

    act(() => {
      useIndexStore.setState({
        index: indexWith([
          { name: "Introduction", line: 3, from: 10, level: 1 },
        ]) as never,
      });
    });

    await waitFor(() => {
      expect(outlineToggle).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByText("Introduction")).toBeInTheDocument();
    });
    act(() => useIndexStore.setState({ index: indexWith([]) as never }));
    expect(screen.getByRole("status")).toHaveTextContent("Add a section heading");
  });

  it("keeps an empty controlled outline open after its owner expands it", async () => {
    useIndexStore.setState({ index: indexWith([]) as never, texts: {} });
    useFilesStore.setState({
      projectId: "outline-project-a",
      activePath: "main.tex",
    } as never);
    render(<ControlledOutline />);
    const outlineToggle = screen.getByRole("button", { name: /outline/i });

    await waitFor(() =>
      expect(outlineToggle).toHaveAttribute("aria-expanded", "false"),
    );

    fireEvent.click(screen.getByTestId("expand-controlled-outline"));
    await act(async () => {
      await Promise.resolve();
    });

    expect(outlineToggle).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText("Add a section heading to see it here."),
    ).toBeInTheDocument();
  });

  it("keeps automatic empty-outline ownership across empty documents", async () => {
    mount(indexWith([]), "first.tex");
    const outlineToggle = screen.getByRole("button", { name: /outline/i });

    await waitFor(() =>
      expect(outlineToggle).toHaveAttribute("aria-expanded", "false"),
    );

    act(() => {
      useFilesStore.setState({ activePath: "second.tex" } as never);
    });
    await waitFor(() =>
      expect(outlineToggle).toHaveAttribute("aria-expanded", "false"),
    );

    act(() => {
      useIndexStore.setState({
        index: indexWith([
          {
            name: "Results",
            line: 8,
            from: 60,
            level: 1,
            file: "second.tex",
          },
        ]) as never,
      });
    });

    await waitFor(() => {
      expect(outlineToggle).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByText("Results")).toBeInTheDocument();
    });
  });

  it("keeps a manual collapse when an empty document is followed by headings", async () => {
    mount(
      indexWith([
        {
          name: "Introduction",
          line: 3,
          from: 10,
          level: 1,
          file: "first.tex",
        },
      ]),
      "first.tex",
    );
    const outlineToggle = screen.getByRole("button", { name: /outline/i });

    fireEvent.click(outlineToggle);
    expect(outlineToggle).toHaveAttribute("aria-expanded", "false");

    act(() => {
      useIndexStore.setState({ index: indexWith([]) as never });
      useFilesStore.setState({ activePath: "empty.tex" } as never);
    });
    await waitFor(() =>
      expect(outlineToggle).toHaveAttribute("aria-expanded", "false"),
    );

    act(() => {
      useIndexStore.setState({
        index: indexWith([
          {
            name: "Results",
            line: 8,
            from: 60,
            level: 1,
            file: "next.tex",
          },
        ]) as never,
      });
      useFilesStore.setState({ activePath: "next.tex" } as never);
    });
    await waitFor(() =>
      expect(outlineToggle).toHaveAttribute("aria-expanded", "false"),
    );
  });
});
