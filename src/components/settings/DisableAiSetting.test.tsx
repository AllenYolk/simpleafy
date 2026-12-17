// @vitest-environment jsdom

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  queuedPromptCount: vi.fn(() => 0),
  info: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@/lib/config-cache", () => ({ getConfigCached: vi.fn(), invalidateConfigCache: vi.fn() }));
vi.mock("@/store/acp-sessions", () => ({ queuedPromptCount: mocks.queuedPromptCount }));
vi.mock("@/lib/toast", () => ({ toast: { info: mocks.info, error: mocks.error } }));

import { useAiGateStore } from "@/store/ai-gate";
import { DisableAiSetting } from "./DisableAiSetting";

const strings = enShell.settings.general.ai;
const report = { stoppedTurns: 1, stoppedRequests: 0, mcpStopped: true };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queuedPromptCount.mockReturnValue(0);
  useAiGateStore.setState({ disabled: false, loaded: true });
});

describe("DisableAiSetting", () => {
  it("offers one switch that says what it turns off", () => {
    render(<DisableAiSetting />);

    const control = screen.getByRole("switch", { name: strings.label });
    expect(control).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(strings.description)).toBeInTheDocument();
  });

  it("turns AI off and reports what was stopped", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockResolvedValue(report);
    mocks.queuedPromptCount.mockReturnValue(2);
    render(<DisableAiSetting />);

    await user.click(screen.getByRole("switch", { name: strings.label }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("set_ai_disabled", { disabled: true }));
    expect(useAiGateStore.getState().disabled).toBe(true);
    expect(mocks.info).toHaveBeenCalledWith(
      `${strings.off} ${strings.stoppedTurns_one.replace("{{count}}", "1")} ${strings.droppedQueued_other.replace("{{count}}", "2")} ${strings.mcpStopped}`,
    );
  });

  it("says so plainly when nothing was running", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockResolvedValue({ stoppedTurns: 0, stoppedRequests: 0, mcpStopped: false });
    render(<DisableAiSetting />);

    await user.click(screen.getByRole("switch", { name: strings.label }));

    await waitFor(() => expect(mocks.info).toHaveBeenCalledWith(strings.off));
  });

  it("keeps AI on and explains when the setting cannot be saved", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockRejectedValue(new Error("disk full"));
    render(<DisableAiSetting />);

    await user.click(screen.getByRole("switch", { name: strings.label }));

    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("disk full")));
    expect(useAiGateStore.getState().disabled).toBe(false);
    expect(screen.getByRole("switch", { name: strings.label })).toHaveAttribute("aria-checked", "false");
  });

  it("turns AI back on", async () => {
    const user = userEvent.setup();
    useAiGateStore.setState({ disabled: true, loaded: true });
    mocks.invoke.mockResolvedValue({ stoppedTurns: 0, stoppedRequests: 0, mcpStopped: false });
    render(<DisableAiSetting />);

    await user.click(screen.getByRole("switch", { name: strings.label }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("set_ai_disabled", { disabled: false }));
    expect(useAiGateStore.getState().disabled).toBe(false);
    expect(mocks.info).toHaveBeenCalledWith(strings.on);
  });
});
