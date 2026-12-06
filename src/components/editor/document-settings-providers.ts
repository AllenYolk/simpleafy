import { i18n } from "@/i18n";
import type { DocumentSettingChanges, DocumentSettingState, DocumentSettingsEdit } from "@/features/document-settings";
import {
  latexSettingsEdits,
  latexSupportsSystemFonts,
  readLatexDocumentSettings,
  validateLatexSetting,
  type LatexEnvironment,
  type LatexSettingKey,
} from "@/features/latex-document-settings";

export type DocumentSettingsEngine = "latex";
export type SettingsSectionId = "page" | "text" | "paragraph" | "numbering";
export type LockedSetting = Extract<DocumentSettingState, { status: "locked" }>;

export interface ProviderContext {
  readonly engineId?: string;
  readonly texFlavor?: string | null;
}

export type ProviderRead =
  | { status: "ready"; fields: Record<string, DocumentSettingState>; notices: string[] }
  | { status: "error"; message: string };

export interface DocumentSettingsProvider {
  readonly id: DocumentSettingsEngine;
  readonly file: RegExp;
  readonly sections: readonly { id: SettingsSectionId; fields: readonly string[] }[];
  readonly selectOptions: Readonly<Record<string, readonly string[]>>;
  readonly fontField: string;
  description(file: string): string;
  noMainFile(): string;
  read(text: string, context: ProviderContext): Promise<ProviderRead>;
  edits(text: string, changes: DocumentSettingChanges<string>, context: ProviderContext): Promise<DocumentSettingsEdit[]>;
  validate(key: string, value: string): boolean;
  label(key: string): string;
  placeholder(key: string): string | undefined;
  invalid(key: string): string;
  option(key: string, option: string): string;
  locked(state: LockedSetting): string;
}

type SharedFieldKey =
  | "paper"
  | "margin"
  | "columns"
  | "font"
  | "fontSize"
  | "lang"
  | "region"
  | "leading"
  | "justify"
  | "headingNumbering"
  | "equationNumbering";

function sharedFieldLabel(key: SharedFieldKey): string {
  return i18n.t(($) => $.editor.typstSettings.fields[key]);
}

function lockedMessage(state: LockedSetting): string {
  const name = state.owner ?? "";
  switch (state.reason) {
    case "template":
      return i18n.t(($) => $.editor.typstSettings.locked.template);
    case "class":
      return i18n.t(($) => $.editor.documentSettings.locked.class, { name });
    case "package":
      return i18n.t(($) => $.editor.documentSettings.locked.package, { name });
    case "engine":
      return i18n.t(($) => $.editor.documentSettings.locked.engine);
    case "sides":
      return i18n.t(($) => $.editor.documentSettings.locked.sides);
    case "conditional":
      return i18n.t(($) => $.editor.documentSettings.locked.conditional);
    default:
      return i18n.t(($) => $.editor.typstSettings.locked.expression);
  }
}

function sharedLabel(key: string): string {
  switch (key) {
    case "paper":
    case "margin":
    case "columns":
    case "font":
    case "fontSize":
    case "lang":
    case "equationNumbering":
      return sharedFieldLabel(key as SharedFieldKey);
    case "lineSpacing":
      return sharedFieldLabel("leading");
    case "secnumdepth":
      return i18n.t(($) => $.editor.documentSettings.fields.secnumdepth);
    case "numberSections":
      return i18n.t(($) => $.editor.documentSettings.fields.numberSections);
    case "documentType":
      return i18n.t(($) => $.editor.documentSettings.fields.documentType);
    default:
      return i18n.t(($) => $.editor.documentSettings.fields.documentClass);
  }
}

const SHARED_OPTION_LABELS: ReadonlyMap<string, ReadonlyMap<string, () => string>> = new Map([
  [
    "columns",
    new Map([
      ["onecolumn", () => i18n.t(($) => $.editor.documentSettings.options.onecolumn)],
      ["twocolumn", () => i18n.t(($) => $.editor.documentSettings.options.twocolumn)],
    ]),
  ],
  [
    "lineSpacing",
    new Map([
      ["single", () => i18n.t(($) => $.editor.documentSettings.options.single)],
      ["onehalf", () => i18n.t(($) => $.editor.documentSettings.options.onehalf)],
      ["double", () => i18n.t(($) => $.editor.documentSettings.options.double)],
    ]),
  ],
  [
    "equationNumbering",
    new Map([
      ["section", () => i18n.t(($) => $.editor.documentSettings.options.bySection)],
      ["chapter", () => i18n.t(($) => $.editor.documentSettings.options.byChapter)],
      ["subsection", () => i18n.t(($) => $.editor.documentSettings.options.bySubsection)],
    ]),
  ],
  [
    "numberSections",
    new Map([
      ["true", () => i18n.t(($) => $.editor.documentSettings.options.numbered)],
      ["false", () => i18n.t(($) => $.editor.documentSettings.options.unnumbered)],
    ]),
  ],
  [
    "documentType",
    new Map([
      ["article", () => i18n.t(($) => $.editor.documentSettings.documentTypes.article)],
      ["report", () => i18n.t(($) => $.editor.documentSettings.documentTypes.report)],
      ["book", () => i18n.t(($) => $.editor.documentSettings.documentTypes.book)],
      ["slides", () => i18n.t(($) => $.editor.documentSettings.documentTypes.slides)],
      ["poster", () => i18n.t(($) => $.editor.documentSettings.documentTypes.poster)],
      ["letter", () => i18n.t(($) => $.editor.documentSettings.documentTypes.letter)],
      ["cv", () => i18n.t(($) => $.editor.documentSettings.documentTypes.cv)],
    ]),
  ],
]);

function sharedOption(key: string, option: string): string {
  if (key === "secnumdepth") return depthLabel(option);
  const label = SHARED_OPTION_LABELS.get(key)?.get(option);
  return label ? label() : option;
}

function depthLabel(option: string): string {
  switch (option) {
    case "-1":
      return i18n.t(($) => $.editor.documentSettings.options.depthNone);
    case "0":
      return i18n.t(($) => $.editor.documentSettings.options.depthChapters);
    case "1":
      return i18n.t(($) => $.editor.documentSettings.options.depthSections);
    case "2":
      return i18n.t(($) => $.editor.documentSettings.options.depthSubsections);
    case "3":
      return i18n.t(($) => $.editor.documentSettings.options.depthSubsubsections);
    case "4":
      return i18n.t(($) => $.editor.documentSettings.options.depthParagraphs);
    case "5":
      return i18n.t(($) => $.editor.documentSettings.options.depthSubparagraphs);
    default:
      return option;
  }
}

function sharedPlaceholder(key: string): string | undefined {
  switch (key) {
    case "margin":
      return i18n.t(($) => $.editor.typstSettings.placeholders.margin);
    case "font":
      return i18n.t(($) => $.editor.typstSettings.placeholders.font);
    case "lang":
      return i18n.t(($) => $.editor.documentSettings.placeholders.latexLang);
    case "lineSpacing":
      return i18n.t(($) => $.editor.documentSettings.placeholders.lineStretch);
    default:
      return undefined;
  }
}

function sharedInvalid(key: string): string {
  switch (key) {
    case "font":
      return i18n.t(($) => $.editor.documentSettings.invalid.fontName);
    case "lang":
      return i18n.t(($) => $.editor.documentSettings.invalid.latexLang);
    case "lineSpacing":
      return i18n.t(($) => $.editor.documentSettings.invalid.lineStretch);
    default:
      return i18n.t(($) => $.editor.documentSettings.invalid.length);
  }
}

function latexEnvironment(text: string, context: ProviderContext): LatexEnvironment {
  return { unicodeFonts: latexSupportsSystemFonts(context.engineId, context.texFlavor, text) };
}

const latexProvider: DocumentSettingsProvider = {
  id: "latex",
  file: /\.(?:tex|ltx|latex)$/iu,
  sections: [
    { id: "page", fields: ["paper", "columns", "margin"] },
    { id: "text", fields: ["font", "fontSize", "lang"] },
    { id: "paragraph", fields: ["lineSpacing"] },
    { id: "numbering", fields: ["secnumdepth", "equationNumbering"] },
  ],
  selectOptions: {
    paper: ["a4paper", "letterpaper", "a5paper", "b5paper", "legalpaper", "executivepaper"],
    columns: ["onecolumn", "twocolumn"],
    fontSize: ["10pt", "11pt", "12pt"],
    lineSpacing: ["single", "onehalf", "double"],
    secnumdepth: ["-1", "0", "1", "2", "3", "4", "5"],
    equationNumbering: ["section", "chapter", "subsection"],
  },
  fontField: "font",
  description: (file) => i18n.t(($) => $.editor.documentSettings.latexDescription, { file }),
  noMainFile: () => i18n.t(($) => $.editor.documentSettings.noLatexMainFile),
  read(text, context) {
    const settings = readLatexDocumentSettings(text, latexEnvironment(text, context));
    if (!settings.documentClass) {
      return Promise.resolve({ status: "error", message: i18n.t(($) => $.editor.documentSettings.noDocumentClass) });
    }
    const notices: string[] = [];
    if (settings.lockingClass) {
      notices.push(i18n.t(($) => $.editor.documentSettings.classNotice, { name: settings.lockingClass }));
    }
    if (settings.layoutStyle) {
      notices.push(i18n.t(($) => $.editor.documentSettings.styleNotice, { name: settings.layoutStyle }));
    }
    if (settings.externalPreamble) notices.push(i18n.t(($) => $.editor.documentSettings.externalPreamble));
    return Promise.resolve({ status: "ready", fields: settings.fields, notices });
  },
  edits(text, changes, context) {
    return Promise.resolve(latexSettingsEdits(text, changes, latexEnvironment(text, context)));
  },
  validate: (key, value) => validateLatexSetting(key as LatexSettingKey, value),
  label: sharedLabel,
  placeholder: sharedPlaceholder,
  invalid: sharedInvalid,
  option: sharedOption,
  locked: lockedMessage,
};

export function documentSettingsProvider(): DocumentSettingsProvider {
  return latexProvider;
}
