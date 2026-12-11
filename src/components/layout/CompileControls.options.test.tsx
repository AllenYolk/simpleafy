// @vitest-environment jsdom

import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { useCompileStore } from "@/store/compile";
import { useCompileRootStore } from "@/store/compile-root";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";
import { LATEX_ENGINE, UNKNOWN_ENGINE } from "@/lib/document-engine";
import { CompileControls } from "./CompileControls";

const copy = enShell.compile;

const recompile = vi.fn(async () => {});
const stopCompile = vi.fn(async () => {});
const setEngine = vi.fn(async (_engine: string, _flavor?: string | null, _mode?: "v1" | "v2" | null) => {});
const refreshEngine = vi.fn(async () => {});
const SYSTEM_TEX = { ...LATEX_ENGINE, id: "latexmk", tex_flavor: null };

async function openOptions() {
  const user = userEvent.setup();
  await user.click(screen.getByLabelText(copy.options));
  await screen.findByRole("menu");
  return user;
}

beforeEach(() => {
  recompile.mockClear();
  stopCompile.mockClear();
  setEngine.mockReset().mockResolvedValue(undefined);
  refreshEngine.mockReset().mockResolvedValue(undefined);
  useToastStore.getState().reset();
  useFilesStore.setState({
    projectId: "p1",
    engine: LATEX_ENGINE,
    engineLoaded: true,
    mainDoc: "main.tex",
    activePath: "main.tex",
    files: { "main.tex": { content: "hello" } },
    tree: [{ path: "main.tex", is_dir: false }],
    setEngine,
    refreshEngine,
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useCompileStore.setState({
    status: "idle",
    autoCompile: false,
    compileMode: "normal",
    checkSyntaxBeforeCompile: true,
    stopOnFirstError: false,
    lastCompileCheckpoint: null,
    recompile,
    stopCompile,
  } as unknown as ReturnType<typeof useCompileStore.getState>);
  useSettingsStore.setState({ viewMode: "editor" });
  useCompileRootStore.setState({ followOpenFile: true, latexUnits: null });
});

describe("CompileControls button", () => {
  it("reveals the preview pane when a compile starts from editor-only", async () => {
    render(<CompileControls />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(copy.compile));
    expect(useSettingsStore.getState().viewMode).toBe("split");
    expect(recompile).toHaveBeenCalled();
  });

  it("renames itself once a compile has produced a result", () => {
    useCompileStore.setState({ status: "success" });
    render(<CompileControls />);
    expect(screen.getByLabelText(copy.recompile)).toBeInTheDocument();
  });

  it("disables itself while a compile runs", () => {
    useCompileStore.setState({ status: "compiling" });
    render(<CompileControls />);
    expect(screen.getByTestId("compile-button")).toBeDisabled();
    expect(screen.getByTestId("compile-options-button")).toBeEnabled();
  });

  it("disables both halves before the engine resolves", () => {
    useFilesStore.setState({ engineLoaded: false });
    render(<CompileControls />);
    expect(screen.getByTestId("compile-button")).toBeDisabled();
    expect(screen.getByTestId("compile-options-button")).toBeDisabled();
  });
});

describe("CompileControls colours", () => {
  it("keeps Direction A high-contrast button foreground on both halves when hovered or open", () => {
    render(<CompileControls />);
    for (const id of ["compile-button", "compile-options-button"]) {
      const button = screen.getByTestId(id);
      expect(button).toHaveClass("bg-[#1D2026]", "text-white", "hover:text-white", "dark:bg-[#E8EAEE]", "dark:text-[#111216]", "h-[26px]");
      expect(button).not.toHaveClass("hover:text-accent-foreground");
    }
    expect(screen.getByTestId("compile-options-button")).toHaveClass("data-[state=open]:text-white", "dark:data-[state=open]:text-[#111216]");
  });
});

describe("CompileControls options menu", () => {
  it("labels the core preference groups and omits removed low-frequency groups", async () => {
    render(<CompileControls />);
    await openOptions();
    for (const label of [
      copy.autoCompile.title,
      copy.target.title,
      copy.compiler.title,
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    for (const removed of [copy.mode.title, copy.syntax.title, copy.errors.title]) {
      expect(screen.queryByText(removed)).not.toBeInTheDocument();
    }
  });

  it("turns auto compile on", async () => {
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByRole("menuitemradio", { name: copy.autoCompile.on }));
    await waitFor(() => expect(useCompileStore.getState().autoCompile).toBe(true));
  });

  it("pins a compiler flavor through latexmk", async () => {
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByTestId("compiler-lualatex"));
    await waitFor(() => expect(setEngine).toHaveBeenCalledWith("latexmk", "lualatex"));
  });

  it("omits upLaTeX and pLaTeX from the compiler options", async () => {
    render(<CompileControls />);
    await openOptions();
    expect(screen.queryByTestId("compiler-uplatex")).not.toBeInTheDocument();
    expect(screen.queryByTestId("compiler-platex")).not.toBeInTheDocument();
    expect(screen.getByTestId("compiler-tectonic-v1")).toBeInTheDocument();
    expect(screen.getByTestId("compiler-auto")).toBeInTheDocument();
    expect(screen.getByTestId("compiler-pdflatex")).toBeInTheDocument();
    expect(screen.getByTestId("compiler-xelatex")).toBeInTheDocument();
    expect(screen.getByTestId("compiler-lualatex")).toBeInTheDocument();
  });

  it("lets latexmk pick the compiler", async () => {
    useFilesStore.setState({
      engine: { ...LATEX_ENGINE, id: "latexmk", tex_flavor: "xelatex" },
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByTestId("compiler-auto"));
    await waitFor(() => expect(setEngine).toHaveBeenCalledWith("latexmk", null));
  });

  it("switches back to the bundled engine", async () => {
    useFilesStore.setState({
      engine: { ...LATEX_ENGINE, id: "latexmk", tex_flavor: null },
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByTestId("compiler-tectonic-v1"));
    await waitFor(() => expect(setEngine).toHaveBeenCalledWith("xetex", null, "v1"));
  });

  it("tells the user once when the compiler switch is refused", async () => {
    setEngine.mockRejectedValue(new Error("latexmk is not installed"));
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByTestId("compiler-lualatex"));
    await waitFor(() =>
      expect(useToastStore.getState().toasts).toEqual([
        expect.objectContaining({
          key: "engine-switch:p1",
          kind: "error",
          message: enShell.enginePicker.switchFailed,
        }),
      ]),
    );
  });

  it("says why when a read-only folder refuses the compiler switch", async () => {
    setEngine.mockRejectedValue(`@simpleafy/error:${JSON.stringify({
      code: "project.folder_read_only",
      params: { name: "project.json" },
      detail: null,
    })}`);
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByTestId("compiler-lualatex"));
    await waitFor(() =>
      expect(useToastStore.getState().toasts).toEqual([
        expect.objectContaining({
          key: "engine-switch:p1",
          kind: "error",
          message: "Simpleafy can't make this change because project.json or its folder is read-only. Copy the folder you opened into your library and edit it there.",
        }),
      ]),
    );
  });

  it("ignores a choice that is already explicitly pinned", async () => {
    useFilesStore.setState({ engine: { ...LATEX_ENGINE, tectonic_mode: "v1" } });
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByTestId("compiler-tectonic-v1"));
    expect(setEngine).not.toHaveBeenCalled();
  });

  it("hides the LaTeX-only options for an engine that is not LaTeX", async () => {
    useFilesStore.setState({
      engine: UNKNOWN_ENGINE,
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    await openOptions();
    expect(screen.queryByText(copy.compiler.title)).not.toBeInTheDocument();
    expect(screen.getByText(copy.autoCompile.title)).toBeInTheDocument();
    expect(screen.queryByText(copy.mode.title)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.syntax.title)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.errors.title)).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: copy.fromScratch })).toBeInTheDocument();
  });

  it("keeps removed compile option groups hidden for latexmk as well", async () => {
    useFilesStore.setState({
      engine: { ...LATEX_ENGINE, id: "latexmk", tex_flavor: null },
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    await openOptions();
    expect(screen.getByText(copy.autoCompile.title)).toBeInTheDocument();
    expect(screen.getByText(copy.compiler.title)).toBeInTheDocument();
    expect(screen.queryByText(copy.mode.title)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.syntax.title)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.errors.title)).not.toBeInTheDocument();
  });

  it("stops a running compile from the menu", async () => {
    useCompileStore.setState({ status: "compiling" });
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByRole("menuitem", { name: copy.stop }));
    await waitFor(() => expect(stopCompile).toHaveBeenCalled());
  });

  it("recompiles from scratch and reveals the preview", async () => {
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByRole("menuitem", { name: copy.fromScratch }));
    await waitFor(() =>
      expect(recompile).toHaveBeenCalledWith({ fromScratch: true }),
    );
    expect(useSettingsStore.getState().viewMode).toBe("split");
  });

  it("never offers to compile a whole project", async () => {
    render(<CompileControls />);
    await openOptions();
    expect(screen.queryByRole("menuitem", { name: copy.wholeProject })).not.toBeInTheDocument();
  });
});

describe("CompileControls external commands", () => {
  it("keeps the external commands switch out of the menu", async () => {
    useFilesStore.setState({
      engine: SYSTEM_TEX,
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    await openOptions();
    expect(screen.queryByRole("menuitemcheckbox")).not.toBeInTheDocument();
  });
});

async function compileTooltip(): Promise<HTMLElement> {
  await userEvent.setup().hover(screen.getByTestId("compile-button"));
  return screen.findByRole("tooltip");
}

describe("CompileControls compile target note", () => {
  it("says nothing extra while the stored main document is in effect", async () => {
    render(<CompileControls />);
    expect(screen.queryByTestId("tex-root-broken")).not.toBeInTheDocument();
    expect(await compileTooltip()).not.toHaveTextContent(copy.texRootDocument.split(" ")[0]);
  });

  it("names the document a root comment redirects to", async () => {
    useFilesStore.setState({
      activePath: "chapter.tex",
      files: {
        "chapter.tex": { content: "% !TEX root = main.tex\n" },
        "main.tex": { content: "" },
      },
      tree: [
        { path: "chapter.tex", is_dir: false },
        { path: "main.tex", is_dir: false },
      ],
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    expect(await compileTooltip()).toHaveTextContent(
      copy.texRootOverride.replace("{{path}}", "main.tex").replace("{{file}}", "chapter.tex"),
    );
  });

  it("warns when the root comment points nowhere", () => {
    useFilesStore.setState({
      activePath: "chapter.tex",
      files: { "chapter.tex": { content: "% !TEX root = missing.tex\n" } },
      tree: [{ path: "chapter.tex", is_dir: false }],
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    expect(screen.getByTestId("tex-root-broken")).toHaveTextContent(
      copy.texRootLabel,
    );
  });

  it("warns when the root comment points at a file LaTeX can't compile", async () => {
    useFilesStore.setState({
      activePath: "chapter.tex",
      files: { "chapter.tex": { content: "% !TEX root = notes.md\n" } },
      tree: [
        { path: "chapter.tex", is_dir: false },
        { path: "notes.md", is_dir: false },
      ],
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    const user = userEvent.setup();
    await user.hover(screen.getByTestId("tex-root-broken"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      copy.texRootNotTex.replace("{{file}}", "chapter.tex").replace("{{target}}", "notes.md"),
    );
  });

  it("says when the open file compiles because it has its own \\documentclass", async () => {
    const letter = "\\documentclass{letter}\n\\begin{document}\n\\end{document}\n";
    useFilesStore.setState({
      activePath: "response.tex",
      openTabs: ["response.tex"],
      files: { "response.tex": { content: letter }, "main.tex": { content: "" } },
      tree: [
        { path: "response.tex", is_dir: false },
        { path: "main.tex", is_dir: false },
      ],
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    expect(await compileTooltip()).toHaveTextContent(
      copy.texRootDocument.replace("{{path}}", "response.tex"),
    );
  });

  it("names the document that includes the open file", async () => {
    useFilesStore.setState({
      activePath: "supplement/methods.tex",
      files: { "supplement/methods.tex": { content: "\\section{Methods}\n" } },
      tree: [
        { path: "supplement/methods.tex", is_dir: false },
        { path: "supplement.tex", is_dir: false },
        { path: "main.tex", is_dir: false },
      ],
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    useCompileRootStore.setState({
      latexUnits: {
        projectId: "p1",
        units: { roots: ["main.tex", "supplement.tex"], groups: [[1]], fileGroups: { "supplement/methods.tex": 0 }, openUnits: [] },
      },
    });
    render(<CompileControls />);
    expect(await compileTooltip()).toHaveTextContent(
      copy.texRootInclude.replace("{{path}}", "supplement.tex").replace("{{file}}", "supplement/methods.tex"),
    );
  });
});

describe("CompileControls compile target", () => {
  it("switches between following the open file and the main document", async () => {
    const letter = "\\documentclass{letter}\n\\begin{document}\n\\end{document}\n";
    useFilesStore.setState({
      activePath: "response.tex",
      files: { "response.tex": { content: letter } },
      tree: [
        { path: "response.tex", is_dir: false },
        { path: "main.tex", is_dir: false },
      ],
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<CompileControls />);
    const user = await openOptions();
    expect(screen.getByTestId("compile-target-open")).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByTestId("compile-target-main"));
    expect(useCompileRootStore.getState().followOpenFile).toBe(false);
    await user.keyboard("{Escape}");
    expect(await compileTooltip()).not.toHaveTextContent("response.tex");
  });

  it("is offered for the project, with a way to change the main document", async () => {
    render(<CompileControls />);
    await openOptions();
    expect(screen.getByTestId("compile-target-open")).toBeInTheDocument();
    expect(screen.getByTestId("compile-change-main")).toHaveTextContent(copy.target.change);
  });
});

describe("Tectonic project mode choices", () => {
  it("disables V2 without a manifest and explains why in a hover Tooltip without permanent menu text", async () => {
    render(<CompileControls />);
    const user = await openOptions();
    const v2 = screen.getByTestId("compiler-tectonic-v2");
    expect(v2).toHaveAttribute("aria-disabled", "true");
    expect(v2).not.toHaveAttribute("title");
    expect(v2).toHaveClass("whitespace-nowrap");
    // No permanent inline paragraph in the menu; only the sr-only a11y description exists before hover.
    expect(document.querySelector("p")).toBeNull();
    expect(screen.queryByRole("tooltip")).toBeNull();
    const description = document.getElementById(v2.getAttribute("aria-describedby") ?? "");
    expect(description).toHaveTextContent(copy.compiler.tectonicProjectRequired);
    expect(description).toHaveClass("sr-only");
    // Hovering the disabled item's Tooltip trigger reveals the tooltip bubble.
    await user.hover(v2.parentElement ?? v2);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(copy.compiler.tectonicProjectRequired);
    await user.hover(screen.getByTestId("compiler-tectonic-v1"));
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    expect(screen.getByTestId("compiler-tectonic-v1")).toHaveAttribute("aria-checked", "true");
    await user.click(v2);
    expect(setEngine).not.toHaveBeenCalled();
  });

  it("follows a root manifest by default and permits an explicit V1 choice", async () => {
    useFilesStore.setState({ engine: { ...LATEX_ENGINE, has_tectonic_project: true } });
    render(<CompileControls />);
    const user = await openOptions();
    expect(screen.getByTestId("compiler-tectonic-v2")).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByTestId("compiler-tectonic-v1"));
    await waitFor(() => expect(setEngine).toHaveBeenCalledWith("xetex", null, "v1"));
  });

  it("pins a checked automatic choice instead of silently leaving it automatic", async () => {
    useFilesStore.setState({ engine: { ...LATEX_ENGINE, has_tectonic_project: true } });
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByTestId("compiler-tectonic-v2"));
    await waitFor(() => expect(setEngine).toHaveBeenCalledExactlyOnceWith("xetex", null, "v2"));
  });

  it("switches a pinned V1 project back to V2", async () => {
    useFilesStore.setState({ engine: { ...LATEX_ENGINE, tectonic_mode: "v1", has_tectonic_project: true } });
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByTestId("compiler-tectonic-v2"));
    await waitFor(() => expect(setEngine).toHaveBeenCalledExactlyOnceWith("xetex", null, "v2"));
  });

  it("refreshes availability after removal and displays the V1 fallback", async () => {
    useFilesStore.setState({ engine: { ...LATEX_ENGINE, tectonic_mode: "v2", has_tectonic_project: true }, tree: [{ path: "Tectonic.toml", is_dir: false }] });
    refreshEngine.mockImplementation(async () => { useFilesStore.setState({ engine: { ...LATEX_ENGINE, tectonic_mode: "v2", has_tectonic_project: false } }); });
    render(<CompileControls />);
    act(() => useFilesStore.setState({ tree: [{ path: "main.tex", is_dir: false }] }));
    await waitFor(() => expect(refreshEngine).toHaveBeenCalledOnce());
    await openOptions();
    expect(screen.getByTestId("compiler-tectonic-v1")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("compiler-tectonic-v2")).toHaveAttribute("aria-disabled", "true");
  });

  it("automatically selects V2 when a root manifest is added", async () => {
    refreshEngine.mockImplementation(async () => {
      useFilesStore.setState({ engine: { ...LATEX_ENGINE, has_tectonic_project: true } });
    });
    render(<CompileControls />);
    act(() => useFilesStore.setState({ tree: [{ path: "Tectonic.toml", is_dir: false }] }));
    await waitFor(() => expect(refreshEngine).toHaveBeenCalledOnce());
    await openOptions();
    expect(screen.getByTestId("compiler-tectonic-v2")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("compiler-tectonic-v2")).not.toHaveAttribute("aria-disabled");
    expect(setEngine).not.toHaveBeenCalled();
  });
});
