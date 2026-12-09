import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  compiledOutputPath: vi.fn(),
  saveFileBase64: vi.fn(),
  pdfSyncNoteSaved: vi.fn(),
  writeClipboardText: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/tauri", () => ({
  compiledOutputPath: mocks.compiledOutputPath,
  saveFileBase64: mocks.saveFileBase64,
  pdfSyncNoteSaved: mocks.pdfSyncNoteSaved,
  uint8ToBase64: (bytes: Uint8Array) => Buffer.from(bytes).toString("base64"),
}));
vi.mock("@/lib/clipboard", () => ({ writeClipboardText: mocks.writeClipboardText }));
vi.mock("@/lib/toast", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));

import enWorkspace from "@/i18n/locales/en/workspace.json" with { type: "json" };
import { copyOutputPath } from "./web-page-output";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pdfSyncNoteSaved.mockResolvedValue(undefined);
});

describe("compiled output", () => {
  it("copies the full output path and says so", async () => {
    mocks.compiledOutputPath.mockResolvedValue("/Users/me/paper/.simpleafy/build/paper.pdf");
    mocks.writeClipboardText.mockResolvedValue(undefined);
    await copyOutputPath("p1", "report.qmd");
    expect(mocks.compiledOutputPath).toHaveBeenCalledExactlyOnceWith("p1", "report.qmd");
    expect(mocks.writeClipboardText).toHaveBeenCalledExactlyOnceWith(
      "/Users/me/paper/.simpleafy/build/paper.pdf",
    );
    expect(mocks.success).toHaveBeenCalledExactlyOnceWith(enWorkspace.files.pathCopied);
  });

  it("tells the user when the path could not be copied", async () => {
    mocks.compiledOutputPath.mockRejectedValue("no compiled PDF: this project has not been compiled");
    await copyOutputPath("p1", "main.tex");
    expect(mocks.writeClipboardText).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledExactlyOnceWith(enWorkspace.files.copyPathFailed);
    expect(mocks.logError).toHaveBeenCalledWith("copy output path", expect.anything());
  });
});
