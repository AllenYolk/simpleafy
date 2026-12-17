import { beforeEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { useAiGateStore } from "@/store/ai-gate";
import { useInlineEditStore } from "@/store/inlineEdit";
import {
  openInlineEdit,
  openInlineEditWithInstruction,
  openSentenceSuggestions,
  toggleInlineEdit,
  toggleSentenceSuggestions,
} from "./openSession";

function editorAt(doc: string, anchor: number, head = anchor) {
  return { state: EditorState.create({ doc, selection: { anchor, head } }) } as EditorView;
}

beforeEach(() => {
  useInlineEditStore.getState().reset();
  useAiGateStore.setState({ disabled: true, loaded: true });
});

describe("the editor's AI entry points with AI turned off", () => {
  it("opens no rewrite", () => {
    openInlineEdit(editorAt("hello", 0, 5));
    toggleInlineEdit(editorAt("hello", 0, 5));
    expect(openInlineEditWithInstruction(editorAt("hello", 0, 5), "Shorten")).toBe(false);
    expect(useInlineEditStore.getState().session).toBeNull();
  });

  it("opens no sentence track", () => {
    expect(openSentenceSuggestions(editorAt("A sentence.", 3))).toBe(false);
    toggleSentenceSuggestions(editorAt("A sentence.", 3));
    expect(useInlineEditStore.getState().session).toBeNull();
  });

  it("closes a panel that was open when the switch went off", () => {
    useAiGateStore.setState({ disabled: false, loaded: true });
    openInlineEdit(editorAt("hello", 0, 5));
    expect(useInlineEditStore.getState().session).not.toBeNull();

    useAiGateStore.setState({ disabled: true, loaded: true });

    expect(useInlineEditStore.getState().session).toBeNull();
  });

  it("opens as before once the switch is back on", () => {
    useAiGateStore.setState({ disabled: false, loaded: true });
    openInlineEdit(editorAt("hello", 0, 5));
    expect(useInlineEditStore.getState().session).toMatchObject({ original: "hello" });
  });
});
