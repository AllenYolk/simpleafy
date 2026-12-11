import { Suspense, useState } from "react";
import { lazy } from "@/lib/preloadable";
import { GitFork, History, LogOut, MoreHorizontal, Plus, RotateCw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { acpDraftId } from "@/components/ai/acp/AcpComposer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { DeleteConversationDialog, deleteConversation } from "@/components/ai/acp/AcpHistoryDialog";
import { Tooltip } from "@/components/ui/tooltip";
import { aiAgentsTarget } from "@/components/settings/ai-settings-navigation";
import { acpDisconnect, acpError, acpFork, acpLogout, acpReconnect, acpStartCancelled, acpUsable } from "@/lib/acp";
import { isDelegatedSession, useAcpSessionView, useAcpSessionsStore } from "@/store/acp-sessions";
import { useComposerDrafts } from "@/store/composer-drafts";
import { useSettingsStore } from "@/store/settings";

const AcpHistoryDialog = lazy(() => import("@/components/ai/acp/AcpHistoryDialog"), { warm: true });

export function openCliAgentSettings(agentId?: string) {
  const settings = useSettingsStore.getState();
  settings.setSettingsInitialSection("cliAgents");
  settings.setSettingsScrollTarget(aiAgentsTarget(agentId));
  settings.setSettingsOpen(true);
}

const ACTION_CLASS =
  "size-[26px] rounded-[6px] text-[#5F6572] hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2] [&_svg]:size-[14px]";

export function AssistantShellAcpIdentity({ projectId }: Readonly<{ projectId: string | null }>) {
  const { t } = useTranslation(["shell"]);
  const catalog = useAcpSessionsStore((state) => state.catalog);
  const activeId = useAcpSessionsStore((state) => (projectId ? (state.activeByProject[projectId] ?? null) : null));
  const composerAgentId = useAcpSessionsStore((state) => (projectId ? (state.composers[projectId]?.agentId ?? null) : null));
  const session = useAcpSessionView(activeId);
  const resolvedAgentId = session?.agentId ?? composerAgentId;
  const agentName =
    catalog.find((entry) => entry.definition.id === resolvedAgentId)?.definition.name ??
    resolvedAgentId ??
    t(($) => $.shell.regions.assistant);
  const sessionTitle = session?.title?.trim() || null;

  return (
    <div data-testid="agent-header-identity" className="flex min-w-0 items-center gap-[6px]">
      <span
        aria-hidden
        data-testid="agent-status-dot"
        className="size-[7px] shrink-0 rounded-full bg-[var(--signal)]"
      />
      <span className="shrink-0 whitespace-nowrap text-[0.75rem] font-[550] text-[#18191D] dark:text-[#ECEEF2]">
        {agentName}
      </span>
      {sessionTitle ? (
        <span className="min-w-0 truncate text-[0.71875rem] font-normal text-[#5F6572] dark:text-[#9DA3B0]">
          {sessionTitle}
        </span>
      ) : null}
    </div>
  );
}

function AcpWorkspaceActions({ projectId }: Readonly<{ projectId: string }>) {
  const { t } = useTranslation(["common", "ai"]);
  const catalog = useAcpSessionsStore((state) => state.catalog);
  const activeId = useAcpSessionsStore((state) => state.activeByProject[projectId] ?? null);
  const agentId = useAcpSessionsStore((state) => state.composers[projectId]?.agentId ?? null);
  const setError = useAcpSessionsStore((state) => state.setError);
  const hasSaved = useAcpSessionsStore((state) =>
    Object.values(state.sessions).some((value) => value.projectId === projectId && !isDelegatedSession(value)),
  );
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const session = useAcpSessionView(activeId);
  const pending = useAcpSessionsStore((state) => !!state.starting[projectId] || (activeId ? (state.sending[activeId] ?? 0) > 0 : false));
  const running = pending || session?.status === "running" || session?.status === "cancelling";
  const canReconnect = session && !isDelegatedSession(session) && ["disconnected", "cancelled", "failed"].includes(session.status) && (!session.nativeSessionId || session.capabilities.resume || session.capabilities.loadSession);
  const installed = catalog.some((agent) => agent.definition.id === agentId && acpUsable(agent));

  const perform = async (action: () => Promise<void>) => {
    setError(projectId, null);
    setBusy(true);
    try {
      await action();
    } catch (error_) {
      if (!acpStartCancelled(error_)) setError(projectId, acpError(error_));
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    void perform(async () => {
      if (!agentId) return;
      const fromDraft = !session ? acpDraftId(projectId, agentId, undefined) : null;
      await useAcpSessionsStore.getState().start(projectId, agentId);
      if (fromDraft) {
        const state = useAcpSessionsStore.getState();
        const nextId = state.activeByProject[projectId];
        const started = nextId ? state.sessions[nextId] : undefined;
        if (started) useComposerDrafts.getState().moveDraft(fromDraft, acpDraftId(projectId, null, started));
      }
    });

  const agentName = (id: string) => catalog.find((agent) => agent.definition.id === id)?.definition.name ?? id;

  const openSaved = (selectedId: string) => {
    if (selectedId === activeId) return;
    void perform(async () => {
      if (activeId && session?.status === "ready") await acpDisconnect(projectId, activeId);
      await useAcpSessionsStore.getState().open(projectId, selectedId);
    });
  };

  return (
    <>
      <DropdownMenu>
        <Tooltip label={t(($) => $.ai.acp.header.menu)}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label={t(($) => $.ai.acp.header.menu)} data-testid="acp-session-menu" className={ACTION_CLASS}>
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent align="end" className="z-[100] w-64">
          <DropdownMenuItem data-testid="acp-new-conversation" disabled={busy || running || !installed} onSelect={start}>
            <Plus className="size-3.5" />{t(($) => $.ai.timeline.resetContext)}
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="acp-history-all" disabled={busy || running || !hasSaved} onSelect={() => setHistoryOpen(true)}>
            <History className="size-3.5" />{t(($) => $.ai.timeline.pastSessions)}
          </DropdownMenuItem>
          {canReconnect && <DropdownMenuItem disabled={busy || running} onSelect={() => void perform(async () => {
            useAcpSessionsStore.getState().setSnapshot(await acpReconnect(projectId, session.id));
          })}><RotateCw className="size-3.5" />{t(($) => $.ai.acp.reconnect)}</DropdownMenuItem>}
          {session && !isDelegatedSession(session) && <>
            <DropdownMenuSeparator />
            {session.capabilities.fork && <DropdownMenuItem data-testid="acp-fork" disabled={busy || running || session.status !== "ready"} onSelect={() => void perform(async () => {
              const snapshot = await acpFork(projectId, session.id);
              const store = useAcpSessionsStore.getState();
              store.setSnapshot(snapshot);
              await store.open(projectId, snapshot.session.id);
            })}><GitFork className="size-3.5" />{t(($) => $.ai.acp.header.fork)}</DropdownMenuItem>}
            {session.capabilities.logout && <DropdownMenuItem data-testid="acp-sign-out" disabled={busy || running} onSelect={() => setSigningOut(true)}>
              <LogOut className="size-3.5" />{t(($) => $.ai.acp.signIn.signOut)}
            </DropdownMenuItem>}
            <DropdownMenuItem disabled={busy || running} className="text-destructive" onSelect={() => setDeleting(true)}>
              <Trash2 className="size-3.5" />{t(($) => $.ai.acp.history.delete)}
            </DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>
      {session && <>
        <ConfirmationDialog open={signingOut} destructive
          title={t(($) => $.ai.acp.header.signOutTitle, { agent: agentName(session.agentId) })}
          description={t(($) => $.ai.acp.header.signOutDescription, { agent: agentName(session.agentId) })}
          confirmLabel={t(($) => $.ai.acp.signIn.signOut)} onCancel={() => setSigningOut(false)}
          onConfirm={() => {
            setSigningOut(false);
            void perform(async () => { useAcpSessionsStore.getState().setSnapshot(await acpLogout(projectId, session.id)); });
          }}>
          {session.usage?.auth?.label && <p className="mt-2 select-text text-xs font-medium">{t(($) => $.ai.acp.header.signOutAccount, { account: session.usage.auth.label })}</p>}
        </ConfirmationDialog>
        <DeleteConversationDialog session={session} agentName={agentName(session.agentId)} open={deleting}
          onCancel={() => setDeleting(false)} onConfirm={(fromAgent) => {
            setDeleting(false);
            void perform(() => deleteConversation(projectId, session, fromAgent, agentName(session.agentId)));
          }} />
      </>}
      {historyOpen && (
        <Suspense fallback={null}>
          <AcpHistoryDialog
            projectId={projectId}
            open
            onClose={() => setHistoryOpen(false)}
            onOpenSession={openSaved}
            agentName={agentName}
            importAgent={catalog.find((agent) => agent.definition.id === agentId)}
          />
        </Suspense>
      )}
    </>
  );
}

export function AssistantShellAcpActions({ projectId }: Readonly<{ projectId?: string | null }>) {
  return projectId ? <AcpWorkspaceActions projectId={projectId} /> : null;
}
