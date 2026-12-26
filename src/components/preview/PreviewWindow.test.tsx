// @vitest-environment jsdom
import { previewMenuItem } from "./toolbar-test-utils";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  native: false,
  setFocus: vi.fn(async () => {}),
  readCompiledPdf: vi.fn(),
  listeners: new Map<string, (event: { payload?: unknown }) => void>(),
  gotoPage: vi.fn(),
  getFitScale: vi.fn(() => 1),
  pickSavePath: vi.fn(),
  writeBytesFile: vi.fn(),
  logError: vi.fn(),
  copyOutputPath: vi.fn(async (_projectId: string, _mainDocument: string) => {}),
  onInverse: undefined as undefined | ((page: number, x: number, y: number, word?: string, context?: { before: string; after: string }) => void),
  showForwardTarget: vi.fn(async (..._args: unknown[]) => {}),
}));

vi.mock("./web-page-output", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  copyOutputPath: mocks.copyOutputPath,
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => mocks.native }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({
  setFocus: mocks.setFocus, label: "preview-project-2", title: async () => "Preview: Paper", setTitle: vi.fn(async () => {}),
}) }));
vi.mock("@/lib/preview-geometry", () => ({ usePreviewGeometry: vi.fn(), readPreviewGeometry: () => null }));

vi.mock("@/lib/tauri", () => ({
  readCompiledPdf: mocks.readCompiledPdf,
  appendAppLog: vi.fn(async () => {}),
  writeBytesFile: mocks.writeBytesFile,
  uint8ToBase64: () => "AQ==",
  pdfSyncStatus: async () => ({ enabled: false, path: null, failed: null, localOnly: false }),
  pdfSyncNoteSaved: async () => {},
}));
vi.mock("@/lib/native-file-dialog", () => ({ pickSavePath: mocks.pickSavePath }));
vi.mock("@/features/synctex", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  showForwardTarget: mocks.showForwardTarget,
}));
vi.mock("@/lib/log", () => ({ logError: mocks.logError, logWarning: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({
  emitTo: vi.fn(async () => {}),
  listen: vi.fn(async (
    name: string,
    listener: (event: { payload?: unknown }) => void,
  ) => {
    mocks.listeners.set(name, listener);
    return () => {
      if (mocks.listeners.get(name) === listener) mocks.listeners.delete(name);
    };
  }),
}));

vi.mock("@/components/ui/toolbar-overflow", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAvailableWidth: () => ({ containerRef: () => {}, availableWidth: Number.POSITIVE_INFINITY }),
}));

vi.mock("@/components/pdf/PdfViewer", async () => {
  const React = await import("react");
  return {
    PdfViewer: React.forwardRef(function MockPdfViewer(
      {
        data,
        onInverse,
        onPageChange,
        screenReaderMode,
      }: {
        data: Uint8Array;
        onInverse?: typeof mocks.onInverse;
        onPageChange?: (current: number, total: number) => void;
        screenReaderMode?: boolean;
      },
      ref: React.ForwardedRef<{
        gotoPage: (page: number) => void;
        getFitScale: (mode: "width" | "height") => number;
      }>,
    ) {
      React.useImperativeHandle(ref, () => ({
        gotoPage: mocks.gotoPage,
        getFitScale: mocks.getFitScale,
      }));
      React.useEffect(() => onPageChange?.(1, 3), [onPageChange]);
      mocks.onInverse = onInverse;
      return (
        <div
          data-testid="detached-pdf-bytes"
          data-screen-reader-mode={screenReaderMode ? "true" : "false"}
        >
          {Array.from(data).join(",")}
        </div>
      );
    }),
  };
});

import {
  COMPILE_CHECKPOINT_VERSION,
  fingerprintCompileOutput,
} from "@/lib/compile-checkpoint";
import {
  isPreviewWindowState,
  type PreviewWindowState,
} from "@/lib/preview-window";
import enPreview from "@/i18n/locales/en/preview.json" with { type: "json" };
import enErrors from "@/i18n/locales/en/errors.json" with { type: "json" };
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { emitTo, listen } from "@tauri-apps/api/event";
import { useToastStore } from "@/store/toast";
import userEvent from "@testing-library/user-event";
import { PreviewWindow } from "./PreviewWindow";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { startPreviewWorkspaceBridge, type PreviewWorkspaceSnapshot } from "@/lib/preview-workspace";
import { useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { EditorView } from "@codemirror/view";
import { setEditorDocumentPath, setEditorView } from "@simpleafy/editor";

function successState(
  projectId: string,
  value: number,
  outputRevision: number,
  projectRevision = outputRevision,
  projectStateRevision = outputRevision,
): PreviewWindowState {
  const identity = {
    projectId,
    mainDocument: "main.tex",
    projectRevision,
    requestGeneration: projectRevision,
  };
  return {
    projectStateRevision,
    identity,
    status: "success",
    checkpoint: {
      ...identity,
      version: COMPILE_CHECKPOINT_VERSION,
      outputKind: "standard",
      producerId: "test-producer",
      outputRevision,
      outputId: fingerprintCompileOutput(new Uint8Array([value])),
      completedAt: outputRevision,
    },
  };
}

function emitRefresh(state: PreviewWindowState) {
  act(() => {
    mocks.listeners.get("preview:refresh")?.({ payload: state });
  });
}

function emitProject(projectId: string) {
  act(() => {
    mocks.listeners.get("preview:project")?.({ payload: { projectId } });
  });
}

function emitProjectState(projectId: string, revision: number) {
  act(() => {
    mocks.listeners.get("project-state-changed")?.({
      payload: { projectId, revision },
    });
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function buffer(value: number): ArrayBuffer {
  return new Uint8Array([value]).buffer;
}

beforeEach(() => {
  mocks.native = false;
  window.history.replaceState({}, "", "/?view=preview&project=alpha");
  mocks.readCompiledPdf.mockReset();
  mocks.listeners.clear();
  mocks.gotoPage.mockReset();
  mocks.getFitScale.mockClear();
  mocks.pickSavePath.mockReset();
  mocks.writeBytesFile.mockReset();
  mocks.logError.mockReset();
  mocks.onInverse = undefined;
  mocks.showForwardTarget.mockClear();
});

describe("source and PDF navigation in the PDF window", () => {
  const workspace: PreviewWorkspaceSnapshot = {
    projectId: "alpha", engine: LATEX_ENGINE, engineLoaded: true, mainDoc: "main.tex",
    status: "success", log: "", errors: [], diagnostics: null, compileTimeMs: null,
    compileRevision: 1, autoCompile: false, compileMode: "normal", checkSyntaxBeforeCompile: true, stopOnFirstError: false,
    noMainDocument: false, systemTexLocked: false,
  };

  async function showBuild() {
    mocks.native = true;
    mocks.readCompiledPdf.mockResolvedValue(buffer(1));
    render(<PreviewWindow />);
    const state = successState("alpha", 1, 1);
    emitRefresh(state);
    await screen.findByTestId("detached-pdf-bytes");
    return state;
  }

  it("routes Failed through the owner to the editor and falls back to the detached report", async () => {
    const state = await showBuild();
    const previewState = { ...state, status: "error", checkpoint: null };
    const error = { kind: "error", file: "chapter.tex", line: 2, message: "bad", explanation: null };
    const content = "first\nsecond";
    useFilesStore.setState({
      projectId: "alpha", mainDoc: "main.tex", activePath: "main.tex",
      files: { "chapter.tex": { content, dirty: false } }, tree: [{ path: "chapter.tex", is_dir: false }],
    });
    useCompileStore.setState({ status: "error", lastAttemptIdentity: state.identity, errors: [error] });
    const cleanup = await startPreviewWorkspaceBridge();
    const view = new EditorView({ doc: content, parent: document.body });
    setEditorView(view);
    setEditorDocumentPath("chapter.tex");
    vi.mocked(emitTo).mockImplementation(async (_, name, payload) => { mocks.listeners.get(name)?.({ payload }); });
    try {
      act(() => mocks.listeners.get("preview:workspace")?.({ payload: {
        ...workspace, status: "error", log: "failure", previewState, errors: [error],
      } }));
      const failed = screen.getByRole("button", { name: enPreview.toolbar.openFirstError });
      fireEvent.click(failed);
      await vi.waitFor(() => expect(view.state.selection.main.head).toBe(view.state.doc.line(2).from));
      expect(useFilesStore.getState().activePath).toBe("chapter.tex");
      expect(mocks.setFocus).toHaveBeenCalled();
      act(() => useFilesStore.setState({ mainDoc: "other.tex" }));
      fireEvent.click(failed);
      await screen.findByTestId("detached-compile-log");
    } finally {
      vi.mocked(emitTo).mockImplementation(async () => {});
      cleanup();
      setEditorView(null);
      view.destroy();
    }
  });

  it("requests the displayed failure and only opens Logs for that request", async () => {
    const state = await showBuild();
    const previewState = { ...state, status: "error", checkpoint: null };
    act(() => mocks.listeners.get("preview:workspace")?.({ payload: {
      ...workspace, status: "error", log: "tool failure", previewState,
    } }));
    const request = { projectId: "alpha", action: "first-error", requestGeneration: 1 };
    fireEvent.click(screen.getByRole("button", { name: enPreview.toolbar.openFirstError }));
    expect(emitTo).toHaveBeenCalledWith("main", "preview:command", request);
    act(() => mocks.listeners.get("preview:show-logs")?.({ payload: { ...request, requestGeneration: 0 } }));
    expect(screen.queryByTestId("detached-compile-log")).toBeNull();
    act(() => mocks.listeners.get("preview:show-logs")?.({ payload: request }));
    expect(screen.getByTestId("detached-compile-log")).toBeInTheDocument();
  });

  it("sends a click on the PDF to the editor window with the build it shows", async () => {
    const state = await showBuild();
    expect(mocks.onInverse).toBeUndefined();

    await vi.waitFor(() => expect(mocks.listeners.has("preview:workspace")).toBe(true));
    act(() => mocks.listeners.get("preview:workspace")?.({ payload: workspace }));
    mocks.onInverse?.(2, 30, 40, "model", { before: "the ", after: " of" });

    expect(emitTo).toHaveBeenCalledWith("main", "preview:command", {
      projectId: "alpha", action: "inverse", page: 2, x: 30, y: 40,
      word: "model", wordContext: { before: "the ", after: " of" }, checkpoint: state.checkpoint,
    });
  });

  it("talks only to the project window that opened it", async () => {
    vi.mocked(emitTo).mockClear();
    window.history.replaceState({}, "", "/?view=preview&project=alpha&owner=project-2");
    const state = await showBuild();
    await vi.waitFor(() => expect(emitTo).toHaveBeenCalledWith("project-2", "preview:command", { projectId: "alpha", action: "ready" }));
    act(() => mocks.listeners.get("preview:workspace")?.({ payload: workspace }));
    mocks.onInverse?.(1, 5, 6);
    expect(emitTo).toHaveBeenCalledWith("project-2", "preview:command", expect.objectContaining({
      projectId: "alpha", action: "inverse", checkpoint: state.checkpoint,
    }));
    expect(vi.mocked(emitTo).mock.calls.every(([target]) => target === "project-2")).toBe(true);
    const scoped = new Map(vi.mocked(listen).mock.calls.map(([event, , options]) => [event, options?.target]));
    for (const event of ["preview:workspace", "preview:refresh", "preview:project", "preview:forward"]) {
      expect(scoped.get(event), event).toEqual({ kind: "WebviewWindow", label: "preview-project-2" });
    }
    expect(scoped.get("project-state-changed")).toBeUndefined();
  });

  it("draws a jump from the editor only on the build it was found in", async () => {
    const state = await showBuild();
    await vi.waitFor(() => expect(mocks.listeners.has("preview:forward")).toBe(true));
    const hit = { page: 1, x: 10, y: 20, width: 30, height: 12 };
    const spot = { word: "model", before: "", after: "" };
    const other = { ...state.checkpoint, outputId: fingerprintCompileOutput(new Uint8Array([2])) };

    mocks.listeners.get("preview:forward")?.({ payload: { projectId: "beta", checkpoint: state.checkpoint, hit, spot, typst: false } });
    mocks.listeners.get("preview:forward")?.({ payload: { projectId: "alpha", checkpoint: other, hit, spot, typst: false } });
    mocks.listeners.get("preview:forward")?.({ payload: { projectId: "alpha", checkpoint: state.checkpoint, hit, spot, typst: false } });
    await vi.waitFor(() => expect(mocks.showForwardTarget).toHaveBeenCalledTimes(1));
    expect(mocks.showForwardTarget).toHaveBeenCalledWith({ hit, spot, typst: false });
  });

  it("says why a jump from the editor was not drawn", async () => {
    const state = await showBuild();
    await vi.waitFor(() => expect(mocks.listeners.has("preview:forward")).toBe(true));
    useToastStore.getState().reset();
    const hit = { page: 1, x: 10, y: 20, width: 30, height: 12 };
    const other = { ...state.checkpoint, outputId: fingerprintCompileOutput(new Uint8Array([2])) };

    mocks.listeners.get("preview:forward")?.({ payload: { projectId: "alpha", checkpoint: other, hit, spot: null, typst: false } });

    await vi.waitFor(() => expect(useToastStore.getState().toasts).toMatchObject([
      { kind: "info", message: enPreview.synctex.forwardDropped },
    ]));
    expect(mocks.showForwardTarget).not.toHaveBeenCalled();
  });

  it("says why a click on its PDF did not jump", async () => {
    await showBuild();
    await vi.waitFor(() => expect(mocks.listeners.has("preview:inverse-failed")).toBe(true));
    useToastStore.getState().reset();

    mocks.listeners.get("preview:inverse-failed")?.({ payload: { projectId: "alpha", problem: "no-hit", detail: "" } });

    await vi.waitFor(() => expect(useToastStore.getState().toasts).toMatchObject([
      { kind: "info", message: enPreview.synctex.inverseNoHit },
    ]));
  });
});

describe("detached preview download", () => {
  it("logs a failed download and explains it in the window", async () => {
    mocks.native = true;
    mocks.readCompiledPdf.mockResolvedValue(buffer(1));
    const failure = new Error("disk full");
    mocks.pickSavePath.mockResolvedValue("/Users/me/Downloads/main.pdf");
    mocks.writeBytesFile.mockRejectedValue(failure);
    render(<PreviewWindow />);
    emitRefresh(successState("alpha", 1, 1));
    await screen.findByTestId("detached-pdf-bytes");

    fireEvent.click(previewMenuItem(enPreview.actions.downloadPdf));

    expect(await screen.findByText(enPreview.window.downloadFailed)).toBeInTheDocument();
    expect(mocks.logError).toHaveBeenCalledWith("download preview", failure);
  });
});

describe("detached compile controls in an opened folder", () => {
  const workspace: PreviewWorkspaceSnapshot = {
    projectId: "alpha", engine: LATEX_ENGINE, engineLoaded: true, mainDoc: "main.tex",
    status: "idle", log: "", errors: [], diagnostics: null, compileTimeMs: null,
    compileRevision: 0, autoCompile: false, compileMode: "normal", checkSyntaxBeforeCompile: true, stopOnFirstError: false,
    noMainDocument: true, systemTexLocked: true,
  };

  it("holds Compile without a main document and keeps system TeX behind trust", async () => {
    mocks.native = true;
    render(<PreviewWindow />);
    await vi.waitFor(() => expect(mocks.listeners.has("preview:workspace")).toBe(true));
    act(() => mocks.listeners.get("preview:workspace")?.({ payload: workspace }));
    const button = screen.getByTestId("compile-button");
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(emitTo).not.toHaveBeenCalledWith("main", "preview:command", expect.objectContaining({ action: "compile" }));

    const user = userEvent.setup();
    await user.click(screen.getByLabelText(enShell.compile.options));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByTestId("compiler-lualatex")).toHaveAttribute("aria-disabled", "true");
    await user.click(within(menu).getByText(enErrors.trust.system_tex));
    expect(emitTo).toHaveBeenCalledWith("main", "preview:command", { projectId: "alpha", action: "trust-folder" });

    act(() => mocks.listeners.get("preview:workspace")?.({ payload: { ...workspace, noMainDocument: false, systemTexLocked: false } }));
    expect(screen.getByTestId("compile-button")).not.toHaveAttribute("aria-disabled");
  });
});

describe("detached preview request identity", () => {
  it("loads a restored PDF from the ready snapshot without a live compile event", async () => {
    mocks.native = true;
    mocks.readCompiledPdf.mockResolvedValue(buffer(1));
    render(<PreviewWindow />);
    const snapshot: PreviewWorkspaceSnapshot = {
      projectId: "alpha", engine: LATEX_ENGINE, engineLoaded: true, mainDoc: "main.tex",
      status: "success", log: "Saved compile output", errors: [], diagnostics: null, compileTimeMs: 120,
      compileRevision: 1, autoCompile: false, compileMode: "normal", checkSyntaxBeforeCompile: true, stopOnFirstError: false,
      noMainDocument: false, systemTexLocked: false,
      previewState: successState("beta", 1, 1),
    };
    act(() => mocks.listeners.get("preview:workspace")?.({ payload: snapshot }));
    expect(mocks.readCompiledPdf).not.toHaveBeenCalled();
    act(() => mocks.listeners.get("preview:workspace")?.({ payload: { ...snapshot, previewState: successState("alpha", 1, 1) } }));
    await screen.findByTestId("detached-pdf-bytes");
    expect(mocks.readCompiledPdf).toHaveBeenCalledWith("alpha");
    expect(screen.getByTestId("detached-pdf-bytes")).toHaveTextContent("1");
  });

  it("requires checkpoints to match the advertised request identity", () => {
    const accepted = successState("alpha", 1, 10, 10);
    expect(isPreviewWindowState(accepted)).toBe(true);
    expect(
      isPreviewWindowState({
        ...accepted,
        status: "compiling",
        checkpoint: null,
      }),
    ).toBe(true);
    expect(
      isPreviewWindowState({
        ...accepted,
        status: "compiling",
        identity: {
          ...accepted.identity,
          projectRevision: 11,
          requestGeneration: 11,
        },
      }),
    ).toBe(false);
    expect(
      isPreviewWindowState({
        ...accepted,
        checkpoint: null,
      }),
    ).toBe(false);
  });

  it("clears the previous document immediately when the project is retargeted", async () => {
    const alpha = deferred<ArrayBuffer>();
    const beta = deferred<ArrayBuffer>();
    mocks.readCompiledPdf.mockImplementation((projectId: string) =>
      projectId === "alpha" ? alpha.promise : beta.promise,
    );
    render(<PreviewWindow />);
    emitRefresh(successState("alpha", 1, 1));
    await vi.waitFor(() =>
      expect(mocks.readCompiledPdf).toHaveBeenCalledWith("alpha"),
    );
    alpha.resolve(buffer(1));
    await screen.findByText("1");

    emitProject("beta");
    expect(screen.queryByTestId("detached-pdf-bytes")).not.toBeInTheDocument();
    expect(
      screen.getByText(enPreview.window.noVerifiedTitle),
    ).toBeInTheDocument();

    emitRefresh(successState("beta", 2, 2));
    await vi.waitFor(() =>
      expect(mocks.readCompiledPdf).toHaveBeenCalledWith("beta"),
    );
    beta.resolve(buffer(2));
    await screen.findByText("2");
  });

  it("keeps project B when its load finishes before the older project A request", async () => {
    const alpha = deferred<ArrayBuffer>();
    const beta = deferred<ArrayBuffer>();
    mocks.readCompiledPdf.mockImplementation((projectId: string) =>
      projectId === "alpha" ? alpha.promise : beta.promise,
    );
    render(<PreviewWindow />);
    emitRefresh(successState("alpha", 1, 1));
    await vi.waitFor(() =>
      expect(mocks.readCompiledPdf).toHaveBeenCalledWith("alpha"),
    );
    emitProject("beta");
    emitRefresh(successState("beta", 2, 2));
    await vi.waitFor(() =>
      expect(mocks.readCompiledPdf).toHaveBeenCalledWith("beta"),
    );
    beta.resolve(buffer(2));
    await screen.findByText("2");

    alpha.resolve(buffer(1));
    await act(async () => {
      await alpha.promise;
      await Promise.resolve();
    });
    expect(screen.getByTestId("detached-pdf-bytes")).toHaveTextContent("2");
  });

  it("fails closed when the replacement project has no compiled PDF", async () => {
    mocks.readCompiledPdf
      .mockResolvedValueOnce(buffer(1))
      .mockRejectedValueOnce(new Error("missing"));
    render(<PreviewWindow />);
    emitRefresh(successState("alpha", 1, 1));
    await screen.findByText("1");

    emitProject("beta");
    expect(screen.queryByTestId("detached-pdf-bytes")).not.toBeInTheDocument();

    emitRefresh(successState("beta", 2, 2));
    await screen.findByText(enPreview.window.artifactUnavailableTitle);
    expect(screen.queryByTestId("detached-pdf-bytes")).not.toBeInTheDocument();
  });

  it("clears output on a project-state mutation but ignores a delayed older event", async () => {
    mocks.readCompiledPdf
      .mockResolvedValueOnce(buffer(1))
      .mockResolvedValueOnce(buffer(2));
    render(<PreviewWindow />);
    emitRefresh(successState("alpha", 1, 1));
    await screen.findByText("1");

    emitProjectState("alpha", 10);
    expect(screen.queryByTestId("detached-pdf-bytes")).not.toBeInTheDocument();
    expect(
      screen.getByText(enPreview.window.noVerifiedTitle),
    ).toBeInTheDocument();

    emitRefresh(successState("alpha", 2, 2));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mocks.readCompiledPdf).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(enPreview.window.noVerifiedTitle),
    ).toBeInTheDocument();

    emitRefresh(successState("alpha", 2, 2, 2, 10));
    await screen.findByText("2");
    emitProjectState("alpha", 9);
    expect(screen.getByTestId("detached-pdf-bytes")).toHaveTextContent("2");
  });

  it("rejects a delayed success after a newer project revision is announced", async () => {
    mocks.readCompiledPdf.mockResolvedValue(buffer(1));
    render(<PreviewWindow />);
    const accepted = successState("alpha", 1, 10, 10);
    emitRefresh(accepted);
    await screen.findByText("1");

    emitRefresh({
      projectStateRevision: 10,
      identity: {
        projectId: "alpha",
        mainDocument: "main.tex",
        projectRevision: 12,
        requestGeneration: 12,
      },
      status: "compiling",
      checkpoint: null,
    });

    emitRefresh(successState("alpha", 2, 20, 11));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.readCompiledPdf).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("detached-pdf-bytes")).toHaveTextContent("1");
    expect(
      screen.getByText(enPreview.window.staleHeading),
    ).toBeInTheDocument();
  });
});

it("navigates by a full spread after layout changes", async () => {
  render(
    <PreviewWindow
      disableNativeBridge
      harnessBytes={new Uint8Array([7])}
    />,
  );
  await vi.waitFor(() =>
    expect(
      screen.getByLabelText(/^Zoom \d+ percent$/),
    ).toBeInTheDocument(),
  );
  fireEvent.click(previewMenuItem(enPreview.pageLayout.double));
  fireEvent.click(screen.getByLabelText(enPreview.pages.next));
  expect(mocks.gotoPage).toHaveBeenCalledWith(3);
});

describe("detached preview scroll area", () => {
  it("draws its own scrollbars over the PDF and scopes select-all to it", async () => {
    mocks.native = true;
    mocks.readCompiledPdf.mockResolvedValue(buffer(1));
    render(<PreviewWindow />);
    const snapshot: PreviewWorkspaceSnapshot = {
      projectId: "alpha", engine: LATEX_ENGINE, engineLoaded: true, mainDoc: "main.tex",
      status: "success", log: "Saved compile output", errors: [], diagnostics: null, compileTimeMs: 120,
      compileRevision: 1, autoCompile: false, compileMode: "normal", checkSyntaxBeforeCompile: true, stopOnFirstError: false,
      noMainDocument: false, systemTexLocked: false,
      previewState: successState("alpha", 1, 1),
    };
    act(() => mocks.listeners.get("preview:workspace")?.({ payload: snapshot }));
    await screen.findByTestId("detached-pdf-bytes");
    const area = screen.getByTestId("detached-preview-scroll");
    expect(area).toHaveClass("ofl-native-scrollbar-hidden");
    const host = area.parentElement as HTMLElement;
    expect(host.querySelector(":scope > [data-overlay-scrollbar='y']")).not.toBeNull();
    expect(host.querySelector(":scope > [data-overlay-scrollbar='x']")).not.toBeNull();
    expect(area).toHaveAttribute("data-select-all-scope");
  });
});
