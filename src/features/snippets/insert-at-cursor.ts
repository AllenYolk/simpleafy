import { insertSnippet } from "@simpleafy/editor/snippets/runtime";
import { getEditorView } from "@/components/editor/cm/controller";
import { useSnippetStore } from "./store";

export function insertSnippetAtCursor(recordId: string): boolean {
  const record = useSnippetStore.getState().library.byId(recordId);
  if (!record) return false;
  const view = getEditorView();
  if (!view) return false;
  const { from, to } = view.state.selection.main;
  if (!insertSnippet(view, record, from, to, "palette")) return false;
  view.focus();
  return true;
}
