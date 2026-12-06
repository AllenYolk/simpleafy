import { describe, expect, it } from "vitest";
import { snippetLanguageForPath } from "./language";

describe("snippetLanguageForPath", () => {
  it("maps paths to snippet languages", () => {
    expect(snippetLanguageForPath("a/B.TEX")).toBe("latex");
    expect(snippetLanguageForPath("doc.latex")).toBe("latex");
    expect(snippetLanguageForPath("x.typ")).toBeNull();
    expect(snippetLanguageForPath("x.markdown")).toBeNull();
    expect(snippetLanguageForPath("x.bib")).toBe("bibtex");
    expect(snippetLanguageForPath("x.py")).toBeNull();
    expect(snippetLanguageForPath(null)).toBeNull();
  });
});
