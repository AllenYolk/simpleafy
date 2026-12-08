import { useSyncExternalStore } from "react";
import { useShallow } from "zustand/react/shallow";
import { useTranslation } from "react-i18next";
import { Text } from "@codemirror/state";
import { getEditorView, subscribeEditorDocument } from "@oleafly/editor";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import type { EditScopeKind } from "@/lib/edit-scope";
import { editScopeMatches } from "@/lib/edit-scope";
import { captureEditScope, EditScopeUnavailableError } from "@/lib/capture-edit-scope";
import { navigateToProjectRange } from "@/lib/project-intelligence/navigation";
import { TextPositionIndex } from "@/lib/language-service/position";
import { readFileContent } from "@/lib/tauri";
import { acpError } from "@/lib/acp";
import { toast } from "@/lib/toast";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";

const KINDS: readonly EditScopeKind[] = ["selection", "section", "file", "project"];

function subscribeEditor(listener: () => void): () => void {
  const stop = subscribeEditorDocument(listener);
  document.addEventListener("selectionchange", listener);
  window.addEventListener("mouseup", listener);
  window.addEventListener("keyup", listener);
  return () => {
    stop();
    document.removeEventListener("selectionchange", listener);
    window.removeEventListener("mouseup", listener);
    window.removeEventListener("keyup", listener);
  };
}

export function AcpScopeBar({ projectId, slot }: Readonly<{ projectId: string; slot: string }>) {
  const { t } = useTranslation(["ai"]);
  const scope = useAcpSessionsStore((state) => state.composers[slot]?.scope);
  const kind = scope?.kind ?? "project";
  useFilesStore(useShallow((state) => [state.projectId, state.activePath, state.tree, state.activePath ? state.files[state.activePath]?.content : null]));
  useIndexStore(useShallow((state) => [state.index, state.building, state.intelligenceState.stale, state.texts]));
  useSyncExternalStore(subscribeEditor, () => getEditorView()?.state ?? null, () => null);
  const available = new Set<EditScopeKind>(["project"]);
  for (const option of KINDS) {
    try {
      if (captureEditScope(projectId, option)) available.add(option);
    } catch (error) {
      if (!(error instanceof EditScopeUnavailableError)) throw error;
    }
  }
  const choose = (next: EditScopeKind) => {
    try {
      useAcpSessionsStore.getState().setComposer(slot, { scope: captureEditScope(projectId, next) });
    } catch (error) {
      if (!(error instanceof EditScopeUnavailableError)) throw error;
      toast.info(error.message);
    }
  };
  const reveal = async () => {
    if (!scope) return;
    try {
      const source = await readFileContent(projectId, scope.path);
      if (!editScopeMatches(scope, source)) {
        toast.info(t(($) => $.ai.acp.scope.changed));
        return;
      }
      const positions = new TextPositionIndex(source);
      const doc = Text.of(source.split(/\r\n?|\n/u));
      const offset = (raw: number) => {
        const at = positions.offsetToPosition(raw);
        return doc.line(at.line + 1).from + at.character;
      };
      await navigateToProjectRange({ path: scope.path, range: { from: offset(scope.from), to: offset(scope.to) }, source: "outline" });
    } catch (error) {
      toast.error(acpError(error));
    }
  };
  return (
    <fieldset data-testid="acp-scope-bar" className="mb-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <legend className="sr-only">{t(($) => $.ai.acp.scope.label)}</legend>
      <div className="flex max-w-full flex-wrap gap-0.5 rounded-2xl bg-muted/50 p-0.5">
        {KINDS.map((option) => (
          <Tooltip key={option} wide label={option !== "project" && !available.has(option)
            ? t(($) => $.ai.acp.scope.unavailable[option]) : t(($) => $.ai.acp.scope.hint)}>
            <Button type="button" size="xs" variant={kind === option ? "secondary" : "ghost"}
              className="rounded-full"
              aria-pressed={kind === option} disabled={!available.has(option)} onClick={() => choose(option)}>
              {t(($) => $.ai.acp.scope.kinds[option])}
            </Button>
          </Tooltip>
        ))}
      </div>
      {scope ? (
        <Tooltip label={`${t(($) => $.ai.acp.scope.show)}: ${scope.label}`} className="min-w-0 flex-1 basis-40">
          <button type="button" className="min-w-0 rounded-md px-1 text-left text-muted-foreground [overflow-wrap:anywhere] hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground" onClick={() => void reveal()}>
            {scope.label}
          </button>
        </Tooltip>
      ) : <p className="min-w-0 flex-1 basis-40 px-1 text-muted-foreground">{t(($) => $.ai.acp.scope.projectHint)}</p>}
    </fieldset>
  );
}
