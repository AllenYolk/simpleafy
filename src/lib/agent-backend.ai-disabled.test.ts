import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  Channel: class {
    onmessage: ((event: unknown) => void) | null = null;
  },
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke, Channel: mocks.Channel }));
vi.mock("@/lib/config-cache", () => ({
  getConfigCached: vi.fn(),
  invalidateConfigCache: vi.fn(),
}));

import { initTestI18n } from "@/components/ai/acp/tests/ui-fixtures";
import { useAiGateStore } from "@/store/ai-gate";
import { completeViaBackend, streamViaBackend, warmAgentConnection } from "./agent-backend";

beforeEach(async () => {
  await initTestI18n();
  mocks.invoke.mockReset();
  useAiGateStore.setState({ disabled: true, loaded: true });
});

afterEach(() => {
  useAiGateStore.setState({ disabled: false, loaded: false });
});

describe("the writing channel with AI turned off", () => {
  it("sends no completion request", async () => {
    await expect(completeViaBackend({ messages: [] })).rejects.toThrow(/AI is turned off/);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("streams nothing", async () => {
    await expect(streamViaBackend({ messages: [] }, () => {})).rejects.toThrow(/AI is turned off/);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("does not warm the connection to the provider", async () => {
    await expect(warmAgentConnection()).rejects.toThrow(/AI is turned off/);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("works as before once the switch is back on", async () => {
    useAiGateStore.setState({ disabled: false, loaded: true });
    mocks.invoke.mockResolvedValue({ text: "done", usage: { input: 1, output: 2 }, provider_id: "openai", model_id: "gpt-4o" });

    await expect(completeViaBackend({ messages: [] })).resolves.toMatchObject({ text: "done" });
    expect(mocks.invoke.mock.calls[0][0]).toBe("agent_complete");
  });
});
