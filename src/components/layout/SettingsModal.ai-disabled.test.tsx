// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { useAiGateStore } from "@/store/ai-gate";
import { useSettingsStore } from "@/store/settings";
import { useTourStore } from "@/store/tours";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: vi.fn(async () => undefined) }));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  libraryRoot: vi.fn(async () => "/tmp/library"),
}));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn() }));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ preference: "dark", theme: "dark", setPreference: vi.fn(), toggleTheme: vi.fn() }),
}));
vi.mock("@/components/settings/AISection", () => ({ AISection: () => <div data-testid="ai-section" /> }));

import { SettingsModal } from "./SettingsModal";

beforeEach(() => {
  vi.stubEnv("DEV", false);
  useTourStore.setState({ activeTourId: null });
  useSettingsStore.setState({ settingsOpen: true, settingsInitialSection: null, settingsLastSection: "general" });
  useAiGateStore.setState({ disabled: false, loaded: true });
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  useSettingsStore.getState().setSettingsOpen(false);
  useAiGateStore.setState({ disabled: false, loaded: false });
  vi.unstubAllEnvs();
});

describe("Settings with AI turned off", () => {
  it("keeps the Writing AI and CLI Agents sections while AI is on", () => {
    render(<SettingsModal />);

    expect(screen.getByTestId("settings-section-ai")).toBeInTheDocument();
    expect(screen.getByTestId("settings-section-cliAgents")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: enShell.settings.general.ai.label })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("hides the Writing AI and CLI Agents sections and leaves the switch in General", () => {
    useAiGateStore.setState({ disabled: true, loaded: true });

    render(<SettingsModal />);

    expect(screen.queryByTestId("settings-section-ai")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-section-cliAgents")).not.toBeInTheDocument();
    expect(screen.getByRole("switch", { name: enShell.settings.general.ai.label })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it.each(["requested", "remembered"])("falls back from %s Writing AI to General", (source) => {
    useAiGateStore.setState({ disabled: true, loaded: true });
    useSettingsStore.setState(
      source === "requested" ? { settingsInitialSection: "ai" } : { settingsLastSection: "ai" },
    );

    render(<SettingsModal />);

    expect(screen.getByTestId("settings-section-general")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByTestId("ai-section")).not.toBeInTheDocument();
    expect(useSettingsStore.getState().settingsLastSection).toBe("general");
  });

  it("leaves an AI section another window turns off while this one sits on it", () => {
    useSettingsStore.setState({ settingsInitialSection: "ai" });
    render(<SettingsModal />);
    expect(screen.getByTestId("ai-section")).toBeInTheDocument();

    act(() => useAiGateStore.setState({ disabled: true, loaded: true }));

    expect(screen.getByTestId("settings-section-general")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByTestId("ai-section")).not.toBeInTheDocument();
  });
});
