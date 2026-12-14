// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enPreview from "@/i18n/locales/en/preview.json" with { type: "json" };
import { activeDiff, useDiffStore } from "@/store/diff";
import { useDiffPdfStore } from "@/store/diff-pdf";
import { useFilesStore } from "@/store/files";
import { useCompileStore } from "@/store/compile";

const mocks = vi.hoisted(() => ({
  latexdiffGenerate: vi.fn(),
  latexdiffReadPdf: vi.fn(),
  latexdiffCancel: vi.fn(),
  latexdiffExportPdf: vi.fn(),
  latexdiffExportTex: vi.fn(),
  latexdiffCleanup: vi.fn(),
  pickSavePath: vi.fn(),
  toastSuccess: vi.fn(),
  notifyError: vi.fn(),
}));

vi.mock("@/lib/tauri", () => ({
  latexdiffGenerate: mocks.latexdiffGenerate,
  latexdiffReadPdf: mocks.latexdiffReadPdf,
  latexdiffCancel: mocks.latexdiffCancel,
  latexdiffExportPdf: mocks.latexdiffExportPdf,
  latexdiffExportTex: mocks.latexdiffExportTex,
  latexdiffCleanup: mocks.latexdiffCleanup,
}));
vi.mock("@/lib/native-file-dialog", () => ({
  pickSavePath: mocks.pickSavePath,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: mocks.toastSuccess },
  notifyError: mocks.notifyError,
}));
vi.mock("@/components/pdf/PdfViewer", () => ({
  PdfViewer: ({ documentIdentity }: { documentIdentity: string }) => (
    <div data-testid="mock-pdf-viewer">{documentIdentity}</div>
  ),
}));

import { DiffPdfPreviewMode } from "./DiffPdfPreviewMode";

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.latexdiffCleanup.mockResolvedValue(undefined);
  mocks.latexdiffCancel.mockResolvedValue(true);
  useDiffPdfStore.getState().reset();
  useDiffStore.setState({ diffs: [], activeKey: null });
  useFilesStore.setState({
    projectId: "proj-1",
    files: { "main.tex": { content: "initial\n", dirty: false } },
  });
});

afterEach(cleanup);

function showWorktreeDiff() {
  useDiffPdfStore.setState({
    active: true,
    projectId: "proj-1",
    status: "ready",
    stage: "ok",
    left: { kind: "git", rev: "HEAD", label: "HEAD" },
    right: { kind: "worktree" },
    leftLabel: "HEAD",
    rightLabel: "Working Tree",
    runId: "run-1",
    pdfBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
    hasDiffTex: true,
    workspaceStale: false,
  });
}

describe("DiffPdfPreviewMode", () => {
  it("stays locked in Diff PDF mode during background compiles and gently flags workspace edits", async () => {
    showWorktreeDiff();

    render(<DiffPdfPreviewMode />);
    expect(screen.getByTestId("diff-pdf-revisions")).toHaveTextContent("HEAD → Working Tree");
    expect(screen.getByTestId("mock-pdf-viewer")).toHaveTextContent("diff-pdf:run-1");
    expect(screen.queryByTestId("diff-pdf-stale-badge")).not.toBeInTheDocument();

    // Background regular compile completes -> does NOT evict Diff PDF mode
    act(() => {
      useCompileStore.setState({ status: "success" });
    });
    expect(useDiffPdfStore.getState().active).toBe(true);
    expect(screen.getByTestId("mock-pdf-viewer")).toHaveTextContent("diff-pdf:run-1");

    // Left editor modifies a file -> gently shows "Workspace updated" while staying in Diff PDF mode
    act(() => {
      useFilesStore.setState({
        files: { "main.tex": { content: "edited\n", dirty: true } },
      });
    });
    expect(await screen.findByTestId("diff-pdf-stale-badge")).toHaveTextContent(
      enPreview.diffPdf.workspaceUpdated,
    );
    expect(useDiffPdfStore.getState().active).toBe(true);

    // Export Diff PDF calls backend export
    mocks.pickSavePath.mockResolvedValueOnce("/tmp/exported-diff.pdf");
    fireEvent.click(screen.getByRole("button", { name: enPreview.diffPdf.exportPdf }));
    await waitFor(() =>
      expect(mocks.latexdiffExportPdf).toHaveBeenCalledWith("run-1", "/tmp/exported-diff.pdf"),
    );

    // Back to normal preview exits Diff PDF mode
    fireEvent.click(screen.getByTestId("diff-pdf-exit"));
    expect(useDiffPdfStore.getState().active).toBe(false);
  });

  it("marks only the compared project stale and stops rendering on subsequent edits", () => {
    showWorktreeDiff();
    const onRender = vi.fn();
    const edit = (projectId: string, content: string) => act(() => {
      useFilesStore.setState({ projectId, files: { "main.tex": { content, dirty: true } } });
    });
    render(<Profiler id="diff-pdf" onRender={onRender}><DiffPdfPreviewMode /></Profiler>);
    edit("proj-2", "other project");
    expect(screen.queryByTestId("diff-pdf-stale-badge")).not.toBeInTheDocument();
    edit("proj-1", "first");
    expect(screen.getByTestId("diff-pdf-stale-badge")).toBeInTheDocument();
    onRender.mockClear();
    edit("proj-1", "second");
    edit("proj-1", "third");
    expect(onRender).not.toHaveBeenCalled();

    act(() => useDiffPdfStore.setState({ status: "running", workspaceStale: false, runId: null }));
    edit("proj-1", "during regeneration");
    expect(useDiffPdfStore.getState().workspaceStale).toBe(false);
    act(() => useDiffPdfStore.setState({ status: "ready", runId: "run-2" }));
    edit("proj-1", "after regeneration");
    expect(screen.getByTestId("diff-pdf-stale-badge")).toBeInTheDocument();
    act(() => useDiffPdfStore.setState({ status: "cancelled", workspaceStale: false }));
    edit("proj-1", "after cancellation");
    expect(useDiffPdfStore.getState().workspaceStale).toBe(false);
  });

  it("renders compile failure with Safe Mode retry, diff.tex export, build log, and Source Diff fallback", async () => {
    useDiffPdfStore.setState({
      active: true,
      projectId: "proj-1",
      status: "error",
      stage: "compile",
      left: { kind: "git", rev: "HEAD~1", label: "HEAD~1" },
      right: { kind: "git", rev: "HEAD", label: "HEAD" },
      leftLabel: "HEAD~1",
      rightLabel: "HEAD",
      runId: "run-err",
      pdfBytes: null,
      hasDiffTex: true,
      errorSummary: "File ulem.sty not found.",
      log: "! LaTeX Error: File `ulem.sty' not found.",
      errors: [{ line: 4, file: "diff.tex", message: "ulem.sty missing", kind: "error", explanation: null }],
    });

    render(<DiffPdfPreviewMode />);
    expect(screen.getByText(enPreview.diffPdf.stageCompile)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("File ulem.sty not found.");

    // Expand build log
    fireEvent.click(screen.getByRole("button", { name: enPreview.diffPdf.showLog }));
    expect(screen.getByText(/File `ulem.sty' not found/)).toBeInTheDocument();

    // Export diff.tex
    mocks.pickSavePath.mockResolvedValueOnce("/tmp/diff.tex");
    fireEvent.click(screen.getByTestId("diff-pdf-export-tex"));
    await waitFor(() =>
      expect(mocks.latexdiffExportTex).toHaveBeenCalledWith("run-err", "/tmp/diff.tex"),
    );

    // Switch to Source Diff
    fireEvent.click(screen.getByTestId("diff-pdf-switch-source"));
    expect(activeDiff(useDiffStore.getState())?.side).toBe("compare");

    // Safe Mode retry triggers latexdiffGenerate with safeMode: true
    mocks.latexdiffGenerate.mockResolvedValueOnce({
      ok: false,
      stage: "compile",
      runId: "run-err-2",
      hasPdf: false,
      hasDiffTex: true,
      toolSource: "bundled",
      errorSummary: "still failing",
      log: "",
      errors: [],
      diagnostics: [],
      elapsedMs: 10,
    });
    fireEvent.click(screen.getByTestId("diff-pdf-safe-retry"));
    await waitFor(() =>
      expect(mocks.latexdiffGenerate).toHaveBeenCalledWith(
        expect.objectContaining({ options: expect.objectContaining({ safeMode: true }) }),
      ),
    );
  });

  it("renders missing-tool guidance and running cancel state cleanly", async () => {
    useDiffPdfStore.setState({
      active: true,
      projectId: "proj-1",
      status: "missing",
      stage: "probe",
      left: { kind: "git", rev: "HEAD", label: "HEAD" },
      right: { kind: "worktree" },
      leftLabel: "HEAD",
      rightLabel: "Working Tree",
      errorSummary: "latexdiff not found",
    });

    const { rerender } = render(<DiffPdfPreviewMode />);
    expect(screen.getByTestId("diff-pdf-missing")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: enPreview.diffPdf.switchToSourceDiff })).toBeInTheDocument();

    act(() => {
      useDiffPdfStore.setState({ status: "running" });
    });
    rerender(<DiffPdfPreviewMode />);
    fireEvent.click(screen.getByRole("button", { name: enPreview.diffPdf.cancel }));
    await waitFor(() => expect(mocks.latexdiffCancel).toHaveBeenCalledTimes(1));
  });
});
