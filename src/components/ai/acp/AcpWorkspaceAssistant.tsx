import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type RefObject } from "react";
import { AgentProgressRule, formatStepDuration, isRealEpochMs } from "@/components/ai/AgentProgressRule";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/ui/empty";
import type { ChatComposerHandle } from "@/components/ai/composer/ChatComposer";
import { MessageList, type RenderedMessage } from "@/components/ai/MessageList";
import { hasRunningCompactToolRow } from "@/components/ai/chat-parts";
import { liveMessageFor } from "@/components/ai/live-message";
import {
  acpAgentPreferences, acpCancelStart, acpCommitTurn, acpDisconnect, acpElicitationRespond, acpError, acpPermission,
  acpReadiness, acpReconnect, acpStartCancelled, acpUsable, type AcpAgentPreferences, type AcpAgentStatus,
  type AcpConfigOption, type AcpConfigValue, type AcpSession,
} from "@/lib/acp";
import { errorText } from "@/lib/app-error";
import { cn } from "@/lib/utils";
import {
  acpComposerId, attachAcpListeners, isDelegatedSession, useAcpSessionView, useAcpSessionsStore,
  type AcpPromptDraft, type AcpSelection,
} from "@/store/acp-sessions";
import { useComposerDrafts } from "@/store/composer-drafts";
import { useAgentHandoffStore } from "@/store/agent-handoff";
import { AgentPickerRow, type AgentPickerEntry } from "@/components/ai/home/AgentPickerRow";
import { gitIsInitialized, type FileEntry } from "@/lib/tauri";
import { LazyTurnChangesCard } from "@/components/ai/turns/LazyTurnChangesCard";
import { useFilesStore } from "@/store/files";
import { AgentLogo } from "./AgentLogo";
import { BridgeInstallCard } from "./AgentReadiness";
import { TrustRequiredNotice } from "@/components/open-folder/TrustRequiredNotice";
import { PermissionCard } from "./PermissionCard";
import { useAcpConversation, useAcpHasMessages, useAcpMessages, type AcpConversation } from "./conversation";
import { Spinner } from "@/components/ui/spinner";
import { AcpComposer, acpDraftId, restoreDraft } from "./AcpComposer";
import { promptMentions } from "./acp-attachments";
import { AcpComposerChips } from "./AcpComposerChips";
import { AcpControls } from "./AcpControls";
import {
  groupControls, modelChoices, resolvePreSessionControls, savedControlsForAgent,
  type ModeControl, type ModelControl,
} from "./acp-controls";
import { AcpSessionHeader } from "./AcpSessionHeader";
import { AcpSignIn } from "./AcpSignIn";
import { ElicitationCard } from "./ElicitationCard";

const EMPTY_PERMISSIONS: never[] = [];
const EMPTY_ELICITATIONS: never[] = [];

function canReconnect(session: AcpSession): boolean {
  if (isDelegatedSession(session)) return false;
  return !session.nativeSessionId || session.capabilities.resume || session.capabilities.loadSession;
}

export interface AcpWorkspaceAssistantProps {
  projectId: string;
  slot?: string;
  projectName?: string;
  tree?: readonly FileEntry[];
  variant?: "workspace" | "note";
  extraSelections?: () => readonly AcpSelection[];
}

export function AcpWorkspaceAssistant({
  projectId,
  slot,
  tree,
  variant = "workspace",
  extraSelections,
}: Readonly<AcpWorkspaceAssistantProps>) {
  const { t } = useTranslation(["common", "ai", "errors"]);
  const key = slot ?? projectId;
  const workspace = variant === "workspace";
  const catalog = useAcpSessionsStore((state) => state.catalog);
  const catalogStatus = useAcpSessionsStore((state) => state.catalogStatus);
  const activeId = useAcpSessionsStore((state) => state.activeByProject[key] ?? null);
  const composer = useAcpSessionsStore((state) => state.composers[key]);
  const session = useAcpSessionView(activeId);
  const hasEarlier = useAcpSessionsStore((state) => (activeId ? (state.events[activeId]?.[0]?.sequence ?? 0) > 1 : false));
  const permissions = useAcpSessionsStore((state) => activeId ? state.permissions[activeId] ?? EMPTY_PERMISSIONS : EMPTY_PERMISSIONS);
  const elicitations = useAcpSessionsStore((state) => activeId ? state.elicitations[activeId] ?? EMPTY_ELICITATIONS : EMPTY_ELICITATIONS);
  const sending = useAcpSessionsStore((state) => (activeId ? (state.sending[activeId] ?? 0) > 0 : false));
  const agentId = composer?.agentId ?? null;
  const setComposer = useAcpSessionsStore((state) => state.setComposer);
  const setPreSessionControl = useAcpSessionsStore((state) => state.setPreSessionControl);
  const error = useAcpSessionsStore((state) => state.errors[key] ?? null);
  const sessionError = useAcpSessionsStore((state) => (activeId ? state.sessionErrors[activeId] ?? null : null));
  const starting = useAcpSessionsStore((state) => state.starting[key] ?? false);
  const setProjectError = useAcpSessionsStore((state) => state.setError);
  const setError = useCallback(
    (message: string | null) => {
      setProjectError(key, message);
      if (message === null) {
        const shown = useAcpSessionsStore.getState().activeByProject[key];
        if (shown) useAcpSessionsStore.getState().setSessionError(shown, null);
      }
    },
    [key, setProjectError],
  );
  const [busy, setBusy] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [cancellingStart, setCancellingStart] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const composerRef = useRef<ChatComposerHandle>(null);
  const running = session?.status === "running" || session?.status === "cancelling" || sending;
  const conversation = useAcpConversation(activeId, sending);
  const hasMessages = useAcpHasMessages(conversation);
  const selectedAgent = useMemo(
    () => catalog.find((agent) => agent.definition.id === agentId),
    [catalog, agentId],
  );
  const sessionAgent = useMemo(
    () => (session ? catalog.find((agent) => agent.definition.id === session.agentId) : undefined),
    [catalog, session],
  );
  const selectedReadiness = selectedAgent ? acpReadiness(selectedAgent) : null;
  const [gitRepository, setGitRepository] = useState(false);
  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => composerRef.current?.focus());
  }, []);
  const followSentMessage = useCallback(() => {
    nearBottomRef.current = true;
  }, []);
  const perform = useCallback(async (action: () => Promise<void>) => {
    setError(null); setBusy(true);
    try { await action(); } catch (error_) { if (!acpStartCancelled(error_)) setError(acpError(error_)); }
    finally { setBusy(false); }
  }, [setError]);
  const performConnecting = useCallback(async (action: () => Promise<void>) => {
    setConnecting(true);
    try { await perform(action); } finally { setConnecting(false); }
  }, [perform]);
  const [agentPrefs, setAgentPrefs] = useState<{ agentId: string; prefs: AcpAgentPreferences } | null>(null);
  useEffect(() => {
    if (session || !agentId || selectedReadiness !== "ready") return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => acpAgentPreferences(agentId))
      .then((prefs) => {
        if (!cancelled && prefs) setAgentPrefs({ agentId, prefs });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [agentId, selectedReadiness, session]);

  const savedControls = useAcpSessionsStore((state) =>
    activeId ? undefined : savedControlsForAgent(state.sessions, projectId, agentId),
  );
  const activePrefs = agentPrefs?.agentId === agentId ? agentPrefs.prefs : null;
  const pendingPreSession = agentId ? composer?.preSessionControls?.[agentId] : undefined;
  const preSessionControls = useMemo(
    () => resolvePreSessionControls({
      agent: selectedAgent,
      savedControls,
      preferences: activePrefs,
      pending: pendingPreSession,
    }),
    [activePrefs, pendingPreSession, savedControls, selectedAgent],
  );
  const preSessionGroups = useMemo(() => groupControls(preSessionControls), [preSessionControls]);
  const hasSelectablePreSessionModel = useMemo(
    () => modelChoices(preSessionGroups.model).some((choice) => !choice.blocked),
    [preSessionGroups.model],
  );
  const modelsUnknown =
    !session
    && Boolean(selectedAgent)
    && selectedReadiness === "ready"
    && !hasSelectablePreSessionModel
    && selectedAgent?.runtime?.models == null
    && !savedControls;
  const catalogLoading = catalogStatus === "loading" && catalog.length === 0 && !session;
  const catalogFailed = catalogStatus === "error" && catalog.length === 0 && !session;

  const choosePreSessionModel = useCallback((model: ModelControl, id: string) => {
    if (!agentId) return;
    setPreSessionControl(key, agentId, {
      modelId: id,
      ...(model.kind === "config" ? { configValues: { [model.option.id]: id } } : {}),
    });
  }, [agentId, key, setPreSessionControl]);

  const choosePreSessionMode = useCallback((mode: ModeControl, value: string) => {
    if (!agentId) return;
    setPreSessionControl(key, agentId, {
      modeId: value,
      ...(mode.kind === "config" ? { configValues: { [mode.option.id]: value } } : {}),
    });
  }, [agentId, key, setPreSessionControl]);

  const setPreSessionOption = useCallback((option: AcpConfigOption, value: AcpConfigValue) => {
    if (!agentId) return;
    setPreSessionControl(key, agentId, {
      ...(option.category === "model" && typeof value === "string" ? { modelId: value } : {}),
      ...(option.category === "mode" && typeof value === "string" ? { modeId: value } : {}),
      configValues: { [option.id]: value },
    });
  }, [agentId, key, setPreSessionControl]);

  const carryDraft = useCallback((fromId: string) => {
    const state = useAcpSessionsStore.getState();
    const id = state.activeByProject[key];
    const started = id ? state.sessions[id] : undefined;
    if (started) useComposerDrafts.getState().moveDraft(fromId, acpDraftId(key, null, started));
  }, [key]);

  const connectAgent = useCallback(() => {
    if (!agentId) return;
    void perform(async () => {
      const fromDraft = acpDraftId(key, agentId, undefined);
      await useAcpSessionsStore.getState().start(key, agentId);
      carryDraft(fromDraft);
    });
  }, [agentId, carryDraft, key, perform]);

  const retryCatalog = useCallback(() => {
    void perform(async () => {
      const state = useAcpSessionsStore.getState();
      await Promise.all([state.refreshCatalog(), state.loadProject(projectId)]);
      const id = useAcpSessionsStore.getState().activeByProject[key];
      if (id) await state.open(key, id);
    });
  }, [key, perform, projectId]);

  const chooseAgent = (nextAgentId: string) => {
    const state = useAcpSessionsStore.getState();
    if (state.composers[key]?.agentId === nextAgentId) return;
    setError(null);
    setComposer(key, { agentId: nextAgentId });
    const openId = state.activeByProject[key];
    const open = openId ? state.sessions[openId] : undefined;
    if (!openId || !open || open.agentId === nextAgentId) return;
    const ready = state.catalog.some(
      (value) => value.definition.id === nextAgentId && acpUsable(value),
    );
    void perform(async () => {
      if (ready) {
        const shownDraft = acpDraftId(key, open.agentId, open);
        try {
          await useAcpSessionsStore.getState().start(key, nextAgentId);
        } catch (error_) {
          setComposer(key, { agentId: open.agentId });
          throw error_;
        }
        carryDraft(shownDraft);
        return;
      }
      if (["ready", "auth_required"].includes(open.status)) {
        await acpDisconnect(projectId, openId);
      }
      useAcpSessionsStore.getState().setActive(key, null);
    });
  };

  useEffect(() => {
    let current = true;
    setGitRepository(false);
    gitIsInitialized(projectId)
      .then((initialized) => { if (current) setGitRepository(initialized); })
      .catch(() => {});
    return () => { current = false; };
  }, [projectId]);

  useEffect(() => {
    let disposed = false;
    let detach: (() => void) | undefined;
    setProjectError(key, null);
    void (async () => {
      detach = await attachAcpListeners();
      if (disposed) { detach(); return; }
      const state = useAcpSessionsStore.getState();
      await Promise.all([state.refreshCatalog(), state.loadProject(projectId)]);
      if (disposed) return;
      const id = useAcpSessionsStore.getState().activeByProject[key];
      if (id) await state.open(key, id);
    })().catch((error_: unknown) => { if (!disposed) setError(acpError(error_)); });
    const refresh = () => { void useAcpSessionsStore.getState().refreshCatalog().catch(() => {}); };
    window.addEventListener("oleafly:acp-catalog-changed", refresh);
    return () => {
      disposed = true;
      detach?.();
      window.removeEventListener("oleafly:acp-catalog-changed", refresh);
    };
  }, [key, projectId, setError, setProjectError]);

  useEffect(() => {
    if (!catalog.length) return;
    if (agentId && catalog.some((agent) => agent.definition.id === agentId)) return;
    const preferred = catalog.find((agent) => acpUsable(agent)) ?? catalog[0];
    useComposerDrafts.getState().moveDraft(acpComposerId(key, null), acpComposerId(key, preferred.definition.id));
    setComposer(key, { agentId: preferred.definition.id });
  }, [catalog, agentId, key, setComposer]);

  const choosePermission = async (id: string, option: string | null) => {
    if (!activeId) return;
    setError(null);
    try { await acpPermission(projectId, activeId, id, option); }
    catch (error_) { setError(acpError(error_)); }
  };
  const answerQuestion = async (id: string, action: "accept" | "decline" | "cancel", content?: Record<string, unknown>) => {
    if (!activeId) return false;
    setError(null);
    try {
      await acpElicitationRespond(projectId, activeId, id, action, content ?? null);
      return true;
    } catch (error_) {
      setError(acpError(error_));
      return false;
    }
  };


  const startWithDraft = useCallback((draft: AcpPromptDraft) => {
    if (!agentId) return;
    void perform(async () => {
      try {
        await useAcpSessionsStore.getState().startWithPrompt(key, agentId, draft);
      } catch (error_) {
        const state = useAcpSessionsStore.getState();
        const startedId = state.activeByProject[key];
        const started = startedId ? state.sessions[startedId] : undefined;
        restoreDraft(key, acpDraftId(key, agentId, started), draft);
        throw error_;
      }
    });
  }, [agentId, key, perform]);

  // A hand-off from elsewhere in the app (Generators, Ask AI, selection
  // actions) lands here when this is the assistant in use.
  const handoffPending = useAgentHandoffStore((state) => workspace && state.target === "acp" && state.pendingPrompt !== null);
  useEffect(() => {
    if (!handoffPending || !agentId || !selectedAgent) return;
    const handoff = useAgentHandoffStore.getState().consume();
    if (!handoff) return;
    if (handoff.scope) setComposer(key, { scope: handoff.scope });
    const draftId = acpDraftId(projectId, agentId, session);
    const typed = useComposerDrafts.getState().drafts[draftId]?.text ?? "";
    let text = handoff.prompt;
    if (typed.trim()) text = handoff.prompt ? `${typed.trimEnd()}\n\n${handoff.prompt}` : typed;
    const status = session?.status;
    const busy = status === "connecting" || status === "running" || status === "cancelling";
    const sendable = !session || status === "ready" || busy;
    if (!handoff.autoSend || !acpUsable(selectedAgent) || !sendable) {
      useComposerDrafts.getState().setText(draftId, text);
      useComposerDrafts.getState().addContext(draftId, handoff.context);
      focusComposer();
      return;
    }
    const scope = handoff.scope ?? useAcpSessionsStore.getState().composers[key]?.scope;
    const draft: AcpPromptDraft = {
      text,
      attachments: [],
      mentions: promptMentions(text, useFilesStore.getState().tree),
      selections: [],
      skill: null,
      context: [...handoff.context],
      ...(scope ? { scope } : {}),
    };
    if (!session) {
      startWithDraft(draft);
    } else if (busy) {
      useAcpSessionsStore.getState().enqueue(session.id, draft);
    } else {
      void useAcpSessionsStore.getState().sendPrompt(projectId, session.id, draft).then((sent) => {
        if (!sent) restoreDraft(projectId, draftId, draft);
      }).catch((error_: unknown) => {
        restoreDraft(projectId, draftId, draft);
        setError(acpError(error_));
      });
    }
  }, [agentId, focusComposer, handoffPending, key, projectId, selectedAgent, session, setComposer, setError, startWithDraft]);

  const agentNameOf = (id: string) => catalog.find((agent) => agent.definition.id === id)?.definition.name ?? id;
  const commitTurn = session && !isDelegatedSession(session) && gitRepository
    ? (turnId: string, paths: string[], message: string) =>
        acpCommitTurn(projectId, session.id, turnId, message, paths).then(() => undefined)
    : undefined;

  const conversationBody = () =>
    hasMessages ? (
      <>
        <AcpConversationMessages
          conversation={conversation}
          activeId={activeId}
          projectId={projectId}
          scrollRef={scrollRef}
          nearBottomRef={nearBottomRef}
          onCommit={commitTurn}
          commitDefaultMessage={t(($) => $.ai.acp.commit.defaultMessage, {
            agent: session ? agentNameOf(session.agentId) : "",
          })}
        />
        {running && (
          <AcpThinkingRow conversation={conversation} scrollRef={scrollRef} nearBottomRef={nearBottomRef} />
        )}
      </>
    ) : null;

  const noResumeHint = (current: AcpSession) => {
    if (current.taskId) return t(($) => $.ai.acp.resumeTask);
    if (current.parentSessionId) return t(($) => $.ai.acp.delegatedConversation);
    return t(($) => $.ai.acp.noResume);
  };

  const cancelStart = () => {
    setCancellingStart(true);
    acpCancelStart(projectId)
      .catch((error_: unknown) => setError(acpError(error_)))
      .finally(() => setCancellingStart(false));
  };

  const emptyStartSubtitle = (() => {
    if (session) return t(($) => $.ai.acp.readySubtitle, { agent: agentNameOf(session.agentId) });
    if (hasSelectablePreSessionModel) return t(($) => $.ai.acp.preSessionReadyHint);
    if (modelsUnknown) return t(($) => $.ai.acp.preSessionConnectHint);
    return t(($) => $.ai.acp.preSessionManagedHint);
  })();

  const conversationArea = () => {
    if ((busy || starting) && !hasMessages) {
      return (
        <div
          data-testid="acp-connecting"
          className="mx-auto flex max-w-sm flex-col items-center gap-3 py-16 text-center"
        >
          <output className="flex flex-col items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-2xl border bg-background shadow-sm">
              {agentId ? (
                <AgentLogo agentId={agentId} size={22} />
              ) : (
                <Spinner size="lg" className="text-muted-foreground" />
              )}
            </span>
            <span className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Spinner size="sm" className="text-muted-foreground" />
              {t(($) => $.ai.acp.starting, {
                agent: selectedAgent?.definition.name ?? t(($) => $.ai.acp.startingFallback),
              })}
            </span>
            <span className="block text-xs text-muted-foreground">
              {t(($) => $.ai.acp.startingHint)}
            </span>
          </output>
          {starting && (
            <Button type="button" variant="outline" size="sm" disabled={cancellingStart} onClick={cancelStart}>
              {t(($) => $.common.actions.cancel)}
            </Button>
          )}
        </div>
      );
    }
    if (hasMessages) return conversationBody();
    if (catalogLoading) {
      return (
        <div className="flex h-full min-h-32 items-center justify-center">
          <LoadingState
            testId="acp-catalog-loading"
            size="compact"
            label={t(($) => $.ai.shell.loadingAgents)}
          />
        </div>
      );
    }
    if (selectedAgent && selectedReadiness === "ready") {
      return (
        <div
          data-testid="acp-empty-state"
          className="mx-auto flex h-full min-h-32 max-w-xs flex-col items-center justify-center gap-2.5 py-10 text-center"
        >
          <span className="flex size-10 items-center justify-center rounded-2xl border border-border/70 bg-background/80 shadow-xs">
            <AgentLogo agentId={selectedAgent.definition.id} size={20} />
          </span>
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">{selectedAgent.definition.name}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{emptyStartSubtitle}</p>
          </div>
          {modelsUnknown && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-testid="acp-connect-agent"
              className="mt-0.5 rounded-full"
              disabled={busy || starting}
              onClick={connectAgent}
            >
              {t(($) => $.ai.acp.connectAgent)}
            </Button>
          )}
        </div>
      );
    }
    return null;
  };

  const reconnect = () =>
    session &&
    void performConnecting(async () => {
      useAcpSessionsStore.getState().setSnapshot(await acpReconnect(projectId, session.id));
    });

  const statusBanners = () => (
    <>
      <TrustRequiredNotice
        projectId={projectId}
        reason={t(($) => $.errors.trust.agents)}
        className="mx-3 my-2"
      />
      {(error || sessionError || (session?.error && session.status !== "auth_required")) && (
        <ErrorState
          size="compact"
          className="mx-3 my-2 rounded-md border border-destructive/40 p-2"
          message={error ?? sessionError ?? (session?.error ? errorText(session.error) : undefined)}
        >
          {catalogFailed && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-testid="acp-catalog-retry"
              className="rounded-full"
              disabled={busy}
              onClick={retryCatalog}
            >
              {t(($) => $.common.actions.retry)}
            </Button>
          )}
        </ErrorState>
      )}
      {session?.status === "auth_required" && (
        <AcpSignIn
          projectId={projectId}
          session={session}
          agent={sessionAgent}
          busy={busy}
          perform={(action) => void performConnecting(action)}
        />
      )}
      {session && ["disconnected", "cancelled", "failed"].includes(session.status) && (
        <div className="border-t border-border p-3 text-xs">
          {canReconnect(session) ? (
            <Button variant="outline" size="sm" type="button" disabled={busy} onClick={reconnect}>
              {t(($) => $.ai.acp.reconnect)}
            </Button>
          ) : (
            <p>{noResumeHint(session)}</p>
          )}
        </div>
      )}
      {(permissions.length > 0 || elicitations.length > 0) && (
        <div className="max-h-[60vh] space-y-2 overflow-y-auto border-t border-border p-3">
          {elicitations.map((request) => (
            <ElicitationCard
              key={request.id}
              request={request}
              agentName={sessionAgent?.definition.name ?? session?.agentId ?? ""}
              onRespond={(action, content) => answerQuestion(request.id, action, content)}
            />
          ))}
          {permissions.map((request) => (
            <PermissionCard
              key={request.id}
              request={request}
              agentName={selectedAgent?.definition.name ?? session?.agentId}
              onChoose={choosePermission}
            />
          ))}
        </div>
      )}
    </>
  );

  const trackScroll = () => {
    const el = scrollRef.current;
    if (el) nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  const loadEarlier = () => {
    if (activeId) void perform(() => useAcpSessionsStore.getState().loadEarlier(projectId, activeId));
  };

  const leftControls = session ? (
    <div className="ai-composer-controls-left no-scrollbar flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto overflow-y-hidden">
      <SessionStatusPill
        session={session}
        agentName={agentNameOf(session.agentId)}
        connecting={connecting || starting}
      />
    </div>
  ) : null;

  return (
    <section
      className="flex h-full min-h-0 flex-col bg-sidebar text-foreground"
      aria-label={t(($) => $.ai.acp.assistantAriaLabel)}
      data-composer-panel
    >
      {session && !isDelegatedSession(session) && (
        <AcpSessionHeader
          projectId={projectId}
          slot={key}
          session={session}
          agentName={agentNameOf(session.agentId)}
          busy={busy}
          perform={(action) => void perform(action)}
        />
      )}
      <div
        ref={scrollRef}
        data-testid="acp-transcript"
        className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
        onScroll={trackScroll}
      >
        {hasEarlier && (
          <Button
            variant="outline"
            size="sm"
            type="button"
            className="mb-3 w-full"
            disabled={busy}
            onClick={loadEarlier}
          >
            {t(($) => $.ai.acp.loadEarlier)}
          </Button>
        )}
        {conversationArea()}
      </div>
      {statusBanners()}
      {selectedAgent && selectedReadiness !== "ready" && (
        <div data-testid="acp-readiness-card" className="px-3 pb-2 pt-1">
          <BridgeInstallCard agent={selectedAgent} onError={setError} />
        </div>
      )}
      {!hasMessages && (
        <div className="px-3 pb-1 pt-1">
          <AgentPickerRow
            agents={agentRoster(catalog)}
            selectedId={agentId}
            disabled={running || busy || starting}
            onSelect={chooseAgent}
          />
        </div>
      )}
      <AcpComposerChips projectId={key} session={session} />
      <div className="px-3 pb-3 pt-1">
        <AcpComposer
          ref={composerRef}
          projectId={projectId}
          slot={key}
          tree={tree}
          quoteEditor={workspace}
          extraSelections={extraSelections}
          session={session}
          agent={selectedAgent}
          agentId={agentId}
          onStart={startWithDraft}
          onSend={followSentMessage}
          onError={setError}
          leftControls={leftControls}
          trailingControls={session ? (
            <AcpControls projectId={projectId} session={session} disabled={busy || running} onError={setError} />
          ) : selectedAgent && selectedReadiness === "ready" ? (
            <AcpControls
              projectId={projectId}
              agentId={selectedAgent.definition.id}
              controls={preSessionControls}
              disabled={busy || starting}
              onChooseModel={choosePreSessionModel}
              onChooseMode={choosePreSessionMode}
              onSetOption={setPreSessionOption}
            />
          ) : null}
        />
      </div>
    </section>
  );
}

const AcpConversationMessages = memo(function AcpConversationMessages({
  conversation,
  activeId,
  projectId,
  scrollRef,
  nearBottomRef,
  onCommit,
  commitDefaultMessage,
}: Readonly<{
  conversation: AcpConversation;
  activeId: string | null;
  projectId: string;
  scrollRef: RefObject<HTMLDivElement | null>;
  nearBottomRef: MutableRefObject<boolean>;
  onCommit?: (turnId: string, paths: string[], message: string) => Promise<void>;
  commitDefaultMessage: string;
}>) {
  const messages = useAcpMessages(conversation);
  const shownSessionRef = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => {
    if (shownSessionRef.current !== activeId) {
      shownSessionRef.current = activeId;
      nearBottomRef.current = true;
    }
    const element = scrollRef.current;
    if (messages.length && activeId && nearBottomRef.current && element) element.scrollTop = element.scrollHeight;
  }, [activeId, messages, nearBottomRef, scrollRef]);
  const firstUnavailableKey = messages.find((entry) => entry.msg.turnChanges?.unavailable)?.key ?? null;
  const renderTurnChanges = useCallback(
    ({ key, msg }: RenderedMessage) =>
      msg.turnChanges ? (
        <LazyTurnChangesCard
          projectId={projectId}
          changes={msg.turnChanges}
          showUnavailable={key === firstUnavailableKey}
          className="mt-1.5"
          onCommit={onCommit && msg.turnId ? (paths, message) => onCommit(msg.turnId ?? "", paths, message) : undefined}
          commitDefaultMessage={commitDefaultMessage}
        />
      ) : null,
    [commitDefaultMessage, firstUnavailableKey, onCommit, projectId],
  );
  return (
    <MessageList
      messages={messages}
      live={conversation.live}
      chatId={activeId}
      scrollRef={scrollRef}
      nearBottomRef={nearBottomRef}
      renderExtras={renderTurnChanges}
    />
  );
});

const AcpThinkingRow = memo(function AcpThinkingRow({
  conversation,
  scrollRef,
  nearBottomRef,
}: Readonly<{
  conversation: AcpConversation;
  scrollRef: RefObject<HTMLDivElement | null>;
  nearBottomRef: MutableRefObject<boolean>;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const messages = useAcpMessages(conversation);
  const live = useSyncExternalStore(conversation.live.subscribe, conversation.live.get, conversation.live.get);
  const last = messages.at(-1)?.msg;
  const tail = last ? liveMessageFor(last, live) : undefined;
  const reasoningLive = tail?.reasoningBlocks?.some((block) => block.ms === undefined) ?? false;
  const toolLive = hasRunningCompactToolRow(tail);
  const hidden = reasoningLive || toolLive;
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!hidden && nearBottomRef.current && element) element.scrollTop = element.scrollHeight;
  }, [hidden, nearBottomRef, scrollRef]);
  const lastTurnStart = (() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const candidate = messages[index].msg;
      if (candidate.role === "user" && isRealEpochMs(candidate.createdAt)) return candidate.createdAt;
    }
    return undefined;
  })();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (hidden || !isRealEpochMs(lastTurnStart)) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hidden, lastTurnStart]);
  if (hidden) return null;
  const elapsed = formatStepDuration(lastTurnStart, nowMs);
  return (
    <div data-testid="acp-thinking" className="min-w-0 text-xs">
      <AgentProgressRule />
      <div className="flex h-8 w-full min-w-0 items-center gap-2 px-1 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">{t(($) => $.ai.chat.workedSteps.workingIdle)}</span>
        {elapsed ? <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">{elapsed}</span> : null}
      </div>
    </div>
  );
});

const STATUS_TONE: Record<AcpSession["status"], BadgeVariant> = {
  connecting: "primaryGhost",
  auth_required: "warning",
  ready: "success",
  running: "primaryGhost",
  cancelling: "warning",
  cancelled: "muted",
  disconnected: "muted",
  failed: "destructive",
};

const PULSING_STATUSES: ReadonlySet<AcpSession["status"]> = new Set(["connecting", "running", "cancelling"]);

function sessionStatusLabel(status: AcpSession["status"]): string {
  switch (status) {
    case "connecting":
      return i18n.t(($) => $.ai.acp.sessionStatus.connecting);
    case "auth_required":
      return i18n.t(($) => $.ai.acp.sessionStatus.authRequired);
    case "ready":
      return i18n.t(($) => $.ai.acp.sessionStatus.ready);
    case "running":
      return i18n.t(($) => $.ai.acp.sessionStatus.running);
    case "cancelling":
      return i18n.t(($) => $.ai.acp.sessionStatus.cancelling);
    case "cancelled":
      return i18n.t(($) => $.ai.acp.sessionStatus.cancelled);
    case "disconnected":
      return i18n.t(($) => $.ai.acp.sessionStatus.disconnected);
    default:
      return i18n.t(($) => $.ai.acp.sessionStatus.failed);
  }
}

function SessionStatusPill({ session, agentName, connecting }: Readonly<{ session: AcpSession; agentName: string; connecting: boolean }>) {
  const { t } = useTranslation(["common", "ai"]);
  let text: string;
  if (connecting) {
    text = t(($) => $.ai.acp.connecting);
  } else if (session.status === "ready") {
    text = agentName;
  } else {
    text = t(($) => $.ai.acp.sessionStatusPill, {
      agent: agentName,
      status: sessionStatusLabel(session.status),
    });
  }
  return (
    <Badge
      variant={connecting ? "outline" : STATUS_TONE[session.status]}
      size="sm"
      data-testid="acp-session-status"
      data-status={session.status}
      className="h-6 max-w-44 gap-1.5 px-2"
    >
      {connecting ? (
        <Spinner className="size-2.5" />
      ) : (
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full bg-current",
            PULSING_STATUSES.has(session.status) && "motion-safe:animate-pulse",
          )}
        />
      )}
      <span className="truncate">{text}</span>
      {!connecting && session.status === "ready" && (
        <span className="sr-only"> {sessionStatusLabel(session.status)}</span>
      )}
    </Badge>
  );
}

export function agentRoster(catalog: AcpAgentStatus[]): AgentPickerEntry[] {
  return catalog
    .filter((agent) => acpReadiness(agent) === "ready")
    .map((agent) => ({
      id: agent.definition.id,
      name: agent.definition.name,
      available: true,
    }));
}
