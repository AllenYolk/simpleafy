import { describe, it, expect, beforeEach } from "vitest";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  openInlineEdit,
  openInlineEditWithInstruction,
  openSentenceSuggestions,
  resolveSentenceRange,
  resolveTargetRange,
  toggleInlineEdit,
  toggleSentenceSuggestions,
} from "./openSession";
import { useInlineEditStore } from "@/store/inlineEdit";

describe("resolveTargetRange", () => {
  it("uses the selection when there is one", () => {
    const state = EditorState.create({ doc: "hello world", selection: { anchor: 0, head: 5 } });
    expect(resolveTargetRange(state)).toEqual({ from: 0, to: 5, original: "hello" });
  });

  it("requires an explicit selection instead of using the current line", () => {
    const state = EditorState.create({ doc: "line one\nline two", selection: { anchor: 2, head: 2 } });
    expect(resolveTargetRange(state)).toBeNull();
  });

  it("leaves out the line break a whole-line selection ends with", () => {
    const state = EditorState.create({ doc: "how\ncompletion\nworks", selection: { anchor: 4, head: 15 } });
    expect(resolveTargetRange(state)).toEqual({ from: 4, to: 14, original: "completion" });
    const twoLines = EditorState.create({ doc: "how\ncompletion\nworks", selection: { anchor: 0, head: 15 } });
    expect(resolveTargetRange(twoLines)).toEqual({ from: 0, to: 14, original: "how\ncompletion" });
  });

  it("leaves out the blank lines a selected paragraph ends with", () => {
    const state = EditorState.create({ doc: "one\ntwo\n\nthree", selection: { anchor: 0, head: 9 } });
    expect(resolveTargetRange(state)).toEqual({ from: 0, to: 7, original: "one\ntwo" });
  });

  it("keeps a selection that ends inside a line as it is", () => {
    const state = EditorState.create({ doc: "how\ncompletion", selection: { anchor: 4, head: 6 } });
    expect(resolveTargetRange(state)).toEqual({ from: 4, to: 6, original: "co" });
  });

  it("normalizes a backwards selection (head before anchor)", () => {
    const state = EditorState.create({ doc: "hello world", selection: { anchor: 5, head: 0 } });
    expect(resolveTargetRange(state)).toEqual({ from: 0, to: 5, original: "hello" });
  });
});

describe("toggleInlineEdit", () => {
  beforeEach(() => useInlineEditStore.getState().reset());

  it("opens a session when none is active", () => {
    const state = EditorState.create({ doc: "hello", selection: { anchor: 0, head: 5 } });
    toggleInlineEdit({ state } as EditorView);
    expect(useInlineEditStore.getState().session).toMatchObject({ from: 0, to: 5, original: "hello" });
  });

  it("closes the session when one is already open (toggle off)", () => {
    useInlineEditStore.getState().open({ from: 0, to: 1, original: "x" });
    toggleInlineEdit({} as EditorView);
    expect(useInlineEditStore.getState().session).toBeNull();
  });
});

function editorAt(doc: string, anchor: number, head = anchor, readOnly = false) {
  return {
    state: EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: EditorState.readOnly.of(readOnly),
    }),
  } as EditorView;
}

describe("openInlineEdit", () => {
  beforeEach(() => useInlineEditStore.getState().reset());

  it("does not start a rewrite when only a cursor is present", () => {
    openInlineEdit(editorAt("A sentence that must remain unchanged.", 3));
    expect(useInlineEditStore.getState().session).toBeNull();
    expect(openInlineEditWithInstruction(editorAt("Another sentence.", 3), "Rewrite")).toBe(false);
    expect(useInlineEditStore.getState().session).toBeNull();
  });

  it("refuses a read-only editor, a blank line and a second session", () => {
    openInlineEdit(editorAt("hello", 0, 5, true));
    expect(useInlineEditStore.getState().session).toBeNull();

    openInlineEdit(editorAt("   \nnext", 1));
    expect(useInlineEditStore.getState().session).toBeNull();

    openInlineEdit(editorAt("first", 0, 5));
    openInlineEdit(editorAt("second", 0, 6));
    expect(useInlineEditStore.getState().session).toMatchObject({ original: "first", autoRun: false });
  });

  it("replaces a session that was withdrawn by someone else's edit", () => {
    openInlineEdit(editorAt("first", 0, 5));
    useInlineEditStore.getState().withdraw();
    openInlineEdit(editorAt("second", 0, 6));
    expect(useInlineEditStore.getState().session).toMatchObject({ original: "second", phase: "prompting" });
  });
});

describe("openInlineEditWithInstruction", () => {
  beforeEach(() => useInlineEditStore.getState().reset());

  it("opens a session that runs the chosen instruction straight away", () => {
    expect(openInlineEditWithInstruction(editorAt("hello world", 0, 5), "Shorten")).toBe(true);
    expect(useInlineEditStore.getState().session).toMatchObject({
      from: 0,
      to: 5,
      original: "hello",
      instruction: "Shorten",
      autoRun: true,
      phase: "prompting",
    });
  });

  it("declines read-only editors, blank targets and a session already in flight", () => {
    expect(openInlineEditWithInstruction(editorAt("hello", 0, 5, true), "Shorten")).toBe(false);
    expect(openInlineEditWithInstruction(editorAt("  ", 1), "Shorten")).toBe(false);
    expect(useInlineEditStore.getState().session).toBeNull();
    useInlineEditStore.getState().open({ from: 0, to: 1, original: "x" });
    expect(openInlineEditWithInstruction(editorAt("hello", 0, 5), "Shorten")).toBe(false);
    expect(useInlineEditStore.getState().session?.original).toBe("x");
  });

  it("replaces a session that was withdrawn by someone else's edit", () => {
    useInlineEditStore.getState().open({ from: 0, to: 1, original: "x" });
    useInlineEditStore.getState().withdraw();
    expect(openInlineEditWithInstruction(editorAt("hello", 0, 5), "Shorten")).toBe(true);
    expect(useInlineEditStore.getState().session).toMatchObject({
      original: "hello",
      instruction: "Shorten",
      phase: "prompting",
    });
  });
});

describe("resolveSentenceRange and toggleSentenceSuggestions", () => {
  beforeEach(() => useInlineEditStore.getState().reset());

  it("extracts the current sentence around the caret while ignoring common abbreviations", () => {
    const doc = "First sentence. See Fig. 2 for details, e.g. the gain. Third sentence.";
    const caret = doc.indexOf("details");
    const state = EditorState.create({ doc, selection: { anchor: caret, head: caret } });
    expect(resolveSentenceRange(state).original).toBe("See Fig. 2 for details, e.g. the gain.");
  });

  it("uses the explicit selection when non-empty", () => {
    const doc = "First sentence. Second sentence.";
    const from = doc.indexOf("Second");
    const state = EditorState.create({ doc, selection: { anchor: from, head: doc.length } });
    expect(resolveSentenceRange(state)).toEqual({ from, to: doc.length, original: "Second sentence." });
  });

  it("opens and toggles a sentence-track session", () => {
    const view = editorAt("Alpha. Beta gamma.", 9, 9);
    expect(openSentenceSuggestions(view)).toBe(true);
    expect(useInlineEditStore.getState().session).toMatchObject({
      mode: "sentence",
      sentenceMode: "suggest",
      original: "Beta gamma.",
      autoRun: true,
      restatementConfirmed: false,
      selectedCandidateIndex: null,
      proposed: "",
    });
    toggleSentenceSuggestions(view);
    expect(useInlineEditStore.getState().session).toBeNull();
  });
});
