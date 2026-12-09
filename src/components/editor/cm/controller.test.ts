// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({
  setEditorView: vi.fn(),
  getEditorView: vi.fn(),
  getCurrentLine: vi.fn(),
  gotoLine: vi.fn(),
  selectWordNearLine: vi.fn(),
  gotoRange: vi.fn(),
  insertAtCursor: vi.fn(),
  replaceRange: vi.fn(),
  wrapSelection: vi.fn(),
  wrapSelectionOrPlaceholder: vi.fn(),
  insertTemplate: vi.fn(),
  insertEnvironment: vi.fn(),
  focusEditor: vi.fn(),
  editorUndo: vi.fn(),
  editorRedo: vi.fn(),
  editorVimUndo: vi.fn(() => true),
  editorVimRedo: vi.fn(() => true),
  insertListEnvironment: vi.fn(),
  editorFind: vi.fn(),
  waitForEditorDocument: vi.fn(),
}));

vi.mock("@simpleafy/editor", () => core);

import {
  insertAtCursor,
  wrapSelectionOrPlaceholder,
  insertTemplate,
  insertEnvironment,
  editorUndo,
  editorRedo,
  editorVimRedo,
  editorVimUndo,
  insertListEnvironment,
  insertText,
} from "./controller";

describe("cm/controller", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("routes commands to the CodeMirror core", () => {
    insertAtCursor("\\alpha");
    expect(core.insertAtCursor).toHaveBeenCalledWith("\\alpha");

    wrapSelectionOrPlaceholder("\\textbf{", "}", "text");
    expect(core.wrapSelectionOrPlaceholder).toHaveBeenCalledWith("\\textbf{", "}", "text");

    insertTemplate("\\frac{a}{b}", 6, 7);
    expect(core.insertTemplate).toHaveBeenCalledWith("\\frac{a}{b}", 6, 7);

    insertEnvironment("align");
    expect(core.insertEnvironment).toHaveBeenCalledWith("align");
  });

  it("undo and redo delegate to CodeMirror", () => {
    editorUndo();
    expect(core.editorUndo).toHaveBeenCalledOnce();

    editorRedo();
    expect(core.editorRedo).toHaveBeenCalledOnce();
  });

  it("inserts plain text and list environments through the source editor", () => {
    insertText("plain");
    expect(core.insertAtCursor).toHaveBeenCalledWith("plain");
    insertListEnvironment("itemize");
    expect(core.insertListEnvironment).toHaveBeenCalledWith("itemize");
  });

  it("leaves Vim history commands to CodeMirror", () => {
    expect(editorVimUndo()).toBe(true);
    expect(editorVimRedo()).toBe(true);
    expect(core.editorVimUndo).toHaveBeenCalledOnce();
    expect(core.editorVimRedo).toHaveBeenCalledOnce();
  });
});
