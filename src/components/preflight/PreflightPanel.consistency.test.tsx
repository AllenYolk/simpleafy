// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { forceLinting, forEachDiagnostic } from "@codemirror/lint";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enPreflight from "@/i18n/locales/en/preflight.json" with { type: "json" };
import type { AppConfig } from "@/lib/tauri";

const tauri = vi.hoisted(() => ({
  getConfig: vi.fn(async (): Promise<Partial<AppConfig>> => ({})),
}));
const backend = vi.hoisted(() => ({
  completeViaBackend: vi.fn(async () => ({
    text: '{"findings":[]}',
    usage: { input_tokens: 1, output_tokens: 1 },
    provider_id: "openai",
    model_id: "gpt-4o",
  })),
}));
const editorController = vi.hoisted(() => ({
  gotoRange: vi.fn(),
}));

vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  ...tauri,
}));
vi.mock("@/lib/agent-backend", () => backend);
vi.mock("@/components/editor/cm/controller", () => editorController);
vi.mock("@/features/ask-ai-preflight", () => ({
  askAiAboutFinding: vi.fn(async () => {}),
  askAiAboutFindings: vi.fn(async () => {}),
}));

import { createPreflightLinter, preflightDiagnostics } from "@/components/editor/cm/preflight-linter";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { useAiGateStore } from "@/store/ai-gate";
import { useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { usePreflightStore } from "@/store/preflight";
import { useIndexStore } from "@/store/project-index";
import { useSettingsStore } from "@/store/settings";
import { PreflightPanel } from "./PreflightPanel";

const MAIN_TEX = "\\documentclass{article}\n\\input{sections/method}\n";
const METHOD_TEX = "We train the sparse-attention model and later call it sparse attention.";

let view: EditorView | null = null;

beforeEach(() => {
  usePreflightStore.getState().reset();
  useCompileStore.getState().reset();
  useAiGateStore.setState({ disabled: false, loaded: false });
  useSettingsStore.setState({ settingsOpen: false, settingsInitialSection: null });
  tauri.getConfig.mockReset();
  backend.completeViaBackend.mockReset();
  editorController.gotoRange.mockReset();

  const openFile = vi.fn(async (path: string) => {
    useFilesStore.setState({ activePath: path });
  });
  useFilesStore.setState({
    projectId: "proj-1",
    mainDoc: "main.tex",
    activePath: "main.tex",
    engine: LATEX_ENGINE,
    engineLoaded: true,
    tree: [
      { path: "main.tex", name: "main.tex", is_dir: false },
      { path: "sections/method.tex", name: "method.tex", is_dir: false },
    ] as never,
    files: {
      "main.tex": { content: MAIN_TEX, dirty: false },
      "sections/method.tex": { content: METHOD_TEX, dirty: false },
    } as never,
    openFile,
  });
  useIndexStore.setState({
    texts: {
      "main.tex": MAIN_TEX,
      "sections/method.tex": METHOD_TEX,
    },
  });
});

afterEach(() => {
  view?.destroy();
  view = null;
  usePreflightStore.getState().reset();
});

describe("PreflightPanel consistency check", () => {
  it("shows a clear message and Settings button instead of failing silently when no API key is configured", async () => {
    tauri.getConfig.mockResolvedValueOnce({ ai_keys: {} });

    render(<PreflightPanel />);
    fireEvent.click(screen.getByTestId("preflight-consistency-run"));

    await waitFor(() =>
      expect(screen.getByTestId("preflight-consistency-missing-key")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("preflight-consistency-missing-key")).toHaveTextContent(
      enPreflight.panel.consistency.missingApiKey,
    );
    expect(backend.completeViaBackend).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: enPreflight.panel.consistency.openAiSettings }));
    expect(useSettingsStore.getState().settingsOpen).toBe(true);
    expect(useSettingsStore.getState().settingsInitialSection).toBe("ai");
  });

  it("renders findings with jump-to-source and feeds editor squiggles without modifying files", async () => {
    tauri.getConfig.mockResolvedValueOnce({
      ai_provider: "openai",
      ai_model: "gpt-4o",
      ai_keys: { openai: "sk-test" },
    });
    backend.completeViaBackend.mockResolvedValueOnce({
      text: JSON.stringify({
        findings: [
          {
            category: "terminology",
            severity: "warning",
            file: "sections/method.tex",
            line: 1,
            quote: "sparse attention",
            title: "Hyphenation drift for sparse-attention",
            detail: "Use 'sparse-attention' consistently instead of mixing both forms.",
          },
        ],
      }),
      usage: { input_tokens: 40, output_tokens: 20 },
      provider_id: "openai",
      model_id: "gpt-4o",
    });

    render(<PreflightPanel />);
    fireEvent.click(screen.getByTestId("preflight-consistency-run"));

    await waitFor(() =>
      expect(screen.getByTestId("preflight-consistency-findings")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("preflight-finding-title")).toHaveTextContent(
      "Terminology: Hyphenation drift for sparse-attention",
    );

    // Source files remain untouched (read-only check).
    expect(useFilesStore.getState().files["main.tex"]?.content).toBe(MAIN_TEX);
    expect(useFilesStore.getState().files["sections/method.tex"]?.content).toBe(METHOD_TEX);

    // Expand finding and click Jump to source -> opens sections/method.tex and jumps to exact range.
    fireEvent.click(screen.getByTestId("preflight-finding-title"));
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    fireEvent.click(screen.getByRole("button", { name: enPreflight.finding.jumpToSource }));
    await waitFor(() => expect(editorController.gotoRange).toHaveBeenCalledOnce());
    const expectedFrom = METHOD_TEX.indexOf("sparse attention");
    const expectedTo = expectedFrom + "sparse attention".length;
    expect(useFilesStore.getState().activePath).toBe("sections/method.tex");
    expect(editorController.gotoRange).toHaveBeenCalledWith(expectedFrom, expectedTo);
    raf.mockRestore();

    // Editor squiggles via preflightDiagnostics and live linter refresh.
    const diags = await preflightDiagnostics(METHOD_TEX, "latex");
    const consistencyDiag = diags.find((d) => d.source === "consistency");
    expect(consistencyDiag).toMatchObject({
      from: expectedFrom,
      to: expectedTo,
      severity: "warning",
    });
    expect(consistencyDiag?.message).toContain("Hyphenation drift for sparse-attention");

    const editor = new EditorView({
      state: EditorState.create({ doc: METHOD_TEX, extensions: [createPreflightLinter("latex")] }),
      parent: document.body,
    });
    view = editor;
    act(() => forceLinting(editor));
    await waitFor(() => {
      const seen: string[] = [];
      forEachDiagnostic(editor.state, (d) => {
        if (d.source === "consistency") seen.push(d.message);
      });
      expect(seen.length).toBe(1);
    });

    // Clearing consistency results removes findings and refreshes editor squiggles.
    fireEvent.click(screen.getByTestId("preflight-consistency-clear"));
    expect(usePreflightStore.getState().consistencyFindings).toEqual([]);
  });

  it("offers no consistency check while AI is turned off", () => {
    useAiGateStore.setState({ disabled: true, loaded: true });

    render(<PreflightPanel />);

    expect(screen.queryByTestId("preflight-consistency-card")).toBeNull();
    expect(screen.queryByTestId("preflight-consistency-run")).toBeNull();
    expect(backend.completeViaBackend).not.toHaveBeenCalled();
  });
});
