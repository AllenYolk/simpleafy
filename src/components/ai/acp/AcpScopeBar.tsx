import { useSyncExternalStore } from "react";
import { useShallow } from "zustand/react/shallow";
import { useTranslation } from "react-i18next";
import { getEditorView, subscribeEditorDocument } from "@simpleafy/editor";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import type { EditScopeKind } from "@/lib/edit-scope";
import { captureEditScope, currentEditScope, EditScopeUnavailableError, revealEditScope } from "@/lib/capture-edit-scope";
import { toast } from "@/lib/toast";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { countTurnTouchedFiles } from "./turn-touched-files";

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
  const touched = useAcpSessionsStore((state) => {
    const id = state.activeByProject[slot] ?? null;
    if (!id) return null;
    return countTurnTouchedFiles(state.events[id], state.permissions[id], state.sessions[id]?.projectPath);
  });
  useFilesStore(useShallow((state) => [state.projectId, state.activePath, state.tree, state.activePath ? state.files[state.activePath]?.content : null]));
  useIndexStore(useShallow((state) => [state.index, state.building, state.intelligenceState.stale, state.texts]));
  useSyncExternalStore(subscribeEditor, () => getEditorView()?.state ?? null, () => null);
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
    await revealEditScope(projectId, scope);
  };
  return (
    <div className="flex min-w-0 flex-col gap-[2px]">
      <fieldset data-testid="acp-scope-bar" data-tour="ai-scope" className="flex min-w-0 items-center gap-[4px]">
        <legend className="sr-only">{t(($) => $.ai.acp.scope.label)}</legend>
        <div className="inline-flex max-w-full shrink-0 items-center gap-px rounded-[7px] bg-[rgba(15,23,42,0.05)] p-[1.5px] dark:bg-[rgba(255,255,255,0.05)]">
          {KINDS.map((option) => {
            const active = kind === option;
            const unavailable = option !== "project" && !currentEditScope(projectId, option);
            return (
              <Tooltip
                key={option}
                wide
                label={
                  unavailable
                    ? t(($) => $.ai.acp.scope.unavailable[option])
                    : t(($) => $.ai.acp.scope.hint)
                }
              >
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className={
                    active
                      ? "h-[19px] rounded-[5.5px] bg-white px-[7px] text-[0.65625rem] font-medium text-[#355E85] shadow-[0_1px_2px_rgba(15,23,42,0.08)] hover:bg-white hover:text-[#355E85] dark:bg-[#15171C] dark:text-[#8DB4DC] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] dark:hover:bg-[#15171C] dark:hover:text-[#8DB4DC]"
                      : "h-[19px] rounded-[5.5px] px-[7px] text-[0.65625rem] font-medium text-[#5F6572] hover:bg-transparent hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]"
                  }
                  aria-pressed={active}
                  disabled={unavailable}
                  onClick={() => choose(option)}
                >
                  {t(($) => $.ai.acp.scope.kinds[option])}
                </Button>
              </Tooltip>
            );
          })}
        </div>
        {scope ? (
          <Tooltip label={`${t(($) => $.ai.acp.scope.show)}: ${scope.label}`} className="ml-[4px] min-w-0 flex-1">
            <button
              type="button"
              className="block max-w-full truncate rounded px-0.5 text-left text-[0.675rem] text-[#5F6572] hover:text-[#18191D] focus-visible:bg-focus focus-visible:text-focus-foreground dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]"
              onClick={() => void reveal()}
            >
              {scope.label}
            </button>
          </Tooltip>
        ) : (
          <p className="ml-[4px] min-w-0 flex-1 truncate text-[0.675rem] text-[#5F6572] dark:text-[#9DA3B0]">
            {t(($) => $.ai.acp.scope.projectHint)}
          </p>
        )}
      </fieldset>
      <p
        data-testid="acp-scope-direct-writes"
        className="px-0.5 text-[0.625rem] leading-snug text-[#5F6572] dark:text-[#9DA3B0]"
      >
        {t(($) => $.ai.acp.scope.directWrites)}
      </p>
      {touched !== null && (
        <Tooltip wide label={t(($) => $.ai.acp.scope.touchedHint)} className="min-w-0">
          <p
            data-testid="acp-turn-touched"
            className="px-0.5 text-[0.625rem] leading-snug tabular-nums text-[#5F6572] dark:text-[#9DA3B0]"
          >
            {t(($) => $.ai.acp.scope.touched, { count: touched })}
          </p>
        </Tooltip>
      )}
    </div>
  );
}
