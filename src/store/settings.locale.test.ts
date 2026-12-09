import { describe, expect, it, vi } from "vitest";
import { useSettingsStore } from "./settings";

vi.mock("@/i18n/desktop", () => ({ changeLocalePreference: vi.fn(async () => {}) }));

describe("ui locale preference", () => {
  it("defaults to system, persists, and resets", async () => {
    const { changeLocalePreference } = await import("@/i18n/desktop");
    const store = useSettingsStore.getState();
    expect(store.uiLocalePreference).toBe("system");
    store.setUiLocalePreference("en");
    expect(useSettingsStore.getState().uiLocalePreference).toBe("en");
    expect(localStorage.getItem("simpleafy.locale")).toBe("en");
    expect(changeLocalePreference).toHaveBeenCalledWith("en");
    useSettingsStore.getState().resetGeneralPreferences();
    expect(useSettingsStore.getState().uiLocalePreference).toBe("system");
    expect(changeLocalePreference).toHaveBeenLastCalledWith("system");
  });
});
