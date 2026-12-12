// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { activeDiff, useDiffStore } from "@/store/diff";
import { useFilesStore } from "@/store/files";
import { useSettingsStore, validateExcludeTextcmdInput } from "@/store/settings";
import { useCompileStore } from "@/store/compile";

const mocks = vi.hoisted(() => ({
  latexdiffGenerate: vi.fn(),
  latexdiffReadPdf: vi.fn(),
  latexdiffCancel: vi.fn(),
  latexdiffCleanup: vi.fn(),
}));

vi.mock("@/lib/tauri", () => ({
  latexdiffGenerate: mocks.latexdiffGenerate,
  latexdiffReadPdf: mocks.latexdiffReadPdf,
  latexdiffCancel: mocks.latexdiffCancel,
  latexdiffCleanup: mocks.latexdiffCleanup,
}));

import { useDiffPdfStore } from "./diff-pdf";

beforeEach(() => {
  localStorage.clear();
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.latexdiffCleanup.mockResolvedValue(undefined);
  mocks.latexdiffCancel.mockResolvedValue(true);
  useDiffPdfStore.getState().reset();
  useDiffStore.setState({ diffs: [], activeKey: null });
  useSettingsStore.getState().resetEnginePreferences();
  useSettingsStore.setState({ viewMode: "split", offline: false });
  useFilesStore.setState({
    projectId: "proj-1",
    files: {
      "main.tex": { content: "unsaved edit\n", dirty: true },
      "clean.tex": { content: "clean\n", dirty: false },
    },
  });
});

describe("latexdiff settings persistence and validation", () => {
  it("provides concise defaults, persists updates, and validates --exclude-textcmd tokens", () => {
    const s = useSettingsStore.getState();
    expect(s.latexdiffMarkupStyle).toBe("UNDERLINE");
    expect(s.latexdiffMathMarkup).toBe("coarse");
    expect(s.latexdiffFlatten).toBe(true);
    expect(s.latexdiffExcludeTextcmd).toBe("");

    s.setLatexdiffMarkupStyle("CHANGEBAR");
    s.setLatexdiffMathMarkup("off");
    s.setLatexdiffFlatten(false);
    s.setLatexdiffExcludeTextcmd("todo, mycmd*");

    expect(localStorage.getItem("simpleafy.latexdiff.markupStyle")).toBe("CHANGEBAR");
    expect(localStorage.getItem("simpleafy.latexdiff.mathMarkup")).toBe("off");
    expect(localStorage.getItem("simpleafy.latexdiff.flatten")).toBe("false");
    expect(localStorage.getItem("simpleafy.latexdiff.excludeTextcmd")).toBe("todo, mycmd*");

    expect(validateExcludeTextcmdInput("todo, \\mycmd*, sec@title")).toBeNull();
    expect(validateExcludeTextcmdInput("todo, --evil=1")).toBe("--evil=1");
    expect(validateExcludeTextcmdInput("bad;cmd")).toBe("bad;cmd");
  });
});

describe("useDiffPdfStore", () => {
  it("runs one-click Diff PDF with current settings and unsaved buffers without touching useCompileStore", async () => {
    const compileBefore = useCompileStore.getState();
    mocks.latexdiffGenerate.mockResolvedValue({
      ok: true,
      stage: "ok",
      runId: "run-42",
      hasPdf: true,
      hasDiffTex: true,
      toolSource: "bundled",
      errorSummary: null,
      log: "built",
      errors: [],
      diagnostics: [],
      elapsedMs: 120,
    });
    const pdfData = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]).buffer;
    mocks.latexdiffReadPdf.mockResolvedValue(pdfData);

    await useDiffPdfStore.getState().generate({
      projectId: "proj-1",
      left: { kind: "git", rev: "HEAD", label: "HEAD" },
      right: { kind: "worktree" },
    });

    expect(mocks.latexdiffGenerate).toHaveBeenCalledWith({
      projectId: "proj-1",
      mainDoc: null,
      left: { kind: "git", rev: "HEAD" },
      right: { kind: "worktree" },
      options: {
        markupStyle: "UNDERLINE",
        mathMarkup: "coarse",
        flatten: true,
        excludeTextcmd: "",
        safeMode: false,
        offline: false,
      },
      unsavedFiles: { "main.tex": "unsaved edit\n" },
    });
    expect(mocks.latexdiffReadPdf).toHaveBeenCalledWith("run-42");

    const state = useDiffPdfStore.getState();
    expect(state.active).toBe(true);
    expect(state.status).toBe("ready");
    expect(state.pdfBytes?.byteLength).toBe(5);
    expect(state.workspaceStale).toBe(false);
    // Main compile store untouched
    expect(useCompileStore.getState().status).toBe(compileBefore.status);
  });

  it("never treats diff.tex without a valid PDF as success and supports Safe Mode retry", async () => {
    mocks.latexdiffGenerate.mockResolvedValueOnce({
      ok: false,
      stage: "compile",
      runId: "run-fail",
      hasPdf: false,
      hasDiffTex: true,
      toolSource: "bundled",
      errorSummary: "Missing package ulem.sty",
      log: "! LaTeX Error: File `ulem.sty' not found.",
      errors: [{ line: 12, file: "diff.tex", message: "ulem.sty not found", kind: "error", explanation: null }],
      diagnostics: [],
      elapsedMs: 90,
    });

    await useDiffPdfStore.getState().generate({
      projectId: "proj-1",
      left: { kind: "checkpoint", snapshotRoot: "cp-1", label: "V1" },
      right: { kind: "worktree" },
    });

    const failed = useDiffPdfStore.getState();
    expect(failed.status).toBe("error");
    expect(failed.stage).toBe("compile");
    expect(failed.hasDiffTex).toBe(true);
    expect(failed.runId).toBe("run-fail");
    expect(failed.pdfBytes).toBeNull();

    // Retry in Safe Mode sends safeMode: true
    mocks.latexdiffGenerate.mockResolvedValueOnce({
      ok: true,
      stage: "ok",
      runId: "run-safe",
      hasPdf: true,
      hasDiffTex: true,
      toolSource: "bundled",
      errorSummary: null,
      log: "",
      errors: [],
      diagnostics: [],
      elapsedMs: 80,
    });
    mocks.latexdiffReadPdf.mockResolvedValueOnce(new Uint8Array([1, 2, 3]).buffer);

    await useDiffPdfStore.getState().retrySafeMode();
    expect(mocks.latexdiffGenerate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ safeMode: true }),
      }),
    );
    expect(useDiffPdfStore.getState().status).toBe("ready");
  });

  it("handles missing tool state, workspace staleness, switching to Source Diff, and cancellation", async () => {
    mocks.latexdiffGenerate.mockResolvedValueOnce({
      ok: false,
      stage: "probe",
      runId: null,
      hasPdf: false,
      hasDiffTex: false,
      toolSource: "missing",
      errorSummary: "latexdiff missing",
      log: "",
      errors: [],
      diagnostics: [],
      elapsedMs: 5,
    });

    await useDiffPdfStore.getState().generate({
      projectId: "proj-1",
      left: { kind: "git", rev: "abc1234", label: "abc1234" },
      right: { kind: "worktree" },
    });
    expect(useDiffPdfStore.getState().status).toBe("missing");

    // Switch to Source Diff opens the same revisions in #237 DiffView
    useDiffPdfStore.getState().switchToSourceDiff();
    const diff = activeDiff(useDiffStore.getState());
    expect(diff?.side).toBe("compare");
    expect(diff?.left).toEqual({ kind: "git", rev: "abc1234", label: "abc1234" });
    expect(diff?.right).toEqual({ kind: "worktree" });

    // Workspace stale marks only when ready & involving worktree
    useDiffPdfStore.setState({ status: "ready", active: true, projectId: "proj-1", workspaceStale: false });
    useDiffPdfStore.getState().markWorkspaceStale("proj-1");
    expect(useDiffPdfStore.getState().workspaceStale).toBe(true);
    expect(useDiffPdfStore.getState().active).toBe(true);

    // Cancel delegates to backend when running
    useDiffPdfStore.setState({ status: "running" });
    await useDiffPdfStore.getState().cancel();
    expect(mocks.latexdiffCancel).toHaveBeenCalledTimes(1);
  });
});
