import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ColorPicker } from "@/components/ui/color-picker";
import { Input, LITERAL_INPUT } from "@/components/ui/input";
import { i18n } from "@/i18n";
import { cssColorToHex, readClassVariables, readCssVariable } from "@/lib/css-color";
import { useTheme, type Theme } from "@/lib/theme";
import { useSettingsStore } from "@/store/settings";
import {
  THEME_CUSTOMIZATION_CHANGED_EVENT,
  THEME_TOKEN_NAMES,
  accentTokenDefaults,
  applyThemeCustomization,
  readThemeCustomization,
  writeThemeCustomization,
  type ThemeCustomization as ThemeCustomizationState,
  type ThemeTokenName,
} from "@/lib/theme-customization";

const TOKEN_LABELS: Partial<Record<ThemeTokenName, () => string>> = {
  "pdf-dark-page": () => i18n.t(($) => $.settings.appearance.customTheme.tokens.pdfDarkPage),
  "pdf-dark-text": () => i18n.t(($) => $.settings.appearance.customTheme.tokens.pdfDarkText),
};

type TokenDrafts = Record<Theme, Partial<Record<ThemeTokenName, string>>>;

export function useThemeTokenEditor(onReset?: () => void) {
  const { theme } = useTheme();
  const accentColor = useSettingsStore((state) => state.accentColor);
  const [customization, setCustomization] = useState<ThemeCustomizationState>(() => readThemeCustomization());
  const [tokenDrafts, setTokenDrafts] = useState<TokenDrafts>({ light: {}, dark: {} });
  const [message, setMessage] = useState<string | null>(null);
  const reload = useEffectEvent(() => {
    setCustomization(readThemeCustomization());
    setTokenDrafts({ light: {}, dark: {} });
    onReset?.();
  });

  useEffect(() => {
    const onChange = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.reset === true) reload();
    };
    window.addEventListener(THEME_CUSTOMIZATION_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(THEME_CUSTOMIZATION_CHANGED_EVENT, onChange);
  }, []);

  const save = (next: ThemeCustomizationState, notice?: string) => {
    const saved = writeThemeCustomization(next);
    setCustomization(saved);
    applyThemeCustomization(theme, saved);
    setMessage(notice ?? null);
  };

  const updateToken = (mode: Theme, token: ThemeTokenName, value: string, reportError = false) => {
    setTokenDrafts((current) => ({ ...current, [mode]: { ...current[mode], [token]: value } }));
    const nextTokens = { ...customization[mode] };
    if (value.trim()) nextTokens[token] = value.trim();
    else delete nextTokens[token];
    try {
      save({ ...customization, [mode]: nextTokens });
    } catch (error) {
      if (reportError) setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const otherMode: Theme = theme === "light" ? "dark" : "light";
  const otherModeDefaults = useMemo(
    () => ({
      ...readClassVariables(otherMode, THEME_TOKEN_NAMES.map((token) => `--${token}`)),
      ...accentTokenDefaults(otherMode, accentColor),
    }),
    [otherMode, accentColor],
  );

  const effectiveColor = (mode: Theme, token: ThemeTokenName): string => {
    const override = (tokenDrafts[mode][token] ?? customization[mode][token] ?? "").trim();
    if (override) return override;
    return mode === theme ? readCssVariable(`--${token}`) : (otherModeDefaults[`--${token}`] ?? "");
  };

  return { theme, customization, tokenDrafts, setTokenDrafts, message, setMessage, save, updateToken, effectiveColor };
}

type ThemeTokenEditor = ReturnType<typeof useThemeTokenEditor>;

export function ThemeTokenField({
  editor,
  mode,
  token,
}: Readonly<{
  editor: ThemeTokenEditor;
  mode: Theme;
  token: ThemeTokenName;
}>) {
  const { t } = useTranslation(["common", "settings"]);
  const current = editor.effectiveColor(mode, token);
  const tokenLabel = TOKEN_LABELS[token]?.() ?? token;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.4fr)] items-center gap-2 text-xs">
      <span className="truncate text-muted-foreground" title={token}>{tokenLabel}</span>
      <ColorPicker
        ariaLabel={
          mode === "light"
            ? t(($) => $.settings.appearance.customTheme.pickColorLight, { token: tokenLabel })
            : t(($) => $.settings.appearance.customTheme.pickColorDark, { token: tokenLabel })
        }
        value={cssColorToHex(current) ?? current}
        onChange={(value) => editor.updateToken(mode, token, value, true)}
      />
      <Input
        {...LITERAL_INPUT}
        aria-label={
          mode === "light"
            ? t(($) => $.settings.appearance.customTheme.tokenInputLight, { token: tokenLabel })
            : t(($) => $.settings.appearance.customTheme.tokenInputDark, { token: tokenLabel })
        }
        value={editor.tokenDrafts[mode][token] ?? editor.customization[mode][token] ?? ""}
        onChange={(event) => editor.updateToken(mode, token, event.target.value)}
        onBlur={(event) => editor.updateToken(mode, token, event.target.value, true)}
        placeholder={t(($) => $.common.state.default)}
        className="h-8 font-mono text-[0.6875rem]"
      />
    </div>
  );
}
