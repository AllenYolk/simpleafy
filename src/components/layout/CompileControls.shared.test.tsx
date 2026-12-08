// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { LATEX_ENGINE } from "@/lib/document-engine";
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

describe("compile button indicator", () => {
  it("never renders the removed coauthor changes dot", () => {
    render(<CompileControls />);
    expect(screen.queryByTestId("compile-coauthors-dot")).toBeNull();
  });
});
