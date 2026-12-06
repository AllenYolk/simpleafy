import { describe, expect, it } from "vitest";
import {
  canonicalizeLocale,
  isLocalePreference,
  resolveLocale,
  resolvePreference,
  SUPPORTED_LOCALES,
} from "./locale";

describe("locale resolution", () => {
  it("ships English only", () => {
    expect([...SUPPORTED_LOCALES]).toEqual(["en"]);
  });

  it("canonicalizes Chinese tags by script and region", () => {
    expect(canonicalizeLocale("zh")).toBe("zh-Hans");
    expect(canonicalizeLocale("zh-CN")).toBe("zh-Hans");
    expect(canonicalizeLocale("zh_CN.UTF-8")).toBe("zh-Hans");
    expect(canonicalizeLocale("zh-Hans-SG")).toBe("zh-Hans");
    expect(canonicalizeLocale("zh-TW")).toBe("zh-Hant");
    expect(canonicalizeLocale("zh-Hant-HK")).toBe("zh-Hant");
    expect(canonicalizeLocale("zh-MO")).toBe("zh-Hant");
  });

  it("canonicalizes other tags to language plus region", () => {
    expect(canonicalizeLocale("en-US")).toBe("en-US");
    expect(canonicalizeLocale("EN")).toBe("en");
    expect(canonicalizeLocale("pt_BR")).toBe("pt-BR");
    expect(canonicalizeLocale("")).toBeNull();
    expect(canonicalizeLocale(null)).toBeNull();
  });

  it("resolves every tag to English", () => {
    expect(resolveLocale("zh-CN")).toBe("en");
    expect(resolveLocale("en-GB")).toBe("en");
    expect(resolveLocale("fr-FR")).toBe("en");
    expect(resolveLocale("xx-YY")).toBe("en");
    expect(resolveLocale(undefined)).toBe("en");
  });

  it("resolves a preference against the system locale", () => {
    expect(resolvePreference("system", "zh-Hans-CN")).toBe("en");
    expect(resolvePreference("system", null)).toBe("en");
    expect(resolvePreference("en", "zh-CN")).toBe("en");
  });

  it("guards preference values", () => {
    expect(isLocalePreference("system")).toBe(true);
    expect(isLocalePreference("en")).toBe(true);
    expect(isLocalePreference("zh-Hans")).toBe(false);
    expect(isLocalePreference("zh")).toBe(false);
    expect(isLocalePreference(42)).toBe(false);
  });
});
