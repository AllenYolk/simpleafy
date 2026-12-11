import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type RefObject } from "react";
import { List, File } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentProgressRule, formatStepDuration, isRealEpochMs } from "@/components/ai/AgentProgressRule";
import { MessageList } from "@/components/ai/MessageList";
import { hasRunningCompactToolRow } from "@/components/ai/chat-parts";
import { liveMessageFor } from "@/components/ai/live-message";
import { TrackPermissionBadge, TRACK_PERMISSION_VISUALS } from "@/components/ai/TrackPermissionBadge";
import { LazyTurnChangesCard } from "@/components/ai/turns/LazyTurnChangesCard";
import { Button } from "@/components/ui/button";
import { revealEditorRange, waitForEditorDocument } from "@/components/editor/cm/controller";
import type { AcpSessionStatus } from "@/lib/acp";
import { projectAcpTimelineEntries, resolveTimelineAnchor, selectProjectTimeline, type TimelineEntry } from "@/lib/turn-timeline";
import type { TrackPermission } from "@/lib/track-permissions";
import { useFilesStore } from "@/store/files";
import { useTurnTimelineStore } from "@/store/turn-timeline";
import { useAcpMessages, type AcpConversation } from "./conversation";

const NO_ENTRIES: readonly TimelineEntry[] = [];

function permissionFor(entry: TimelineEntry): TrackPermission {
  return entry.track === "sentence" ? (entry.sentenceMode === "annotate" ? "sentence_annotate" : "sentence_suggest") : entry.track;
}

function TimelineSource({ entry }: Readonly<{ entry: TimelineEntry }>) {
  const { t } = useTranslation("ai");
  const [unavailable, setUnavailable] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const anchor = entry.anchor;
  if (!anchor) return null;
  const open = async (reveal: boolean) => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    const current = () => !request.signal.aborted && useFilesStore.getState().projectId === entry.projectId;
    if (!current()) return;
    await useFilesStore.getState().openFile(anchor.path, { opener: "assistant" });
    if (!current() || useFilesStore.getState().activePath !== anchor.path || !reveal) return;
    const resolved = resolveTimelineAnchor(anchor, useFilesStore.getState().files[anchor.path]?.content);
    if (!resolved.ok) { setUnavailable(true); return; }
    const timeout = window.setTimeout(() => request.abort(), 3000);
    try {
      const view = await waitForEditorDocument(anchor.path, request.signal);
      if (!view || !current() || useFilesStore.getState().activePath !== anchor.path) return;
      const live = resolveTimelineAnchor(anchor, view.state.doc.toString());
      setUnavailable(!live.ok);
      if (live.ok) revealEditorRange(view, live.from, live.to);
    } finally {
      window.clearTimeout(timeout);
    }
  };
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
      <Button variant="ghost" size="xs" className="min-w-0 justify-start px-1 font-mono" onClick={() => void open(true)}>
        <span className="truncate">{anchor.path}:{anchor.line}</span>
      </Button>
      {unavailable && <>
        <span role="status" className="text-muted-foreground">{t(($) => $.ai.timeline.sourceChanged)}</span>
        <Button variant="ghost" size="xs" onClick={() => void open(false)}><File className="size-3.5" />{t(($) => $.ai.timeline.openFile)}</Button>
      </>}
    </div>
  );
}

export const TurnTimeline = memo(function TurnTimeline({
  conversation, activeId, projectId, sessionStatus, running, scrollRef, nearBottomRef, onCommit, commitDefaultMessage,
}: Readonly<{
  conversation: AcpConversation;
  activeId: string | null;
  projectId: string;
  sessionStatus?: AcpSessionStatus;
  running: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  nearBottomRef: MutableRefObject<boolean>;
  onCommit?: (turnId: string, paths: string[], message: string) => Promise<void>;
  commitDefaultMessage: string;
}>) {
  const { t } = useTranslation("ai");
  const messages = useAcpMessages(conversation);
  const writing = useTurnTimelineStore((state) => state.byProject[projectId] ?? NO_ENTRIES);
  const events = conversation.getEvents();
  const structure = useMemo(() => activeId ? projectAcpTimelineEntries(projectId, activeId, events, sessionStatus) : NO_ENTRIES,
    [activeId, events, projectId, sessionStatus]);
  const entries = useMemo(() => {
    // Histories imported without ACP turn IDs remain readable as session context.
    const context: readonly TimelineEntry[] = messages.length && !structure.length ? [{
      id: `context:${activeId}`, projectId, track: "structure", createdAt: messages[0].msg.createdAt ?? 0,
      updatedAt: 0, status: running ? "running" : "settled", summary: t(($) => $.ai.timeline.sessionContext),
    }] : structure;
    return selectProjectTimeline(projectId, context, writing);
  }, [activeId, messages, projectId, running, structure, t, writing]);
  const latestId = entries.at(-1)?.id;
  const [selected, setSelected] = useState<string | null | undefined>(undefined);
  const lastLatest = useRef(latestId);
  useEffect(() => {
    if (latestId !== lastLatest.current) {
      lastLatest.current = latestId;
      setSelected(latestId);
    }
  }, [latestId]);
  const selectedId = selected === undefined ? latestId : selected;
  const bodyId = useId();
  useLayoutEffect(() => { nearBottomRef.current = true; }, [nearBottomRef]);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (entries.length && messages.length && nearBottomRef.current && element) element.scrollTop = element.scrollHeight;
  }, [messages, entries.length, nearBottomRef, scrollRef]);
  if (!entries.length) return <div data-testid="turn-timeline-empty" className="flex items-center gap-2 py-6 text-xs text-muted-foreground"><List aria-hidden className="size-4" strokeWidth={1.75} />{t(($) => $.ai.timeline.empty)}</div>;
  return (
    <div data-testid="turn-timeline" className="min-w-0">
      {entries.map((entry, index) => {
        const expanded = entry.id === selectedId;
        const permission = permissionFor(entry);
        const Icon = TRACK_PERMISSION_VISUALS[permission].icon;
        const turnMessages = expanded && entry.track === "structure" ? messages.filter(({ msg }) => entry.acpRef ? msg.turnId === entry.acpRef.turnId || (!msg.turnId && entry.id === structure[0]?.id) : true) : [];
        const changes = [...turnMessages].reverse().find(({ msg }) => msg.turnChanges)?.msg.turnChanges ?? null;
        const isRunning = entry.status === "running";
        const elapsed = formatStepDuration(entry.createdAt, entry.updatedAt);
        const statusLabel =
          entry.status === "annotated" && typeof entry.annotationCount === "number"
            ? t(($) => $.ai.timeline.statuses.annotatedCount, { count: entry.annotationCount })
            : t(($) => $.ai.timeline.statuses[entry.status]);
        return (
          <section key={entry.id} data-testid="timeline-entry" data-track={entry.track} className="min-w-0">
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={`${bodyId}-${index}`}
              onClick={() => setSelected(expanded ? null : entry.id)}
              className="flex w-full min-w-0 items-center gap-[6px] rounded-[7px] bg-[rgba(15,23,42,0.025)] px-[8px] py-[4px] text-left text-[0.6875rem] text-[#5F6572] transition-colors hover:bg-[rgba(15,23,42,0.05)] focus-visible:bg-focus focus-visible:text-focus-foreground dark:bg-[rgba(255,255,255,0.025)] dark:text-[#9DA3B0] dark:hover:bg-[rgba(255,255,255,0.05)]"
            >
              <Icon aria-hidden className="size-[11px] shrink-0 text-[#8A909E] dark:text-[#8991A0]" strokeWidth={1.75} />
              <span className="shrink-0">{t(($) => $.ai.timeline.tracks[entry.track])}</span>
              <span className="min-w-0 flex-1 truncate">{entry.summary || t(($) => $.ai.timeline.turn)}</span>
              <span className="ml-auto shrink-0 font-mono text-[0.65625rem] tabular-nums text-[#8A909E] dark:text-[#8991A0]">
                {statusLabel}{elapsed ? ` · ${elapsed}` : ""}
              </span>
            </button>
            {expanded && <div id={`${bodyId}-${index}`} data-testid="timeline-expanded" className="min-w-0 space-y-2 py-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs"><TrackPermissionBadge permission={permission} /><span className="min-w-0 break-words text-muted-foreground">{entry.summary}</span></div>
              {entry.track === "structure" ? <>
                {!isRunning && entry.acpRef && <LazyTurnChangesCard projectId={projectId} changes={changes} showUnavailable
                  turnCompletedAt={changes?.completedAt ?? entry.updatedAt}
                  onCommit={onCommit ? (paths, message) => onCommit(entry.acpRef?.turnId ?? "", paths, message) : undefined} commitDefaultMessage={commitDefaultMessage} />}
                {isRunning && running && <AcpThinkingRow conversation={conversation} scrollRef={scrollRef} nearBottomRef={nearBottomRef} />}
                <MessageList messages={turnMessages} live={conversation.live} chatId={activeId} scrollRef={scrollRef} nearBottomRef={nearBottomRef} />
              </> : <TimelineSource entry={entry} />}
            </div>}
          </section>
        );
      })}
    </div>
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
