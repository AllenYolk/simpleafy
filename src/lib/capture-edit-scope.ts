import { Text } from "@codemirror/state";
import { getEditorDocumentPath, getEditorView } from "@simpleafy/editor";
import { i18n } from "@/i18n";
import { acpError } from "@/lib/acp";
import { editScopeMatches, resolveEditScope, type EditScope, type EditScopeKind } from "@/lib/edit-scope";
import { TextPositionIndex } from "@/lib/language-service/position";
import { navigateToProjectRange } from "@/lib/project-intelligence/navigation";
import { readFileContent } from "@/lib/tauri";
import { toast } from "@/lib/toast";
import { selectActiveProjectTurnScope, useAcpSessionsStore } from "@/store/acp-sessions";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";

export class EditScopeUnavailableError extends Error {}

export function currentEditScope(projectId: string, kind: EditScope["kind"]): EditScope | null {
  const files = useFilesStore.getState();
  const path = files.activePath;
  const source = path ? files.files[path]?.content : undefined;
  if (files.projectId !== projectId || !path || source === undefined || !files.tree.some((file) => file.path === path && !file.is_dir)) return null;
  const index = useIndexStore.getState();
  const currentIndex = !index.building && !index.intelligenceState.stale && index.texts[path] === source ? index.index : null;
  const editor = getEditorDocumentPath() === path ? getEditorView()?.state ?? null : null;
  return resolveEditScope(kind, path, source, editor, currentIndex);
}

export function captureEditScope(projectId: string, kind: EditScopeKind): EditScope | undefined {
  if (kind === "project") return undefined;
  const scope = currentEditScope(projectId, kind);
  if (!scope) throw new EditScopeUnavailableError(i18n.t(($) => $.ai.acp.scope.unavailable[kind]));
  return scope;
}

export function activeProjectEditScope(projectId: string, slot: string = projectId): EditScope | undefined {
  const acp = useAcpSessionsStore.getState();
  return selectActiveProjectTurnScope(acp, projectId, slot)?.scope ?? acp.composers[slot]?.scope;
}

export async function revealEditScope(projectId: string, scope: EditScope): Promise<void> {
  try {
    const source = await readFileContent(projectId, scope.path);
    if (!editScopeMatches(scope, source)) {
      toast.info(i18n.t(($) => $.ai.acp.scope.changed));
      return;
    }
    const positions = new TextPositionIndex(source);
    const doc = Text.of(source.split(/\r\n?|\n/u));
    const offset = (raw: number) => {
      const at = positions.offsetToPosition(raw);
      return doc.line(at.line + 1).from + at.character;
    };
    await navigateToProjectRange({
      path: scope.path,
      range: { from: offset(scope.from), to: offset(scope.to) },
      source: "outline",
    });
  } catch (error) {
    toast.error(acpError(error));
  }
}
