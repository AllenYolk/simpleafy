// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOUR_STORAGE_KEY, useTourStore } from "@/store/tours";
import { useSettingsStore } from "@/store/settings";

const mocks = vi.hoisted(() => ({
  libraryRoot: vi.fn(),
  setPreference: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false }));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn() }));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  appVersion: () => Promise.resolve("0.4.3"),
  libraryRoot: mocks.libraryRoot,
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({
    preference: "dark",
    theme: "dark",
    setPreference: mocks.setPreference,
    toggleTheme: vi.fn(),
  }),
}));

import { SettingsModal } from "./SettingsModal";

function setSpellcheck(value: boolean) {
  if (useSettingsStore.getState().spellcheck !== value) {
    useSettingsStore.getState().toggleSpellcheck();
  }
}

function restoreTestDefaults() {
  const settings = useSettingsStore.getState();
  setSpellcheck(true);
  settings.setHarper(true);
  settings.setGrammarDialect("american");
  settings.setDictionaryLocale("en_US");
  settings.setShowRegionalism(true);
  settings.setShowWordChoice(true);
  settings.setOffline(false);
  settings.setAccentColor("#2563eb");
  settings.setEditorTheme("light", "system");
  settings.setEditorTheme("dark", "system");
  settings.setDefaultLatexEngine("tectonic");
  settings.setSettingsOpen(true);
  settings.setSettingsInitialSection("general");
  useTourStore.getState().resetAll();
}

describe("Settings section resets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.libraryRoot.mockResolvedValue("");
    restoreTestDefaults();
  });

  it("resets only General preferences after confirmation and preserves tour progress", async () => {
    const settings = useSettingsStore.getState();
    settings.toggleSpellcheck();
    settings.setHarper(false);
    settings.setGrammarDialect("british");
    settings.setDictionaryLocale("en_GB");
    settings.setShowRegionalism(false);
    settings.setShowWordChoice(false);
    settings.setOffline(true);

    settings.setAccentColor("#db2777");
    settings.setEditorTheme("dark", "dracula");
    settings.setDefaultLatexEngine("latexmk");

    useTourStore.getState().complete("home");
    useTourStore.getState().dismiss("workspace");
    const tourEnabled = useTourStore.getState().enabled;
    const tourProgress = structuredClone(useTourStore.getState().tours);
    const persistedTourProgress = localStorage.getItem(TOUR_STORAGE_KEY);

    render(<SettingsModal />);

    const reset = screen.getByRole("button", { name: "Reset to defaults" });
    expect(reset).toHaveAccessibleDescription(
      "Some settings here differ from their defaults.",
    );
    fireEvent.click(reset);

    const confirmation = screen.getByRole("alertdialog", {
      name: /Reset General settings/u,
    });
    expect(confirmation).toHaveTextContent(
      "Restore General preferences to their defaults.",
    );
    expect(useSettingsStore.getState()).toMatchObject({
      spellcheck: false,
      harper: false,
      grammarDialect: "british",
      dictionaryLocale: "en_GB",
      showRegionalism: false,
      showWordChoice: false,
      offline: true,
    });

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Reset to defaults" }),
    );

    expect(reset).not.toHaveAccessibleDescription();
    expect(useSettingsStore.getState()).toMatchObject({
      spellcheck: true,
      harper: true,
      grammarDialect: "american",
      dictionaryLocale: "en_US",
      showRegionalism: true,
      showWordChoice: true,
      offline: false,
      accentColor: "#db2777",
      editorThemeDark: "dracula",
      defaultLatexEngine: "latexmk",
    });
    expect(localStorage.getItem("simpleafy.spellcheck")).toBe("1");
    expect(localStorage.getItem("simpleafy.harper")).toBe("1");
    expect(localStorage.getItem("simpleafy.harper.dialect")).toBe("american");
    expect(localStorage.getItem("simpleafy.dictionary.locale")).toBe("en_US");
    expect(localStorage.getItem("simpleafy.harper.regionalism")).toBe("1");
    expect(localStorage.getItem("simpleafy.harper.wordchoice")).toBe("1");
    expect(localStorage.getItem("simpleafy.accent")).toBe("#db2777");
    expect(localStorage.getItem("simpleafy.editorTheme.dark")).toBe("dracula");
    expect(localStorage.getItem("simpleafy.defaultLatexEngine")).toBe("latexmk");
    expect(useTourStore.getState().enabled).toBe(tourEnabled);
    expect(useTourStore.getState().tours).toEqual(tourProgress);
    expect(localStorage.getItem(TOUR_STORAGE_KEY)).toBe(persistedTourProgress);
    expect(mocks.setPreference).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.queryByRole("alertdialog", { name: /Reset General settings/u }),
      ).not.toBeInTheDocument(),
    );
  });

  it("omits the retired Experimentation section and falls back to General", async () => {
    const settings = useSettingsStore.getState();
    settings.setSettingsInitialSection("experimentation");

    render(<SettingsModal />);
    await screen.findByRole("heading", { name: "General" });
    expect(screen.queryByTestId("settings-section-experimentation")).toBeNull();
    expect(screen.queryByTestId("settings-pdf-review")).toBeNull();
    expect(screen.queryByTestId("settings-ai-completion")).toBeNull();
    expect(screen.queryByTestId("settings-phitex")).toBeNull();
  });
});
