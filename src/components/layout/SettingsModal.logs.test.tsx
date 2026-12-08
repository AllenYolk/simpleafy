// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
vi.mock("@/components/settings/AISection", () => ({ AISection: () => null }));
vi.mock("@/components/settings/LogsSection", () => ({ LogsSection: () => <div data-testid="logs-section" /> }));
vi.mock("@/developer/DeveloperSettings", () => ({
  DEVELOPER_NAV_ITEM: { id: "developer", label: "Developer", icon: () => null },
  DeveloperSettings: () => <div data-testid="developer-section" />,
}));

import { SettingsModal } from "./SettingsModal";

beforeEach(() => {
  vi.stubEnv("DEV", false);
  useTourStore.setState({ activeTourId: null });
  useSettingsStore.setState({ settingsOpen: true, settingsInitialSection: null, settingsLastSection: "general" });
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  useSettingsStore.getState().setSettingsOpen(false);
  vi.unstubAllEnvs();
});

function searchLogs() {
  fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "app.log" } });
  return waitFor(() => expect(screen.getByTestId("settings-search-status")).not.toBeEmptyDOMElement());
}

describe("Logs shares Developer visibility", () => {
  it("hides Logs and Developer in a normal build", () => {
    render(<SettingsModal />);
    expect(screen.queryByTestId("settings-section-logs")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-section-developer")).not.toBeInTheDocument();
    expect(screen.queryByTestId("logs-section")).not.toBeInTheDocument();
  });

  it.each(["requested", "remembered"])("falls back from %s Logs to General in a normal build", (source) => {
    useSettingsStore.setState(source === "requested" ? { settingsInitialSection: "logs" } : { settingsLastSection: "logs" });
    render(<SettingsModal />);
    expect(screen.getByTestId("settings-section-general")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByTestId("logs-section")).not.toBeInTheDocument();
    expect(useSettingsStore.getState().settingsLastSection).toBe("general");
  });

  it("excludes Logs from normal settings search", async () => {
    render(<SettingsModal />);
    await searchLogs();
    expect(screen.queryByTestId("settings-section-logs")).not.toBeInTheDocument();
    expect(screen.queryByTestId("logs-section")).not.toBeInTheDocument();
  });

  it.each(["requested", "remembered"])("opens %s Logs once Developer is available", async (source) => {
    vi.stubEnv("DEV", true);
    useSettingsStore.setState(source === "requested" ? { settingsInitialSection: "logs" } : { settingsLastSection: "logs" });
    render(<SettingsModal />);
    expect(await screen.findByTestId("logs-section")).toBeInTheDocument();
    expect(screen.getByTestId("settings-section-logs")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("settings-section-developer")).toBeInTheDocument();
    expect(useSettingsStore.getState().settingsLastSection).toBe("logs");
  });

  it("remembers Logs when Developer settings closes and reopens", async () => {
    vi.stubEnv("DEV", true);
    render(<SettingsModal />);
    fireEvent.click(await screen.findByTestId("settings-section-logs"));
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
    act(() => useSettingsStore.getState().setSettingsOpen(false));
    act(() => useSettingsStore.getState().setSettingsOpen(true));
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
    expect(useSettingsStore.getState().settingsLastSection).toBe("logs");
  });

  it("finds Logs through search when Developer is available", async () => {
    vi.stubEnv("DEV", true);
    render(<SettingsModal />);
    await screen.findByTestId("settings-section-developer");
    await searchLogs();
    fireEvent.click(screen.getByTestId("settings-section-logs"));
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
  });
});
