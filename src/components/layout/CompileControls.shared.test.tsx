// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { LATEX_ENGINE } from "@/lib/document-engine";
import { useCoauthorEdits } from "@/lib/live-file-mirror";
import { useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { CompileControls } from "./CompileControls";

const copy = enShell.compile;
const setEngine = vi.fn(async (_engine: string, _flavor?: string | null) => {});

async function openOptions() {
  const user = userEvent.setup();
  await user.click(screen.getByLabelText(copy.options));
  await screen.findByRole("menu");
  return user;
}

beforeEach(() => {
  vi.clearAllMocks();
  useFilesStore.setState({
    projectId: "p1",
    engine: LATEX_ENGINE,
    engineLoaded: true,
    mainDoc: "main.tex",
    activePath: "main.tex",
    files: { "main.tex": { content: "hello" } },
    tree: [{ path: "main.tex", is_dir: false }],
    setEngine,
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useCompileStore.setState({
    status: "idle",
    autoCompile: false,
    compileMode: "normal",
    checkSyntaxBeforeCompile: true,
    stopOnFirstError: false,
    lastCompileCheckpoint: null,
  } as unknown as ReturnType<typeof useCompileStore.getState>);
  useSettingsStore.setState({ viewMode: "editor" });
});

describe("picking the compiler", () => {
  it("lets the user pick the compiler to use", async () => {
    render(<CompileControls />);
    const user = await openOptions();
    await user.click(screen.getByTestId("compiler-xelatex"));
    expect(setEngine).toHaveBeenCalledWith("latexmk", "xelatex");
  });
});

describe("coauthor changes and the compile button", () => {
  afterEach(() => {
    useCoauthorEdits.setState({ projectId: null, path: null, text: null, at: null });
    useCompileStore.setState({ lastCompiledAt: null });
  });

  it("shows a dot once coauthors changed the project after the last compile", () => {
    useCompileStore.setState({ lastCompiledAt: 1_000 });
    useCoauthorEdits.setState({ projectId: "p1", path: "main.tex", text: "theirs", at: 2_000 });
    render(<CompileControls />);
    expect(screen.getByTestId("compile-coauthors-dot")).toBeInTheDocument();
  });

  it.each([
    ["an edit before the last compile", { lastCompiledAt: 3_000, edit: { projectId: "p1", at: 2_000 } }],
    ["another project's edit", { lastCompiledAt: 1_000, edit: { projectId: "p2", at: 2_000 } }],
    ["no compile yet", { lastCompiledAt: null, edit: { projectId: "p1", at: 2_000 } }],
  ] as const)("shows no dot for %s", (_label, { lastCompiledAt, edit }) => {
    useCompileStore.setState({ lastCompiledAt });
    useCoauthorEdits.setState({ ...edit, path: "main.tex", text: "theirs" });
    render(<CompileControls />);
    expect(screen.queryByTestId("compile-coauthors-dot")).toBeNull();
  });
});
