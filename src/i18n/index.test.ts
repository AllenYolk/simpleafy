// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import enNative from "./locales/en/native.json" with { type: "json" };
import enSettingsFile from "./locales/en/settingsFile.json" with { type: "json" };

describe("i18n runtime", () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    document.documentElement.lang = "";
  });

  it("initializes English from a cached preference and sets the document language", async () => {
    const { initializeI18n, i18n, currentLocale } = await import("./index");
    const locale = await initializeI18n({
      preference: "en",
      systemLocale: async () => "zh-CN",
      missingKeyMode: "throw",
    });
    expect(locale).toBe("en");
    expect(currentLocale()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(i18n.t(($) => $.common.actions.cancel)).toBe("Cancel");
  });

  it("resolves any system locale to English", async () => {
    const { initializeI18n, i18n } = await import("./index");
    await initializeI18n({
      preference: "system",
      systemLocale: async () => "zh-Hans-CN",
      missingKeyMode: "throw",
    });
    expect(i18n.language).toBe("en");
    expect(i18n.hasResourceBundle("en", "native")).toBe(true);
    expect(document.documentElement.lang).toBe("en");
    expect(i18n.t(($) => $.native.menu.quit)).toBe(enNative.menu.quit);
  });

  it("applies a locale, notifies subscribers and keeps English as the fallback", async () => {
    const { initializeI18n, applyLocale, onLocaleApplied, i18n } = await import("./index");
    await initializeI18n({ preference: "en", systemLocale: async () => null, missingKeyMode: "warn" });
    const seen: string[] = [];
    const stop = onLocaleApplied((locale) => seen.push(locale));
    await applyLocale("en");
    expect(seen).toEqual(["en"]);
    expect(i18n.t(($) => $.native.menu.edit)).toBe(enNative.menu.edit);
    expect(i18n.getFixedT("en", "native")(($) => $.native.menu.edit)).toBe(enNative.menu.edit);
    stop();
  });

  it("throws on a missing key when asked to", async () => {
    const { initializeI18n, i18n } = await import("./index");
    await initializeI18n({ preference: "en", systemLocale: async () => null, missingKeyMode: "throw" });
    const dynamic = i18n as unknown as { t(key: string): string };
    expect(() => dynamic.t("common:actions.doesNotExist")).toThrow(/missing translation/);
  });

  it("round-trips the cached preference", async () => {
    const { cachePreference, readCachedPreference } = await import("./index");
    expect(readCachedPreference()).toBe("system");
    cachePreference("en");
    expect(readCachedPreference()).toBe("en");
    localStorage.setItem("simpleafy.locale", "nope");
    expect(readCachedPreference()).toBe("system");
  });

  it("loads a lazy English namespace on demand, once, and ignores unknown names", async () => {
    const { initializeI18n, i18n, loadNamespace } = await import("./index");
    await initializeI18n({ preference: "en", systemLocale: async () => null, missingKeyMode: "throw" });
    expect(i18n.hasResourceBundle("en", "settingsFile")).toBe(false);
    await Promise.all([loadNamespace("settingsFile"), loadNamespace("settingsFile")]);
    expect(i18n.hasResourceBundle("en", "settingsFile")).toBe(true);
    expect(i18n.t(($) => $.settingsFile.title)).toBe(enSettingsFile.title);
    await expect(loadNamespace("not-a-namespace")).resolves.toBeUndefined();
    expect(i18n.hasResourceBundle("en", "not-a-namespace")).toBe(false);
  });

  it("loads every lazy namespace in English", async () => {
    const { initializeI18n, i18n, loadNamespace } = await import("./index");
    const { LAZY_NAMESPACES } = await import("./resources");
    await initializeI18n({ preference: "en", systemLocale: async () => null, missingKeyMode: "throw" });
    for (const namespace of LAZY_NAMESPACES) {
      expect(i18n.hasResourceBundle("en", namespace), namespace).toBe(false);
      await loadNamespace(namespace);
      expect(i18n.hasResourceBundle("en", namespace), namespace).toBe(true);
    }
    expect(i18n.getResource("en", "settingsFile", "export")).toBeTypeOf("string");
  });
});
