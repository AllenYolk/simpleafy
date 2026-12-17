// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  useAiGateStore.setState({ disabled: false, loaded: true });
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  useSettingsStore.getState().setSettingsOpen(false);
  useAiGateStore.setState({ disabled: false, loaded: false });
  vi.unstubAllEnvs();
});

function searchLogs() {
  fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "app.log" } });
  return waitFor(() => expect(screen.getByTestId("settings-search-status")).not.toBeEmptyDOMElement());
}

describe("Logs in a normal build", () => {
  it("shows Logs and still hides Developer", () => {
    render(<SettingsModal />);
    expect(screen.getByTestId("settings-section-logs")).toBeInTheDocument();
    expect(screen.queryByTestId("settings-section-developer")).not.toBeInTheDocument();
    expect(screen.queryByTestId("logs-section")).not.toBeInTheDocument();
  });

  it("opens the logs page when its navigation item is clicked", () => {
    render(<SettingsModal />);
    fireEvent.click(screen.getByTestId("settings-section-logs"));
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
    expect(screen.getByTestId("settings-section-logs")).toHaveAttribute("aria-current", "page");
    expect(useSettingsStore.getState().settingsLastSection).toBe("logs");
  });

  it.each(["requested", "remembered"])("opens %s Logs", (source) => {
    useSettingsStore.setState(source === "requested" ? { settingsInitialSection: "logs" } : { settingsLastSection: "logs" });
    render(<SettingsModal />);
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
    expect(screen.getByTestId("settings-section-logs")).toHaveAttribute("aria-current", "page");
    expect(useSettingsStore.getState().settingsLastSection).toBe("logs");
  });

  it("remembers Logs when settings closes and reopens", () => {
    render(<SettingsModal />);
    fireEvent.click(screen.getByTestId("settings-section-logs"));
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
    act(() => useSettingsStore.getState().setSettingsOpen(false));
    act(() => useSettingsStore.getState().setSettingsOpen(true));
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
    expect(useSettingsStore.getState().settingsLastSection).toBe("logs");
  });

  it("finds Logs through search", async () => {
    render(<SettingsModal />);
    await searchLogs();
    fireEvent.click(screen.getByTestId("settings-section-logs"));
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
  });

  it("stays available while AI is turned off", () => {
    useAiGateStore.setState({ disabled: true, loaded: true });
    render(<SettingsModal />);
    fireEvent.click(screen.getByTestId("settings-section-logs"));
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
    expect(screen.queryByTestId("settings-section-ai")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-section-cliAgents")).not.toBeInTheDocument();
  });
});

describe("Logs in a development build", () => {
  it("shows Logs next to Developer", async () => {
    vi.stubEnv("DEV", true);
    render(<SettingsModal />);
    expect(await screen.findByTestId("settings-section-developer")).toBeInTheDocument();
    expect(screen.getByTestId("settings-section-logs")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-section-logs"));
    expect(screen.getByTestId("logs-section")).toBeInTheDocument();
  });

  it("waits for Developer before leaving a remembered Developer section", async () => {
    vi.stubEnv("DEV", true);
    useSettingsStore.setState({ settingsLastSection: "developer" });
    render(<SettingsModal />);
    expect(await screen.findByTestId("developer-section")).toBeInTheDocument();
    expect(useSettingsStore.getState().settingsLastSection).toBe("developer");
  });
});
