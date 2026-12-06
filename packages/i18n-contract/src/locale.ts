// simpleafy ships one interface language: English (ADR-0002). The locale
// machinery stays so the app can grow another language later, but nothing but
// "en" is accepted today.
export const SUPPORTED_LOCALES = ["en"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export type LocalePreference = "system" | SupportedLocale;
export const DEFAULT_LOCALE: SupportedLocale = "en";

export interface LocaleInfo {
  nativeName: string;
  dir: "ltr" | "rtl";
}

export const LOCALE_INFO: Record<SupportedLocale, LocaleInfo> = {
  en: { nativeName: "English", dir: "ltr" },
};

const TRADITIONAL_MARKERS = new Set(["hant", "tw", "hk", "mo"]);

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function isLocalePreference(value: unknown): value is LocalePreference {
  return value === "system" || isSupportedLocale(value);
}

export function canonicalizeLocale(tag: string | null | undefined): string | null {
  const trimmed = tag?.trim().toLowerCase() ?? "";
  if (!trimmed) return null;
  const withoutEncoding = trimmed.split(/[.@]/, 1)[0] ?? "";
  const parts = withoutEncoding.split(/[-_]/).filter(Boolean);
  const language = parts[0];
  if (!language) return null;
  if (language === "zh") {
    const traditional = parts.slice(1).some((part) => TRADITIONAL_MARKERS.has(part));
    return traditional ? "zh-Hant" : "zh-Hans";
  }
  const region = parts.slice(1).find((part) => /^[a-z]{2}$/.test(part));
  return region ? `${language}-${region.toUpperCase()}` : language;
}

export function resolveLocale(tag: string | null | undefined): SupportedLocale {
  const canonical = canonicalizeLocale(tag);
  if (!canonical) return DEFAULT_LOCALE;
  const candidates = [canonical, canonical.split("-", 1)[0] ?? canonical];
  for (const candidate of candidates) {
    if (isSupportedLocale(candidate)) return candidate;
  }
  return DEFAULT_LOCALE;
}

export function resolvePreference(
  preference: LocalePreference,
  systemTag: string | null | undefined,
): SupportedLocale {
  return preference === "system" ? resolveLocale(systemTag) : preference;
}
