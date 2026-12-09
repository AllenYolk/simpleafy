import { describe, expect, it } from "vitest";
import {
  figureToolEngine,
  supportsFigureTools,
  compileOfflineForEngine,
  compileSettingsForEngine,
  formattingForEngine,
  LATEX_ENGINE,
  pathUsesEngineSource,
  UNKNOWN_ENGINE,
} from "./document-engine";

describe("pathUsesEngineSource", () => {
  it("rejects files that are not LaTeX sources and accepts the declared extensions", () => {
    expect(pathUsesEngineSource(LATEX_ENGINE, "chapters/main.tex")).toBe(true);
    expect(pathUsesEngineSource(LATEX_ENGINE, "README.md")).toBe(false);
  });
});

describe("compileSettingsForEngine", () => {
  it("uses project build capabilities and falls back safely when the manifest disappears", () => {
    const project = { ...LATEX_ENGINE, has_tectonic_project: true };
    expect(compileSettingsForEngine(project)).toEqual({ syntaxCheck: false, draftMode: false, stopOnFirstError: false });
    expect(compileSettingsForEngine({ ...project, tectonic_mode: "v1" })).toEqual({ syntaxCheck: true, draftMode: true, stopOnFirstError: true });
    expect(compileSettingsForEngine({ ...project, tectonic_mode: "v2", has_tectonic_project: false })).toEqual({ syntaxCheck: true, draftMode: true, stopOnFirstError: true });
  });
  const withProfile = (id: "latexmk", profile: "latex") => ({
    ...LATEX_ENGINE,
    id,
    capabilities: { ...LATEX_ENGINE.capabilities, formatting_profile: profile },
  });

  it("offers every LaTeX compile setting on the bundled Tectonic engine", () => {
    expect(compileSettingsForEngine(LATEX_ENGINE)).toEqual({
      syntaxCheck: true,
      draftMode: true,
      stopOnFirstError: true,
    });
  });

  it("drops the draft mode for latexmk", () => {
    expect(compileSettingsForEngine(withProfile("latexmk", "latex"))).toEqual({
      syntaxCheck: true,
      draftMode: false,
      stopOnFirstError: true,
    });
  });

  it("offers none of them for an unknown engine", () => {
    expect(compileSettingsForEngine(UNKNOWN_ENGINE)).toEqual({
      syntaxCheck: false,
      draftMode: false,
      stopOnFirstError: false,
    });
  });
});

describe("compileOfflineForEngine", () => {
  it("preserves supported LaTeX offline compilation", () => {
    expect(compileOfflineForEngine(LATEX_ENGINE, true)).toEqual({ offline: true, notice: null });
  });

  it("does not brick an engine that has no offline compiler", () => {
    expect(compileOfflineForEngine(UNKNOWN_ENGINE, true)).toEqual({
      offline: false,
      notice: "Unknown does not expose an offline compiler mode. Compiling normally.",
    });
  });
});

describe("formattingForEngine", () => {
  it("is unavailable and returns no mutation while the engine is unresolved", () => {
    for (const action of ["bold", "italic", "section", "list"] as const) {
      expect(formattingForEngine(UNKNOWN_ENGINE, false, action)).toBeNull();
    }
  });

  it("returns LaTeX formatting only after LaTeX resolves", () => {
    expect(formattingForEngine(LATEX_ENGINE, true, "bold")).toEqual({
      kind: "wrap",
      before: "\\textbf{",
      after: "}",
    });
    expect(formattingForEngine(LATEX_ENGINE, true, "italic")).toEqual({
      kind: "wrap",
      before: "\\textit{",
      after: "}",
    });
    expect(formattingForEngine(LATEX_ENGINE, true, "section")).toEqual({
      kind: "insert",
      text: "\\section{}\n",
    });
    expect(formattingForEngine(LATEX_ENGINE, true, "list")).toEqual({
      kind: "insert",
      text: "\\begin{itemize}\n  \\item \n\\end{itemize}\n",
    });
  });
});

describe("supportsFigureTools", () => {
  const latexWithoutIsolation = {
    ...LATEX_ENGINE,
    capabilities: { ...LATEX_ENGINE.capabilities, supports_isolated_compile: false },
  };

  it("needs isolated compilation for LaTeX figures", () => {
    expect(supportsFigureTools(LATEX_ENGINE)).toBe(true);
    expect(supportsFigureTools(LATEX_ENGINE, false)).toBe(false);
    expect(supportsFigureTools(latexWithoutIsolation)).toBe(false);
    expect(figureToolEngine(LATEX_ENGINE)).toBe("latex");
  });

  it("offers no figure engine for an unknown engine", () => {
    expect(supportsFigureTools(UNKNOWN_ENGINE)).toBe(false);
    expect(figureToolEngine(UNKNOWN_ENGINE)).toBeNull();
  });
});

describe("serialized capability consumers", () => {
  it("uses profiles and sets instead of inferring policy from ids", () => {
    const customLatexEngine = {
      ...LATEX_ENGINE,
      id: "unknown" as const,
      label: "Custom LaTeX",
      capabilities: {
        ...LATEX_ENGINE.capabilities,
        formatting_profile: "latex" as const,
      },
    };
    expect(formattingForEngine(customLatexEngine, true, "bold")).toEqual({
      kind: "wrap",
      before: "\\textbf{",
      after: "}",
    });
  });
});
