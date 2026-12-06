// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { LATEX_ENGINE } from "@/lib/document-engine";
import type { DocumentEngineDescriptor } from "@/lib/tauri";
import { CompileControlsView, type CompileControlsViewProps } from "./CompileControls";

const auto = enShell.compile.autoCompile;

function renderView(engine: DocumentEngineDescriptor, over: Partial<CompileControlsViewProps> = {}) {
  return render(
    <CompileControlsView
      engine={engine}
      engineLoaded
      setEngine={vi.fn(async () => {})}
      recompile={vi.fn()}
      stopCompile={vi.fn(async () => {})}
      autoCompile={false}
      setAutoCompile={vi.fn()}
      compileMode="normal"
      setCompileMode={vi.fn()}
      checkSyntaxBeforeCompile
      setCheckSyntaxBeforeCompile={vi.fn()}
      stopOnFirstError={false}
      setStopOnFirstError={vi.fn()}
      status="idle"
      compileRevision={0}
      {...over}
    />,
  );
}

async function openOptions() {
  const user = userEvent.setup();
  await user.click(screen.getByLabelText(enShell.compile.options));
  await screen.findByRole("menu");
  return user;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("auto compile", () => {
  it("has no separate live preview group", async () => {
    renderView(LATEX_ENGINE, { autoCompile: true });
    await openOptions();
    expect(screen.queryByTestId("typst-live-preview")).not.toBeInTheDocument();
    expect(screen.queryByText("Live preview")).not.toBeInTheDocument();
    expect(screen.queryByText("Update the PDF as I type")).not.toBeInTheDocument();
    expect(screen.getAllByRole("menuitemradio", { name: auto.on })).toHaveLength(1);
  });

  it("turns auto compile on for the project", async () => {
    const setAutoCompile = vi.fn();
    renderView(LATEX_ENGINE, { setAutoCompile });
    const user = await openOptions();
    await user.click(screen.getByRole("menuitemradio", { name: auto.on }));
    expect(setAutoCompile).toHaveBeenCalledWith(true);
  });

  it("keeps Stop compilation off while nothing is compiling", async () => {
    renderView(LATEX_ENGINE);
    await openOptions();
    expect(screen.getByRole("menuitem", { name: enShell.compile.stop })).toHaveAttribute("data-disabled");
  });
});
