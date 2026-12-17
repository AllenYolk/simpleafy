import { Channel, invoke } from "@tauri-apps/api/core";
import type {
  AgentEvent,
  AgentUsage,
  EffortLevel,
  WebToggle,
} from "@simpleafy/ai-core";
import { aiDisabledMessage, aiEnabled, requireAiEnabled } from "@/store/ai-gate";

function aiDisabledError(): Error {
  return new Error(aiDisabledMessage());
}

export type AgentContentPart =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "image"; image: string }
  | { type: "attachment"; sha256: string; name: string; mime: string }
  | { type: "toolUse"; id: string; name: string; arguments: string; thoughtSignature?: string }
  | { type: "toolResult"; id: string; name: string; output: string };

export function agentErrorKind(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const match = /^\[([a-z_]+)\]/.exec(message.trim());
  return match ? match[1] : "";
}

export interface ProviderOverride {
  provider_id: string;
  model_id: string;
}

export interface AgentToolSchema {
  name: string;
  description: string;
  input_schema: unknown;
}

export interface AgentMessage {
  role: "user" | "assistant";
  content: AgentContentPart[];
}

export interface AgentCompletionRequest {
  system?: string;
  messages: AgentMessage[];
  temperature?: number;
  max_tokens?: number;
  timeout_ms?: number;
  idle_timeout_ms?: number;
  tools?: AgentToolSchema[];
  effort?: EffortLevel;
  web?: WebToggle;
  reasoning_summary?: boolean;
}

export interface AgentCompletionResponse {
  text: string;
  usage: AgentUsage;
  provider_id: string;
  model_id: string;
  stop_reason?: string | null;
}

let counter = 0;
const agentSessionId = crypto.randomUUID();

function nextRequestId(): string {
  counter += 1;
  return `agent:${agentSessionId}:${counter}:${crypto.randomUUID()}`;
}

interface InvokeRunOptions {
  args: Record<string, unknown>;
  signal?: AbortSignal;
  failure?: () => Error | null;
  onRequestId?: (id: string) => void;
  drained?: Promise<void>;
}

export const CHANNEL_DRAIN_GRACE_MS = 10_000;

function channelDrain(): { drained: Promise<void>; settle: () => void } {
  let settle: () => void = () => {};
  const drained = new Promise<void>((resolve) => {
    settle = resolve;
  });
  return { drained, settle };
}

function drainedWithinGrace(
  command: string,
  drained: Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      settle();
    };
    const onAbort = () => finish(() => reject(abortError()));
    const timer = setTimeout(() => {
      finish(() => {
        console.warn(
          `${command}: the result arrived but the event channel did not close within ${CHANNEL_DRAIN_GRACE_MS}ms, so trailing events may be missing`,
        );
        resolve();
      });
    }, CHANNEL_DRAIN_GRACE_MS);
    signal?.addEventListener("abort", onAbort, { once: true });
    void drained.then(() => finish(resolve));
  });
}

async function invokeRun<T>(command: string, options: InvokeRunOptions): Promise<T> {
  const { args, signal, failure, onRequestId, drained } = options;
  const requestId = nextRequestId();
  onRequestId?.(requestId);
  if (signal?.aborted) throw abortError();

  const onAbort = () => {
    void invoke("agent_cancel", { requestId, stopFigure: false }).catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const result = await withAbort<T>(invoke<T>(command, { requestId, ...args }), signal);
    if (signal?.aborted) throw abortError();
    if (drained) await drainedWithinGrace(command, drained, signal);
    const pending = failure?.();
    if (pending) throw pending;
    return result;
  } catch (error) {
    if (signal?.aborted) throw abortError();
    if (error instanceof AgentStreamError || error instanceof DOMException) throw error;
    throw new Error(typeof error === "string" ? error : String(error));
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function reapOrphanAgentRuns(): Promise<void> {
  await invoke("agent_cancel_all", { sessionId: agentSessionId }).catch(() => {});
}

function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

function withAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      cleanup();
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
}

export const warmAgentConnection = (providerOverride?: ProviderOverride) =>
  aiEnabled() ? invoke<void>("agent_warm", { providerOverride: providerOverride ?? null }) : Promise.reject(aiDisabledError());

export async function completeViaBackend(
  request: AgentCompletionRequest,
  signal?: AbortSignal,
  providerOverride?: ProviderOverride,
): Promise<AgentCompletionResponse> {
  requireAiEnabled();
  return invokeRun<AgentCompletionResponse>("agent_complete", {
    args: { request, providerOverride: providerOverride ?? null },
    signal,
  });
}

export type { AgentEvent } from "@simpleafy/ai-core";

export class AgentStreamError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "AgentStreamError";
    this.retryable = retryable;
  }
}

export async function streamViaBackend(
  request: AgentCompletionRequest,
  onEvent: (event: AgentEvent) => void,
  signal?: AbortSignal,
  providerOverride?: ProviderOverride,
): Promise<void> {
  requireAiEnabled();
  const channel = new Channel<AgentEvent>();
  const drain = channelDrain();
  let failure: AgentStreamError | null = null;
  channel.onmessage = (event) => {
    if (event.kind === "runEnd") {
      drain.settle();
      return;
    }
    if (signal?.aborted) return;
    if (event.kind === "error") {
      failure = new AgentStreamError(event.message, event.retryable);
      return;
    }
    onEvent(event);
  };

  try {
    await invokeRun<void>("agent_stream", {
      args: { request, providerOverride: providerOverride ?? null, onEvent: channel },
      signal,
      failure: () => failure,
      drained: drain.drained,
    });
  } finally {
    channel.onmessage = () => {};
  }
}

/** With no API provider set up, plain text requests go to the CLI agent
 * picked as the model for Tools. Loaded on demand: this module sits on the
 * app's start-up path. */
async function cliAgentFallback() {
  const route = await import("@/lib/ai-route");
  return { route, picked: await route.currentCliAgentRoute() };
}

export async function streamText(args: {
  system?: string;
  user: string;
  temperature?: number;
  signal?: AbortSignal;
  onToken?: (full: string) => void;
}): Promise<string> {
  const { route, picked } = await cliAgentFallback();
  let full = "";
  await route.withCliAgentErrors(picked, () =>
    streamViaBackend(
      {
        system: args.system,
        messages: [{ role: "user", content: [{ type: "text", text: args.user }] }],
        temperature: args.temperature,
      },
      (event) => {
        if (event.kind !== "textDelta") return;
        full += event.text;
        args.onToken?.(full);
      },
      args.signal,
      route.routeOverride(picked),
    ),
  );
  return full;
}

export async function completeText(args: {
  system?: string;
  user: string;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const { route, picked } = await cliAgentFallback();
  const response = await route.withCliAgentErrors(picked, () =>
    completeViaBackend(
      {
        system: args.system,
        messages: [{ role: "user", content: [{ type: "text", text: args.user }] }],
        temperature: args.temperature,
        timeout_ms: args.timeoutMs,
      },
      args.signal,
      route.routeOverride(picked),
    ),
  );
  return response.text;
}
