import { create, type StateCreator } from "zustand";
import { readString, removeKey, writeString } from "@/lib/local-storage";
import { followStorage } from "@/lib/storage-sync";
import type { EditorColorId } from "@simpleafy/editor/color-roles";
import { EDITOR_CURSOR_BLINKING, type EditorCursorBlinking } from "@simpleafy/editor/cursor-blink";
import { EDITOR_CURSOR_HEIGHTS, type EditorCursorHeight } from "@simpleafy/editor/cursor-height";
import {
  isEditorThemeId,
  validateEditorColors,
  normalizeEditorColor,
  type EditorColorKey,
  type EditorColorSettings,
  type EditorThemeExport,
  type EditorThemeId,
} from "@/lib/editor-themes";
import type { Theme } from "@/lib/theme";
import { DEFAULT_THEME_PRESET, findThemePreset, readThemePresetId, THEME_PRESET_STORAGE_KEYS } from "@/lib/theme-presets";
import { sanitizeLintRuleNames } from "@/lib/proofreading/lint-profile";
import { forgetRuleSuppressedHere } from "@/lib/proofreading/ignored";
import {
  fontFamilyName,
  primaryFontFamily,
  withoutControlCharacters,
} from "@/lib/font-families";

const SETTINGS_SECTIONS = new Set([
  "general",
  "appearance",
  "dictionary",
  "snippets",
  "data",
  "ai",
  "cliAgents",
  "engine",
  "downloads",
  "integrations",
  "shortcuts",
  "help",
]);

export type ViewMode = "split" | "editor" | "pdf";
export type LayoutPreset =
  | "editor-preview-ai"
  | "editor-preview"
  | "editor-ai"
  | "preview-ai"
  | "editor-only"
  | "preview-only"
  | "ai-only";

export function layoutPresetViewMode(preset: LayoutPreset): ViewMode {
  if (preset === "editor-preview-ai" || preset === "editor-preview") return "split";
  if (preset === "editor-ai" || preset === "editor-only" || preset === "ai-only") return "editor";
  return "pdf";
}

export function layoutPresetWantsAi(preset: LayoutPreset): boolean {
  return (
    preset === "editor-preview-ai" ||
    preset === "editor-ai" ||
    preset === "preview-ai" ||
    preset === "ai-only"
  );
}

export function layoutPresetHidesWorkspace(preset: LayoutPreset): boolean {
  return preset === "ai-only";
}

export type RailTab =
  | "files"
  | "search"
  | "source"
  | "review"
  | "preflight"
  | "refs"
  | "mcp";

export type DockPlacement = "left" | "right" | "bottom";
export type BackgroundPattern = "dots" | "grid" | "none";
export type HomeProjectLayout = "grid" | "list";
export const PDF_DARK_MODES = ["off", "on", "follow"] as const;
export type PdfDarkMode = (typeof PDF_DARK_MODES)[number];
const PDF_DARK_MODE_STORAGE_KEY = "simpleafy.pdf.darkMode";
const HTML_DARK_MODE_STORAGE_KEY = "simpleafy.html.darkMode";
type FileMarkers = "icons" | "badges";
export type GrammarDialect =
  | "american"
  | "british"
  | "australian"
  | "canadian"
  | "indian";
import { isLocalePreference, type LocalePreference } from "@simpleafy/i18n-contract";
import { i18n } from "@/i18n";
import { changeLocalePreference } from "@/i18n/desktop";

export const DEFAULT_DICTIONARY_LOCALE = "en_US";
const DICTIONARY_LOCALE_ID = /^[a-z]{2,3}(?:_[A-Za-z]{2,4})?$/u;
export function readDictionaryLocale(raw: string): string {
  const normalized = raw.trim().replace("-", "_");
  return DICTIONARY_LOCALE_ID.test(normalized)
    ? normalized
    : DEFAULT_DICTIONARY_LOCALE;
}
export type { EditorThemeId } from "@/lib/editor-themes";
export type TerminalCursorStyle = "block" | "underline" | "bar";
export type ExternalTerminalId =
  | "mac-terminal"
  | "iterm"
  | "windows-terminal"
  | "powershell"
  | "cmd"
  | "x-terminal-emulator"
  | "gnome-terminal"
  | "konsole";
export type TerminalOpenWith = "builtin" | ExternalTerminalId;
export const TERMINAL_OPEN_WITH_IDS: readonly TerminalOpenWith[] = [
  "builtin",
  "mac-terminal",
  "iterm",
  "windows-terminal",
  "powershell",
  "cmd",
  "x-terminal-emulator",
  "gnome-terminal",
  "konsole",
];
export type TerminalShellId = "auto" | "pwsh" | "powershell" | "cmd" | "gitBash" | "wsl" | "custom";
export const TERMINAL_SHELL_IDS: readonly TerminalShellId[] = [
  "auto",
  "pwsh",
  "powershell",
  "cmd",
  "gitBash",
  "wsl",
  "custom",
];
export type TerminalShiftEnter = "newline" | "enter";
export const TERMINAL_SHIFT_ENTER_OPTIONS: readonly TerminalShiftEnter[] = ["newline", "enter"];
export const TERMINAL_SCROLLBACK_OPTIONS = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000] as const;
export const TERMINAL_SHELL_PATH_MAX_LENGTH = 1024;
export type TerminalColorThemeId =
  | "system"
  | "dark"
  | "light"
  | "one-dark"
  | "one-light"
  | "dracula"
  | "catppuccin-mocha"
  | "catppuccin-latte"
  | "tokyo-night"
  | "nord"
  | "github-dark"
  | "solarized-dark"
  | "solarized-light";
export interface TerminalThemeColors {
  background: string;
  foreground: string;
  cursor: string;
  cursorAccent: string;
  selectionBackground: string;
  selectionForeground: string;
  selectionInactiveBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

export interface TerminalColorTheme {
  id: TerminalColorThemeId;
  name: string;
  appearance: "dark" | "light" | "system";
  colors: TerminalThemeColors;
}

function palette(
  base: Pick<
    TerminalThemeColors,
    "background" | "foreground" | "cursor" | "selectionBackground"
  >,
  ansi: [
    string, string, string, string, string, string, string, string,
    string, string, string, string, string, string, string, string,
  ],
): TerminalThemeColors {
  const [
    black, red, green, yellow, blue, magenta, cyan, white,
    brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite,
  ] = ansi;
  return {
    ...base,
    cursorAccent: base.background,
    selectionForeground: base.foreground,
    selectionInactiveBackground: base.selectionBackground,
    black, red, green, yellow, blue, magenta, cyan, white,
    brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite,
  };
}

export const TERMINAL_COLOR_THEMES: Record<TerminalColorThemeId, TerminalColorTheme> = {
  system: {
    id: "system",
    get name() { return i18n.t(($) => $.core.themes.matchApp); },
    appearance: "system",
    colors: palette(
      { background: "#1e1e1e", foreground: "#f2f2f2", cursor: "#ffffff", selectionBackground: "#264f78" },
      ["#000000", "#cd3131", "#0dbc79", "#e5e510", "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
       "#666666", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#ffffff"],
    ),
  },
  dark: {
    appearance: "dark",
    id: "dark",
    name: "Dark",
    colors: {
      background: "#1e1e1e",
      foreground: "#f2f2f2",
      cursor: "#ffffff",
      cursorAccent: "#1e1e1e",
      selectionBackground: "#264f78",
      selectionForeground: "#ffffff",
      selectionInactiveBackground: "#3a3d41",
      black: "#000000",
      red: "#cd3131",
      green: "#0dbc79",
      yellow: "#e5e510",
      blue: "#2472c8",
      magenta: "#bc3fbc",
      cyan: "#11a8cd",
      white: "#e5e5e5",
      brightBlack: "#666666",
      brightRed: "#f14c4c",
      brightGreen: "#23d18b",
      brightYellow: "#f5f543",
      brightBlue: "#3b8eea",
      brightMagenta: "#d670d6",
      brightCyan: "#29b8db",
      brightWhite: "#ffffff",
    },
  },
  light: {
    id: "light",
    name: "Light",
    appearance: "light",
    colors: {
      background: "#ffffff",
      foreground: "#1f2328",
      cursor: "#1f2328",
      cursorAccent: "#ffffff",
      selectionBackground: "#add6ff",
      selectionForeground: "#1f2328",
      selectionInactiveBackground: "#d7e7f7",
      black: "#24292f",
      red: "#cf222e",
      green: "#1a7f37",
      yellow: "#9a6700",
      blue: "#0969da",
      magenta: "#8250df",
      cyan: "#1b7c83",
      white: "#6e7781",
      brightBlack: "#57606a",
      brightRed: "#a40e26",
      brightGreen: "#2da44e",
      brightYellow: "#bf8700",
      brightBlue: "#218bff",
      brightMagenta: "#a475f9",
      brightCyan: "#3192aa",
      brightWhite: "#24292f",
    },
  },
  "one-dark": {
    id: "one-dark",
    name: "One Dark",
    appearance: "dark",
    colors: palette(
      { background: "#282c34", foreground: "#abb2bf", cursor: "#528bff", selectionBackground: "#3e4451" },
      ["#3f4451", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#d7dae0",
       "#4f5666", "#ff7b86", "#b1e18b", "#ffd68a", "#67cdff", "#e48bff", "#63d4e0", "#ffffff"],
    ),
  },
  "one-light": {
    id: "one-light",
    name: "One Light",
    appearance: "light",
    colors: palette(
      { background: "#fafafa", foreground: "#383a42", cursor: "#526eff", selectionBackground: "#e5e5e6" },
      ["#383a42", "#e45649", "#50a14f", "#c18401", "#4078f2", "#a626a4", "#0184bc", "#a0a1a7",
       "#4f525e", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#ffffff"],
    ),
  },
  dracula: {
    id: "dracula",
    name: "Dracula",
    appearance: "dark",
    colors: palette(
      { background: "#282a36", foreground: "#f8f8f2", cursor: "#f8f8f2", selectionBackground: "#44475a" },
      ["#21222c", "#ff5555", "#50fa7b", "#f1fa8c", "#bd93f9", "#ff79c6", "#8be9fd", "#f8f8f2",
       "#6272a4", "#ff6e6e", "#69ff94", "#ffffa5", "#d6acff", "#ff92df", "#a4ffff", "#ffffff"],
    ),
  },
  "catppuccin-mocha": {
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    appearance: "dark",
    colors: palette(
      { background: "#1e1e2e", foreground: "#cdd6f4", cursor: "#f5e0dc", selectionBackground: "#45475a" },
      ["#45475a", "#f38ba8", "#a6e3a1", "#f9e2af", "#89b4fa", "#f5c2e7", "#94e2d5", "#bac2de",
       "#585b70", "#f38ba8", "#a6e3a1", "#f9e2af", "#89b4fa", "#f5c2e7", "#94e2d5", "#a6adc8"],
    ),
  },
  "catppuccin-latte": {
    id: "catppuccin-latte",
    name: "Catppuccin Latte",
    appearance: "light",
    colors: palette(
      { background: "#eff1f5", foreground: "#4c4f69", cursor: "#dc8a78", selectionBackground: "#ccd0da" },
      ["#5c5f77", "#d20f39", "#40a02b", "#df8e1d", "#1e66f5", "#ea76cb", "#179299", "#acb0be",
       "#6c6f85", "#d20f39", "#40a02b", "#df8e1d", "#1e66f5", "#ea76cb", "#179299", "#bcc0cc"],
    ),
  },
  "tokyo-night": {
    id: "tokyo-night",
    name: "Tokyo Night",
    appearance: "dark",
    colors: palette(
      { background: "#1a1b26", foreground: "#c0caf5", cursor: "#c0caf5", selectionBackground: "#33467c" },
      ["#15161e", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#a9b1d6",
       "#414868", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#c0caf5"],
    ),
  },
  nord: {
    id: "nord",
    name: "Nord",
    appearance: "dark",
    colors: palette(
      { background: "#2e3440", foreground: "#d8dee9", cursor: "#d8dee9", selectionBackground: "#434c5e" },
      ["#3b4252", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#88c0d0", "#e5e9f0",
       "#4c566a", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#8fbcbb", "#eceff4"],
    ),
  },
  "github-dark": {
    id: "github-dark",
    name: "GitHub Dark",
    appearance: "dark",
    colors: palette(
      { background: "#0d1117", foreground: "#e6edf3", cursor: "#e6edf3", selectionBackground: "#264f78" },
      ["#484f58", "#ff7b72", "#3fb950", "#d29922", "#58a6ff", "#bc8cff", "#39c5cf", "#b1bac4",
       "#6e7681", "#ffa198", "#56d364", "#e3b341", "#79c0ff", "#d2a8ff", "#56d4dd", "#ffffff"],
    ),
  },
  "solarized-dark": {
    id: "solarized-dark",
    name: "Solarized Dark",
    appearance: "dark",
    colors: palette(
      { background: "#002b36", foreground: "#839496", cursor: "#93a1a1", selectionBackground: "#073642" },
      ["#073642", "#dc322f", "#859900", "#b58900", "#268bd2", "#d33682", "#2aa198", "#eee8d5",
       "#586e75", "#cb4b16", "#586e75", "#657b83", "#839496", "#6c71c4", "#93a1a1", "#fdf6e3"],
    ),
  },
  "solarized-light": {
    id: "solarized-light",
    name: "Solarized Light",
    appearance: "light",
    colors: palette(
      { background: "#fdf6e3", foreground: "#657b83", cursor: "#586e75", selectionBackground: "#eee8d5" },
      ["#073642", "#dc322f", "#859900", "#b58900", "#268bd2", "#d33682", "#2aa198", "#eee8d5",
       "#586e75", "#cb4b16", "#586e75", "#657b83", "#839496", "#6c71c4", "#93a1a1", "#fdf6e3"],
    ),
  },
};

export interface TerminalAppearanceColors {
  terminalColorTheme: TerminalColorThemeId;
  terminalBackground: string;
  terminalForeground: string;
  terminalCursorColor: string;
}

export function resolveTerminalTheme(
  appearance: TerminalAppearanceColors,
  appTheme: "light" | "dark",
): TerminalThemeColors {
  const palette = resolveTerminalColorTheme(appearance.terminalColorTheme, appTheme);
  if (appearance.terminalColorTheme === "system") return { ...palette.colors };
  return {
    ...palette.colors,
    background: appearance.terminalBackground,
    foreground: appearance.terminalForeground,
    cursor: appearance.terminalCursorColor,
  };
}

export function useResolvedTerminalTheme(appTheme: "light" | "dark"): TerminalThemeColors {
  const terminalColorTheme = useSettingsStore((state) => state.terminalColorTheme);
  const terminalBackground = useSettingsStore((state) => state.terminalBackground);
  const terminalForeground = useSettingsStore((state) => state.terminalForeground);
  const terminalCursorColor = useSettingsStore((state) => state.terminalCursorColor);
  return resolveTerminalTheme(
    { terminalColorTheme, terminalBackground, terminalForeground, terminalCursorColor },
    appTheme,
  );
}

export function resolveTerminalColorTheme(
  id: TerminalColorThemeId,
  appTheme: "light" | "dark",
): TerminalColorTheme {
  if (id === "system") return TERMINAL_COLOR_THEMES[appTheme];
  return TERMINAL_COLOR_THEMES[id] ?? TERMINAL_COLOR_THEMES[appTheme];
}

export const DEFAULT_TERMINAL_FONT_FAMILY =
  'ui-monospace, "SFMono-Regular", "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';

/**
 * Fonts consulted per glyph after the chosen family, so prompt/ls icons from
 * Nerd Fonts (Powerlevel10k, Starship, eza, lsd) render whichever one the
 * user happens to have installed. Missing families are skipped by the browser.
 */
export const TERMINAL_GLYPH_FALLBACK_FONTS = [
  '"MesloLGS NF"',
  '"MesloLGS Nerd Font Mono"',
  '"MesloLGM Nerd Font Mono"',
  '"JetBrainsMono Nerd Font Mono"',
  '"JetBrainsMono NF"',
  '"FiraCode Nerd Font Mono"',
  '"Hack Nerd Font Mono"',
  '"CaskaydiaCove Nerd Font Mono"',
  '"CaskaydiaCove NF"',
  '"SFMono Nerd Font"',
  '"Symbols Nerd Font Mono"',
  '"Symbols Nerd Font"',
].join(", ");

export function withTerminalGlyphFallbacks(fontFamily: string): string {
  const family = fontFamily.trim() || DEFAULT_TERMINAL_FONT_FAMILY;
  if (family.includes("Nerd Font") && family.includes("Symbols")) return family;
  const generic = /,\s*monospace\s*$/iu;
  return generic.test(family)
    ? `${family.replace(generic, "")}, ${TERMINAL_GLYPH_FALLBACK_FONTS}, monospace`
    : `${family}, ${TERMINAL_GLYPH_FALLBACK_FONTS}, monospace`;
}

function ls(k: string, fb: string): string {
  return readString(k) ?? fb;
}

export const LAYOUT_PRESETS: readonly LayoutPreset[] = [
  "editor-preview-ai",
  "editor-preview",
  "editor-ai",
  "preview-ai",
  "editor-only",
  "preview-only",
  "ai-only",
];
const LEGACY_VIEW_MODE_TO_PRESET: Record<string, LayoutPreset> = {
  split: "editor-preview",
  editor: "editor-only",
  pdf: "preview-only",
};

function readDefaultView(raw: string): LayoutPreset {
  if ((LAYOUT_PRESETS as readonly string[]).includes(raw)) return raw as LayoutPreset;
  return LEGACY_VIEW_MODE_TO_PRESET[raw] ?? "editor-only";
}
function readEditorTheme(raw: string): EditorThemeId {
  return isEditorThemeId(raw) ? raw : "system";
}

function readEditorColors(raw: string): EditorColorSettings {
  try {
    return validateEditorColors(JSON.parse(raw));
  } catch {
    return {};
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readNumberInRange(
  raw: string | number,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const value = Number(raw);
  return Number.isFinite(value) && value >= minimum && value <= maximum
    ? value
    : fallback;
}
function readTerminalCursorStyle(raw: string): TerminalCursorStyle {
  return raw === "underline" || raw === "bar" ? raw : "block";
}
function readTerminalColorTheme(raw: string): TerminalColorThemeId {
  return raw in TERMINAL_COLOR_THEMES ? (raw as TerminalColorThemeId) : "system";
}
function readTerminalShell(raw: string): TerminalShellId {
  return (TERMINAL_SHELL_IDS as readonly string[]).includes(raw) ? (raw as TerminalShellId) : "auto";
}
function readTerminalShellPath(raw: string): string {
  return raw.trim().slice(0, TERMINAL_SHELL_PATH_MAX_LENGTH);
}
function readTerminalOpenWith(raw: string): TerminalOpenWith {
  return (TERMINAL_OPEN_WITH_IDS as readonly string[]).includes(raw) ? (raw as TerminalOpenWith) : "builtin";
}
function readTerminalShiftEnter(raw: string): TerminalShiftEnter {
  return raw === "enter" ? "enter" : "newline";
}
function readTerminalScrollback(raw: string | number): number {
  const value = Number(raw);
  return (TERMINAL_SCROLLBACK_OPTIONS as readonly number[]).includes(value) ? value : 5_000;
}
function readHexColor(raw: string, fallback: string): string {
  return /^#[\da-f]{6}$/iu.test(raw) ? raw.toLowerCase() : fallback;
}
const GRAMMAR_DIALECT_IDS = new Set<GrammarDialect>([
  "american",
  "british",
  "australian",
  "canadian",
  "indian",
]);
function readGrammarDialect(raw: string): GrammarDialect {
  return GRAMMAR_DIALECT_IDS.has(raw as GrammarDialect)
    ? (raw as GrammarDialect)
    : "american";
}
const saveLs = writeString;

function notifyProofreadingSettingsChanged(
  setting: string,
  settings: { spellcheck: boolean; harper: boolean },
) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("simpleafy:proofreading-settings-changed", {
      detail: {
        setting,
        spellcheck: settings.spellcheck,
        harper: settings.harper,
      },
    }),
  );
}

// Font choices offered in Appearance. "" means the app default stack. Names
// apply if installed, otherwise the browser falls back (like VS Code).
export const APP_FONTS: { name: string; value: string }[] = [
  { get name() { return i18n.t(($) => $.core.fonts.systemDefault); }, value: "" },
  { name: "Inter", value: '"Inter", system-ui, sans-serif' },
  { name: "Helvetica Neue", value: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { name: "Segoe UI", value: '"Segoe UI", system-ui, sans-serif' },
  { name: "Georgia (serif)", value: 'Georgia, "Times New Roman", serif' },
];
export const EDITOR_FONTS: { name: string; value: string }[] = [
  { get name() { return i18n.t(($) => $.core.fonts.systemDefault); }, value: "" },
  { name: "JetBrains Mono", value: '"JetBrains Mono", ui-monospace, monospace' },
  { name: "Fira Code", value: '"Fira Code", ui-monospace, monospace' },
  { name: "Cascadia Code", value: '"Cascadia Code", ui-monospace, monospace' },
  { name: "SF Mono", value: '"SF Mono", ui-monospace, monospace' },
  { name: "Menlo", value: "Menlo, Monaco, monospace" },
  { name: "Consolas", value: "Consolas, ui-monospace, monospace" },
];
export const TERMINAL_FONTS: { name: string; value: string }[] = [
  { get name() { return i18n.t(($) => $.core.fonts.terminalDefault); }, value: DEFAULT_TERMINAL_FONT_FAMILY },
  { name: "MesloLGS Nerd Font (Powerlevel10k)", value: '"MesloLGS NF", "MesloLGS Nerd Font Mono", ui-monospace, monospace' },
  { name: "JetBrainsMono Nerd Font", value: '"JetBrainsMono Nerd Font Mono", "JetBrainsMono NF", ui-monospace, monospace' },
  { name: "FiraCode Nerd Font", value: '"FiraCode Nerd Font Mono", "FiraCode NF", ui-monospace, monospace' },
  { name: "Hack Nerd Font", value: '"Hack Nerd Font Mono", ui-monospace, monospace' },
  { name: "CaskaydiaCove Nerd Font", value: '"CaskaydiaCove Nerd Font Mono", "CaskaydiaCove NF", ui-monospace, monospace' },
  ...EDITOR_FONTS.filter(({ value }) => value),
];

export const EDITOR_THEMES: { id: EditorThemeId; name: string }[] = [
  { id: "system", get name() { return i18n.t(($) => $.core.themes.matchApp); } },
  { id: "studio", get name() { return i18n.t(($) => $.core.themes.studioMuted); } },
  { id: "linear", name: "Linear" },
  { id: "github-dark", name: "GitHub Dark" },
  { id: "dracula", name: "Dracula" },
  { id: "nord", name: "Nord" },
  { id: "tokyo-night", name: "Tokyo Night" },
  { id: "rose-pine", name: "Rosé Pine" },
  { id: "catppuccin", name: "Catppuccin" },
  { id: "one-dark", name: "One Dark" },
  { id: "paper", name: "Paper" },
  { id: "one-light", name: "One Light" },
];

export const ACCENTS: { id: string; name: string; color: string }[] = [
  { id: "blue", get name() { return i18n.t(($) => $.core.accents.blue); }, color: "#2563eb" },
  { id: "green", get name() { return i18n.t(($) => $.core.accents.green); }, color: "#0b8842" },
  { id: "purple", get name() { return i18n.t(($) => $.core.accents.purple); }, color: "#7c3aed" },
  { id: "rose", get name() { return i18n.t(($) => $.core.accents.rose); }, color: "#db2777" },
  { id: "orange", get name() { return i18n.t(($) => $.core.accents.orange); }, color: "#ea580c" },
  { id: "teal", get name() { return i18n.t(($) => $.core.accents.teal); }, color: "#0d9488" },
];

export const DEFAULT_HIDDEN_FILE_PATTERNS = [
  "*.aux",
  "*.log",
  "*.toc",
  "*.out",
  "*.fls",
  "*.fdb_latexmk",
  "*.synctex.gz",
  "*.gz",
  "*.dvi",
  "*.lof",
  "*.lot",
  "*.bit",
  "*.idx",
  "*.glo",
  "*.bbl",
  "*.blg",
  "*.ilg",
  "*.ind",
  "*.glg",
  "*.gls",
  "*.acr",
  "*.alg",
  "*.xdy",
  "*.xdv",
  "*.bak",
  "*.sav",
  "*.tmp",
  "*~",
  "*.swp",
  "*.swo",
  "*.snm",
  "*.nav",
  "*.vrb",
  "*.bcf",
  "*.run.xml",
  "*.spl",
  ".git",
  ".DS_Store",
  ".gitignore",
  "node_modules",
  ".next",
] as const;

function readLintRuleNames(raw: string): string[] {
  try {
    return sanitizeLintRuleNames(JSON.parse(raw));
  } catch {
    return [];
  }
}

function readHiddenFilePatterns(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_HIDDEN_FILE_PATTERNS];
    return [
      ...new Set(
        parsed
          .filter((value): value is string => typeof value === "string")
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    ];
  } catch {
    return [...DEFAULT_HIDDEN_FILE_PATTERNS];
  }
}

function filePatternRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/gu, String.raw`\$&`);
  return new RegExp(`^${escaped.replaceAll("*", ".*").replaceAll("?", ".")}$`, "u");
}

interface CompiledFilePattern {
  wholePath: boolean;
  expression: RegExp;
}

const compiledFilePatterns = new WeakMap<readonly string[], CompiledFilePattern[]>();

function compileFilePatterns(patterns: readonly string[]): CompiledFilePattern[] {
  const known = compiledFilePatterns.get(patterns);
  if (known) return known;
  const compiled: CompiledFilePattern[] = [];
  for (const rawPattern of patterns) {
    const pattern = rawPattern.trim().replaceAll("\\", "/");
    if (!pattern) continue;
    compiled.push({ wholePath: pattern.includes("/"), expression: filePatternRegex(pattern) });
  }
  compiledFilePatterns.set(patterns, compiled);
  return compiled;
}

export function fileTreePathIsHidden(
  path: string,
  patterns: readonly string[],
): boolean {
  const normalized = path.replaceAll("\\", "/").replace(/^\.\//u, "");
  const segments = normalized.split("/").filter(Boolean);
  return compileFilePatterns(patterns).some(({ wholePath, expression }) =>
    (wholePath ? [normalized] : segments).some((candidate) => expression.test(candidate)),
  );
}

export const GRAMMAR_DIALECTS: {
  id: GrammarDialect;
  name: string;
}[] = [
  { id: "american", name: "English (US)" },
  { id: "british", name: "English (UK)" },
  { id: "australian", name: "English (Australia)" },
  { id: "canadian", name: "English (Canada)" },
  { id: "indian", name: "English (India)" },
];

export type EditorKeymapMode = "default" | "vim" | "emacs";

export const EDITOR_KEYMAP_MODES: readonly EditorKeymapMode[] = [
  "default",
  "vim",
  "emacs",
];

export type EditorLineHeightPreset = "compact" | "normal" | "wide";

export type EditorLineHeight = EditorLineHeightPreset | "custom";

export const EDITOR_LINE_HEIGHTS: Readonly<Record<EditorLineHeightPreset, number>> = {
  compact: 1.4,
  normal: 1.72,
  wide: 2,
};

export const EDITOR_LINE_HEIGHT_OPTIONS: readonly EditorLineHeight[] = [
  "compact",
  "normal",
  "wide",
  "custom",
];

export const EDITOR_CUSTOM_LINE_HEIGHT = { min: 1, max: 3, step: 0.05 } as const;

export function clampEditorLineHeight(value: number): number {
  if (!Number.isFinite(value)) return EDITOR_LINE_HEIGHTS.normal;
  const { min, max } = EDITOR_CUSTOM_LINE_HEIGHT;
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}

export function editorLineHeightValue(choice: EditorLineHeight, custom: number): number {
  return choice === "custom" ? clampEditorLineHeight(custom) : EDITOR_LINE_HEIGHTS[choice];
}

export type EditorLetterSpacingPreset = "normal" | "slight" | "wide" | "wider";

export type EditorLetterSpacing = EditorLetterSpacingPreset | "custom";

export const EDITOR_LETTER_SPACINGS: Readonly<Record<EditorLetterSpacingPreset, number>> = {
  normal: 0,
  slight: 0.5,
  wide: 1,
  wider: 1.5,
};

export const EDITOR_LETTER_SPACING_OPTIONS: readonly EditorLetterSpacing[] = [
  "normal",
  "slight",
  "wide",
  "wider",
  "custom",
];

export const EDITOR_CUSTOM_LETTER_SPACING = { min: 0, max: 4, step: 0.1 } as const;

export function clampEditorLetterSpacing(value: number): number {
  if (!Number.isFinite(value)) return EDITOR_LETTER_SPACINGS.normal;
  const { min, max } = EDITOR_CUSTOM_LETTER_SPACING;
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}

export function editorLetterSpacingValue(choice: EditorLetterSpacing, custom: number): number {
  return choice === "custom" ? clampEditorLetterSpacing(custom) : EDITOR_LETTER_SPACINGS[choice];
}

export const APP_ZOOM_LEVELS: readonly number[] = [80, 90, 100, 110, 125, 150, 175, 200];

export function appZoomLevel(value: unknown): number {
  const level = Number(value);
  return APP_ZOOM_LEVELS.includes(level) ? level : 100;
}

export const APP_ZOOM_STORAGE_KEY = "simpleafy.appZoom";

export function storedAppZoom(): number {
  return appZoomLevel(ls(APP_ZOOM_STORAGE_KEY, "100"));
}

export const APP_ICONS = [
  { id: "classic", src: "/app-icon/classic.png", accent: ["#EDF3F0", "#DCE9E3"], ink: "#14292B" },
  {
    id: "pastel",
    src: "/app-icon/pastel.png",
    accent: ["#DDF2F1", "#E0E4ED", "#E4DEE1", "#E0E4CC"],
    ink: "#3F3D8F",
  },
  { id: "blue", src: "/app-icon/blue.png", accent: ["#5B9BF0", "#2F6FDB"], ink: "#0B2E5E" },
  { id: "light", src: "/app-icon/light.png", accent: ["#E2EDF2", "#CBDEE5"], ink: "#143A6B" },
  {
    id: "prism",
    src: "/app-icon/prism.png",
    accent: ["#EFDDD9", "#EDE6D1", "#EAEBCF", "#CFE9D8", "#C7E6E6", "#CADCE4", "#D3D5E4"],
    ink: "#222B3A",
  },
  {
    id: "iridescent",
    src: "/app-icon/iridescent.png",
    accent: ["#D5EFF0", "#D3E3ED", "#D7DBE9", "#DED6DA"],
    ink: "#2E2A6B",
  },
  { id: "ocean", src: "/app-icon/ocean.png", accent: ["#D1ECED", "#CEDDEA", "#C5D4D8"], ink: "#0B1F4B" },
  { id: "mint", src: "/app-icon/mint.png", accent: ["#D6EFEA", "#CBE5E9", "#C9DDE5"], ink: "#0C3B4F" },
  { id: "aurora", src: "/app-icon/aurora.png", accent: ["#D5EFF0", "#CFEBE0", "#D1E6CA"], ink: "#0E3F3A" },
  { id: "sunset", src: "/app-icon/sunset.png", accent: ["#EEE9D5", "#E6D9D9", "#D6D7E5"], ink: "#4A1D4A" },
  { id: "coral", src: "/app-icon/coral.png", accent: ["#EFECE1", "#E7DFDD", "#DDD1D0"], ink: "#5B1320" },
] as const;

export type AppIconId = (typeof APP_ICONS)[number]["id"];

export const APP_ICON_IDS: readonly AppIconId[] = APP_ICONS.map((icon) => icon.id);

export function readAppIcon(value: unknown): AppIconId {
  return APP_ICON_IDS.find((id) => id === value) ?? "classic";
}

export function appIconSource(id: AppIconId): string {
  return (APP_ICONS.find((icon) => icon.id === id) ?? APP_ICONS[0]).src;
}

/** The gradient the app mark's tile takes for an icon, top to bottom. */
export function appIconAccent(id: AppIconId): readonly string[] {
  return (APP_ICONS.find((icon) => icon.id === id) ?? APP_ICONS[0]).accent;
}

/** The colour the app mark's glasses and page lines take for an icon. */
export function appIconInk(id: AppIconId): string {
  return (APP_ICONS.find((icon) => icon.id === id) ?? APP_ICONS[0]).ink;
}

export const EDITOR_FONT_SIZES: readonly number[] = [11, 12, 13, 14, 15, 16, 18, 20, 24];

export const EDITOR_FONT_SIZE_RANGE = { min: 6, max: 100, step: 1 } as const;

export function clampEditorFontSize(value: number): number {
  if (!Number.isFinite(value)) return 13;
  const { min, max } = EDITOR_FONT_SIZE_RANGE;
  return Math.round(Math.min(max, Math.max(min, value)) * 10) / 10;
}

export const EDITOR_CURSOR_WIDTHS: readonly number[] = [1, 1.75, 2, 3];

export { EDITOR_CURSOR_BLINKING, EDITOR_CURSOR_HEIGHTS, type EditorCursorBlinking, type EditorCursorHeight };

export type EditorSurface = "light" | "dark";

export const EDITOR_SURFACES: readonly EditorSurface[] = ["light", "dark"];

export const EDITOR_TAB_SIZES: readonly number[] = [2, 4, 8];

export type FileMoveReferences = "ask" | "always" | "never";

export const FILE_MOVE_REFERENCE_OPTIONS: readonly FileMoveReferences[] = [
  "ask",
  "always",
  "never",
];

interface SettingsState {
  editorKeymap: EditorKeymapMode;
  setEditorKeymap: (v: EditorKeymapMode) => void;
  vim: boolean;
  toggleVim: () => void;
  editorTabSize: number;
  setEditorTabSize: (v: number) => void;
  editorLineWrap: boolean;
  setEditorLineWrap: (v: boolean) => void;
  editorLineHeight: EditorLineHeight;
  setEditorLineHeight: (v: EditorLineHeight) => void;
  editorCustomLineHeight: number;
  setEditorCustomLineHeight: (v: number) => void;
  editorLetterSpacing: EditorLetterSpacing;
  setEditorLetterSpacing: (v: EditorLetterSpacing) => void;
  editorCustomLetterSpacing: number;
  setEditorCustomLetterSpacing: (v: number) => void;
  editorCursorWidth: number;
  setEditorCursorWidth: (v: number) => void;
  editorCursorHeight: EditorCursorHeight;
  setEditorCursorHeight: (v: EditorCursorHeight) => void;
  editorCursorColorLight: string;
  editorCursorColorDark: string;
  setEditorCursorColor: (surface: EditorSurface, v: string) => void;
  editorAutocomplete: boolean;
  setEditorAutocomplete: (v: boolean) => void;
  editorAutoCloseBrackets: boolean;
  setEditorAutoCloseBrackets: (v: boolean) => void;
  editorAutoCloseMath: boolean;
  setEditorAutoCloseMath: (v: boolean) => void;
  editorGroupScripts: boolean;
  setEditorGroupScripts: (v: boolean) => void;
  editorScriptOperators: boolean;
  setEditorScriptOperators: (v: boolean) => void;
  editorAutoCloseEnvironments: boolean;
  setEditorAutoCloseEnvironments: (v: boolean) => void;
  editorGhostCompletion: boolean;
  setEditorGhostCompletion: (v: boolean) => void;
  snippetsInList: boolean;
  setSnippetsInList: (v: boolean) => void;
  snippetsTab: boolean;
  setSnippetsTab: (v: boolean) => void;
  snippetsAuto: boolean;
  setSnippetsAuto: (v: boolean) => void;
  snippetsHint: boolean;
  setSnippetsHint: (v: boolean) => void;
  snippetAutoNoteShown: boolean;
  setSnippetAutoNoteShown: (v: boolean) => void;
  snippetFastMathTipShown: boolean;
  setSnippetFastMathTipShown: (v: boolean) => void;
  editorCursorBlinking: EditorCursorBlinking;
  setEditorCursorBlinking: (v: EditorCursorBlinking) => void;
  editorHighlightCurrentLine: boolean;
  setEditorHighlightCurrentLine: (v: boolean) => void;
  editorStickyScroll: boolean;
  setEditorStickyScroll: (v: boolean) => void;
  editorMathPreview: boolean;
  setEditorMathPreview: (v: boolean) => void;
  fileMoveReferences: FileMoveReferences;
  setFileMoveReferences: (v: FileMoveReferences) => void;
  zenFullScreen: boolean;
  setZenFullScreen: (v: boolean) => void;
  zenShowPdfOnCompile: boolean;
  setZenShowPdfOnCompile: (v: boolean) => void;
  spellcheck: boolean;
  toggleSpellcheck: () => void;
  harper: boolean;
  setHarper: (v: boolean) => void;
  grammarDialect: GrammarDialect;
  setGrammarDialect: (v: GrammarDialect) => void;
  uiLocalePreference: LocalePreference;
  setUiLocalePreference: (v: LocalePreference) => void;
  dictionaryLocale: string;
  setDictionaryLocale: (v: string) => void;
  showRegionalism: boolean;
  setShowRegionalism: (v: boolean) => void;
  showWordChoice: boolean;
  setShowWordChoice: (v: boolean) => void;
  harperDisabledRules: string[];
  setHarperDisabledRules: (v: readonly string[]) => void;
  disableHarperRule: (rule: string) => void;
  harperEnabledRules: string[];
  setHarperEnabledRules: (v: readonly string[]) => void;
  enableHarperRule: (rule: string) => void;
  offline: boolean;
  setOffline: (v: boolean) => void;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
  newProjectOpen: boolean;
  setNewProjectOpen: (v: boolean) => void;
  wordCountOpen: boolean;
  setWordCountOpen: (v: boolean) => void;
  versioningOpen: boolean;
  openVersioning: () => void;
  closeVersioning: () => void;
  checkpointsRevision: number;
  bumpCheckpointsRevision: () => void;
  checkpointPublishingProjectId: string | null;
  setCheckpointPublishingProjectId: (projectId: string | null) => void;
  searchOpen: boolean;
  searchInitialQuery: string | null;
  setSearchOpen: (v: boolean, query?: string) => void;
  settingsOpen: boolean;
  setSettingsOpen: (v: boolean) => void;
  settingsInitialSection: string | null;
  setSettingsInitialSection: (v: string | null) => void;
  settingsLastSection: string;
  rememberSettingsSection: (section: string) => void;
  settingsLastTabs: Readonly<Record<string, string>>;
  rememberSettingsTab: (section: string, tab: string) => void;
  settingsInitialAppearanceTab: string | null;
  setSettingsInitialAppearanceTab: (v: string | null) => void;
  openSettingsAt: (section: string, appearanceTab?: string | null) => void;
  settingsScrollTarget: string | null;
  setSettingsScrollTarget: (v: string | null) => void;
  viewMode: ViewMode;
  setViewMode: (v: ViewMode) => void;
  revealEditor: () => void;
  workspaceHidden: boolean;
  defaultView: LayoutPreset;
  setDefaultView: (v: LayoutPreset) => void;
  openInTree: boolean;
  setOpenInTree: (v: boolean) => void;
  hoverPreview: boolean;
  setHoverPreview: (v: boolean) => void;
  chatFloating: boolean;
  setChatFloating: (v: boolean) => void;
  aiComposerHeight: number;
  setAiComposerHeight: (v: number) => void;
  terminalOpen: boolean;
  setTerminalOpen: (v: boolean) => void;
  assistantOpen: boolean;
  setAssistantOpen: (v: boolean) => void;
  closeDocks: () => void;
  terminalFontSize: number;
  setTerminalFontSize: (v: number) => void;
  terminalFontFamily: string;
  setTerminalFontFamily: (v: string) => void;
  terminalFontWeight: number;
  setTerminalFontWeight: (v: number) => void;
  terminalFontWeightBold: number;
  setTerminalFontWeightBold: (v: number) => void;
  terminalCursorStyle: TerminalCursorStyle;
  setTerminalCursorStyle: (v: TerminalCursorStyle) => void;
  terminalCursorBlink: boolean;
  setTerminalCursorBlink: (v: boolean) => void;
  terminalStartWithProject: boolean;
  setTerminalStartWithProject: (v: boolean) => void;
  terminalColorTheme: TerminalColorThemeId;
  setTerminalColorTheme: (v: TerminalColorThemeId) => void;
  terminalBackground: string;
  setTerminalBackground: (v: string) => void;
  terminalForeground: string;
  setTerminalForeground: (v: string) => void;
  terminalCursorColor: string;
  setTerminalCursorColor: (v: string) => void;
  terminalShell: TerminalShellId;
  setTerminalShell: (v: TerminalShellId) => void;
  terminalShellPath: string;
  setTerminalShellPath: (v: string) => void;
  terminalOpenWith: TerminalOpenWith;
  setTerminalOpenWith: (v: TerminalOpenWith) => void;
  terminalShiftEnter: TerminalShiftEnter;
  setTerminalShiftEnter: (v: TerminalShiftEnter) => void;
  terminalCopyOnSelect: boolean;
  setTerminalCopyOnSelect: (v: boolean) => void;
  /** macOS only: Option sends Meta (ESC prefixes) instead of typing characters. */
  terminalOptionIsMeta: boolean;
  setTerminalOptionIsMeta: (v: boolean) => void;
  terminalScrollback: number;
  setTerminalScrollback: (v: number) => void;
  terminalConfirmClose: boolean;
  setTerminalConfirmClose: (v: boolean) => void;
  editorFontSize: number;
  setEditorFontSize: (v: number) => void;
  appFontSize: number;
  setAppFontSize: (v: number) => void;
  appZoom: number;
  setAppZoom: (v: number) => void;
  appFontFamily: string;
  setAppFontFamily: (v: string) => void;
  editorFontFamily: string;
  setEditorFontFamily: (v: string) => void;
  editorCjkFontFamily: string;
  setEditorCjkFontFamily: (v: string) => void;
  editorUsesAppFont: boolean;
  setEditorUsesAppFont: (v: boolean) => void;
  editorThemeLight: EditorThemeId;
  editorThemeDark: EditorThemeId;
  setEditorTheme: (mode: Theme, v: EditorThemeId) => void;
  editorColors: EditorColorSettings;
  setEditorColor: (key: EditorColorKey, id: EditorColorId, color: string) => void;
  resetEditorColors: (key: EditorColorKey) => void;
  importEditorThemes: (exported: EditorThemeExport) => void;
  pdfDarkMode: PdfDarkMode;
  setPdfDarkMode: (v: PdfDarkMode) => void;
  htmlDarkMode: PdfDarkMode;
  setHtmlDarkMode: (v: PdfDarkMode) => void;
  hiddenFilePatterns: readonly string[];
  addHiddenFilePattern: (pattern: string) => void;
  removeHiddenFilePattern: (pattern: string) => void;
  accentColor: string;
  setAccentColor: (v: string) => void;
  appThemeLight: string;
  appThemeDark: string;
  setAppTheme: (mode: Theme, id: string) => void;
  showTree: boolean;
  toggleTree: () => void;
  setShowTree: (v: boolean) => void;
  hotkeysOpen: boolean;
  setHotkeysOpen: (v: boolean) => void;
  railTab: RailTab;
  setRailTab: (v: RailTab) => void;
  setLayoutPreset: (v: LayoutPreset) => void;
  dockPlacement: DockPlacement;
  setDockPlacement: (v: DockPlacement) => void;
  bgPattern: BackgroundPattern;
  setBgPattern: (v: BackgroundPattern) => void;
  appIcon: AppIconId;
  setAppIcon: (v: AppIconId) => void;
  homeProjectLayout: HomeProjectLayout;
  setHomeProjectLayout: (v: HomeProjectLayout) => void;
  fileMarkers: FileMarkers;
  setFileMarkers: (v: FileMarkers) => void;
  aiCompletionProvider: string;
  aiCompletionModel: string;
  setAiCompletionModel: (providerId: string, modelId: string) => void;
  defaultLatexEngine: DefaultLatexEngine;
  setDefaultLatexEngine: (v: DefaultLatexEngine) => void;
  latexdiffMarkupStyle: LatexdiffMarkupStyle;
  setLatexdiffMarkupStyle: (v: LatexdiffMarkupStyle) => void;
  latexdiffMathMarkup: LatexdiffMathMarkup;
  setLatexdiffMathMarkup: (v: LatexdiffMathMarkup) => void;
  latexdiffFlatten: boolean;
  setLatexdiffFlatten: (v: boolean) => void;
  latexdiffExcludeTextcmd: string;
  setLatexdiffExcludeTextcmd: (v: string) => void;
  resetGeneralPreferences: () => void;
  resetAppearancePreferences: () => void;
  resetAiPreferences: () => void;
  resetEnginePreferences: () => void;
  resetSnippetsPreferences: () => void;
  resetToDefaults: () => void;
}

export type DefaultLatexEngine = "tectonic" | "latexmk";
export type LatexdiffMarkupStyle = "UNDERLINE" | "CHANGEBAR" | "CFONT";
export type LatexdiffMathMarkup = "coarse" | "off" | "whole";

const EXCLUDE_TEXTCMD_TOKEN = /^[A-Za-z@*]{1,64}$/;

export function validateExcludeTextcmdInput(raw: string): string | null {
  for (const part of raw.split(",")) {
    const trimmed = part.trim().replace(/^\\+/, "");
    if (!trimmed) continue;
    if (!EXCLUDE_TEXTCMD_TOKEN.test(trimmed)) return trimmed;
  }
  return null;
}

function readLatexdiffMarkupStyle(raw: string): LatexdiffMarkupStyle {
  if (raw === "CHANGEBAR" || raw === "CFONT") return raw;
  return "UNDERLINE";
}

function readLatexdiffMathMarkup(raw: string): LatexdiffMathMarkup {
  if (raw === "off" || raw === "whole") return raw;
  return "coarse";
}

function readDefaultLatexEngine(raw: string): DefaultLatexEngine {
  return raw === "latexmk" ? "latexmk" : "tectonic";
}

function readEditorKeymap(): EditorKeymapMode {
  const stored = ls("simpleafy.editor.keymap", "");
  if (EDITOR_KEYMAP_MODES.includes(stored as EditorKeymapMode)) {
    return stored as EditorKeymapMode;
  }
  return ls("simpleafy.vim", "0") === "1" ? "vim" : "default";
}

function readEditorTabSize(): number {
  const stored = Number(ls("simpleafy.editor.tabSize", ""));
  return EDITOR_TAB_SIZES.includes(stored) ? stored : 4;
}

function readEditorLineHeight(): EditorLineHeight {
  const stored = ls("simpleafy.editor.lineHeight", "");
  return EDITOR_LINE_HEIGHT_OPTIONS.includes(stored as EditorLineHeight)
    ? (stored as EditorLineHeight)
    : "normal";
}

function readEditorLetterSpacing(): EditorLetterSpacing {
  const stored = ls("simpleafy.editor.letterSpacing", "");
  return EDITOR_LETTER_SPACING_OPTIONS.includes(stored as EditorLetterSpacing)
    ? (stored as EditorLetterSpacing)
    : "normal";
}

function readEditorCustomLetterSpacing(): number {
  const stored = ls("simpleafy.editor.letterSpacingCustom", "");
  return stored === "" ? EDITOR_LETTER_SPACINGS.normal : clampEditorLetterSpacing(Number(stored));
}

function readEditorCustomLineHeight(): number {
  const stored = ls("simpleafy.editor.lineHeightCustom", "");
  return stored === ""
    ? EDITOR_LINE_HEIGHTS.normal
    : clampEditorLineHeight(Number(stored));
}

function readFontFamilySetting(key: string): string {
  const stored = ls(key, "");
  return stored.includes(",") ? primaryFontFamily(stored) : fontFamilyName(stored);
}

function readFileMoveReferences(): FileMoveReferences {
  const stored = ls("simpleafy.editor.fileMoveReferences", "");
  return FILE_MOVE_REFERENCE_OPTIONS.includes(stored as FileMoveReferences)
    ? (stored as FileMoveReferences)
    : "ask";
}

function readEditorCursorBlinking(): EditorCursorBlinking {
  const stored = ls("simpleafy.editor.cursorBlinking", "");
  const blinking = EDITOR_CURSOR_BLINKING.find((style) => style === stored);
  if (blinking) return blinking;
  return ls("simpleafy.editor.solidCursor", "0") === "1" ? "off" : PREF_DEFAULTS.editorCursorBlinking;
}

function readEditorCursorHeight(): EditorCursorHeight {
  const stored = ls("simpleafy.editor.cursorHeight", "");
  return EDITOR_CURSOR_HEIGHTS.find((height) => height === stored) ?? PREF_DEFAULTS.editorCursorHeight;
}

function readChoice(key: string, choices: readonly number[], fallback: number): number {
  const stored = Number(ls(key, ""));
  return choices.includes(stored) ? stored : fallback;
}

const PREF_DEFAULTS = {
  editorKeymap: "default" as EditorKeymapMode,
  vim: false,
  editorTabSize: 4,
  editorLineWrap: true,
  editorLineHeight: "normal" as EditorLineHeight,
  editorCustomLineHeight: EDITOR_LINE_HEIGHTS.normal,
  editorLetterSpacing: "normal" as EditorLetterSpacing,
  editorCustomLetterSpacing: EDITOR_LETTER_SPACINGS.normal,
  editorCursorWidth: 1.75,
  editorCursorHeight: "text" as EditorCursorHeight,
  editorCursorColorLight: "",
  editorCursorColorDark: "",
  editorAutocomplete: true,
  editorAutoCloseBrackets: true,
  editorAutoCloseMath: true,
  editorGroupScripts: true,
  editorScriptOperators: false,
  editorAutoCloseEnvironments: true,
  editorGhostCompletion: true,
  snippetsInList: true,
  snippetsTab: true,
  snippetsAuto: true,
  snippetsHint: true,
  snippetAutoNoteShown: false,
  snippetFastMathTipShown: false,
  editorCursorBlinking: "blink" as EditorCursorBlinking,
  editorHighlightCurrentLine: true,
  editorStickyScroll: true,
  editorMathPreview: true,
  fileMoveReferences: "ask" as FileMoveReferences,
  zenFullScreen: true,
  zenShowPdfOnCompile: true,
  spellcheck: true,
  harper: true,
  grammarDialect: "american" as GrammarDialect,
  uiLocalePreference: "system" as LocalePreference,
  dictionaryLocale: DEFAULT_DICTIONARY_LOCALE,
  showRegionalism: true,
  showWordChoice: true,
  harperDisabledRules: [] as readonly string[],
  harperEnabledRules: [] as readonly string[],
  offline: false,
  editorFontSize: 13,
  appFontSize: 16,
  appZoom: 100,
  appFontFamily: "",
  editorFontFamily: "",
  editorCjkFontFamily: "",
  editorUsesAppFont: false,
  editorThemeLight: "system" as EditorThemeId,
  editorThemeDark: "system" as EditorThemeId,
  editorColors: {} as EditorColorSettings,
  pdfDarkMode: "off" as PdfDarkMode,
  htmlDarkMode: "follow" as PdfDarkMode,
  hiddenFilePatterns: [...DEFAULT_HIDDEN_FILE_PATTERNS] as readonly string[],
  defaultView: "editor-only" as LayoutPreset,
  openInTree: true,
  hoverPreview: true,
  terminalOpen: false,
  terminalFontSize: 14,
  terminalFontFamily: DEFAULT_TERMINAL_FONT_FAMILY,
  terminalFontWeight: 500,
  terminalFontWeightBold: 700,
  terminalCursorStyle: "block" as TerminalCursorStyle,
  terminalCursorBlink: true,
  terminalStartWithProject: true,
  terminalColorTheme: "system" as TerminalColorThemeId,
  terminalBackground: TERMINAL_COLOR_THEMES.dark.colors.background,
  terminalForeground: TERMINAL_COLOR_THEMES.dark.colors.foreground,
  terminalCursorColor: TERMINAL_COLOR_THEMES.dark.colors.cursor,
  terminalShell: "auto" as TerminalShellId,
  terminalShellPath: "",
  terminalOpenWith: "builtin" as TerminalOpenWith,
  terminalShiftEnter: "newline" as TerminalShiftEnter,
  terminalCopyOnSelect: false,
  terminalOptionIsMeta: false,
  terminalScrollback: 5_000 as number,
  terminalConfirmClose: true,
  accentColor: "",
  appThemeLight: DEFAULT_THEME_PRESET,
  appThemeDark: DEFAULT_THEME_PRESET,
  dockPlacement: "left" as DockPlacement,
  bgPattern: "dots" as BackgroundPattern,
  appIcon: "classic" as AppIconId,
  homeProjectLayout: "grid" as HomeProjectLayout,
  fileMarkers: "icons" as FileMarkers,
  aiCompletionProvider: "",
  aiCompletionModel: "",
  defaultLatexEngine: "tectonic" as DefaultLatexEngine,
  latexdiffMarkupStyle: "UNDERLINE" as LatexdiffMarkupStyle,
  latexdiffMathMarkup: "coarse" as LatexdiffMathMarkup,
  latexdiffFlatten: true,
  latexdiffExcludeTextcmd: "",
} as const;

type PrefKey = keyof typeof PREF_DEFAULTS;

export type PreferenceKey = Exclude<PrefKey, "vim" | "offline">;

export type PreferenceValues = { [K in PreferenceKey]: SettingsState[K] };

export const SECTION_SETTINGS = {
  general: {
    uiLocalePreference: "simpleafy.locale",
    spellcheck: "simpleafy.spellcheck",
    harper: "simpleafy.harper",
    grammarDialect: "simpleafy.harper.dialect",
    dictionaryLocale: "simpleafy.dictionary.locale",
    showRegionalism: "simpleafy.harper.regionalism",
    showWordChoice: "simpleafy.harper.wordchoice",
    harperDisabledRules: "simpleafy.harper.disabledRules",
    harperEnabledRules: "simpleafy.harper.enabledRules",
    offline: null,
  },
  appearance: {
    editorKeymap: "simpleafy.editor.keymap",
    vim: "simpleafy.vim",
    editorTabSize: "simpleafy.editor.tabSize",
    editorLineWrap: "simpleafy.editor.lineWrap",
    editorLineHeight: "simpleafy.editor.lineHeight",
    editorCustomLineHeight: "simpleafy.editor.lineHeightCustom",
    editorLetterSpacing: "simpleafy.editor.letterSpacing",
    editorCustomLetterSpacing: "simpleafy.editor.letterSpacingCustom",
    editorCursorWidth: "simpleafy.editor.cursorWidth",
    editorCursorHeight: "simpleafy.editor.cursorHeight",
    editorCursorColorLight: "simpleafy.editor.cursorColor.light",
    editorCursorColorDark: "simpleafy.editor.cursorColor.dark",
    editorAutocomplete: "simpleafy.editor.autocomplete",
    editorAutoCloseBrackets: "simpleafy.editor.closeBrackets",
    editorAutoCloseMath: "simpleafy.editor.closeMath",
    editorGroupScripts: "simpleafy.editor.groupScripts",
    editorScriptOperators: "simpleafy.editor.scriptOperators",
    editorAutoCloseEnvironments: "simpleafy.editor.closeEnvironments",
    editorGhostCompletion: "simpleafy.editor.ghostCompletion",
    editorCursorBlinking: "simpleafy.editor.cursorBlinking",
    editorHighlightCurrentLine: "simpleafy.editor.highlightCurrentLine",
    editorStickyScroll: "simpleafy.editor.stickyScroll",
    editorMathPreview: "simpleafy.editor.mathPreview",
    fileMoveReferences: "simpleafy.editor.fileMoveReferences",
    zenFullScreen: "simpleafy.zen.fullScreen",
    zenShowPdfOnCompile: "simpleafy.zen.showPdfOnCompile",
    terminalFontSize: "simpleafy.terminal.fontSize",
    terminalFontFamily: "simpleafy.terminal.fontFamily",
    terminalFontWeight: "simpleafy.terminal.fontWeight",
    terminalFontWeightBold: "simpleafy.terminal.fontWeightBold",
    terminalCursorStyle: "simpleafy.terminal.cursorStyle",
    terminalCursorBlink: "simpleafy.terminal.cursorBlink",
    terminalStartWithProject: "simpleafy.terminal.startWithProject",
    terminalColorTheme: "simpleafy.terminal.colorTheme",
    terminalBackground: "simpleafy.terminal.background",
    terminalForeground: "simpleafy.terminal.foreground",
    terminalCursorColor: "simpleafy.terminal.cursorColor",
    terminalShell: "simpleafy.terminal.shell",
    terminalShellPath: "simpleafy.terminal.shellPath",
    terminalOpenWith: "simpleafy.terminal.openWith",
    terminalShiftEnter: "simpleafy.terminal.shiftEnter",
    terminalCopyOnSelect: "simpleafy.terminal.copyOnSelect",
    terminalOptionIsMeta: "simpleafy.terminal.optionIsMeta",
    terminalScrollback: "simpleafy.terminal.scrollback",
    terminalConfirmClose: "simpleafy.terminal.confirmClose",
    editorFontSize: "simpleafy.fontSize",
    appFontSize: "simpleafy.appFontSize",
    appZoom: APP_ZOOM_STORAGE_KEY,
    appFontFamily: "simpleafy.appFont",
    editorFontFamily: "simpleafy.editorFont",
    editorCjkFontFamily: "simpleafy.editor.cjkFont",
    editorUsesAppFont: "simpleafy.editor.useAppFont",
    editorThemeLight: "simpleafy.editorTheme.light",
    editorThemeDark: "simpleafy.editorTheme.dark",
    editorColors: "simpleafy.editor.colors",
    pdfDarkMode: PDF_DARK_MODE_STORAGE_KEY,
    htmlDarkMode: HTML_DARK_MODE_STORAGE_KEY,
    hiddenFilePatterns: "simpleafy.fileTree.hiddenPatterns",
    defaultView: "simpleafy.defaultView",
    openInTree: "simpleafy.openInTree",
    hoverPreview: "simpleafy.hoverPreview",
    accentColor: "simpleafy.accent",
    appThemeLight: THEME_PRESET_STORAGE_KEYS.light,
    appThemeDark: THEME_PRESET_STORAGE_KEYS.dark,
    dockPlacement: "simpleafy.dockPlacement",
    bgPattern: "simpleafy.bgPattern",
    appIcon: "simpleafy.appIcon",
    homeProjectLayout: "simpleafy.library.projectLayout",
    fileMarkers: "simpleafy.fileTree.markers",
  },
  ai: {
    aiCompletionProvider: "simpleafy.aiCompletion.provider",
    aiCompletionModel: "simpleafy.aiCompletion.model",
  },
  engine: {
    defaultLatexEngine: "simpleafy.defaultLatexEngine",
    latexdiffMarkupStyle: "simpleafy.latexdiff.markupStyle",
    latexdiffMathMarkup: "simpleafy.latexdiff.mathMarkup",
    latexdiffFlatten: "simpleafy.latexdiff.flatten",
    latexdiffExcludeTextcmd: "simpleafy.latexdiff.excludeTextcmd",
  },
  snippets: {
    snippetsInList: "simpleafy.snippets.list",
    snippetsTab: "simpleafy.snippets.tab",
    snippetsAuto: "simpleafy.snippets.auto",
    snippetsHint: "simpleafy.snippets.hint",
  },
} satisfies Record<string, Partial<Record<PrefKey, string | null>>>;

export type SettingsSection = keyof typeof SECTION_SETTINGS;

const PDF_DARK_MODE_STORED: Readonly<Record<PdfDarkMode, string>> = { off: "0", on: "1", follow: "follow" };

function storedDarkMode(key: string, fallback: PdfDarkMode): PdfDarkMode {
  const stored = ls(key, PDF_DARK_MODE_STORED[fallback]);
  if (stored === "1" || stored === "on") return "on";
  return stored === "follow" ? "follow" : "off";
}

function storedPdfDarkMode(): PdfDarkMode {
  return storedDarkMode(PDF_DARK_MODE_STORAGE_KEY, "off");
}

function storedHtmlDarkMode(): PdfDarkMode {
  return storedDarkMode(HTML_DARK_MODE_STORAGE_KEY, "follow");
}


function sectionEntries(section: SettingsSection): [PrefKey, string | null][] {
  return Object.entries(SECTION_SETTINGS[section]) as [PrefKey, string | null][];
}

export function storedDefault(value: unknown): string {
  if (typeof value === "boolean") return value ? "1" : "0";
  return typeof value === "string" ? value : JSON.stringify(value);
}

function restoreSection(section: SettingsSection): Partial<SettingsState> {
  const restored: Record<string, unknown> = {};
  for (const [key, storageKey] of sectionEntries(section)) {
    const value = PREF_DEFAULTS[key];
    if (storageKey) saveLs(storageKey, storedDefault(value));
    if (Array.isArray(value)) restored[key] = [...value];
    else restored[key] = isPlainObject(value) ? { ...value } : value;
  }
  return restored as Partial<SettingsState>;
}

export function sectionDiffersFromDefaults(
  section: SettingsSection,
  state: Readonly<Record<PrefKey, unknown>>,
): boolean {
  return sectionEntries(section).some(([key]) => {
    const value: unknown = PREF_DEFAULTS[key];
    const current = state[key];
    if (Array.isArray(value) && Array.isArray(current)) {
      return (
        value.length !== current.length ||
        value.some((item) => !current.includes(item))
      );
    }
    if (isPlainObject(value) && isPlainObject(current)) {
      return JSON.stringify(current) !== JSON.stringify(value);
    }
    return !Object.is(current, value);
  });
}

function seedCustomLineHeight(storageKey: string, seed: () => number): number | null {
  if (ls(storageKey, "") !== "") return null;
  const seeded = seed();
  saveLs(storageKey, String(seeded));
  return seeded;
}


const RETIRED_KEYS = [
  "simpleafy.webBrowser",
  "simpleafy.browser.homePage",
  "simpleafy.browser.searchEngine",
  "simpleafy.liveCollaboration",
] as const;

function migrateStoredSettings(): void {
  for (const key of RETIRED_KEYS) removeKey(key);
  for (const key of ["simpleafy.appFont", "simpleafy.editorFont", "simpleafy.editor.cjkFont"]) {
    if (ls(key, "").includes(",")) saveLs(key, readFontFamilySetting(key));
  }
  if (readEditorKeymap() === "vim" && ls("simpleafy.editor.keymap", "") !== "vim") saveLs("simpleafy.editor.keymap", "vim");
}

migrateStoredSettings();

const settingsState: StateCreator<SettingsState> = (set, get) => ({
  editorKeymap: readEditorKeymap(),
  setEditorKeymap: (v) => {
    saveLs("simpleafy.editor.keymap", v);
    saveLs("simpleafy.vim", v === "vim" ? "1" : "0");
    set({ editorKeymap: v, vim: v === "vim" });
  },
  vim: readEditorKeymap() === "vim",
  toggleVim: () => get().setEditorKeymap(get().vim ? "default" : "vim"),
  editorTabSize: readEditorTabSize(),
  setEditorTabSize: (v) => {
    const size = EDITOR_TAB_SIZES.includes(v) ? v : PREF_DEFAULTS.editorTabSize;
    saveLs("simpleafy.editor.tabSize", String(size));
    set({ editorTabSize: size });
  },
  editorLineWrap: ls("simpleafy.editor.lineWrap", "1") !== "0",
  setEditorLineWrap: (v) => {
    saveLs("simpleafy.editor.lineWrap", v ? "1" : "0");
    set({ editorLineWrap: v });
  },
  editorLineHeight: readEditorLineHeight(),
  setEditorLineHeight: (v) => {
    const choice = EDITOR_LINE_HEIGHT_OPTIONS.includes(v) ? v : PREF_DEFAULTS.editorLineHeight;
    const previous = get().editorLineHeight;
    saveLs("simpleafy.editor.lineHeight", choice);
    const seeded =
      choice === "custom" && previous !== "custom"
        ? seedCustomLineHeight("simpleafy.editor.lineHeightCustom", () => EDITOR_LINE_HEIGHTS[previous])
        : null;
    set(seeded === null ? { editorLineHeight: choice } : { editorLineHeight: choice, editorCustomLineHeight: seeded });
  },
  editorCustomLineHeight: readEditorCustomLineHeight(),
  setEditorCustomLineHeight: (v) => {
    const value = clampEditorLineHeight(v);
    saveLs("simpleafy.editor.lineHeightCustom", String(value));
    set({ editorCustomLineHeight: value });
  },
  editorLetterSpacing: readEditorLetterSpacing(),
  setEditorLetterSpacing: (v) => {
    const choice = EDITOR_LETTER_SPACING_OPTIONS.includes(v) ? v : PREF_DEFAULTS.editorLetterSpacing;
    const previous = get().editorLetterSpacing;
    saveLs("simpleafy.editor.letterSpacing", choice);
    if (choice === "custom" && previous !== "custom" && ls("simpleafy.editor.letterSpacingCustom", "") === "") {
      const seeded = EDITOR_LETTER_SPACINGS[previous];
      saveLs("simpleafy.editor.letterSpacingCustom", String(seeded));
      set({ editorLetterSpacing: choice, editorCustomLetterSpacing: seeded });
      return;
    }
    set({ editorLetterSpacing: choice });
  },
  editorCustomLetterSpacing: readEditorCustomLetterSpacing(),
  setEditorCustomLetterSpacing: (v) => {
    const value = clampEditorLetterSpacing(v);
    saveLs("simpleafy.editor.letterSpacingCustom", String(value));
    set({ editorCustomLetterSpacing: value });
  },
  editorCursorWidth: readChoice(
    "simpleafy.editor.cursorWidth",
    EDITOR_CURSOR_WIDTHS,
    PREF_DEFAULTS.editorCursorWidth,
  ),
  setEditorCursorWidth: (v) => {
    const width = EDITOR_CURSOR_WIDTHS.includes(v) ? v : PREF_DEFAULTS.editorCursorWidth;
    saveLs("simpleafy.editor.cursorWidth", String(width));
    set({ editorCursorWidth: width });
  },
  editorCursorHeight: readEditorCursorHeight(),
  setEditorCursorHeight: (v) => {
    const height = EDITOR_CURSOR_HEIGHTS.includes(v) ? v : PREF_DEFAULTS.editorCursorHeight;
    saveLs("simpleafy.editor.cursorHeight", height);
    set({ editorCursorHeight: height });
  },
  editorCursorColorLight: readHexColor(ls("simpleafy.editor.cursorColor.light", ""), ""),
  editorCursorColorDark: readHexColor(ls("simpleafy.editor.cursorColor.dark", ""), ""),
  setEditorCursorColor: (surface, v) => {
    const color = readHexColor(v, "");
    saveLs(`simpleafy.editor.cursorColor.${surface}`, color);
    set(surface === "light" ? { editorCursorColorLight: color } : { editorCursorColorDark: color });
  },
  editorAutocomplete: ls("simpleafy.editor.autocomplete", "1") !== "0",
  setEditorAutocomplete: (v) => {
    saveLs("simpleafy.editor.autocomplete", v ? "1" : "0");
    set({ editorAutocomplete: v });
  },
  editorAutoCloseBrackets: ls("simpleafy.editor.closeBrackets", "1") !== "0",
  setEditorAutoCloseBrackets: (v) => {
    saveLs("simpleafy.editor.closeBrackets", v ? "1" : "0");
    set({ editorAutoCloseBrackets: v });
  },
  editorAutoCloseMath: ls("simpleafy.editor.closeMath", "1") !== "0",
  setEditorAutoCloseMath: (v) => {
    saveLs("simpleafy.editor.closeMath", v ? "1" : "0");
    set({ editorAutoCloseMath: v });
  },
  editorGroupScripts: ls("simpleafy.editor.groupScripts", "1") !== "0",
  setEditorGroupScripts: (v) => {
    saveLs("simpleafy.editor.groupScripts", v ? "1" : "0");
    set({ editorGroupScripts: v });
  },
  editorScriptOperators: ls("simpleafy.editor.scriptOperators", "0") === "1",
  setEditorScriptOperators: (v) => {
    saveLs("simpleafy.editor.scriptOperators", v ? "1" : "0");
    set({ editorScriptOperators: v });
  },
  editorAutoCloseEnvironments:
    ls("simpleafy.editor.closeEnvironments", "1") !== "0",
  setEditorAutoCloseEnvironments: (v) => {
    saveLs("simpleafy.editor.closeEnvironments", v ? "1" : "0");
    set({ editorAutoCloseEnvironments: v });
  },
  editorGhostCompletion: ls("simpleafy.editor.ghostCompletion", "1") !== "0",
  setEditorGhostCompletion: (v) => {
    saveLs("simpleafy.editor.ghostCompletion", v ? "1" : "0");
    set({ editorGhostCompletion: v });
  },
  snippetsInList: ls("simpleafy.snippets.list", "1") !== "0",
  setSnippetsInList: (v) => {
    saveLs("simpleafy.snippets.list", v ? "1" : "0");
    set({ snippetsInList: v });
  },
  snippetsTab: ls("simpleafy.snippets.tab", "1") !== "0",
  setSnippetsTab: (v) => {
    saveLs("simpleafy.snippets.tab", v ? "1" : "0");
    set({ snippetsTab: v });
  },
  snippetsAuto: ls("simpleafy.snippets.auto", "1") !== "0",
  setSnippetsAuto: (v) => {
    saveLs("simpleafy.snippets.auto", v ? "1" : "0");
    set({ snippetsAuto: v });
  },
  snippetsHint: ls("simpleafy.snippets.hint", "1") !== "0",
  setSnippetsHint: (v) => {
    saveLs("simpleafy.snippets.hint", v ? "1" : "0");
    set({ snippetsHint: v });
  },
  snippetAutoNoteShown: ls("simpleafy.snippets.autoNote", "0") === "1",
  setSnippetAutoNoteShown: (v) => {
    saveLs("simpleafy.snippets.autoNote", v ? "1" : "0");
    set({ snippetAutoNoteShown: v });
  },
  snippetFastMathTipShown: ls("simpleafy.snippets.fastMathTip", "0") === "1",
  setSnippetFastMathTipShown: (v) => {
    saveLs("simpleafy.snippets.fastMathTip", v ? "1" : "0");
    set({ snippetFastMathTipShown: v });
  },
  zenFullScreen: ls("simpleafy.zen.fullScreen", "1") !== "0",
  setZenFullScreen: (v) => {
    saveLs("simpleafy.zen.fullScreen", v ? "1" : "0");
    set({ zenFullScreen: v });
  },
  zenShowPdfOnCompile: ls("simpleafy.zen.showPdfOnCompile", "1") !== "0",
  setZenShowPdfOnCompile: (v) => {
    saveLs("simpleafy.zen.showPdfOnCompile", v ? "1" : "0");
    set({ zenShowPdfOnCompile: v });
  },
  editorStickyScroll: ls("simpleafy.editor.stickyScroll", "1") !== "0",
  setEditorStickyScroll: (v) => {
    saveLs("simpleafy.editor.stickyScroll", v ? "1" : "0");
    set({ editorStickyScroll: v });
  },
  editorCursorBlinking: readEditorCursorBlinking(),
  setEditorCursorBlinking: (v) => {
    const blinking = EDITOR_CURSOR_BLINKING.includes(v) ? v : PREF_DEFAULTS.editorCursorBlinking;
    saveLs("simpleafy.editor.cursorBlinking", blinking);
    set({ editorCursorBlinking: blinking });
  },
  editorHighlightCurrentLine: ls("simpleafy.editor.highlightCurrentLine", "1") !== "0",
  setEditorHighlightCurrentLine: (v) => {
    saveLs("simpleafy.editor.highlightCurrentLine", v ? "1" : "0");
    set({ editorHighlightCurrentLine: v });
  },
  editorMathPreview: ls("simpleafy.editor.mathPreview", "1") !== "0",
  setEditorMathPreview: (v) => {
    saveLs("simpleafy.editor.mathPreview", v ? "1" : "0");
    set({ editorMathPreview: v });
  },
  fileMoveReferences: readFileMoveReferences(),
  setFileMoveReferences: (v) => {
    saveLs("simpleafy.editor.fileMoveReferences", v);
    set({ fileMoveReferences: v });
  },
  spellcheck: ls("simpleafy.spellcheck", "1") !== "0",
  toggleSpellcheck: () => {
    const spellcheck = !get().spellcheck;
    saveLs("simpleafy.spellcheck", spellcheck ? "1" : "0");
    set({ spellcheck });
    notifyProofreadingSettingsChanged("spellcheck", get());
  },
  harper: ls("simpleafy.harper", "1") !== "0",
  setHarper: (v) => {
    saveLs("simpleafy.harper", v ? "1" : "0");
    set({ harper: v });
    notifyProofreadingSettingsChanged("harper", get());
  },
  grammarDialect: readGrammarDialect(
    ls("simpleafy.harper.dialect", "american"),
  ),
  setGrammarDialect: (v) => {
    const dialect = readGrammarDialect(v);
    saveLs("simpleafy.harper.dialect", dialect);
    set({ grammarDialect: dialect });
    notifyProofreadingSettingsChanged("grammarDialect", get());
  },
  uiLocalePreference: (() => {
    const raw = ls("simpleafy.locale", "system");
    return isLocalePreference(raw) ? raw : PREF_DEFAULTS.uiLocalePreference;
  })(),
  setUiLocalePreference: (v) => {
    saveLs("simpleafy.locale", v);
    set({ uiLocalePreference: v });
    void changeLocalePreference(v);
  },
  dictionaryLocale: readDictionaryLocale(
    ls("simpleafy.dictionary.locale", DEFAULT_DICTIONARY_LOCALE),
  ),
  setDictionaryLocale: (v) => {
    const locale = readDictionaryLocale(v);
    saveLs("simpleafy.dictionary.locale", locale);
    set({ dictionaryLocale: locale });
    notifyProofreadingSettingsChanged("dictionaryLocale", get());
  },
  showRegionalism: ls("simpleafy.harper.regionalism", "1") !== "0",
  setShowRegionalism: (v) => {
    saveLs("simpleafy.harper.regionalism", v ? "1" : "0");
    set({ showRegionalism: v });
    notifyProofreadingSettingsChanged("regionalism", get());
  },
  showWordChoice: ls("simpleafy.harper.wordchoice", "1") !== "0",
  setShowWordChoice: (v) => {
    saveLs("simpleafy.harper.wordchoice", v ? "1" : "0");
    set({ showWordChoice: v });
    notifyProofreadingSettingsChanged("wordChoice", get());
  },
  harperDisabledRules: readLintRuleNames(
    ls("simpleafy.harper.disabledRules", "[]"),
  ),
  setHarperDisabledRules: (v) => {
    const harperDisabledRules = sanitizeLintRuleNames(v);
    const stillDisabled = new Set(harperDisabledRules);
    for (const rule of get().harperDisabledRules) {
      if (!stillDisabled.has(rule)) forgetRuleSuppressedHere(rule);
    }
    saveLs(
      "simpleafy.harper.disabledRules",
      JSON.stringify(harperDisabledRules),
    );
    set({ harperDisabledRules });
    notifyProofreadingSettingsChanged("harperDisabledRules", get());
  },
  disableHarperRule: (rule) => {
    get().setHarperDisabledRules([...get().harperDisabledRules, rule]);
  },
  harperEnabledRules: readLintRuleNames(
    ls("simpleafy.harper.enabledRules", "[]"),
  ),
  setHarperEnabledRules: (v) => {
    const harperEnabledRules = sanitizeLintRuleNames(v);
    saveLs(
      "simpleafy.harper.enabledRules",
      JSON.stringify(harperEnabledRules),
    );
    set({ harperEnabledRules });
    notifyProofreadingSettingsChanged("harperEnabledRules", get());
  },
  enableHarperRule: (rule) => {
    get().setHarperDisabledRules(
      get().harperDisabledRules.filter((candidate) => candidate !== rule),
    );
  },
  offline: false,
  setOffline: (v) => set({ offline: v }),
  paletteOpen: false,
  setPaletteOpen: (v) => set({ paletteOpen: v }),
  newProjectOpen: false,
  setNewProjectOpen: (v) => set({ newProjectOpen: v }),
  wordCountOpen: false,
  setWordCountOpen: (v) => set({ wordCountOpen: v }),
  versioningOpen: false,
  openVersioning: () => set({ versioningOpen: true }),
  closeVersioning: () => set({ versioningOpen: false }),
  checkpointsRevision: 0,
  bumpCheckpointsRevision: () =>
    set((state) => ({ checkpointsRevision: state.checkpointsRevision + 1 })),
  checkpointPublishingProjectId: null,
  setCheckpointPublishingProjectId: (projectId) =>
    set({ checkpointPublishingProjectId: projectId }),
  searchOpen: false,
  searchInitialQuery: null,
  setSearchOpen: (v, query) => set({ searchOpen: v, searchInitialQuery: v ? (query ?? null) : null }),
  settingsOpen: false,
  setSettingsOpen: (v) => set(v ? { settingsOpen: true } : { settingsOpen: false, settingsInitialSection: null }),
  settingsInitialSection: null,
  setSettingsInitialSection: (v) =>
    set({ settingsInitialSection: v === null || SETTINGS_SECTIONS.has(v) ? v : "general" }),
  settingsLastSection: "general",
  rememberSettingsSection: (section) => {
    if (get().settingsLastSection !== section) set({ settingsLastSection: section });
  },
  settingsLastTabs: {},
  rememberSettingsTab: (section, tab) => {
    const tabs = get().settingsLastTabs;
    if (tabs[section] !== tab) set({ settingsLastTabs: { ...tabs, [section]: tab } });
  },
  settingsInitialAppearanceTab: null,
  setSettingsInitialAppearanceTab: (v) => set({ settingsInitialAppearanceTab: v }),
  openSettingsAt: (section, appearanceTab = null) => {
    get().setSettingsInitialSection(section);
    set({ settingsInitialAppearanceTab: appearanceTab, settingsOpen: true });
  },
  settingsScrollTarget: null,
  setSettingsScrollTarget: (v) => set({ settingsScrollTarget: v }),
  viewMode: "editor",
  setViewMode: (v) => set({ viewMode: v, workspaceHidden: false }),
  revealEditor: () => {
    const s = get();
    const needsEditor = s.viewMode === "pdf";
    if (s.workspaceHidden || needsEditor) {
      set({ workspaceHidden: false, viewMode: needsEditor ? "split" : s.viewMode });
    }
  },
  workspaceHidden: false,
  defaultView: readDefaultView(ls("simpleafy.defaultView", "editor-only")),
  setDefaultView: (v) => {
    saveLs("simpleafy.defaultView", v);
    set({ defaultView: v });
  },
  hoverPreview: ls("simpleafy.hoverPreview", "1") === "1",
  setHoverPreview: (v) => {
    saveLs("simpleafy.hoverPreview", v ? "1" : "0");
    set({ hoverPreview: v });
  },
  chatFloating: ls("simpleafy.ai.floating", "0") === "1",
  setChatFloating: (v) => {
    saveLs("simpleafy.ai.floating", v ? "1" : "0");
    set({ chatFloating: v });
  },
  aiComposerHeight: readNumberInRange(ls("simpleafy.ai.composerHeight", "56"), 56, 56, 2000),
  setAiComposerHeight: (v) => {
    const value = Number.isFinite(v) ? Math.round(Math.min(2000, Math.max(56, v))) : 56;
    saveLs("simpleafy.ai.composerHeight", String(value));
    set({ aiComposerHeight: value });
  },
  terminalOpen: false,
  setTerminalOpen: (v) => {
    set({ terminalOpen: v });
  },
  assistantOpen: false,
  setAssistantOpen: (v) => {
    set(v ? { assistantOpen: true } : { assistantOpen: false, workspaceHidden: false });
  },
  closeDocks: () => {
    set({ terminalOpen: false });
  },
  terminalFontSize: readNumberInRange(
    ls("simpleafy.terminal.fontSize", "14"),
    14,
    8,
    32,
  ),
  setTerminalFontSize: (v) => {
    const value = readNumberInRange(v, 14, 8, 32);
    saveLs("simpleafy.terminal.fontSize", String(value));
    set({ terminalFontSize: value });
  },
  terminalFontFamily: ls(
    "simpleafy.terminal.fontFamily",
    DEFAULT_TERMINAL_FONT_FAMILY,
  ),
  setTerminalFontFamily: (v) => {
    const value = v.trim() || DEFAULT_TERMINAL_FONT_FAMILY;
    saveLs("simpleafy.terminal.fontFamily", value);
    set({ terminalFontFamily: value });
  },
  terminalFontWeight: readNumberInRange(
    ls("simpleafy.terminal.fontWeight", "500"),
    500,
    100,
    900,
  ),
  setTerminalFontWeight: (v) => {
    const value = readNumberInRange(v, 500, 100, 900);
    saveLs("simpleafy.terminal.fontWeight", String(value));
    set({ terminalFontWeight: value });
  },
  terminalFontWeightBold: readNumberInRange(
    ls("simpleafy.terminal.fontWeightBold", "700"),
    700,
    100,
    900,
  ),
  setTerminalFontWeightBold: (v) => {
    const value = readNumberInRange(v, 700, 100, 900);
    saveLs("simpleafy.terminal.fontWeightBold", String(value));
    set({ terminalFontWeightBold: value });
  },
  terminalCursorStyle: readTerminalCursorStyle(
    ls("simpleafy.terminal.cursorStyle", "block"),
  ),
  setTerminalCursorStyle: (v) => {
    const value = readTerminalCursorStyle(v);
    saveLs("simpleafy.terminal.cursorStyle", value);
    set({ terminalCursorStyle: value });
  },
  terminalCursorBlink: ls("simpleafy.terminal.cursorBlink", "1") !== "0",
  setTerminalCursorBlink: (v) => {
    saveLs("simpleafy.terminal.cursorBlink", v ? "1" : "0");
    set({ terminalCursorBlink: v });
  },
  terminalStartWithProject: ls("simpleafy.terminal.startWithProject", "1") !== "0",
  setTerminalStartWithProject: (v) => {
    saveLs("simpleafy.terminal.startWithProject", v ? "1" : "0");
    set({ terminalStartWithProject: v });
  },
  terminalColorTheme: readTerminalColorTheme(
    ls("simpleafy.terminal.colorTheme", "system"),
  ),
  setTerminalColorTheme: (v) => {
    const terminalColorTheme = readTerminalColorTheme(v);
    const colors = TERMINAL_COLOR_THEMES[terminalColorTheme].colors;
    saveLs("simpleafy.terminal.colorTheme", terminalColorTheme);
    saveLs("simpleafy.terminal.background", colors.background);
    saveLs("simpleafy.terminal.foreground", colors.foreground);
    saveLs("simpleafy.terminal.cursorColor", colors.cursor);
    set({
      terminalColorTheme,
      terminalBackground: colors.background,
      terminalForeground: colors.foreground,
      terminalCursorColor: colors.cursor,
    });
  },
  terminalBackground: (() => {
    const theme = readTerminalColorTheme(
      ls("simpleafy.terminal.colorTheme", "system"),
    );
    const fallback = TERMINAL_COLOR_THEMES[theme].colors.background;
    return readHexColor(ls("simpleafy.terminal.background", fallback), fallback);
  })(),
  setTerminalBackground: (v) => {
    const value = readHexColor(v, get().terminalBackground);
    saveLs("simpleafy.terminal.background", value);
    set({ terminalBackground: value });
  },
  terminalForeground: (() => {
    const theme = readTerminalColorTheme(
      ls("simpleafy.terminal.colorTheme", "system"),
    );
    const fallback = TERMINAL_COLOR_THEMES[theme].colors.foreground;
    return readHexColor(ls("simpleafy.terminal.foreground", fallback), fallback);
  })(),
  setTerminalForeground: (v) => {
    const value = readHexColor(v, get().terminalForeground);
    saveLs("simpleafy.terminal.foreground", value);
    set({ terminalForeground: value });
  },
  terminalCursorColor: (() => {
    const theme = readTerminalColorTheme(
      ls("simpleafy.terminal.colorTheme", "system"),
    );
    const fallback = TERMINAL_COLOR_THEMES[theme].colors.cursor;
    return readHexColor(ls("simpleafy.terminal.cursorColor", fallback), fallback);
  })(),
  setTerminalCursorColor: (v) => {
    const value = readHexColor(v, get().terminalCursorColor);
    saveLs("simpleafy.terminal.cursorColor", value);
    set({ terminalCursorColor: value });
  },
  terminalShell: readTerminalShell(ls("simpleafy.terminal.shell", "auto")),
  setTerminalShell: (v) => {
    const value = readTerminalShell(v);
    saveLs("simpleafy.terminal.shell", value);
    set({ terminalShell: value });
  },
  terminalShellPath: readTerminalShellPath(ls("simpleafy.terminal.shellPath", "")),
  setTerminalShellPath: (v) => {
    const value = readTerminalShellPath(v);
    saveLs("simpleafy.terminal.shellPath", value);
    set({ terminalShellPath: value });
  },
  terminalOpenWith: readTerminalOpenWith(ls("simpleafy.terminal.openWith", "builtin")),
  setTerminalOpenWith: (v) => {
    const value = readTerminalOpenWith(v);
    saveLs("simpleafy.terminal.openWith", value);
    set({ terminalOpenWith: value });
  },
  terminalShiftEnter: readTerminalShiftEnter(ls("simpleafy.terminal.shiftEnter", "newline")),
  setTerminalShiftEnter: (v) => {
    const value = readTerminalShiftEnter(v);
    saveLs("simpleafy.terminal.shiftEnter", value);
    set({ terminalShiftEnter: value });
  },
  terminalCopyOnSelect: ls("simpleafy.terminal.copyOnSelect", "0") === "1",
  setTerminalCopyOnSelect: (v) => {
    saveLs("simpleafy.terminal.copyOnSelect", v ? "1" : "0");
    set({ terminalCopyOnSelect: v });
  },
  terminalOptionIsMeta: ls("simpleafy.terminal.optionIsMeta", "0") === "1",
  setTerminalOptionIsMeta: (v) => {
    saveLs("simpleafy.terminal.optionIsMeta", v ? "1" : "0");
    set({ terminalOptionIsMeta: v });
  },
  terminalScrollback: readTerminalScrollback(ls("simpleafy.terminal.scrollback", "5000")),
  setTerminalScrollback: (v) => {
    const value = readTerminalScrollback(v);
    saveLs("simpleafy.terminal.scrollback", String(value));
    set({ terminalScrollback: value });
  },
  terminalConfirmClose: ls("simpleafy.terminal.confirmClose", "1") !== "0",
  setTerminalConfirmClose: (v) => {
    saveLs("simpleafy.terminal.confirmClose", v ? "1" : "0");
    set({ terminalConfirmClose: v });
  },
  openInTree: ls("simpleafy.openInTree", "1") !== "0",
  setOpenInTree: (v) => {
    saveLs("simpleafy.openInTree", v ? "1" : "0");
    set({ openInTree: v });
  },
  editorFontSize: clampEditorFontSize(Number(ls("simpleafy.fontSize", "13")) || 13),
  setEditorFontSize: (v) => {
    const size = clampEditorFontSize(v);
    saveLs("simpleafy.fontSize", String(size));
    set({ editorFontSize: size });
  },
  appFontSize: Number(ls("simpleafy.appFontSize", "16")) || 16,
  setAppFontSize: (v) => {
    saveLs("simpleafy.appFontSize", String(v));
    set({ appFontSize: v });
  },
  appZoom: storedAppZoom(),
  setAppZoom: (v) => {
    const level = appZoomLevel(v);
    saveLs(APP_ZOOM_STORAGE_KEY, String(level));
    set({ appZoom: level });
  },
  editorUsesAppFont: ls("simpleafy.editor.useAppFont", "0") === "1",
  setEditorUsesAppFont: (v) => {
    saveLs("simpleafy.editor.useAppFont", v ? "1" : "0");
    set({ editorUsesAppFont: v });
  },
  appFontFamily: readFontFamilySetting("simpleafy.appFont"),
  setAppFontFamily: (v) => {
    const family = withoutControlCharacters(v);
    saveLs("simpleafy.appFont", family);
    set({ appFontFamily: family });
  },
  editorFontFamily: readFontFamilySetting("simpleafy.editorFont"),
  setEditorFontFamily: (v) => {
    const family = withoutControlCharacters(v);
    saveLs("simpleafy.editorFont", family);
    set({ editorFontFamily: family });
  },
  editorCjkFontFamily: readFontFamilySetting("simpleafy.editor.cjkFont"),
  setEditorCjkFontFamily: (v) => {
    const family = withoutControlCharacters(v);
    saveLs("simpleafy.editor.cjkFont", family);
    set({ editorCjkFontFamily: family });
  },
  editorThemeLight: readEditorTheme(ls("simpleafy.editorTheme.light", ls("simpleafy.editorTheme", "system"))),
  editorThemeDark: readEditorTheme(ls("simpleafy.editorTheme.dark", ls("simpleafy.editorTheme", "system"))),
  setEditorTheme: (mode, v) => {
    const theme = readEditorTheme(v);
    if (mode === "light") {
      saveLs("simpleafy.editorTheme.light", theme);
      set({ editorThemeLight: theme });
    } else {
      saveLs("simpleafy.editorTheme.dark", theme);
      set({ editorThemeDark: theme });
    }
  },
  editorColors: readEditorColors(ls("simpleafy.editor.colors", "{}")),
  setEditorColor: (key, id, color) => {
    const overrides = { ...get().editorColors[key] };
    const normalized = normalizeEditorColor(color);
    if (normalized) overrides[id] = normalized;
    else delete overrides[id];
    const editorColors = validateEditorColors({ ...get().editorColors, [key]: overrides });
    saveLs("simpleafy.editor.colors", JSON.stringify(editorColors));
    set({ editorColors });
  },
  resetEditorColors: (key) => {
    const editorColors = { ...get().editorColors };
    delete editorColors[key];
    saveLs("simpleafy.editor.colors", JSON.stringify(editorColors));
    set({ editorColors });
  },
  importEditorThemes: (exported) => {
    get().setEditorTheme("light", exported.themes.light);
    get().setEditorTheme("dark", exported.themes.dark);
    const editorColors = validateEditorColors({ ...get().editorColors, ...exported.colors });
    saveLs("simpleafy.editor.colors", JSON.stringify(editorColors));
    set({ editorColors });
  },
  pdfDarkMode: storedPdfDarkMode(),
  setPdfDarkMode: (v) => {
    saveLs(PDF_DARK_MODE_STORAGE_KEY, PDF_DARK_MODE_STORED[v]);
    set({ pdfDarkMode: v });
  },
  htmlDarkMode: storedHtmlDarkMode(),
  setHtmlDarkMode: (v) => {
    saveLs(HTML_DARK_MODE_STORAGE_KEY, PDF_DARK_MODE_STORED[v]);
    set({ htmlDarkMode: v });
  },
  hiddenFilePatterns: readHiddenFilePatterns(
    ls("simpleafy.fileTree.hiddenPatterns", JSON.stringify(DEFAULT_HIDDEN_FILE_PATTERNS)),
  ),
  addHiddenFilePattern: (rawPattern) => {
    const pattern = rawPattern.trim();
    if (!pattern) return;
    set((state) => {
      if (state.hiddenFilePatterns.includes(pattern)) return state;
      const hiddenFilePatterns = [...state.hiddenFilePatterns, pattern];
      saveLs("simpleafy.fileTree.hiddenPatterns", JSON.stringify(hiddenFilePatterns));
      return { hiddenFilePatterns };
    });
  },
  removeHiddenFilePattern: (pattern) => {
    set((state) => {
      const hiddenFilePatterns = state.hiddenFilePatterns.filter(
        (candidate) => candidate !== pattern,
      );
      saveLs("simpleafy.fileTree.hiddenPatterns", JSON.stringify(hiddenFilePatterns));
      return { hiddenFilePatterns };
    });
  },
  accentColor: ls("simpleafy.accent", ""),
  setAccentColor: (v) => {
    saveLs("simpleafy.accent", v);
    set({ accentColor: v });
  },
  appThemeLight: readThemePresetId("light"),
  appThemeDark: readThemePresetId("dark"),
  setAppTheme: (mode, id) => {
    const preset = findThemePreset(mode, id).id;
    saveLs(THEME_PRESET_STORAGE_KEYS[mode], preset);
    set(mode === "light" ? { appThemeLight: preset } : { appThemeDark: preset });
  },
  dockPlacement: (ls("simpleafy.dockPlacement", "left") as DockPlacement) || "left",
  setDockPlacement: (v) => {
    saveLs("simpleafy.dockPlacement", v);
    set({ dockPlacement: v });
  },
  bgPattern: (ls("simpleafy.bgPattern", "dots") as BackgroundPattern) || "dots",
  setBgPattern: (v) => {
    saveLs("simpleafy.bgPattern", v);
    set({ bgPattern: v });
  },
  appIcon: readAppIcon(ls("simpleafy.appIcon", "classic")),
  setAppIcon: (v) => {
    const icon = readAppIcon(v);
    saveLs("simpleafy.appIcon", icon);
    set({ appIcon: icon });
  },
  homeProjectLayout:
    ls("simpleafy.library.projectLayout", "grid") === "list" ? "list" : "grid",
  setHomeProjectLayout: (v) => {
    saveLs("simpleafy.library.projectLayout", v);
    set({ homeProjectLayout: v });
  },
  fileMarkers: ls("simpleafy.fileTree.markers", "icons") === "badges" ? "badges" : "icons",
  setFileMarkers: (v) => {
    saveLs("simpleafy.fileTree.markers", v);
    set({ fileMarkers: v });
  },
  aiCompletionProvider: ls("simpleafy.aiCompletion.provider", ""),
  aiCompletionModel: ls("simpleafy.aiCompletion.model", ""),
  setAiCompletionModel: (providerId, modelId) => {
    saveLs("simpleafy.aiCompletion.provider", providerId);
    saveLs("simpleafy.aiCompletion.model", modelId);
    set({ aiCompletionProvider: providerId, aiCompletionModel: modelId });
  },
  showTree: true,
  toggleTree: () => set((s) => ({ showTree: !s.showTree })),
  setShowTree: (v) => set({ showTree: v }),
  hotkeysOpen: false,
  setHotkeysOpen: (v) => set({ hotkeysOpen: v }),
  railTab: "files",
  setRailTab: (v) => set({ railTab: v }),
  setLayoutPreset: (preset) => {
    switch (preset) {
      case "editor-preview-ai":
        set({ viewMode: "split", assistantOpen: true, workspaceHidden: false });
        break;
      case "editor-preview":
        set({ viewMode: "split", assistantOpen: false, workspaceHidden: false });
        break;
      case "editor-ai":
        set({ viewMode: "editor", assistantOpen: true, workspaceHidden: false });
        break;
      case "preview-ai":
        set({ viewMode: "pdf", assistantOpen: true, workspaceHidden: false });
        break;
      case "editor-only":
        set({ viewMode: "editor", assistantOpen: false, workspaceHidden: false });
        break;
      case "preview-only":
        set({ viewMode: "pdf", assistantOpen: false, workspaceHidden: false });
        break;
      case "ai-only":
        set({ assistantOpen: true, workspaceHidden: true });
        break;
    }
  },
  defaultLatexEngine: readDefaultLatexEngine(ls("simpleafy.defaultLatexEngine", "tectonic")),
  setDefaultLatexEngine: (v) => {
    saveLs("simpleafy.defaultLatexEngine", v);
    set({ defaultLatexEngine: v });
  },
  latexdiffMarkupStyle: readLatexdiffMarkupStyle(ls("simpleafy.latexdiff.markupStyle", "UNDERLINE")),
  setLatexdiffMarkupStyle: (v) => {
    saveLs("simpleafy.latexdiff.markupStyle", v);
    set({ latexdiffMarkupStyle: v });
  },
  latexdiffMathMarkup: readLatexdiffMathMarkup(ls("simpleafy.latexdiff.mathMarkup", "coarse")),
  setLatexdiffMathMarkup: (v) => {
    saveLs("simpleafy.latexdiff.mathMarkup", v);
    set({ latexdiffMathMarkup: v });
  },
  latexdiffFlatten: ls("simpleafy.latexdiff.flatten", "true") !== "false",
  setLatexdiffFlatten: (v) => {
    saveLs("simpleafy.latexdiff.flatten", String(v));
    set({ latexdiffFlatten: v });
  },
  latexdiffExcludeTextcmd: ls("simpleafy.latexdiff.excludeTextcmd", ""),
  setLatexdiffExcludeTextcmd: (v) => {
    saveLs("simpleafy.latexdiff.excludeTextcmd", v);
    set({ latexdiffExcludeTextcmd: v });
  },
  resetGeneralPreferences: () => {
    get().setUiLocalePreference(PREF_DEFAULTS.uiLocalePreference);
    for (const rule of get().harperDisabledRules) {
      forgetRuleSuppressedHere(rule);
    }
    set(restoreSection("general"));
    notifyProofreadingSettingsChanged("reset", get());
  },
  resetAppearancePreferences: () => {
    set(restoreSection("appearance"));
  },
  resetAiPreferences: () => {
    set(restoreSection("ai"));
  },
  resetEnginePreferences: () => {
    set(restoreSection("engine"));
  },
  resetSnippetsPreferences: () => {
    set(restoreSection("snippets"));
  },
  resetToDefaults: () => {
    get().resetGeneralPreferences();
    get().resetAppearancePreferences();
    get().resetAiPreferences();
    get().resetEnginePreferences();
    get().resetSnippetsPreferences();
    set({ terminalOpen: false });
  },
});

export const useSettingsStore = create<SettingsState>(settingsState);

const SYNCED_SETTINGS: Readonly<Record<string, string | null>> = Object.assign(
  { snippetAutoNoteShown: "simpleafy.snippets.autoNote", snippetFastMathTipShown: "simpleafy.snippets.fastMathTip" },
  ...Object.values(SECTION_SETTINGS),
);

const PROOFREADING_SETTINGS: readonly PrefKey[] = [
  "spellcheck",
  "harper",
  "grammarDialect",
  "dictionaryLocale",
  "showRegionalism",
  "showWordChoice",
  "harperDisabledRules",
  "harperEnabledRules",
];

function applyStoredSettings(): void {
  const current = useSettingsStore.getState();
  const stored = settingsState(() => undefined, useSettingsStore.getState, useSettingsStore);
  const changed: Partial<Record<keyof SettingsState, unknown>> = {};
  for (const [key, storageKey] of Object.entries(SYNCED_SETTINGS) as [keyof SettingsState, string | null][]) {
    if (storageKey && storedDefault(stored[key]) !== storedDefault(current[key])) changed[key] = stored[key];
  }
  if (Object.keys(changed).length === 0) return;
  for (const rule of current.harperDisabledRules) {
    if (!stored.harperDisabledRules.includes(rule)) forgetRuleSuppressedHere(rule);
  }
  useSettingsStore.setState(changed as Partial<SettingsState>);
  if (PROOFREADING_SETTINGS.some((key) => key in changed)) {
    notifyProofreadingSettingsChanged("sync", useSettingsStore.getState());
  }
}
;

followStorage(
  Object.values(SYNCED_SETTINGS).filter((key): key is string => key !== null),
  applyStoredSettings,
);
