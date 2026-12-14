import { EditorView } from "@codemirror/view";
import { subscribeEditorDocument } from "@simpleafy/editor";
import { SECTION_LINE_RE } from "@/components/editor/breadcrumbs-source";
import { createEmitter } from "@/lib/emitter";

const cursorMoved = createEmitter();

export function subscribeEditorCursor(listener: () => void) {
  const stopCursor = cursorMoved.subscribe(listener);
  const stopDocument = subscribeEditorDocument(listener);
  return () => {
    stopCursor();
    stopDocument();
  };
}

const TYPED_EVENTS = ["input", "delete", "undo", "redo"] as const;

let selectionRevision = 0;
let selectionTyped = false;
const selectionMoved = createEmitter();

export function editorSelectionRevision(): number {
  return selectionRevision;
}

export function editorSelectionTyped(): boolean {
  return selectionTyped;
}

export const subscribeEditorSelection = selectionMoved.subscribe;

export function bumpEditorSelectionRevision(typed = false): void {
  selectionTyped = typed;
  selectionRevision++;
  selectionMoved.emit();
}

let docChangeRevision = 0;
const docChangedEmitter = createEmitter();

export function editorDocChangeRevision(): number {
  return docChangeRevision;
}

export const subscribeEditorDocChange = docChangedEmitter.subscribe;

export function bumpEditorDocChangeRevision(): void {
  docChangeRevision++;
  docChangedEmitter.emit();
}

export function cursorSignalExtension() {
  return EditorView.updateListener.of((update) => {
    if (!update.selectionSet && !update.docChanged) return;
    if (update.docChanged) bumpEditorDocChangeRevision();
    bumpEditorSelectionRevision(update.transactions.some((tr) => TYPED_EVENTS.some((event) => tr.isUserEvent(event))));
    const previous = update.startState.doc.lineAt(update.startState.selection.main.head);
    const line = update.state.doc.lineAt(update.state.selection.main.head);
    if (line.number !== previous.number ||
      (update.docChanged && (SECTION_LINE_RE.test(line.text) || SECTION_LINE_RE.test(previous.text)))) {
      cursorMoved.emit();
    }
  });
}
