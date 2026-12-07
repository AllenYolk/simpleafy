import { getEditorDocumentPath, getEditorView } from "@oleafly/editor";
import { i18n } from "@/i18n";
import { resolveEditScope, type EditScope, type EditScopeKind } from "@/lib/edit-scope";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";

export class EditScopeUnavailableError extends Error {}

export function captureEditScope(projectId: string, kind: EditScopeKind): EditScope | undefined {
  if (kind === "project") return undefined;
  const files = useFilesStore.getState();
  const path = files.activePath;
  const source = path ? files.files[path]?.content : undefined;
  const fail = () => new EditScopeUnavailableError(i18n.t(($) => $.ai.acp.scope.unavailable[kind]));
  if (files.projectId !== projectId || !path || source === undefined || !files.tree.some((file) => file.path === path && !file.is_dir)) throw fail();
  const index = useIndexStore.getState();
  const currentIndex = !index.building && !index.intelligenceState.stale && index.texts[path] === source ? index.index : null;
  const editor = getEditorDocumentPath() === path ? getEditorView()?.state ?? null : null;
  const scope = resolveEditScope(kind, path, source, editor, currentIndex);
  if (!scope) throw fail();
  return scope;
}
