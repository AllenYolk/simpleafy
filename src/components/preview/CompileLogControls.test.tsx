// @vitest-environment jsdom
import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import enPreview from "@/i18n/locales/en/preview.json" with { type: "json" };
import type { CompileState } from "@/store/compile";
import { CompileLogControls } from "./CompileLogControls";

const copy = enPreview.toolbar;

type Errors = CompileState["errors"];

function issue(kind: "error" | "warning"): Errors[number] {
  return { kind, message: `${kind} text`, file: "main.tex", line: 3 } as Errors[number];
}

function renderControls(status: CompileState["status"], errors: Errors, compileTimeMs: number | null = 1234) {
  const onToggle = vi.fn();
  const view = render(
    <CompileLogControls active={false} onFailure={vi.fn()} onToggle={onToggle} status={status} errors={errors} compileTimeMs={compileTimeMs} />,
  );
  return { onToggle, view };
}

describe("CompileLogControls", () => {
  it("reports a clean build with its duration and opens the logs", async () => {
    const { onToggle } = renderControls("success", []);

    const status = screen.getByTestId("compile-status");
    expect(status).toHaveAttribute("data-severity", "ok");
    expect(status).not.toHaveAttribute("title");
    fireEvent.mouseEnter(status);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(copy.compiledSuccessfully);
    expect(status).toHaveTextContent(/^1\.2s$/);
    fireEvent.click(screen.getByRole("button", { name: copy.showLogs }));
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("reports warnings with their count", async () => {
    renderControls("success", [issue("warning"), issue("warning")]);

    const status = screen.getByTestId("compile-status");
    expect(status).toHaveAttribute("data-severity", "warning");
    expect(status).not.toHaveAttribute("title");
    fireEvent.mouseEnter(status);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(copy.compiledWithWarnings);
    expect(screen.getByRole("button", { name: copy.showLogs })).toHaveTextContent("2");
  });

  it("reports errors as a failure even with a duration", async () => {
    renderControls("success", [issue("warning"), issue("error")]);

    const status = screen.getByTestId("compile-status");
    expect(status).toHaveAttribute("data-severity", "error");
    expect(status).not.toHaveAttribute("title");
    fireEvent.mouseEnter(status);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(copy.openFirstError);
    expect(status).toHaveTextContent(copy.failed);
  });

  it.each([
    ["clean", [], "ok", copy.compiledSuccessfully],
    ["warning", [issue("warning")], "warning", copy.compiledWithWarnings],
  ] as const)("reports a %s build with no recorded time as compiled, not failed", (_, errors, severity, label) => {
    renderControls("success", [...errors], null);

    const status = screen.getByTestId("compile-status");
    expect(status).toHaveAttribute("data-severity", severity);
    expect(status).toHaveTextContent(label);
    expect(status).not.toHaveTextContent(copy.failed);
  });

  it("treats an unavailable engine as an error", () => {
    renderControls("unavailable", [], null);
    expect(screen.getByTestId("compile-status")).toHaveAttribute("data-severity", "error");
  });

  it("shows compiling state while compiling without offering a stale recompile button, and renders nothing when idle", () => {
    const view = render(
      <CompileLogControls
        active={false}
        onToggle={vi.fn()}
        onFailure={vi.fn()}
        status="compiling"
        errors={[]}
        compileTimeMs={null}
        stale
        hasDocument
      />,
    );
    expect(screen.getByTestId("compile-status")).toHaveAttribute("data-severity", "compiling");
    expect(screen.queryByTestId("preview-stale-status")).toBeNull();
    view.unmount();

    renderControls("idle", []);
    expect(screen.queryByTestId("compile-status")).toBeNull();
    expect(screen.queryByTestId("preview-stale-status")).toBeNull();
  });

  it("offers keyboard recompilation when the displayed PDF is stale", async () => {
    const onRecompile = vi.fn();
    render(
      <CompileLogControls
        active={false}
        onToggle={vi.fn()}
        onFailure={vi.fn()}
        status="success"
        errors={[]}
        compileTimeMs={1200}
        stale
        hasDocument
        onRecompile={onRecompile}
      />,
    );
    expect(screen.queryByTestId("compile-status")).toBeNull();
    const staleBtn = screen.getByTestId("preview-stale-status");
    expect(staleBtn).toHaveAttribute("data-severity", "stale");
    expect(staleBtn).toHaveAccessibleName(enPreview.stale.badgeLabel);
    staleBtn.focus();
    await userEvent.keyboard("{Enter}");
    expect(onRecompile).toHaveBeenCalledOnce();
  });

  it("prioritizes error over stale when compilation fails with a retained PDF", () => {
    render(
      <CompileLogControls
        active={false}
        onToggle={vi.fn()}
        onFailure={vi.fn()}
        status="error"
        errors={[issue("error")]}
        compileTimeMs={null}
        stale
        hasDocument
      />,
    );
    const status = screen.getByTestId("compile-status");
    expect(status).toHaveAttribute("data-severity", "error");
    expect(status).toHaveAttribute("data-stale-retained", "true");
    expect(screen.queryByTestId("preview-stale-status")).toBeNull();
  });
});
