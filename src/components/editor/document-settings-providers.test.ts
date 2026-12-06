import { describe, expect, it } from "vitest";
import enEditor from "@/i18n/locales/en/editor.json" with { type: "json" };
import { documentSettingsProvider } from "./document-settings-providers";

const settings = enEditor.documentSettings;
const options = settings.options;
const latex = documentSettingsProvider();
const LATEX_SOURCE = [String.raw`\documentclass[11pt]{article}`, String.raw`\begin{document}`, String.raw`\end{document}`, ""].join("\n");

describe("shared document setting options", () => {
  it.each([
    ["columns", "onecolumn", options.onecolumn],
    ["columns", "twocolumn", options.twocolumn],
    ["columns", "single", "single"],
    ["lineSpacing", "single", options.single],
    ["lineSpacing", "onehalf", options.onehalf],
    ["lineSpacing", "double", options.double],
    ["lineSpacing", "triple", "triple"],
    ["equationNumbering", "section", options.bySection],
    ["equationNumbering", "chapter", options.byChapter],
    ["equationNumbering", "subsection", options.bySubsection],
    ["equationNumbering", "true", "true"],
    ["secnumdepth", "-1", options.depthNone],
    ["secnumdepth", "0", options.depthChapters],
    ["secnumdepth", "3", options.depthSubsubsections],
    ["secnumdepth", "5", options.depthSubparagraphs],
    ["secnumdepth", "9", "9"],
    ["secnumdepth", "onecolumn", "onecolumn"],
    ["paper", "onecolumn", "onecolumn"],
    ["fontSize", "11pt", "11pt"],
    ["constructor", "toString", "toString"],
  ])("labels %s = %s", (key, option, expected) => {
    expect(latex.option(key, option)).toBe(expected);
  });
});

describe("LaTeX provider reads and edits", () => {
  it("reads a LaTeX preamble", async () => {
    const read = latex.read(LATEX_SOURCE, {});
    expect(read).toBeInstanceOf(Promise);
    await expect(read).resolves.toMatchObject({ status: "ready", notices: [] });
  });

  it("reports a LaTeX file without a document class", async () => {
    await expect(latex.read("Hello", {})).resolves.toEqual({ status: "error", message: settings.noDocumentClass });
  });

  it("returns LaTeX edits", async () => {
    const edits = latex.edits(LATEX_SOURCE, { fontSize: "12pt" }, {});
    expect(edits).toBeInstanceOf(Promise);
    await expect(edits).resolves.not.toHaveLength(0);
  });
});

describe("choosing a provider", () => {
  it("always serves the LaTeX provider", () => {
    expect(latex.id).toBe("latex");
    expect(latex.file.test("main.tex")).toBe(true);
    expect(latex.noMainFile()).toBe(settings.noLatexMainFile);
  });
});

describe("locked setting messages", () => {
  it.each([
    ["template", undefined, enEditor.typstSettings.locked.template],
    ["class", "IEEEtran", settings.locked.class.replace("{{name}}", "IEEEtran")],
    ["package", "neurips_2024", settings.locked.package.replace("{{name}}", "neurips_2024")],
    ["engine", undefined, settings.locked.engine],
    ["sides", undefined, settings.locked.sides],
    ["conditional", undefined, settings.locked.conditional],
    ["expression", undefined, enEditor.typstSettings.locked.expression],
  ])("explains a setting locked by %s", (reason, owner, expected) => {
    const state = { status: "locked" as const, reason, source: "", ...(owner ? { owner } : {}) };
    expect(latex.locked(state)).toBe(expected);
  });
});

describe("field hints", () => {
  it.each([
    ["font", settings.invalid.fontName],
    ["lang", settings.invalid.latexLang],
    ["lineSpacing", settings.invalid.lineStretch],
    ["margin", settings.invalid.length],
  ])("explains an invalid LaTeX %s", (key, expected) => {
    expect(latex.invalid(key)).toBe(expected);
  });

  it.each([
    ["margin", enEditor.typstSettings.placeholders.margin],
    ["font", enEditor.typstSettings.placeholders.font],
    ["lang", settings.placeholders.latexLang],
    ["lineSpacing", settings.placeholders.lineStretch],
    ["paper", undefined],
  ])("suggests a LaTeX %s", (key, hint) => {
    expect(latex.placeholder(key)).toBe(hint);
  });
});

describe("LaTeX preamble notices", () => {
  it("names the class or style that owns the layout and an external preamble", async () => {
    const source = [
      String.raw`\documentclass{IEEEtran}`,
      String.raw`\usepackage[final]{neurips_2024}`,
      String.raw`\input{preamble}`,
      String.raw`\begin{document}`,
      String.raw`\end{document}`,
    ].join("\n");
    await expect(latex.read(source, { engineId: "latex" })).resolves.toMatchObject({
      status: "ready",
      notices: [
        settings.classNotice.replace("{{name}}", "IEEEtran"),
        settings.styleNotice.replace("{{name}}", "neurips_2024"),
        settings.externalPreamble,
      ],
    });
  });
});
