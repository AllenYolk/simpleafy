// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CompileError } from "@/lib/tauri";

import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { CompileErrorDetails } from "./compile-log-details";

describe("damaged build file", () => {
  const damaged: CompileError = {
    line: null,
    file: null,
    message: "Undefined control sequence.",
    kind: "error",
    explanation: "A file left over from an earlier compile is damaged.",
    code: "tex.build_file_damaged",
  };

  it("offers to recompile from scratch and does it", async () => {
    const recompileFromScratch = vi.fn();
    render(<CompileErrorDetails err={damaged} recompileFromScratch={recompileFromScratch} />);
    await userEvent.click(screen.getByRole("button", { name: enShell.compile.fromScratch }));
    expect(recompileFromScratch).toHaveBeenCalledOnce();
  });

  it("waits while a compile is running", () => {
    render(<CompileErrorDetails err={damaged} recompileFromScratch={null} />);
    expect(screen.getByRole("button", { name: enShell.compile.fromScratch })).toBeDisabled();
  });

  it("stays out of every other card", () => {
    render(<CompileErrorDetails err={{ ...damaged, code: "tex.explain.undefined_control_sequence", hints: ["a hint"] }} />);
    expect(screen.queryByRole("button", { name: enShell.compile.fromScratch })).not.toBeInTheDocument();
  });
});
