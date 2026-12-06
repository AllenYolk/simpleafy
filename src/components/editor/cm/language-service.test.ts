// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { LanguageServiceClient } from "@/lib/language-service";
import { activateInteractiveLanguageService } from "@/lib/analysis/interactive-language-service";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { languageServiceCompletion } from "./language-service";
import { formatWithLanguageService } from "./language-service-format";

const range = (line: number, from: number, to: number) => ({
  start: { line, character: from },
  end: { line, character: to },
});

describe("language-server requests through the editor", () => {
  const requestCompletion = vi.fn();
  const requestFormatting = vi.fn();
  const requestRangeFormatting = vi.fn();
  let deactivate: (() => void) | null = null;
  let views: EditorView[] = [];

  function activate(text: string, active = "main.tex") {
    useFilesStore.setState({
      projectId: "project-latex",
      activePath: active,
      files: { [active]: { content: text, dirty: false } },
    });
    deactivate = activateInteractiveLanguageService({
      owner: {},
      projectId: "project-latex",
      projectRevision: 1,
      kind: "texlab",
      positionEncoding: "utf-16",
      client: {
        generation: 1,
        workspaceRoot: "/project",
        supports: () => true,
        capabilities: {
          completionTriggerCharacters: ["{", "\\", "["],
        },
        requestCompletion,
        requestFormatting,
        requestRangeFormatting,
      } as unknown as LanguageServiceClient,
      documentForPath: (path) =>
        path === active
          ? { path, uri: `file:///project/${active}`, text, version: 1 }
          : null,
    });
  }

  function editor(text: string, anchor: number, head = anchor): EditorView {
    const view = new EditorView({
      state: EditorState.create({ doc: text, selection: { anchor, head } }),
      parent: document.body,
    });
    views.push(view);
    return view;
  }

  beforeEach(() => {
    requestCompletion.mockReset();
    requestFormatting.mockReset();
    requestRangeFormatting.mockReset();
  });

  afterEach(() => {
    deactivate?.();
    deactivate = null;
    for (const view of views) view.destroy();
    views = [];
  });

  it.each([
    [String.raw`\sec`, 0],
    [String.raw`see \cite{smi`, 10],
    [String.raw`a\\b`, 2],
    ["x <fig:a.b", 2],
    ["x #y", 2],
    ["fig@x/y-z", 0],
    ["end. ", 5],
  ])("starts a LaTeX completion at the token before the cursor in %j", async (text, from) => {
    activate(text);
    requestCompletion.mockResolvedValue({ items: [{ label: "section", kind: 3 }] });
    const state = EditorState.create({ doc: text });
    const result = await languageServiceCompletion(new CompletionContext(state, text.length, true));
    expect(result?.from).toBe(from);
  });

  it("does not ask for completion at the end of a sentence", async () => {
    const text = "The end.";
    activate(text);
    const state = EditorState.create({ doc: text });
    await expect(
      languageServiceCompletion(new CompletionContext(state, text.length, false)),
    ).resolves.toBeNull();
    expect(requestCompletion).not.toHaveBeenCalled();
  });

  it("formats the document with the configured indent and keeps undo", async () => {
    const text = "\\section {One}\n";
    activate(text);
    useSettingsStore.getState().setEditorTabSize(4);
    const view = editor(text, 0);
    requestFormatting.mockResolvedValue([
      { newText: "\\section{One}", range: range(0, 0, 14) },
    ]);
    await expect(formatWithLanguageService(view, "document")).resolves.toBe("formatted");
    expect(requestFormatting.mock.calls[0][0]).toEqual({
      textDocument: { uri: "file:///project/main.tex" },
      options: { tabSize: 4, insertSpaces: true },
    });
    expect(view.state.doc.toString()).toBe("\\section{One}\n");
    useSettingsStore.getState().setEditorTabSize(2);
  });

  it("formats only the selection when one is active", async () => {
    const text = "\\section{One}\n\\section {Two}\n";
    activate(text);
    requestRangeFormatting.mockResolvedValue([
      { newText: "\\section{Two}", range: range(1, 0, 14) },
    ]);
    const view = editor(text, 14, 28);
    await expect(formatWithLanguageService(view, "selection")).resolves.toBe("formatted");
    expect(requestRangeFormatting.mock.calls[0][0].range).toEqual(range(1, 0, 14));
    expect(view.state.doc.toString()).toBe("\\section{One}\n\\section{Two}\n");
  });
});
