import { memo, Suspense, useEffect, useId, useRef, useState, type RefObject } from "react";
import { lazy } from "@/lib/preloadable";
import {
  Bot,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleSlash,
  Copy,
  Info,
  Paperclip,
  Pencil,
  Quote,
  RotateCcw,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AttachmentMeta, ChatMessage, ReasoningBlockData, SubagentEntry, ToolEntry } from "@/store/chats";
import { Markdown } from "@/components/ui/markdown";
import { Popover } from "@/components/ui/popover";
import { useCopyStatus } from "@/components/ui/use-copy-status";
import { AgentLogo } from "@/components/ai/acp/AgentLogo";
import { AgentProgressRule, formatStepDuration, isRealEpochMs } from "@/components/ai/AgentProgressRule";
import { ChangeList } from "@/components/ai/acp/ChangeList";
import { ProviderLogo } from "@/components/ai/ProviderLogo";
import { RunNotice } from "@/components/ai/RunNotice";
import { ResearchToolCard } from "@/components/ai/activity/ResearchToolCard";
import { lastFinishedPicture, ToolPicture } from "@/components/ai/activity/ToolPicture";
import { usePersistentExpansion } from "@/components/ai/activity/expansion-state";
import {
  projectToolEntry,
  splitAgentNotices,
  type ResearchChatActions,
} from "@/lib/chat-activity";
import { tokenizeComposer } from "@/lib/composer-tokens";
import { i18n } from "@/i18n";
import { describeError } from "@/lib/app-error";
import { outsideCodeFences, useDisplayText } from "@/lib/display-path";
import { formatList, formatTime } from "@/lib/intl";
import { cn } from "@/lib/utils";
import { localizeMarkers, type MarkerLabels } from "@/lib/chat-markers";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";

const USER_TOKEN_CHIP_CLASS = "rounded-[4px] border border-border bg-background/60 px-1 py-px font-medium text-foreground";

function UserMessageChip({
  icon,
  label,
  testId,
  kind,
  className,
}: Readonly<{ icon: React.ReactNode; label: string; testId: string; kind?: string; className?: string }>) {
  return (
    <span
      data-testid={testId}
      data-context-kind={kind}
      className={cn(
        "flex items-center gap-1 rounded-md border bg-muted/60 px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground",
        className,
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
    </span>
  );
}

function userTokenChipClass(kind: string): string | undefined {
  if (kind === "skill" || kind === "mention") return USER_TOKEN_CHIP_CLASS;
  return undefined;
}

export function userTokenChips(msg: ChatMessage): React.ReactNode | null {
  const skillIds = msg.skillId ? [msg.skillId] : [];
  const mentions = msg.mentions ?? [];
  if (skillIds.length === 0 && mentions.length === 0) return null;
  const tokens = tokenizeComposer(msg.content, { skillIds, paths: mentions });
  if (!tokens.some((token) => token.kind !== "text")) return null;
  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
      {tokens.map((token) => (
        <span
          key={`${token.kind}-${token.start}`}
          data-token={token.kind}
          className={userTokenChipClass(token.kind)}
        >
          {msg.content.slice(token.start, token.end)}
        </span>
      ))}
    </p>
  );
}

export function InfoHint({ message }: Readonly<{ message: string }>) {
  return (
    <Popover ariaLabel={message} trigger={<Info strokeWidth={1.75} className="size-4" />} className="w-60 p-2.5">
      <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">{message}</p>
    </Popover>
  );
}

export function CopyMessageButton({ text }: Readonly<{ text: string }>) {
  const { t } = useTranslation(["common", "ai"]);
  const { copied, copy } = useCopyStatus();
  return (
    <Tooltip label={t(($) => $.ai.chat.copyMessage)}>
      <button
        type="button"
        aria-label={t(($) => $.ai.chat.copyMessage)}
        onClick={() => void copy(text)}
        className="shrink-0 self-center rounded-md p-1.5 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100"
      >
        {copied ? <Check strokeWidth={1.75} className="size-3.5 text-foreground" /> : <Copy strokeWidth={1.75} className="size-3.5" />}
      </button>
    </Tooltip>
  );
}

const EXPLORATION_TOOLS: Record<string, "file" | "search" | "list"> = {
  read_file: "file",
  read_skill_file: "file",
  load_skill: "file",
  get_pdf_text: "file",
  get_log: "file",
  search_project: "search",
  project_library_search: "search",
  list_files: "list",
  project_map: "list",
};

function exploredFiles(count: number): string | null {
  return count === 0 ? null : i18n.t(($) => $.ai.chat.exploration.files, { count });
}

function exploredSearches(count: number): string | null {
  return count === 0 ? null : i18n.t(($) => $.ai.chat.exploration.searches, { count });
}

function exploredLists(count: number): string | null {
  return count === 0 ? null : i18n.t(($) => $.ai.chat.exploration.lists, { count });
}

export function explorationSummary(tools: ToolEntry[]): string {
  let files = 0;
  let searches = 0;
  let lists = 0;
  for (const tool of tools) {
    const kind = EXPLORATION_TOOLS[tool.name];
    if (kind === "file") files++;
    else if (kind === "search") searches++;
    else if (kind === "list") lists++;
  }
  const parts = [exploredFiles(files), exploredSearches(searches), exploredLists(lists)].filter(
    (p): p is string => p != null,
  );
  return parts.length === 0
    ? i18n.t(($) => $.ai.chat.exploration.explored)
    : i18n.t(($) => $.ai.chat.exploration.exploredItems, {
        items: formatList(parts, { type: "unit", style: "narrow" }),
      });
}

export function ExplorationGroup({
  tools,
  actions,
  expansionKey,
}: Readonly<{
  tools: ToolEntry[];
  actions?: ResearchChatActions;
  expansionKey?: string;
}>) {
  useTranslation(["common", "ai"]);
  const [open, setOpen] = usePersistentExpansion(expansionKey, false);
  const listId = useId();
  return (
    <div className="max-w-[85%]" data-testid="exploration-group">
      <button
        type="button"
        aria-controls={listId}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronRight strokeWidth={1.75}
          aria-hidden="true"
          className={cn("size-3 transition-transform", open && "rotate-90")}
        />
        {explorationSummary(tools)}
      </button>
      {open && (
        <div id={listId} className="mt-1.5 flex animate-in fade-in flex-col gap-1.5 border-l pl-2.5 duration-150 motion-reduce:animate-none">
          {tools.map((tool, index) => (
            <ToolBadge
              key={tool.id ?? `explore-${index}`}
              tc={tool}
              actions={actions}
              expansionKey={expansionKey ? `${expansionKey}:${tool.id ?? index}` : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export { freeFigurePath, ToolPicture } from "@/components/ai/activity/ToolPicture";

export const ToolBadge = memo(function ToolBadge({
  tc,
  actions,
  expansionKey,
  live = false,
}: Readonly<{
  tc: ToolEntry;
  actions?: ResearchChatActions;
  expansionKey?: string;
  live?: boolean;
}>) {
  const card = <ResearchToolCard tc={tc} actions={actions} expansionKey={expansionKey} live={live} />;
  if (!tc.diffs?.length) return card;
  return (
    <div className="flex flex-col gap-1">
      {card}
      <ChangeList testId="tool-diffs" changes={tc.diffs} className="rounded-md border bg-muted/30 px-2 py-1" />
    </div>
  );
});

export function formatToolOutput(output: unknown): string {
  if (typeof output === "string") return output;
  if (output && typeof output === "object") {
    const record = output as Record<string, unknown>;
    if (typeof record.content === "string") return record.content;
    if (typeof record.error === "string") {
      return i18n.t(($) => $.ai.chat.toolOutputError, { message: describeError(record.error) });
    }
  }
  return JSON.stringify(output, null, 2) ?? String(output);
}

export type AiHintSurface = "chat" | "settings";

const ERROR_HINTS: ReadonlyArray<{
  codes?: readonly number[];
  pattern?: RegExp;
  hint: (where: string) => string;
}> = [
  {
    codes: [402],
    pattern: /insufficient balance|no resource package|recharge|out of credit|insufficient[_ ]?quota|exceeded your current quota|billing|payment required/,
    hint: (where) => i18n.t(($) => $.ai.chat.errorHints.outOfCredits, { where }),
  },
  {
    codes: [401, 403],
    pattern: /invalid api key|incorrect api key|unauthorized|invalid[_ ]?api[_ ]?key|authentication|no api key/,
    hint: (where) => i18n.t(($) => $.ai.chat.errorHints.invalidKey, { where }),
  },
  {
    codes: [429],
    pattern: /rate limit|too many requests|\b429\b/,
    hint: (where) => i18n.t(($) => $.ai.chat.errorHints.rateLimited, { where }),
  },
  {
    pattern: /no longer available|has been retired|model.{0,40}(deprecated|discontinued|not found|does not exist)|unknown model|model_not_found/,
    hint: (where) => i18n.t(($) => $.ai.chat.errorHints.retiredModel, { where }),
  },
  {
    codes: [503],
    pattern: /high demand|overloaded|over capacity|service unavailable|\b503\b/,
    hint: (where) => i18n.t(($) => $.ai.chat.errorHints.overloaded, { where }),
  },
  {
    codes: [422],
    hint: (where) => i18n.t(($) => $.ai.chat.errorHints.invalidRequest, { where }),
  },
  {
    pattern: /the request timed out/,
    hint: (where) => i18n.t(($) => $.ai.chat.errorHints.timedOut, { where }),
  },
  {
    pattern: /the model returned nothing/,
    hint: (where) => i18n.t(($) => $.ai.chat.errorHints.emptyReply, { where }),
  },
  {
    pattern: /could not reach the provider|econnrefused|failed to fetch|fetch failed|load failed|network error|not reachable|connection refused/,
    hint: () => i18n.t(($) => $.ai.chat.errorHints.unreachable),
  },
];

function errorKindHint(
  errorKind: string | null | undefined,
  statusCode: number | undefined,
  where: string,
): string | null {
  if (errorKind === "transport") return i18n.t(($) => $.ai.chat.errorHints.unreachable);
  if (errorKind === "timeout") return i18n.t(($) => $.ai.chat.errorHints.timedOut, { where });
  if (errorKind !== "provider" || statusCode === undefined || statusCode < 500) return null;
  return statusCode === 503 || statusCode === 529
    ? i18n.t(($) => $.ai.chat.errorHints.overloaded, { where })
    : i18n.t(($) => $.ai.chat.errorHints.serverError, { where });
}

export function friendlyHint(
  text: string,
  statusCode?: number,
  surface: AiHintSurface = "chat",
  errorKind?: string | null,
): string | null {
  const t = text.toLowerCase();
  const where =
    surface === "settings"
      ? i18n.t(($) => $.ai.chat.errorHints.where.inSettings)
      : i18n.t(($) => $.ai.chat.errorHints.where.modelMenu);
  const byKind = errorKindHint(errorKind, statusCode, where);
  if (byKind) return byKind;
  for (const rule of ERROR_HINTS) {
    const matched =
      (statusCode !== undefined && rule.codes?.includes(statusCode)) || rule.pattern?.test(t);
    if (matched) return rule.hint(where);
  }
  return null;
}

function responseBodyMessage(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const parsed = JSON.parse(value) as { error?: { message?: string } };
    return parsed.error?.message ?? value;
  } catch {
    return String(value);
  }
}

function rawErrorDetail(bodyMsg: string, bodyIsExtra: boolean, statusCode?: number): string {
  const statusSuffix = statusCode ? `, HTTP ${statusCode}` : "";
  if (bodyIsExtra) return ` (${bodyMsg.slice(0, 160)}${statusSuffix})`;
  if (statusCode) return ` (HTTP ${statusCode})`;
  return "";
}

function detailedError(
  head: string,
  detail: Readonly<{
    name: string;
    message: string;
    statusCode?: number;
    bodyMsg: string;
    bodyIsExtra: boolean;
    fallback: unknown;
  }>,
): string {
  const parts: string[] = [head];
  if (detail.name) parts.push(detail.name);
  if (detail.message) parts.push(detail.message);
  if (detail.statusCode) parts.push(`(HTTP ${detail.statusCode})`);
  if (detail.bodyIsExtra) parts.push(`→ ${detail.bodyMsg.slice(0, 300)}`);
  if (parts.length <= 1) parts.push(String(detail.fallback));
  return parts.join(" ");
}

const PROVIDER_STATUS = /\bprovider returned (\d{3})\b/i;
const KIND_TAG = /^\[([a-z_]+)\]/;

function statusInMessage(message: string): number | undefined {
  const match = PROVIDER_STATUS.exec(message);
  return match ? Number(match[1]) : undefined;
}

export function formatError(e: unknown, providerLabel?: string, errorKind?: string | null): string {
  const err = typeof e === "object" && e !== null
    ? e as Record<string, unknown>
    : {};
  const message = typeof err.message === "string" ? err.message : String(e);
  const statusValue = err.statusCode ?? err.status;
  const statusCode = typeof statusValue === "number" ? statusValue : statusInMessage(message);
  const bodyMsg = responseBodyMessage(err.responseBody);
  const bodyIsExtra = Boolean(bodyMsg) && bodyMsg !== err.message;
  const who = providerLabel ? `${providerLabel}: ` : "";
  const rawDetail = rawErrorDetail(bodyMsg, bodyIsExtra, statusCode);
  const name = typeof err.name === "string" ? err.name : "";
  const kind = errorKind ?? KIND_TAG.exec(message.trim())?.[1];
  const hint = friendlyHint(`${message} ${bodyMsg}`, statusCode, "chat", kind);
  if (hint) return `⚠ ${who}${hint}${rawDetail}`;
  return detailedError(`⚠ ${who}`.trimEnd(), {
    name,
    message,
    statusCode,
    bodyMsg,
    bodyIsExtra,
    fallback: e,
  });
}

export function ReasoningBlock({
  text,
  active,
  durationMs,
  expansionKey,
}: Readonly<{
  text: string;
  active?: boolean;
  durationMs?: number;
  expansionKey?: string;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const displayText = useDisplayText();
  const [open, setOpen] = usePersistentExpansion(expansionKey, false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void text;
    if (active && open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [text, active, open]);

  let label: string;
  if (active) {
    label = t(($) => $.ai.chat.reasoning.thinking);
  } else if (durationMs) {
    label = t(($) => $.ai.chat.reasoning.thoughtFor, {
      seconds: Math.max(1, Math.round(durationMs / 1000)),
    });
  } else {
    label = t(($) => $.ai.chat.reasoning.label);
  }

  if (!active && !text.trim()) return null;

  return (
    <div
      data-reasoning-block
      data-reasoning-status={active ? "running" : "completed"}
      className="max-w-[85%] text-xs"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="group flex w-full items-center gap-2 py-1 text-left text-sm text-muted-foreground"
      >
        {open ? (
          <ChevronDown strokeWidth={1.75} className="size-3.5 shrink-0" />
        ) : (
          <span className="flex size-3.5 shrink-0 items-center justify-center">
            <Brain strokeWidth={1.75} className="size-3.5 group-hover:hidden" />
            <ChevronRight strokeWidth={1.75} className="hidden size-3.5 group-hover:block" />
          </span>
        )}
        <span>{label}</span>
      </button>
      {open && (
        <div
          ref={scrollRef}
          data-select-all-scope
          className="ml-[0.4375rem] max-h-56 select-text overflow-x-hidden overflow-y-auto break-words border-l pl-3 py-1 text-[0.6875rem] leading-relaxed text-muted-foreground"
        >
          <span className="whitespace-pre-wrap">{displayText(text)}</span>
        </div>
      )}
    </div>
  );
}

const SUBAGENT_PREVIEW_HEIGHT = 176;

function SubagentIdentity({ entry }: Readonly<{ entry: SubagentEntry }>) {
  if (entry.runtime === "acp" && entry.agentId) {
    return <AgentLogo agentId={entry.agentId} size={14} />;
  }
  if (entry.providerId) return <ProviderLogo providerId={entry.providerId} size={14} />;
  return <Bot strokeWidth={1.75} aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
}

function SubagentStatusIcon({ state }: Readonly<{ state: string }>) {
  if (state === "done") return <CheckCircle2 strokeWidth={1.75} className="size-3.5 shrink-0 text-foreground" />;
  if (state === "error") return <XCircle strokeWidth={1.75} className="size-3.5 shrink-0 text-destructive" />;
  if (state === "interrupted") {
    return <CircleSlash strokeWidth={1.75} className="size-3.5 shrink-0 text-muted-foreground" />;
  }
  return <Spinner size="sm" className="text-muted-foreground" />;
}

function subagentStatusLabel(entry: SubagentEntry, detailText: string): string {
  if (entry.state === "done") return i18n.t(($) => $.ai.chat.subagent.finished);
  if (entry.state === "error") return i18n.t(($) => $.ai.chat.subagent.failed);
  if (entry.state === "interrupted") return i18n.t(($) => $.ai.chat.subagent.stopped);
  if (entry.state === "tool" && detailText) {
    return i18n.t(($) => $.ai.chat.subagent.usingTool, { tool: detailText });
  }
  return i18n.t(($) => $.ai.chat.subagent.working);
}

function subagentEmptyBody(state: string): string {
  return state === "error"
    ? i18n.t(($) => $.ai.chat.subagent.errorBody)
    : i18n.t(($) => $.ai.chat.subagent.stoppedBody);
}

function subagentOutput({
  entry,
  detailText,
  bodyId,
  bodyRef,
  expanded,
  overflows,
}: Readonly<{
  entry: SubagentEntry;
  detailText: string;
  bodyId: string;
  bodyRef: RefObject<HTMLDivElement | null>;
  expanded: boolean;
  overflows: boolean;
}>) {
  return (
    <div className="relative border-t">
      <div
        id={bodyId}
        ref={bodyRef}
        data-testid="subagent-output"
        data-expanded={expanded ? "true" : "false"}
        className={cn(
          "px-2.5 py-2 text-[0.6875rem] leading-relaxed text-foreground/90",
          !expanded && "max-h-44 overflow-hidden",
        )}
      >
        {detailText ? (
          <Markdown className="chat-markdown">{detailText}</Markdown>
        ) : (
          <span className="text-muted-foreground">{subagentEmptyBody(entry.state)}</span>
        )}
      </div>
      {overflows && !expanded && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-muted to-transparent"
        />
      )}
    </div>
  );
}

export function SubagentCard({
  entry,
  actions,
}: Readonly<{
  entry: SubagentEntry;
  actions?: ResearchChatActions;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const settled =
    entry.state === "done" || entry.state === "error" || entry.state === "interrupted";
  const running = !settled;
  const detail = splitAgentNotices(entry.detail ?? "");
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyId = useId();

  useEffect(() => {
    const node = bodyRef.current;
    if (!node || running) {
      setOverflows(false);
      return;
    }
    const measure = () => setOverflows(node.scrollHeight > SUBAGENT_PREVIEW_HEIGHT + 8);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [running]);

  const openSession =
    entry.sessionId && actions?.openSession
      ? () => {
          if (entry.sessionId) {
            actions.openSession?.({ threadId: entry.sessionId, runtime: entry.runtime });
          }
        }
      : null;
  const statusLabel = subagentStatusLabel(entry, detail.text);

  return (
    <div
      data-testid="subagent-card"
      data-subagent-state={entry.state}
      className="max-w-[85%] overflow-hidden rounded-lg border bg-muted/60 text-xs"
    >
      <div className="flex items-center gap-2 px-2.5 py-2">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-background">
          <SubagentIdentity entry={entry} />
        </span>
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{entry.label}</span>
        {entry.modelId && (
          <span
            data-testid="subagent-model"
            className="hidden max-w-[10rem] shrink-0 truncate rounded-[4px] border bg-background px-1.5 py-px font-mono text-[0.6875rem] text-muted-foreground sm:inline"
          >
            {entry.modelId}
          </span>
        )}
        <SubagentStatusIcon state={entry.state} />
        {settled && <span className="sr-only">{statusLabel}</span>}
      </div>
      {running && (
        <div className="border-t px-2.5 py-1.5 text-[0.6875rem] leading-snug text-muted-foreground">
          <span>{statusLabel}</span>
        </div>
      )}
      {!running &&
        (detail.text || entry.state !== "done") &&
        subagentOutput({ entry, detailText: detail.text, bodyId, bodyRef, expanded, overflows })}
      {detail.notices.map((notice) => (
        <p
          key={notice}
          data-testid="agent-notice"
          className="flex items-start gap-1.5 border-t bg-muted/30 px-2.5 py-1.5 text-[0.6875rem] leading-snug text-muted-foreground"
        >
          <Info strokeWidth={1.75} aria-hidden="true" className="mt-px size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0">{notice}</span>
        </p>
      ))}
      {(overflows || openSession) && (
        <div className="flex items-center justify-between gap-2 border-t px-1.5 py-1">
          <span>
            {overflows && (
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={bodyId}
                className="rounded px-1.5 py-1 text-[0.6875rem] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? t(($) => $.common.actions.showLess) : t(($) => $.common.actions.showMore)}
              </button>
            )}
          </span>
          {openSession && (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.6875rem] font-medium text-foreground hover:bg-accent"
              onClick={openSession}
            >
              {t(($) => $.ai.chat.subagent.openTask)}
              <ChevronRight strokeWidth={1.75} aria-hidden="true" className="size-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function isToolFailed(tool: ToolEntry): boolean {
  const status = projectToolEntry(tool).status;
  return status === "failed" || status === "cancelled" || status === "declined";
}

export function isCompactToolRow(msg: ChatMessage | undefined): boolean {
  if (msg?.role !== "assistant") return false;
  const hasReasoning = Boolean(msg.reasoning?.trim() || msg.reasoningBlocks?.length);
  return !msg.content && !hasReasoning && Boolean(msg.toolCalls?.length) && !(msg.subagents?.length);
}

export function hasRunningCompactToolRow(msg: ChatMessage | undefined): boolean {
  return isCompactToolRow(msg) && Boolean(msg?.toolCalls?.some((tool) => tool.status === "running"));
}

const MONO_ACTION_TOKEN =
  /((?:[A-Za-z0-9._-]+\/)+[A-Za-z0-9._-]+|[A-Za-z0-9._-]+\.(?:tex|bib|cls|sty|pdf|md|json|ts|tsx|js|mjs|rs|py|aux|log|bbl|out|toc)|\b(?:latexmk|pdflatex|xelatex|lualatex|tectonic|biber|bibtex|typst|git)\b)/g;

function ActionSummaryText({
  text,
  inheritColor = false,
}: Readonly<{ text: string; inheritColor?: boolean }>) {
  const parts = text.split(MONO_ACTION_TOKEN);
  if (parts.length <= 1) return <>{text}</>;
  let offset = 0;
  return (
    <>
      {parts.map((part, index) => {
        const key = `${offset}-${index}`;
        offset += part.length;
        if (!part) return null;
        return index % 2 === 1 ? (
          <span key={key} className={cn("font-mono", !inheritColor && "text-foreground/85")}>
            {part}
          </span>
        ) : (
          <span key={key}>{part}</span>
        );
      })}
    </>
  );
}

function CompactToolSteps({
  tools,
  live,
  startedAt,
  updatedAt,
  actions,
  expansionScope,
}: Readonly<{
  tools: readonly ToolEntry[];
  live?: boolean;
  startedAt?: number;
  updatedAt?: number;
  actions?: ResearchChatActions;
  expansionScope?: string;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const [open, setOpen] = usePersistentExpansion(scopedExpansionKey(expansionScope, "steps"), false);
  const listId = useId();
  const runningTools = tools.filter((tool) => tool.status === "running");
  const failedTools = tools.filter((tool) => tool.status !== "running" && isToolFailed(tool));
  const running = runningTools.length > 0;
  const state: "running" | "error" | "done" = running ? "running" : failedTools.length > 0 ? "error" : "done";
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!running || !isRealEpochMs(startedAt)) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running, startedAt]);

  const activeTool = runningTools.at(-1);
  const activeLabel = activeTool ? projectToolEntry(activeTool).label : undefined;
  const lastFailed = failedTools.at(-1);
  const failedLabel = lastFailed ? projectToolEntry(lastFailed).label : undefined;
  const stepCountText = t(($) => $.ai.chat.workedSteps.compactSteps, { count: tools.length });
  const duration = formatStepDuration(startedAt, running ? nowMs : updatedAt);
  const counterLabel = duration ? `${stepCountText} · ${duration}` : stepCountText;
  const failureSummary =
    failedTools.length > 0
      ? failedLabel
        ? t(($) => $.ai.chat.workedSteps.failedWithTool, { count: failedTools.length, tool: failedLabel })
        : t(($) => $.ai.chat.workedSteps.failed, { count: failedTools.length })
      : undefined;
  const runningFailureBadge =
    running && failedTools.length > 0
      ? t(($) => $.ai.chat.workedSteps.failed, { count: failedTools.length })
      : undefined;

  return (
    <div
      className="min-w-0"
      data-testid="compact-tool-steps"
      data-tool-activity-state={state}
      data-tool-count={tools.length}
      data-failed-count={failedTools.length}
    >
      {running ? <AgentProgressRule /> : null}
      <button
        type="button"
        data-testid="worked-steps-toggle"
        data-tool-activity-state={state}
        aria-controls={listId}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full min-w-0 items-center gap-[6px] rounded-[5px] px-[2px] py-[2px] text-left font-mono text-[0.675rem] text-[#5F6572] transition-colors hover:bg-[var(--nav-track)] hover:text-[#18191D] focus-visible:bg-focus focus-visible:text-focus-foreground dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]"
      >
        <ChevronRight
          aria-hidden="true"
          className={cn("size-[11px] shrink-0 text-[#8A909E] transition-transform dark:text-[#8991A0]", open && "rotate-90")}
          strokeWidth={1.75}
        />
        {state === "done" ? (
          <span
            aria-hidden="true"
            className="size-[5.5px] shrink-0 rounded-full bg-[#0F8A5F] dark:bg-[#34D399]"
          />
        ) : null}
        <span className="min-w-0 flex-1 truncate">
          {running ? (
            activeLabel ? (
              <>
                <span className="hidden motion-reduce:inline">
                  {t(($) => $.ai.chat.workedSteps.workingIdle)} ·{" "}
                </span>
                <ActionSummaryText text={activeLabel} />
              </>
            ) : (
              t(($) => $.ai.chat.workedSteps.workingIdle)
            )
          ) : failureSummary ? (
            <>
              <span className="tabular-nums">{stepCountText}</span>
              <span aria-hidden="true" className="mx-1.5 text-muted-foreground/50">·</span>
              <span data-testid="compact-tool-failure" className="font-medium text-[var(--destructive-text)]">
                <ActionSummaryText text={failureSummary} inheritColor />
              </span>
            </>
          ) : (
            <span className="tabular-nums">{counterLabel}</span>
          )}
        </span>
        {running ? (
          <span className="ml-auto flex shrink-0 items-center gap-1.5 tabular-nums text-muted-foreground">
            {runningFailureBadge ? (
              <span data-testid="compact-tool-failure" className="font-medium text-[var(--destructive-text)]">
                {runningFailureBadge}
              </span>
            ) : null}
            <span data-testid="compact-tool-counter">{counterLabel}</span>
          </span>
        ) : failureSummary && duration ? (
          <span data-testid="compact-tool-counter" className="ml-auto shrink-0 tabular-nums text-muted-foreground">
            {duration}
          </span>
        ) : null}
      </button>
      {open && (
        <div
          id={listId}
          data-testid="compact-tool-steps-list"
          className="ml-1.5 mt-1 flex animate-in fade-in flex-col gap-1 border-l-[1px] border-border pl-2.5 duration-150 motion-reduce:animate-none"
        >
          {tools.map((tool, index) => {
            const key = tool.id ?? `legacy-tool-${index}`;
            return (
              <ToolBadge
                key={key}
                tc={tool}
                actions={actions}
                expansionKey={scopedExpansionKey(expansionScope, `tool:${key}`)}
                live={live && tool.status === "running"}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function WorkedSteps({
  rows,
  totalMs,
  expansionKey,
}: Readonly<{
  rows: React.ReactNode[];
  totalMs: number;
  expansionKey?: string;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const [open, setOpen] = usePersistentExpansion(expansionKey, false);
  const listId = useId();
  const seconds = Math.max(1, Math.round(totalMs / 1000));
  const label =
    totalMs > 0
      ? t(($) => $.ai.chat.workedSteps.duration, { seconds })
      : t(($) => $.ai.chat.workedSteps.steps, { count: rows.length });
  return (
    <div className="max-w-[85%]">
      <button
        type="button"
        data-testid="worked-steps-toggle"
        aria-controls={listId}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronRight strokeWidth={1.75}
          aria-hidden="true"
          className={cn("size-3 transition-transform", open && "rotate-90")}
        />
        {label}
      </button>
      {open && (
        <div id={listId} className="mt-1.5 flex animate-in fade-in flex-col gap-1.5 border-l pl-2.5 duration-150 motion-reduce:animate-none">
          {rows}
        </div>
      )}
    </div>
  );
}

type MessageRowContext = Readonly<{
  msg: ChatMessage;
  live?: boolean;
  actions?: ResearchChatActions;
  expansionScope?: string;
  tools: readonly ToolEntry[];
  blocks: readonly ReasoningBlockData[];
}>;

function scopedExpansionKey(scope: string | undefined, suffix: string): string | undefined {
  return scope ? `${scope}:${suffix}` : undefined;
}

function reasoningAnchoredAt(
  blocks: readonly ReasoningBlockData[],
  toolCount: number,
  index: number,
): boolean {
  return blocks.some((b) => Math.min(b.beforeTool, toolCount) === index);
}

function pushReasoningRows(rows: React.ReactNode[], context: MessageRowContext, index: number) {
  const { blocks, tools, live, expansionScope } = context;
  blocks.forEach((b, blockIndex) => {
    if (Math.min(b.beforeTool, tools.length) === index) {
      rows.push(
        <ReasoningBlock
          key={b.id ?? `legacy-reasoning-${blockIndex}`}
          text={b.text}
          active={!!live && b.ms === undefined}
          durationMs={b.ms}
          expansionKey={scopedExpansionKey(expansionScope, `reasoning:${b.id ?? blockIndex}`)}
        />,
      );
    }
  });
}

function explorationRunEnd(context: MessageRowContext, start: number): number {
  const { tools, blocks, live } = context;
  if (live || !EXPLORATION_TOOLS[tools[start].name]) return -1;
  let j = start;
  while (
    j + 1 < tools.length &&
    EXPLORATION_TOOLS[tools[j + 1].name] &&
    !reasoningAnchoredAt(blocks, tools.length, j + 1)
  ) {
    j++;
  }
  return j > start ? j : -1;
}

function pushToolRow(rows: React.ReactNode[], context: MessageRowContext, index: number) {
  const { tools, actions, expansionScope, live } = context;
  const tool = tools[index];
  const key = tool.id ?? `legacy-tool-${index}`;
  rows.push(
    <ToolBadge
      key={key}
      tc={tool}
      actions={actions}
      expansionKey={scopedExpansionKey(expansionScope, `tool:${key}`)}
      live={live}
    />,
  );
}

function buildMessageRows(context: MessageRowContext): React.ReactNode[] {
  const { msg, tools, actions, expansionScope } = context;
  const rows: React.ReactNode[] = [];
  let i = 0;
  while (i <= tools.length) {
    pushReasoningRows(rows, context, i);
    if (i < tools.length) {
      const end = explorationRunEnd(context, i);
      if (end >= 0) {
        rows.push(
          <ExplorationGroup
            key={tools[i].id ?? `explore-group-${i}`}
            tools={tools.slice(i, end + 1)}
            actions={actions}
            expansionKey={scopedExpansionKey(expansionScope, `exploration:${tools[i].id ?? i}`)}
          />,
        );
        i = end + 1;
        continue;
      }
      pushToolRow(rows, context, i);
    }
    i++;
  }
  for (const entry of msg.subagents ?? []) {
    rows.push(<SubagentCard key={entry.id} entry={entry} actions={actions} />);
  }
  return rows;
}

function messageTimestamp(createdAt: number | undefined): Readonly<{ iso?: string; label?: string }> {
  if (createdAt === undefined) return {};
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return {};
  return {
    iso: date.toISOString(),
    label: formatTime(date, { hour: "numeric", minute: "2-digit" }),
  };
}

const MessageAttachments = lazy(() => import("@/components/ai/MessageAttachments"));

function AttachmentNameChips({
  attachments,
  identity,
}: Readonly<{ attachments: readonly AttachmentMeta[]; identity: (attachment: AttachmentMeta) => string }>) {
  const occurrences = new Map<string, number>();
  return attachments.map((a) => {
    const id = identity(a);
    const occurrence = occurrences.get(id) ?? 0;
    occurrences.set(id, occurrence + 1);
    return (
      <span
        key={`${id}:${occurrence}`}
        className="flex items-center gap-1 rounded-md border bg-muted/60 px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground"
      >
        <Paperclip strokeWidth={1.75} className="size-3" />
        <span className="max-w-[140px] truncate">{a.name}</span>
      </span>
    );
  });
}

function MessageAttachmentRows({ attachments }: Readonly<{ attachments: readonly AttachmentMeta[] }>) {
  if (attachments.some((a) => a.sha256)) {
    return (
      <Suspense
        fallback={
          <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
            <AttachmentNameChips attachments={attachments} identity={(a) => a.sha256 ?? a.name} />
          </div>
        }
      >
        <div className="flex max-w-[85%] justify-end">
          <MessageAttachments attachments={attachments} />
        </div>
      </Suspense>
    );
  }
  if (attachments.length === 0) return null;
  return (
    <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
      <AttachmentNameChips attachments={attachments} identity={(a) => `${a.name}:${a.mediaType}`} />
    </div>
  );
}

function hasVisibleOutcome(tools: readonly ToolEntry[]): boolean {
  return tools.some((tool) => {
    const view = projectToolEntry(tool);
    return (
      view.status === "failed" ||
      view.status === "cancelled" ||
      view.status === "declined" ||
      view.kind === "literature" ||
      view.kind === "citation" ||
      view.kind === "compile" ||
      view.kind === "artifact" ||
      view.kind === "delegation"
    );
  });
}

export type MessageAction = "regenerate" | "edit";

function bubbleText(
  msg: ChatMessage,
  displayText: (text: string) => string,
  labels: MarkerLabels,
): string {
  return msg.role === "assistant"
    ? outsideCodeFences(localizeMarkers(msg.content, labels), displayText)
    : msg.content;
}

function MessageActionButton({
  label,
  icon: Icon,
  onClick,
  visible = false,
  testId,
}: Readonly<{
  label: string;
  icon: typeof Pencil;
  onClick: () => void;
  visible?: boolean;
  testId: string;
}>) {
  return (
    <Tooltip label={label}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={label}
        data-testid={testId}
        onClick={onClick}
        className={cn(
          "size-6 shrink-0 self-center text-muted-foreground transition-opacity hover:text-foreground focus-visible:opacity-100 [&_svg]:size-3.5",
          visible ? "opacity-100" : "opacity-0 group-hover:opacity-100",
        )}
      >
        <Icon />
      </Button>
    </Tooltip>
  );
}

function messageFooter({
  messageTime,
  messageIso,
  copyText,
  actions,
}: Readonly<{
  messageTime?: string;
  messageIso?: string;
  copyText: string | null;
  actions: React.ReactNode;
}>) {
  return (
    <div className="flex items-center gap-0.5 text-[0.6875rem] text-muted-foreground">
      {messageTime && (
        <time dateTime={messageIso} className="tabular-nums">
          {messageTime}
        </time>
      )}
      {copyText !== null && <CopyMessageButton text={copyText} />}
      {actions}
    </div>
  );
}

function messageBubble({
  msg,
  live,
  tokenizedUserText,
  messageTime,
  messageIso,
  shown,
  copyText,
  actions,
}: Readonly<{
  msg: ChatMessage;
  live?: boolean;
  tokenizedUserText: React.ReactNode | null;
  messageTime?: string;
  messageIso?: string;
  shown: string;
  copyText: string;
  actions: React.ReactNode;
}>) {
  return (
    <div
      className={cn(
        "group flex w-full flex-col items-start gap-0.5",
        msg.role === "user" && "items-end",
      )}
    >
      <div
        data-select-all-scope
        className={cn(
          "select-text overflow-hidden",
          msg.role === "user"
            ? "max-w-[88%] rounded-[9px] bg-[#F2F4F7] px-[10px] py-[6px] text-[0.75rem] leading-[1.45] text-[#18191D] dark:bg-[#1E2129] dark:text-[#ECEEF2]"
            : "w-full bg-transparent px-0 py-0 text-[0.75rem] leading-[1.5] text-[#18191D] dark:text-[#ECEEF2]",
        )}
      >
        {tokenizedUserText ?? (
          <Markdown className="chat-markdown" streaming={live}>
            {shown}
          </Markdown>
        )}
      </div>
      {messageFooter({ messageTime, messageIso, copyText, actions })}
    </div>
  );
}

function MessageActionButtons({
  messageId,
  editable,
  regenerateKind,
  onMessageAction,
}: Readonly<{
  messageId: string;
  editable?: boolean;
  regenerateKind?: "regenerate" | "retry";
  onMessageAction: (action: MessageAction, messageId: string) => void;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  return (
    <>
      {editable && (
        <MessageActionButton
          label={t(($) => $.ai.messageActions.edit)}
          icon={Pencil}
          testId="message-action-edit"
          onClick={() => onMessageAction("edit", messageId)}
        />
      )}
      {regenerateKind && (
        <MessageActionButton
          label={
            regenerateKind === "retry"
              ? t(($) => $.ai.messageActions.retry)
              : t(($) => $.ai.messageActions.regenerate)
          }
          icon={RotateCcw}
          visible={regenerateKind === "retry"}
          testId="message-action-regenerate"
          onClick={() => onMessageAction("regenerate", messageId)}
        />
      )}
    </>
  );
}

export const MessageItem = memo(function MessageItem({
  msg,
  live,
  actions,
  expansionScope,
  regenerateKind,
  editable,
  onMessageAction,
}: Readonly<{
  msg: ChatMessage;
  live?: boolean;
  actions?: ResearchChatActions;
  expansionScope?: string;
  regenerateKind?: "regenerate" | "retry";
  editable?: boolean;
  onMessageAction?: (action: MessageAction, messageId: string) => void;
}>) {
  const { t } = useTranslation(["common", "ai"]);
  const displayText = useDisplayText();
  const tokenizedUserText = msg.role === "user" ? userTokenChips(msg) : null;
  const markerLabels: MarkerLabels = {
    stopped: t(($) => $.ai.conversation.stopped),
    stepLimit: t(($) => $.ai.conversation.stepLimit),
    tokenLimit: t(($) => $.ai.conversation.tokenLimit),
    outputLimit: t(($) => $.ai.conversation.outputLimit),
  };
  const shown = bubbleText(msg, displayText, markerLabels);
  const copyText = msg.role === "assistant" ? localizeMarkers(msg.content, markerLabels) : msg.content;
  const messageId = msg.id;
  const actionButtons =
    !live && messageId && onMessageAction && (editable || regenerateKind) ? (
      <MessageActionButtons
        messageId={messageId}
        editable={editable}
        regenerateKind={regenerateKind}
        onMessageAction={onMessageAction}
      />
    ) : null;
  const hasActionButtons = actionButtons !== null;
  const tools = msg.toolCalls ?? [];
  const blocks =
    msg.reasoningBlocks ??
    (msg.reasoning ? [{ text: msg.reasoning, ms: msg.reasoningMs, beforeTool: 0 }] : []);
  const compactTools = isCompactToolRow(msg);
  const rows = compactTools ? [] : buildMessageRows({ msg, live, actions, expansionScope, tools, blocks });
  const totalMs = blocks.reduce((sum, block) => sum + (block.ms ?? 0), 0);
  const foldSteps =
    !compactTools &&
    !live &&
    rows.length > 0 &&
    msg.role === "assistant" &&
    !hasVisibleOutcome(tools) &&
    !(msg.subagents?.length);
  const pictures = !live && msg.role === "assistant" ? lastFinishedPicture(msg.toolCalls ?? []) : [];
  const timestamp = messageTimestamp(msg.createdAt);
  return (
    <div className={cn("flex flex-col gap-1.5", msg.role === "user" && "items-end")}>
      {compactTools ? (
        <CompactToolSteps
          tools={tools}
          live={live}
          startedAt={msg.createdAt}
          updatedAt={msg.toolUpdatedAt}
          actions={actions}
          expansionScope={expansionScope}
        />
      ) : foldSteps ? (
        <WorkedSteps
          rows={rows}
          totalMs={totalMs}
          expansionKey={scopedExpansionKey(expansionScope, "steps")}
        />
      ) : rows}
      {pictures.map((tool, index) => (
        <div
          key={tool.id ?? `picture-${index}`}
          data-testid="tool-picture"
          className="max-w-[85%] rounded-md border bg-muted text-xs"
        >
          <ToolPicture tc={tool} />
        </div>
      ))}
      {msg.role === "user" && msg.steered && (
        <span
          data-testid="steered-message-label"
          className="text-[0.6875rem] font-medium text-muted-foreground"
        >
          {t(($) => $.ai.chat.steered)}
        </span>
      )}
      {msg.attachments && <MessageAttachmentRows attachments={msg.attachments} />}
      {msg.role === "user" && msg.context?.length ? (
        <div data-testid="user-context-chips" className="flex max-w-[85%] flex-wrap justify-end gap-1">
          {msg.context.map((item) => (
            <UserMessageChip
              key={item.id}
              icon={<Quote strokeWidth={1.75} aria-hidden className="size-3.5 shrink-0" />}
              label={item.label}
              testId="user-context-chip"
              kind={item.kind}
              className="max-w-full"
            />
          ))}
        </div>
      ) : null}
      {msg.role === "user" && msg.skill ? (
        <UserMessageChip
          icon={<Sparkles strokeWidth={1.75} aria-hidden className="size-3.5 shrink-0" />}
          label={msg.skill.name}
          testId="user-skill-chip"
          className="max-w-[85%]"
        />
      ) : null}
      {msg.notices?.map((notice) => (
        <RunNotice key={notice} text={notice} />
      ))}
      {msg.content
        ? messageBubble({
            msg,
            live,
            tokenizedUserText,
            messageTime: timestamp.label,
            messageIso: timestamp.iso,
            shown,
            copyText,
            actions: actionButtons,
          })
        : hasActionButtons && (
            <div className="group flex w-full">
              {messageFooter({ copyText: null, actions: actionButtons })}
            </div>
          )}
    </div>
  );
});
