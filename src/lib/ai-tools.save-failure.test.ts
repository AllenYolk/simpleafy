import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  Channel: class {
    onmessage: ((event: unknown) => void) | null = null;
  },
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
  Channel: mocks.Channel,
  isTauri: () => false,
}));
vi.mock("@/lib/pdf-text", () => ({ extractPdfText: vi.fn() }));
vi.mock("@/lib/pdf-image", () => ({ pdfPageToPng: vi.fn() }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  notifyError: vi.fn(),
  toast: {
    info: vi.fn(),
    infoUnique: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    errorUnique: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("@/components/editor/wysiwyg/controller", () => ({
  flushWysiwygPendingEdits: vi.fn(),
  invalidateWysiwygProjectSession: vi.fn(),
}));

import { applyLocale } from "@/i18n";
import deErrors from "@/i18n/locales/de/errors.json" with { type: "json" };
import { LATEX_ENGINE } from "@/lib/document-engine";
import { SaveFlushError, useFilesStore } from "@/store/files";

const refused = `@oleafly/error:${JSON.stringify({
  code: "project.folder_read_only",
  params: { name: "figures/notes.tex" },
  detail: null,
})}`;
const german = deErrors.project.folder_read_only.replace("{{name}}", "figures/notes.tex");

describe("a write tool stopped by an open file that cannot be saved", () => {
  beforeEach(async () => {
    await applyLocale("de");
    mocks.invoke.mockReset().mockImplementation(async (command: string, args: Record<string, unknown>) => {
      if (command === "write_file") {
        if (args.path === "figures/notes.tex") throw refused;
        return { path: args.path, generation: 1 };
      }
      if (command === "project_mutation_generation") return 0;
      return undefined;
    });
    useFilesStore.setState({
      projectId: "proj",
      mainDoc: "main.tex",
      manifestHome: "device",
      engine: LATEX_ENGINE,
      engineLoaded: true,
      files: { "figures/notes.tex": { content: "notes", dirty: true } },
      openTabs: ["figures/notes.tex"],
      activePath: "figures/notes.tex",
    });
  });

  afterEach(async () => {
    useFilesStore.setState({ projectId: null, files: {}, openTabs: [], activePath: null });
    await applyLocale("en");
  });

  it("keeps the coded error on the failure and shows the sentence in the interface language", async () => {
    const failure = await useFilesStore
      .getState()
      .prepareExternalMutation("proj")
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SaveFlushError);
    expect((failure as SaveFlushError).failures).toEqual([{ path: "figures/notes.tex", reason: refused }]);
    expect((failure as SaveFlushError).message).toBe(`figures/notes.tex: ${german}`);
  });
});
