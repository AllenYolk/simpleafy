// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
type Listener = (event: { payload: unknown }) => void;
const listen = vi.fn<(name: string, handler: Listener) => Promise<() => void>>(async () => () => {});
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
  isTauri: () => true,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: (name: string, handler: Listener) => listen(name, handler) }));
vi.mock("@tauri-apps/plugin-os", () => ({ locale: async () => "zh-CN" }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(async () => {}) }));

describe("desktop locale glue", () => {
  beforeEach(() => {
    vi.resetModules();
    invoke.mockReset();
    listen.mockClear();
    localStorage.clear();
  });

  it("boots from the cached preference and subscribes to changes", async () => {
    localStorage.setItem("simpleafy.locale", "en");
    const { initializeDesktopI18n } = await import("./desktop");
    const { currentLocale } = await import("./index");
    await initializeDesktopI18n();
    expect(currentLocale()).toBe("en");
    expect(listen).toHaveBeenCalledWith("i18n:locale-changed", expect.any(Function));
  });

  it("follows the operating system when the preference is system", async () => {
    const { initializeDesktopI18n } = await import("./desktop");
    const { currentLocale } = await import("./index");
    await initializeDesktopI18n();
    expect(currentLocale()).toBe("en");
  });

  it("persists a change through the backend and applies it locally", async () => {
    localStorage.setItem("simpleafy.locale", "system");
    invoke.mockResolvedValue("en");
    const { initializeDesktopI18n, changeLocalePreference } = await import("./desktop");
    const { currentLocale } = await import("./index");
    await initializeDesktopI18n();
    expect(currentLocale()).toBe("en");
    await changeLocalePreference("en");
    expect(invoke).toHaveBeenCalledWith("set_ui_locale", { preference: "en" });
    expect(localStorage.getItem("simpleafy.locale")).toBe("en");
    expect(currentLocale()).toBe("en");
  });

  it("adopts the backend preference when it differs from the cache", async () => {
    localStorage.setItem("simpleafy.locale", "system");
    const { initializeDesktopI18n, syncLocaleFromConfig } = await import("./desktop");
    const { currentLocale } = await import("./index");
    await initializeDesktopI18n();
    expect(currentLocale()).toBe("en");
    await syncLocaleFromConfig("en");
    expect(currentLocale()).toBe("en");
    expect(localStorage.getItem("simpleafy.locale")).toBe("en");
  });

  it("applies a change broadcast from another window", async () => {
    localStorage.setItem("simpleafy.locale", "system");
    const { initializeDesktopI18n } = await import("./desktop");
    const { currentLocale } = await import("./index");
    await initializeDesktopI18n();
    const handler = listen.mock.calls[0]?.[1];
    if (!handler) throw new Error("listener was not registered");
    handler({ payload: { locale: "en", preference: "en" } });
    await vi.waitFor(() => expect(currentLocale()).toBe("en"));
    expect(localStorage.getItem("simpleafy.locale")).toBe("en");
  });
});
