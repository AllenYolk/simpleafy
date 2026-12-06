// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyLocale } from "@/i18n";
import { useSettingsStore } from "@/store/settings";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: vi.fn(async () => undefined) }));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  libraryRoot: vi.fn(async () => "/tmp/library"),
}));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn() }));
vi.mock("@/i18n/desktop", () => ({ changeLocalePreference: vi.fn(async () => {}) }));
vi.mock("@/components/layout/UpdateChecker", () => ({ UpdateChecker: () => null }));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ preference: "dark", theme: "dark", setPreference: vi.fn(), toggleTheme: vi.fn() }),
}));

import { SettingsModal } from "./SettingsModal";

describe("Settings general section", () => {
  beforeEach(async () => {
    await applyLocale("en");
    const settings = useSettingsStore.getState();
    settings.setUiLocalePreference("system");
    settings.setSettingsOpen(true);
    settings.setSettingsInitialSection("general");
  });

  it("has no language picker: the interface ships English only", () => {
    render(<SettingsModal />);
    expect(screen.queryByTestId("settings-language")).toBeNull();
  });

  it("says grammar checking is paused for a non-English dictionary", () => {
    useSettingsStore.setState({ harper: true, dictionaryLocale: "cs_CZ" });
    render(<SettingsModal />);
    expect(screen.getByTestId("settings-grammar-english-only")).toHaveTextContent(
      "Grammar checking only works for English. It is paused while the spelling dictionary is Czech (Czechia).",
    );
  });

  it("hides the grammar notice for an English dictionary", () => {
    useSettingsStore.setState({ harper: true, dictionaryLocale: "en_GB" });
    render(<SettingsModal />);
    expect(screen.queryByTestId("settings-grammar-english-only")).toBeNull();
  });
});
