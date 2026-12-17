import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
  getConfigCached: vi.fn(),
  invalidateConfigCache: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));
vi.mock("@/lib/config-cache", () => ({
  getConfigCached: mocks.getConfigCached,
  invalidateConfigCache: mocks.invalidateConfigCache,
}));

import { initTestI18n } from "@/components/ai/acp/tests/ui-fixtures";
import { aiEnabled, requireAiEnabled, useAiGateStore, watchAiGate } from "./ai-gate";

const report = { stoppedTurns: 1, stoppedRequests: 2, mcpStopped: true };

beforeEach(async () => {
  await initTestI18n();
  vi.resetAllMocks();
  useAiGateStore.setState({ disabled: false, loaded: false });
});

afterEach(() => {
  useAiGateStore.setState({ disabled: false, loaded: false });
});

describe("the Disable AI switch", () => {
  it("leaves AI on until the settings say otherwise", () => {
    expect(aiEnabled()).toBe(true);
    expect(() => requireAiEnabled()).not.toThrow();
  });

  it("reads the switch from the settings", async () => {
    mocks.getConfigCached.mockResolvedValue({ ai_disabled: true });

    await useAiGateStore.getState().load();

    expect(useAiGateStore.getState()).toMatchObject({ disabled: true, loaded: true });
    expect(aiEnabled()).toBe(false);
    expect(() => requireAiEnabled()).toThrow(/AI is turned off/);
  });

  it("stays on when the settings cannot be read", async () => {
    mocks.getConfigCached.mockRejectedValue(new Error("no settings"));

    await useAiGateStore.getState().load();

    expect(useAiGateStore.getState()).toMatchObject({ disabled: false, loaded: true });
  });

  it("turns AI off through the backend and reports what it stopped", async () => {
    mocks.invoke.mockResolvedValue(report);

    await expect(useAiGateStore.getState().setDisabled(true)).resolves.toEqual(report);

    expect(mocks.invoke).toHaveBeenCalledWith("set_ai_disabled", { disabled: true });
    expect(useAiGateStore.getState().disabled).toBe(true);
    expect(mocks.invalidateConfigCache).toHaveBeenCalled();
  });

  it("keeps the switch where it was when the backend refuses", async () => {
    mocks.invoke.mockRejectedValue(new Error("could not save"));

    await expect(useAiGateStore.getState().setDisabled(true)).rejects.toThrow("could not save");

    expect(useAiGateStore.getState().disabled).toBe(false);
  });

  it("follows the switch when another window moves it", async () => {
    let deliver: ((event: { payload: boolean }) => void) | undefined;
    mocks.listen.mockImplementation(async (_event: string, handler: (event: { payload: boolean }) => void) => {
      deliver = handler;
      return () => {};
    });

    await watchAiGate();
    deliver?.({ payload: true });

    expect(mocks.listen).toHaveBeenCalledWith("simpleafy:ai-disabled", expect.any(Function));
    expect(useAiGateStore.getState().disabled).toBe(true);
  });
});
