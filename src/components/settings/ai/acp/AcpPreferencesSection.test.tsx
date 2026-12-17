import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { restore } = await vi.hoisted(async () => {
  vi.resetModules();
  const { initTestI18n, installUiDom } = await import("@/components/ai/acp/tests/ui-fixtures");
  await initTestI18n();
  return installUiDom();
});

vi.mock("@/lib/acp", async (original) => ({
  ...await original<typeof import("@/lib/acp")>(),
  acpPreferences: vi.fn(),
  acpSetPreferences: vi.fn(),
}));

import { acpPreferences, acpSetPreferences, type AcpPreferences } from "@/lib/acp";
import { chooseOption } from "@/components/ai/acp/tests/ui-fixtures";
import { ACP_PREFERENCES_CHANGED } from "./agent-preferences";
import { AcpPreferencesSection } from "./AcpPreferencesSection";

const prefs = (overrides: Partial<AcpPreferences> = {}): AcpPreferences => ({
  experimentalV2: false, experimentalProviders: false, inactivityMinutes: 20, ...overrides,
});

const announced: AcpPreferences[] = [];
const onAnnounced = (event: Event) => announced.push((event as CustomEvent<AcpPreferences>).detail);

beforeEach(() => {
  vi.resetAllMocks();
  announced.length = 0;
  window.addEventListener(ACP_PREFERENCES_CHANGED, onAnnounced);
  vi.mocked(acpPreferences).mockResolvedValue(prefs());
  vi.mocked(acpSetPreferences).mockImplementation(async (next) => next);
});
afterEach(async () => {
  window.removeEventListener(ACP_PREFERENCES_CHANGED, onAnnounced);
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
afterAll(restore);

describe("Silent-agent limit and experimental switches", () => {
  it("shows the stored wait and both switches", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs({ experimentalV2: true, inactivityMinutes: 45 }));
    render(<AcpPreferencesSection />);
    expect(await screen.findByRole("combobox", { name: "Stop a silent agent after" })).toHaveTextContent("45 minutes");
    expect(screen.getByRole("switch", { name: "Use ACP v2 when available" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("When an agent sends nothing for this long, Simpleafy stops it. You can reconnect.")).toBeInTheDocument();
    expect(acpSetPreferences).not.toHaveBeenCalled();
  });

  it("saves a longer wait and announces what was stored", async () => {
    render(<AcpPreferencesSection />);
    const trigger = await screen.findByRole("combobox", { name: "Stop a silent agent after" });
    expect(trigger).toHaveTextContent("20 minutes");
    await chooseOption(trigger, "60 minutes");
    await waitFor(() => expect(acpSetPreferences).toHaveBeenCalledWith(prefs({ inactivityMinutes: 60 })));
    await waitFor(() => expect(trigger).toHaveTextContent("60 minutes"));
    expect(announced).toEqual([prefs({ inactivityMinutes: 60 })]);
  });

  it("offers a stored wait that is not one of the usual choices", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs({ inactivityMinutes: 25 }));
    render(<AcpPreferencesSection />);
    const trigger = await screen.findByRole("combobox", { name: "Stop a silent agent after" });
    expect(trigger).toHaveTextContent("25 minutes");
  });

  it("turns each experimental switch on", async () => {
    render(<AcpPreferencesSection />);
    fireEvent.click(await screen.findByRole("switch", { name: "Use ACP v2 when available" }));
    await waitFor(() => expect(acpSetPreferences).toHaveBeenCalledWith(prefs({ experimentalV2: true })));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Use ACP v2 when available" })).toHaveAttribute("aria-checked", "true"));

    fireEvent.click(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" }));
    await waitFor(() => expect(acpSetPreferences).toHaveBeenLastCalledWith(prefs({ experimentalV2: true, experimentalProviders: true })));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" })).toHaveAttribute("aria-checked", "true"));
    expect(announced).toHaveLength(2);
  });

  it("keeps the stored value and says so when a save fails", async () => {
    vi.mocked(acpSetPreferences).mockRejectedValue(new Error("Could not save."));
    render(<AcpPreferencesSection />);
    fireEvent.click(await screen.findByRole("switch", { name: "Use ACP v2 when available" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save.");
    expect(screen.getByRole("switch", { name: "Use ACP v2 when available" })).toHaveAttribute("aria-checked", "false");
    expect(announced).toEqual([]);
  });

  it("says why the settings could not be read", async () => {
    vi.mocked(acpPreferences).mockRejectedValue(new Error("Agent settings are locked."));
    render(<AcpPreferencesSection />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Agent settings are locked.");
    expect(screen.queryByRole("switch")).toBeNull();
  });
});
