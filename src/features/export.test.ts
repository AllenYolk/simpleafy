import { beforeEach, describe, expect, it, vi } from "vitest";
import type { toast } from "@/lib/toast";

const mocks = vi.hoisted(() => ({
  state: {
    projectId: "paper-a",
    projectName: "My paper",
    flushForQuit: vi.fn(),
    engine: { id: "latex", source_format: "latex", typst_options: null },
  },
  pdfBytes: new Uint8Array([1, 2]) as Uint8Array | null, exportPdf: vi.fn(), exportProjectImage: vi.fn(),
  compileStatus: "success" as string, checkpointCurrent: true, checkpoint: null as { mainDocument: string } | null, pdfPageToPng: vi.fn(),
  pickSavePath: vi.fn(),
  revealInDir: vi.fn(),
  notifyError: vi.fn(), infoUnique: vi.fn<typeof toast.infoUnique>(() => 42), successUnique: vi.fn<typeof toast.successUnique>(() => 42), info: vi.fn(), dismiss: vi.fn(), update: vi.fn(),
}));
vi.mock("@/store/files", () => ({ useFilesStore: { getState: () => mocks.state } }));
vi.mock("@/store/compile", () => ({
  isCompileCheckpointCurrent: () => mocks.checkpointCurrent,
  useCompileStore: { getState: () => ({ pdfBytes: mocks.pdfBytes, status: mocks.compileStatus, lastCompileCheckpoint: mocks.checkpoint }) },
}));
vi.mock("@/lib/native-file-dialog", () => ({ pickSavePath: mocks.pickSavePath }));
vi.mock("@/lib/pdf-image", () => ({ pdfPageToPng: mocks.pdfPageToPng }));
vi.mock("@/lib/tauri", () => ({
  exportPdf: mocks.exportPdf,
  exportProjectImage: mocks.exportProjectImage,
  revealInDir: mocks.revealInDir,
  uint8ToBase64: (bytes: Uint8Array) => `base64:${[...bytes].join(",")}`,
}));
vi.mock("@/lib/toast", () => ({ notifyError: mocks.notifyError, toast: { infoUnique: mocks.infoUnique, successUnique: mocks.successUnique, info: mocks.info, dismiss: mocks.dismiss, update: mocks.update } }));
import enErrors from "@/i18n/locales/en/errors.json" with { type: "json" };
import { i18n } from "@/i18n";
import { APP_ERROR_PREFIX } from "@/lib/app-error";
import { usePdfViewStore } from "@/store/pdf-view";
import { exportCurrentImagePng, exportCurrentPdf } from "./export";

const EXPORT_KEY = "export-result";

function savedMessage(kind: string, fileName: string): string {
  return i18n.t(($) => $.core.export.saved, { kind, fileName });
}

function resultCalls() {
  return mocks.successUnique.mock.calls as unknown[][];
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.projectId = "paper-a";
  mocks.state.flushForQuit.mockResolvedValue(undefined);
  mocks.pickSavePath.mockResolvedValue("/tmp/paper.pdf");
  mocks.pdfPageToPng.mockResolvedValue("data:image/png;base64,AQ==");
  mocks.compileStatus = "success";
  mocks.checkpointCurrent = true;
  mocks.checkpoint = null;
  usePdfViewStore.setState({ page: 1 });
});

describe("compiled exports", () => {
  it.each([exportCurrentPdf, exportCurrentImagePng])("reports picker failures and permits retry", async (exportFile) => {
    mocks.pickSavePath.mockRejectedValueOnce(new Error("Picker failed"));
    await exportFile();
    expect(mocks.notifyError).toHaveBeenCalledOnce();
    await exportFile();
    expect(resultCalls()).toEqual([
      [EXPORT_KEY, expect.stringContaining("paper.pdf"), expect.any(Object), true],
    ]);
  });
  it.each([exportCurrentPdf, exportCurrentImagePng])("refuses to export after changing projects", async (exportFile) => {
    mocks.pickSavePath.mockImplementationOnce(async () => { mocks.state.projectId = "paper-b"; return "/tmp/export"; });
    await exportFile();
    expect(mocks.exportPdf).not.toHaveBeenCalled();
    expect(mocks.exportProjectImage).not.toHaveBeenCalled();
    expect(mocks.notifyError).toHaveBeenCalledOnce();
  });
  it("stops when the project changes while rendering an image", async () => {
    mocks.pdfPageToPng.mockImplementationOnce(async () => { mocks.state.projectId = "paper-b"; return "data:image/png;base64,AQ=="; });
    await exportCurrentImagePng();
    expect(mocks.exportProjectImage).not.toHaveBeenCalled();
    expect(mocks.infoUnique).not.toHaveBeenCalled();
  });
  it("keeps every export result in one slot so a later export replaces the earlier one", async () => {
    await exportCurrentPdf();
    await exportCurrentImagePng();
    expect(resultCalls()).toHaveLength(2);
    const keys = [...mocks.infoUnique.mock.calls, ...mocks.successUnique.mock.calls].map((call) => (call as unknown[])[0]);
    expect(new Set(keys)).toEqual(new Set([EXPORT_KEY]));
  });
});

describe("export edge cases", () => {
  it("does nothing without an open project or a compiled PDF", async () => {
    mocks.state.projectId = null as unknown as string;
    await exportCurrentPdf();
    await exportCurrentImagePng();
    mocks.state.projectId = "paper-a";
    mocks.pdfBytes = null;
    await exportCurrentPdf();
    await exportCurrentImagePng();
    mocks.pdfBytes = new Uint8Array([1, 2]);

    expect(mocks.pickSavePath).not.toHaveBeenCalled();
  });

  it("names an untitled export after its kind", async () => {
    mocks.state.projectName = "";
    try {
      await exportCurrentPdf();
      await exportCurrentImagePng();
    } finally {
      mocks.state.projectName = "My paper";
    }

    expect(mocks.pickSavePath.mock.calls.map(([options]) => options.defaultPath)).toEqual(["document.pdf", "figure.png"]);
  });

  it("stops when the save dialog is cancelled", async () => {
    mocks.pickSavePath.mockResolvedValue(null);

    await exportCurrentPdf();
    await exportCurrentImagePng();

    expect(mocks.exportPdf).not.toHaveBeenCalled();
    expect(mocks.exportProjectImage).not.toHaveBeenCalled();
  });

  it("explains a failed PDF or PNG save with or without the reason", async () => {
    mocks.exportPdf.mockRejectedValueOnce("disk full").mockRejectedValueOnce({ code: 5 });
    await exportCurrentPdf();
    await exportCurrentPdf();
    mocks.exportProjectImage.mockRejectedValueOnce(new Error("read only")).mockRejectedValueOnce({ code: 5 });
    await exportCurrentImagePng();
    await exportCurrentImagePng();

    expect(mocks.notifyError.mock.calls.map((call) => call[2])).toEqual([
      i18n.t(($) => $.core.export.pdfFailedDetail, { detail: "disk full" }),
      i18n.t(($) => $.core.export.pdfFailed),
      i18n.t(($) => $.core.export.pngFailedDetail, { detail: "read only" }),
      i18n.t(($) => $.core.export.pngFailed),
    ]);
  });

  it("reveals a saved file and says so when its folder cannot be opened", async () => {
    mocks.revealInDir.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("no file manager"));
    mocks.pickSavePath.mockResolvedValue("/tmp/out.pdf");
    await exportCurrentPdf();
    const action = mocks.successUnique.mock.calls[0][2];

    action?.onClick();
    expect(mocks.revealInDir).toHaveBeenCalledWith("/tmp/out.pdf");
    expect(mocks.info).not.toHaveBeenCalled();

    action?.onClick();
    await vi.waitFor(() => expect(mocks.info).toHaveBeenCalledWith(i18n.t(($) => $.core.export.revealFailed)));
  });

  it("shows the kind as the name of a destination without a file name", async () => {
    mocks.pickSavePath.mockResolvedValue("/");
    await exportCurrentPdf();

    expect(mocks.successUnique.mock.calls[0][1]).toBe(savedMessage("PDF", "pdf"));
  });

  it("tells the palette user to compile first when there is no PDF", async () => {
    mocks.pdfBytes = null;
    await exportCurrentPdf();
    mocks.pdfBytes = new Uint8Array([1, 2]);

    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(i18n.t(($) => $.shell.toolbar.compilePdfFirst));
    expect(mocks.pickSavePath).not.toHaveBeenCalled();
  });
});

describe("the exported PDF is the one on screen", () => {
  it("sends the preview's bytes as they are when the save dialog closes", async () => {
    mocks.pickSavePath.mockImplementationOnce(async () => {
      mocks.pdfBytes = new Uint8Array([9, 8]);
      return "/tmp/out.pdf";
    });
    await exportCurrentPdf();
    mocks.pdfBytes = new Uint8Array([1, 2]);

    expect(mocks.exportPdf).toHaveBeenCalledExactlyOnceWith("paper-a", "/tmp/out.pdf", "base64:9,8");
  });

  it("still saves the shown PDF while a new compile is running", async () => {
    mocks.compileStatus = "compiling";
    await exportCurrentPdf();

    expect(mocks.exportPdf).toHaveBeenCalledExactlyOnceWith("paper-a", "/tmp/paper.pdf", "base64:1,2");
    expect(mocks.successUnique).toHaveBeenCalledOnce();
    expect(mocks.infoUnique).not.toHaveBeenCalled();
  });

  it("copies the compiled PDF on disk instead of sending bytes when it is the one on screen", async () => {
    mocks.checkpoint = { mainDocument: "main.tex" };
    await exportCurrentPdf();

    expect(mocks.exportPdf).toHaveBeenCalledExactlyOnceWith("paper-a", "/tmp/paper.pdf", undefined);
  });

  it("sends the bytes when the build folder may hold another PDF than the preview", async () => {
    for (const [status, current, mainDocument] of [
      ["compiling", true, "main.tex"],
      ["error", true, "main.tex"],
      ["success", false, "main.tex"],
      ["success", true, "chapters/main.tex"],
    ] as const) {
      mocks.exportPdf.mockClear();
      mocks.compileStatus = status;
      mocks.checkpointCurrent = current;
      mocks.checkpoint = { mainDocument };
      await exportCurrentPdf();

      expect(mocks.exportPdf).toHaveBeenCalledExactlyOnceWith("paper-a", "/tmp/paper.pdf", "base64:1,2");
    }
  });

  it("stops quietly if the PDF went away while the dialog was open", async () => {
    mocks.pickSavePath.mockImplementationOnce(async () => {
      mocks.pdfBytes = null;
      return "/tmp/out.pdf";
    });
    await exportCurrentPdf();
    await exportCurrentImagePng();
    mocks.pdfBytes = new Uint8Array([1, 2]);

    expect(mocks.exportPdf).not.toHaveBeenCalled();
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });
});

describe("stale and failed compiles", () => {
  const notices = () => mocks.infoUnique.mock.calls.map((call) => call[1]);

  it.each([
    ["PDF", exportCurrentPdf],
    ["PNG", exportCurrentImagePng],
  ] as const)("says a %s comes from the last compile when the source has moved on", async (kind, exportFile) => {
    mocks.checkpointCurrent = false;
    await exportFile();

    expect(mocks.successUnique).not.toHaveBeenCalled();
    expect(notices()).toEqual([i18n.t(($) => $.core.export.savedStale, { kind, fileName: "paper.pdf" })]);
    expect(mocks.infoUnique.mock.calls[0][0]).toBe(EXPORT_KEY);
    expect(mocks.infoUnique.mock.calls[0][2]?.label).toBe(i18n.t(($) => $.core.export.showInFolder));
  });

  it.each(["error", "unavailable"])("warns that a %s compile may have left an incomplete file", async (status) => {
    mocks.compileStatus = status;
    await exportCurrentPdf();

    expect(notices()).toEqual([
      i18n.t(($) => $.core.export.savedAfterFailedCompile, { kind: "PDF", fileName: "paper.pdf" }),
    ]);
  });

  it("checks the state when the dialog closes, not when it opened", async () => {
    mocks.pickSavePath.mockImplementationOnce(async () => {
      mocks.checkpointCurrent = false;
      return "/tmp/out.pdf";
    });
    await exportCurrentPdf();

    expect(notices()).toEqual([i18n.t(($) => $.core.export.savedStale, { kind: "PDF", fileName: "out.pdf" })]);
  });
});

describe("coded export errors", () => {
  const coded = (code: string, params: Record<string, string> = {}) =>
    `${APP_ERROR_PREFIX}${JSON.stringify({ code, params, detail: null })}`;

  it("explains a coded failure in words for PDF and PNG", async () => {
    const missing = coded("project.linked_missing", { folder: "thesis" });
    mocks.exportPdf.mockRejectedValueOnce(missing);
    mocks.exportProjectImage.mockRejectedValueOnce(coded("export.inside_project"));
    await exportCurrentPdf();
    await exportCurrentImagePng();

    const [pdf, png] = mocks.notifyError.mock.calls.map((call) => String(call[2]));
    expect(pdf).not.toContain(APP_ERROR_PREFIX);
    expect(pdf).toContain("thesis");
    expect(png).toBe(i18n.t(($) => $.core.export.pngFailedDetail, { detail: enErrors.export.inside_project }));
  });

  it("translates the project-changed refusal", async () => {
    mocks.pickSavePath.mockImplementationOnce(async () => { mocks.state.projectId = "paper-b"; return "/tmp/out.pdf"; });
    await exportCurrentPdf();

    expect(mocks.notifyError.mock.calls[0][2]).toBe(
      i18n.t(($) => $.core.export.pdfFailedDetail, { detail: i18n.t(($$) => $$.core.export.projectChanged) }),
    );
  });
});

describe("page exports", () => {
  it("renders the page being viewed", async () => {
    usePdfViewStore.setState({ page: 4 });
    await exportCurrentImagePng(2);

    expect(mocks.pdfPageToPng).toHaveBeenCalledExactlyOnceWith(mocks.pdfBytes, 4, 2);
  });

  it("falls back to the first page when the remembered page is gone", async () => {
    usePdfViewStore.setState({ page: 9 });
    mocks.pdfPageToPng.mockRejectedValueOnce(new Error("page 9 out of range (document has 2)"));
    await exportCurrentImagePng();

    expect(mocks.pdfPageToPng.mock.calls.map((call) => call[1])).toEqual([9, 1]);
    expect(mocks.exportProjectImage).toHaveBeenCalledOnce();
  });

  it("keeps non-ASCII project names in the suggested file name", async () => {
    mocks.state.projectName = "论文 初稿";
    try {
      await exportCurrentPdf();
      await exportCurrentImagePng();
    } finally {
      mocks.state.projectName = "My paper";
    }

    expect(mocks.pickSavePath.mock.calls.map(([options]) => options.defaultPath)).toEqual([
      "论文_初稿.pdf",
      "论文_初稿.png",
    ]);
  });
});
