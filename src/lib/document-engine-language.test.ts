import { describe, expect, it } from "vitest";
import {
  completionSyntaxForPath,
  formattingForPath,
  formattingProfileForPath,
  LATEX_ENGINE,
  sourceLanguageForPath,
  UNKNOWN_ENGINE,
} from "./document-engine";
import type { DocumentEngineDescriptor } from "./tauri";

function engineWithProfile(
  profile: "latex",
  extensions: string[],
): DocumentEngineDescriptor {
  return {
    ...LATEX_ENGINE,
    source_extensions: extensions,
    capabilities: { ...LATEX_ENGINE.capabilities, formatting_profile: profile },
  };
}

describe("sourceLanguageForPath", () => {
  it.each([
    ["main.tex", "latex"],
    ["notes/a.ltx", "latex"],
    ["paper.latex", "latex"],
  ] as const)("reads %s as %s", (path, language) => {
    expect(sourceLanguageForPath(path)).toBe(language);
  });

  it.each(["refs.bib", "style.sty", "Makefile", "constructor", null])(
    "knows no language for %s",
    (path) => {
      expect(sourceLanguageForPath(path)).toBeNull();
    },
  );
});

describe("completionSyntaxForPath", () => {
  it("follows the file rather than the project engine", () => {
    expect(completionSyntaxForPath("appendix.tex", "latex")).toBe("latex");
    expect(completionSyntaxForPath("macros.sty", "latex")).toBe("latex");
    expect(completionSyntaxForPath("refs.bib", "latex")).toBe("bibtex");
  });

  it("falls back to the engine source format, then to generic", () => {
    expect(completionSyntaxForPath("report.rnw", "latex")).toBe("latex");
    expect(completionSyntaxForPath("notes.txt", "unknown")).toBe("generic");
    expect(completionSyntaxForPath(null, "unknown")).toBe("generic");
  });
});

describe("formattingProfileForPath", () => {
  it("follows the file rather than the project engine", () => {
    expect(formattingProfileForPath(LATEX_ENGINE, true, "appendix.tex")).toBe("latex");
  });

  it("needs no engine for a known file language", () => {
    expect(formattingProfileForPath(UNKNOWN_ENGINE, false, "main.tex")).toBe("latex");
  });

  it("falls back to the engine for its own extra source extensions", () => {
    const custom = engineWithProfile("latex", ["tex", "rnw"]);
    expect(formattingProfileForPath(custom, true, "report.rnw")).toBe("latex");
    expect(formattingProfileForPath(custom, false, "report.rnw")).toBe("none");
    expect(formattingProfileForPath(LATEX_ENGINE, true, "refs.bib")).toBe("none");
    expect(formattingProfileForPath(LATEX_ENGINE, true, null)).toBe("none");
  });
});

describe("formattingForPath", () => {
  it("writes LaTeX for a LaTeX file", () => {
    expect(formattingForPath(LATEX_ENGINE, true, "appendix.tex", "bold")).toEqual({
      kind: "wrap",
      before: String.raw`\textbf{`,
      after: "}",
    });
  });

  it("returns nothing for a file without a source language", () => {
    expect(formattingForPath(LATEX_ENGINE, true, "refs.bib", "bold")).toBeNull();
  });
});
