import {
  insertAtCursor as coreInsertAtCursor,
  wrapSelectionOrPlaceholder as coreWrapSelectionOrPlaceholder,
  insertTemplate as coreInsertTemplate,
  insertEnvironment as coreInsertEnvironment,
  insertListEnvironment as coreInsertListEnvironment,
  editorUndo as coreEditorUndo,
  editorRedo as coreEditorRedo,
  editorVimUndo as coreEditorVimUndo,
  editorVimRedo as coreEditorVimRedo,
} from "@simpleafy/editor";

export {
  setEditorView,
  getEditorView,
  getCurrentLine,
  gotoLine,
  selectWordNearLine,
  type WordContext,
  wordAtCursor,
  pickForwardLine,
  findWordOnPages,
  linesFromAnchor,
  selectWordAt,
  gotoRange,
  replaceRange,
  wrapSelection,
  focusEditor,
  editorFind,
  revealEditorRange,
  scrollEditorPositionLocally,
  waitForEditorDocument,
} from "@simpleafy/editor";

export function insertAtCursor(text: string) {
  coreInsertAtCursor(text);
}

export function insertText(text: string) {
  insertAtCursor(text);
}

export function wrapSelectionOrPlaceholder(before: string, after: string, placeholder: string) {
  coreWrapSelectionOrPlaceholder(before, after, placeholder);
}

export function insertTemplate(template: string, selStart: number, selEnd: number) {
  coreInsertTemplate(template, selStart, selEnd);
}

export function insertEnvironment(name: string) {
  coreInsertEnvironment(name);
}

export function insertListEnvironment(name: string) {
  coreInsertListEnvironment(name);
}

export function editorUndo() {
  coreEditorUndo();
}

export function editorRedo() {
  coreEditorRedo();
}

export function editorVimUndo(): boolean {
  return coreEditorVimUndo();
}

export function editorVimRedo(): boolean {
  return coreEditorVimRedo();
}
