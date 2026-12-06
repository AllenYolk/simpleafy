import type { EditorState, Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { isEditorMutationLocked } from "@/lib/editor-mutation-lease";
import {
  appUrlProjectPath,
  fileLinkDestination,
  fileLinkSource,
  isLinkImage,
  linkLanguageFor,
  type FileLinkPlace,
  type LinkLanguage,
} from "@/lib/file-links";
import { treeDragPath } from "@/lib/tree-drag";
import { useFilesStore } from "@/store/files";
import { figureSnippetBuilder, insertFigureSnippet } from "./image-paste";
import { recognizeFileTarget, recognizeImportPath } from "./latex-contexts";

const CONTEXT_LIMIT = 1_000;

export type FileLinkInsertion =
  | { kind: "text"; text: string }
  | { kind: "figure" };

function textBefore(state: EditorState, pos: number): string {
  return state.sliceDoc(Math.max(0, pos - CONTEXT_LIMIT), pos);
}

export interface FileLinkInsertionOptions {
  readonly embedImages: boolean;
  readonly text?: string;
  readonly fragment?: string;
}

export function fileLinkInsertion(
  state: EditorState,
  pos: number,
  language: LinkLanguage,
  target: string,
  place: FileLinkPlace,
  options: FileLinkInsertionOptions,
): FileLinkInsertion {
  const fragment = options.fragment ?? "";
  const destination = fileLinkDestination(language, target, place) + fragment;
  const image = options.embedImages && isLinkImage(language, target);
  const before = textBefore(state, pos);
  if (recognizeFileTarget(before) || recognizeImportPath(before)) return { kind: "text", text: destination };
  if (image) return { kind: "figure" };
  return { kind: "text", text: fileLinkSource(language, target, place, { text: options.text, fragment }) };
}

export function currentPlace(): { language: LinkLanguage; place: FileLinkPlace } | null {
  const files = useFilesStore.getState();
  const language = linkLanguageFor(files.activePath);
  if (!language || !files.activePath) return null;
  return { language, place: { fromFile: files.activePath, mainDoc: files.mainDoc } };
}

export function editable(view: EditorView): boolean {
  return !view.state.readOnly && !isEditorMutationLocked(useFilesStore.getState().projectId);
}

export function insertFigure(view: EditorView, target: string, place: FileLinkPlace, at: number) {
  const snippetFor = figureSnippetBuilder();
  if (!editable(view)) return;
  insertFigureSnippet(view, snippetFor({ path: target, latexPath: fileLinkDestination("latex", target, place) }), at);
  view.focus();
}

function dropFileLink(event: DragEvent, view: EditorView): boolean {
  const target = treeDragPath(event.dataTransfer);
  const current = currentPlace();
  if (!target || !current || !editable(view)) return false;
  event.preventDefault();
  const at = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head;
  const insertion = fileLinkInsertion(view.state, at, current.language, target, current.place, { embedImages: true });
  if (insertion.kind === "figure") {
    insertFigure(view, target, current.place, at);
    return true;
  }
  view.dispatch({
    changes: { from: at, insert: insertion.text },
    selection: { anchor: at + insertion.text.length },
    userEvent: "input.drop",
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function appLinkInsertion(state: EditorState, pos: number, text: string): string | null {
  const current = currentPlace();
  if (!current || /\s/u.test(text)) return null;
  const target = appUrlProjectPath(text);
  if (!target) return null;
  const insertion = fileLinkInsertion(state, pos, current.language, target.path, current.place, {
    embedImages: false,
    fragment: target.fragment,
  });
  return insertion.kind === "text" ? insertion.text : null;
}

function pasteAppLink(event: ClipboardEvent, view: EditorView): boolean {
  const text = event.clipboardData?.getData("text/plain").trim();
  if (!text || !editable(view)) return false;
  const local = appLinkInsertion(view.state, view.state.selection.main.from, text);
  if (local === null) return false;
  event.preventDefault();
  view.dispatch(view.state.replaceSelection(local), { userEvent: "input.paste", scrollIntoView: true });
  return true;
}

function draggedUrl(data: DataTransfer | null): string | null {
  const uris = (data?.getData("text/uri-list") ?? "").split(/\r?\n/u).filter((line) => line && !line.startsWith("#"));
  const text = uris.length === 1 ? uris[0] : (data?.getData("text/plain") ?? "");
  return text.trim() || null;
}

function dropAppLink(event: DragEvent, view: EditorView): boolean {
  const url = draggedUrl(event.dataTransfer);
  if (!url || !editable(view)) return false;
  const at = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head;
  const local = appLinkInsertion(view.state, at, url);
  if (local === null) return false;
  event.preventDefault();
  view.dispatch({
    changes: { from: at, insert: local },
    selection: { anchor: at + local.length },
    userEvent: "input.drop",
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function projectFileLinksExtension(): Extension {
  return EditorView.domEventHandlers({
    drop: (event, view) => dropFileLink(event, view) || dropAppLink(event, view),
    paste: pasteAppLink,
  });
}
