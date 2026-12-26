// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/locales/en/editor.json" with { type: "json" };
import type { SentenceTrackResult } from "@/lib/ai-sentence";
import type { AppConfig } from "@/lib/tauri";
import { useInlineEditStore } from "@/store/inlineEdit";
import { useSettingsStore } from "@/store/settings";
import { useTourStore } from "@/store/tours";
import { useFilesStore } from "@/store/files";
import { useTurnTimelineStore } from "@/store/turn-timeline";

const tauri = vi.hoisted(() => ({
  getConfig: vi.fn(async (): Promise<Partial<AppConfig>> => ({})),
  setConfig: vi.fn(async (_config: unknown) => {}),
}));
const sentenceApi = vi.hoisted(() => ({
  runSentenceTrack: vi.fn(async (_args: unknown): Promise<SentenceTrackResult> => ({
    mode: "suggest",
    restatement: "States the main empirical gain.",
    candidates: [
      {
        text: "Our method improves accuracy by 3.2%.",
        rationale: "Direct and tighter phrasing.",
        information: "same",
        tone: "direct",
        length: "shorter",
      },
      {
        text: "Across benchmarks, our method improves accuracy by 3.2%.",
        rationale: "Adds scope context up front.",
        information: "more",
        tone: "formal",
        length: "longer",
      },
    ],
  })),
}));
const ollama = vi.hoisted(() => ({ listOllamaModels: vi.fn(async () => [] as string[]) }));
const handoff = vi.hoisted(() => ({ handoffToAssistant: vi.fn() }));
const log = vi.hoisted(() => ({ logError: vi.fn(async () => {}) }));

vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  ...tauri,
}));
vi.mock("@/lib/ai-sentence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai-sentence")>()),
  ...sentenceApi,
}));
vi.mock("@/lib/ollama", () => ollama);
vi.mock("@/features/assistant-handoff", () => handoff);
vi.mock("@/lib/log", () => log);
vi.mock("@/components/ai/ModelSelector", () => ({
  ModelSelector: () => <div data-testid="model-selector" />,
}));

import { resetProviderConfigCache } from "@/components/ai/provider-config";
import { setEditorView } from "@/components/editor/cm/controller";
import { toggleSentenceSuggestions } from "./openSession";
import { inlineDiffPlugin } from "./plugin";

const CONFIGURED = { ai_provider: "openai", ai_model: "gpt-4o-mini", ai_keys: { openai: "sk-test" } };
const ORIGINAL_DOC = "Intro sentence. Our method is able to improve accuracy by 3.2%. Outro.";

let view: EditorView | null = null;

function mountEditor(selectionText: string) {
  const from = ORIGINAL_DOC.indexOf(selectionText);
  const to = from + selectionText.length;
  view = new EditorView({
    state: EditorState.create({
      doc: ORIGINAL_DOC,
      selection: { anchor: from, head: to },
      extensions: inlineDiffPlugin,
    }),
    parent: document.body,
  });
  setEditorView(view);
  return view;
}

beforeEach(() => {
  resetProviderConfigCache();
  useInlineEditStore.getState().reset();
  useSettingsStore.setState({ aiCompletionProvider: "", aiCompletionModel: "off" });
  useTourStore.setState({ activeTourId: null });
  useFilesStore.setState({ projectId: "paper", activePath: "main.tex" });
  useTurnTimelineStore.setState({ byProject: { paper: [] }, loadedProjects: { paper: true } });
  tauri.getConfig.mockResolvedValue(CONFIGURED);
  sentenceApi.runSentenceTrack.mockClear();
});

afterEach(() => {
  setEditorView(null);
  view?.destroy();
  view = null;
  useInlineEditStore.getState().reset();
});

describe("Sentence track suggestions and annotate-only mode", () => {
  it("shows restatement with candidates collapsed by default, previews inline diff only when picked, and applies on explicit confirmation", async () => {
    const target = "Our method is able to improve accuracy by 3.2%.";
    const editor = mountEditor(target);

    act(() => toggleSentenceSuggestions(editor));

    await waitFor(() => expect(screen.getByTestId("sentence-restatement")).toHaveTextContent("States the main empirical gain."));
    expect(sentenceApi.runSentenceTrack).toHaveBeenCalledTimes(1);
    expect(useTurnTimelineStore.getState().byProject.paper[0]).toMatchObject({ track: "sentence", status: "reviewed_kept", summary: "States the main empirical gain." });
    expect(screen.getByRole("note", { name: "Sentence track: restates intent and offers options. Leaves source untouched by default." })).toHaveTextContent("Suggest only");

    // Candidates stay collapsed until restatement is confirmed, and no diff or edit is applied.
    expect(screen.queryByTestId("sentence-candidates")).toBeNull();
    expect(editor.contentDOM.querySelectorAll(".cm-inline-del")).toHaveLength(0);
    expect(editor.contentDOM.querySelectorAll(".cm-inline-add")).toHaveLength(0);

    // Pressing Enter before picking any candidate must not overwrite the document.
    fireEvent.keyDown(window, { key: "Enter" });
    expect(editor.state.doc.toString()).toBe(ORIGINAL_DOC);

    // Confirm restatement to reveal candidates; none is selected by default.
    fireEvent.click(screen.getByTestId("sentence-confirm-restatement"));
    expect(screen.getByTestId("sentence-candidates")).toBeInTheDocument();
    expect(screen.getByText(en.sentenceAi.noneSelected)).toBeInTheDocument();
    expect(screen.getByTestId("sentence-apply-selected")).toBeDisabled();
    expect(screen.getByText("Direct and tighter phrasing.")).toBeInTheDocument();
    expect(screen.getByText("Info: same")).toBeInTheDocument();
    expect(screen.getByText("Tone: direct")).toBeInTheDocument();
    expect(screen.getByText("Length: shorter")).toBeInTheDocument();
    expect(editor.contentDOM.querySelectorAll(".cm-inline-del")).toHaveLength(0);

    // Select candidate 0 -> inline diff preview appears in CodeMirror.
    const previewButtons = screen.getAllByRole("button", { name: en.sentenceAi.previewCandidate });
    fireEvent.click(previewButtons[0]);
    expect(screen.getByTestId("sentence-candidate-0")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("sentence-apply-selected")).toBeEnabled();
    expect(editor.contentDOM.querySelectorAll(".cm-inline-del").length).toBeGreaterThan(0);
    expect(editor.contentDOM.querySelectorAll(".cm-inline-add").length).toBeGreaterThan(0);

    // Unselect clears the inline diff preview.
    fireEvent.click(screen.getByRole("button", { name: en.sentenceAi.unselectCandidate }));
    expect(screen.getByTestId("sentence-apply-selected")).toBeDisabled();
    expect(editor.contentDOM.querySelectorAll(".cm-inline-del")).toHaveLength(0);

    // Re-select and explicitly apply.
    fireEvent.click(screen.getAllByRole("button", { name: en.sentenceAi.previewCandidate })[0]);
    fireEvent.click(screen.getByTestId("sentence-apply-selected"));

    expect(editor.state.doc.toString()).toBe(
      "Intro sentence. Our method improves accuracy by 3.2%. Outro.",
    );
    expect(useInlineEditStore.getState().session).toBeNull();
    expect(useTurnTimelineStore.getState().byProject.paper[0].status).toBe("applied");
  });

  it("supports annotate-only mode that flags issues without offering rewrites or modifying text", async () => {
    const target = "Our method is able to improve accuracy by 3.2%.";
    const editor = mountEditor(target);

    act(() => toggleSentenceSuggestions(editor));
    await waitFor(() => expect(screen.getByTestId("sentence-restatement")).toBeInTheDocument());

    sentenceApi.runSentenceTrack.mockResolvedValueOnce({
      mode: "annotate",
      restatement: "Reports a headline accuracy gain.",
      annotations: [
        {
          category: "wordiness",
          issue: "'is able to improve' can be tightened; the baseline is also unnamed.",
          excerpt: "is able to improve",
        },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: en.sentenceAi.modeAnnotate }));

    await waitFor(() => expect(screen.getByTestId("sentence-annotations")).toBeInTheDocument());
    expect(screen.getByRole("note", { name: "Sentence track (annotate): flags issues without proposing rewrites." })).toHaveTextContent("Annotate only");
    expect(screen.queryByText("Suggest only")).not.toBeInTheDocument();
    expect(screen.getByTestId("sentence-annotation-0")).toHaveTextContent("wordiness");
    expect(screen.getByTestId("sentence-annotation-0")).toHaveTextContent("baseline is also unnamed");
    expect(screen.queryByTestId("sentence-candidates")).toBeNull();
    expect(screen.queryByTestId("sentence-apply-selected")).toBeNull();
    expect(editor.contentDOM.querySelectorAll(".cm-inline-del")).toHaveLength(0);

    fireEvent.keyDown(window, { key: "Enter" });
    expect(editor.state.doc.toString()).toBe(ORIGINAL_DOC);
    expect(useTurnTimelineStore.getState().byProject.paper).toHaveLength(1);
    expect(useTurnTimelineStore.getState().byProject.paper[0]).toMatchObject({ status: "annotated", sentenceMode: "annotate", annotationCount: 1 });
  });
});
