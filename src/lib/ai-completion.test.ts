// @vitest-environment jsdom
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "@/lib/agent-backend";
import type { AppConfig } from "@/lib/tauri";

const streamViaBackend = vi.hoisted(() => vi.fn());
const warmAgentConnection = vi.hoisted(() => vi.fn(async () => undefined));
const getConfigCached = vi.hoisted(() => vi.fn());
const notifyError = vi.hoisted(() => vi.fn());

vi.mock("@/lib/agent-backend", () => ({ streamViaBackend, warmAgentConnection }));
vi.mock("@/lib/config-cache", () => ({ getConfigCached }));
vi.mock("@/lib/toast", () => ({ notifyError }));

import { aiCompletionActive, aiCompletionExtension, requestAiCompletion, warmAiCompletion } from "@/lib/ai-completion";
import { useAiGateStore } from "@/store/ai-gate";
import { useSettingsStore } from "@/store/settings";

const CONFIGURED = { ai_provider: "openai", ai_model: "gpt-5-mini", ai_keys: { openai: "sk-test" } } as unknown as AppConfig;
const EMPTY = { ai_provider: "openai", ai_model: "", ai_keys: {} } as unknown as AppConfig;

async function ask(before = "The results sh", after = "", signal = new AbortController().signal) {
  const texts: string[] = [];
  await requestAiCompletion({ before, after, signal, onText: (text) => texts.push(text) });
  return texts;
}

function streams(...pieces: string[]) {
  streamViaBackend.mockImplementation(async (_request: unknown, onEvent: (event: AgentEvent) => void) => {
    for (const text of pieces) onEvent({ kind: "textDelta", text } as AgentEvent);
  });
}

beforeEach(() => {
  getConfigCached.mockResolvedValue(CONFIGURED);
  useSettingsStore.setState({ aiCompletionProvider: "", aiCompletionModel: "" });
});

afterEach(() => {
  vi.clearAllMocks();
  useAiGateStore.setState({ disabled: false, loaded: false });
});

describe("requestAiCompletion", () => {
  it("asks nothing while AI is turned off", async () => {
    useAiGateStore.setState({ disabled: true, loaded: true });
    expect(await ask()).toEqual([]);
    expect(getConfigCached).not.toHaveBeenCalled();
    expect(streamViaBackend).not.toHaveBeenCalled();
  });

  it("asks nothing without an API provider", async () => {
    getConfigCached.mockResolvedValue(EMPTY);
    expect(await ask()).toEqual([]);
    expect(streamViaBackend).not.toHaveBeenCalled();
  });

  it("streams the text around the cursor with thinking off, on the default model", async () => {
    streams("ow a", " trend");
    expect(await ask("The results sh", " here.")).toEqual(["ow a", "ow a trend"]);
    const [request, , , route] = streamViaBackend.mock.calls[0];
    expect(request.messages[0].content[0].text).toBe("<document>\nThe results sh<cursor/> here.\n</document>");
    expect(request).toMatchObject({ effort: "none", reasoning_summary: false, max_tokens: 64 });
    expect(request.system).toContain("<cursor/>");
    expect(route).toBeUndefined();
  });

  it("reserves room for MiniMax thinking and only inserts text deltas", async () => {
    getConfigCached.mockResolvedValue({ ai_provider: "minimax-cn", ai_model: "MiniMax-M3", ai_keys: { "minimax-cn": "cn" } });
    streamViaBackend.mockImplementation(async (_, emit) => {
      emit({ kind: "reasoningDelta", text: "plan" });
      emit({ kind: "textDelta", text: " result" });
    });
    expect(await ask()).toEqual([" result"]);
    expect(streamViaBackend.mock.calls[0][0].max_tokens).toBe(64);
    useSettingsStore.setState({ aiCompletionProvider: "minimax-cn", aiCompletionModel: "MiniMax-M4" });
    expect(await ask()).toEqual([" result"]);
    expect(streamViaBackend.mock.calls[1][0].max_tokens).toBe(2048);
  });

  it("uses the chosen model while its provider is set up", async () => {
    streams("x");
    useSettingsStore.setState({ aiCompletionProvider: "openai", aiCompletionModel: "gpt-5-nano" });
    await ask();
    expect(streamViaBackend.mock.calls[0][3]).toEqual({ provider_id: "openai", model_id: "gpt-5-nano" });

    useSettingsStore.setState({ aiCompletionProvider: "anthropic", aiCompletionModel: "claude-haiku-5-5" });
    await ask();
    expect(streamViaBackend.mock.calls[1][3]).toBeUndefined();
  });

  it("unwraps a fenced answer as it streams", async () => {
    streams("```la", "tex\n\\label", "{fig:a}\n```");
    expect(await ask()).toEqual(["", "\\label", "\\label{fig:a}\n"]);
  });

  it("keeps a leading space", async () => {
    streams(" that the trend holds");
    expect(await ask("The results show")).toEqual([" that the trend holds"]);
  });

  it("shows a failure once until a request succeeds", async () => {
    streamViaBackend.mockRejectedValue(new Error("401 invalid key"));
    await ask();
    await ask();
    expect(notifyError).toHaveBeenCalledTimes(1);
    expect(notifyError.mock.calls[0][2]).toBe("AI completion failed: 401 invalid key");

    streams("ok");
    await ask();
    streamViaBackend.mockRejectedValue(new Error("401 invalid key"));
    await ask();
    expect(notifyError).toHaveBeenCalledTimes(2);
  });

  it("says nothing when the request was cancelled", async () => {
    const controller = new AbortController();
    streamViaBackend.mockImplementation(async () => {
      controller.abort();
      throw new Error("cancelled");
    });
    await ask("a", "", controller.signal);
    expect(notifyError).not.toHaveBeenCalled();
  });
});

describe("warmAiCompletion", () => {
  it("opens the connection to the chosen model, and only with a provider", async () => {
    useSettingsStore.setState({ aiCompletionProvider: "openai", aiCompletionModel: "gpt-5-nano" });
    warmAiCompletion();
    await vi.waitFor(() =>
      expect(warmAgentConnection).toHaveBeenCalledWith({ provider_id: "openai", model_id: "gpt-5-nano" }),
    );

    getConfigCached.mockResolvedValue(EMPTY);
    warmAiCompletion();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(warmAgentConnection).toHaveBeenCalledTimes(1);
  });
});

describe("aiCompletionActive", () => {
  it("follows the Disable AI switch", () => {
    expect(aiCompletionActive()).toBe(true);

    useAiGateStore.setState({ disabled: true, loaded: true });
    expect(aiCompletionActive()).toBe(false);
  });
});

describe("editor completion requests", () => {
  it("cancels the stream, clears AI text and stays quiet until a model and global AI are enabled", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const view = new EditorView({ extensions: [aiCompletionExtension], parent: document.body });
    const { setAiCompletionModel } = useSettingsStore.getState();
    const type = async (text: string) => {
      const from = view.state.doc.length;
      view.dispatch({ changes: { from, insert: text }, selection: { anchor: from + text.length }, userEvent: "input.type" });
      await vi.advanceTimersByTimeAsync(100);
    };
    try {
      streamViaBackend.mockImplementation(() => new Promise(() => {}));
      useSettingsStore.setState({ editorGhostCompletion: false });
      await type("Results sh");
      const [, emit, signal] = streamViaBackend.mock.calls[0];
      emit({ kind: "textDelta", text: "ow improvement." });
      expect(view.dom.querySelector(".cm-ghostCompletion")).toHaveTextContent("ow");
      setAiCompletionModel("", "off");
      expect(signal.aborted).toBe(true);
      emit({ kind: "textDelta", text: " Late." });
      expect(view.dom.querySelector(".cm-ghostCompletion")).toBeNull();
      vi.clearAllMocks();
      useSettingsStore.setState({ editorGhostCompletion: true });
      await type("ow");
      useAiGateStore.setState({ disabled: true });
      useAiGateStore.setState({ disabled: false });
      await type(" a");
      useAiGateStore.setState({ disabled: true });
      setAiCompletionModel("openai", "gpt-fast");
      await type(" strong");
      expect(warmAgentConnection).not.toHaveBeenCalled();
      expect(streamViaBackend).not.toHaveBeenCalled();
      useAiGateStore.setState({ disabled: false });
      await type(" trend");
      expect(warmAgentConnection).toHaveBeenCalledOnce();
      expect(streamViaBackend.mock.calls[0][3]).toEqual({ provider_id: "openai", model_id: "gpt-fast" });
      setAiCompletionModel("openai", "gpt-other");
      expect(streamViaBackend.mock.calls[0][2].aborted).toBe(true);
    } finally {
      view.destroy();
      vi.useRealTimers();
    }
  });

  it("rechecks Off after asynchronous configuration lookup", async () => {
    warmAiCompletion();
    const request = ask();
    useSettingsStore.getState().setAiCompletionModel("", "off");
    await request;
    expect(warmAgentConnection).not.toHaveBeenCalled();
    expect(streamViaBackend).not.toHaveBeenCalled();
  });
});
