// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import {
  declaredBibliographyFiles,
  preferredBibliography,
  rememberBibliography,
  rememberedBibliography,
} from "./bibliography-choices";

afterEach(() => localStorage.clear());

describe("declaredBibliographyFiles", () => {

  it("lists LaTeX bibliography resources", () => {
    const main = [
      String.raw`\addbibresource{papers.bib}`,
      String.raw`% \addbibresource{commented.bib}`,
      String.raw`\bibliography{books,papers}`,
    ].join("\n");
    expect(
      declaredBibliographyFiles("latex", [{ file: "main.tex", content: main }], ["papers.bib", "books.bib", "commented.bib"]),
    ).toEqual(["papers.bib", "books.bib"]);
  });

  it("has nothing to offer for other profiles", () => {
    expect(declaredBibliographyFiles("none", [{ file: "main.tex", content: "x" }], ["a.bib"])).toEqual([]);
  });
});

describe("remembered bibliography", () => {
  it("is stored per project", () => {
    expect(rememberedBibliography("p1")).toBeNull();
    rememberBibliography("p1", "secondary.bib");
    rememberBibliography("p2", "other.bib");
    expect(rememberedBibliography("p1")).toBe("secondary.bib");
    expect(rememberedBibliography("p2")).toBe("other.bib");
  });

  it("prefers the remembered file while it is still declared", () => {
    expect(preferredBibliography(["a.bib", "b.bib"], "b.bib")).toBe("b.bib");
    expect(preferredBibliography(["a.bib", "b.bib"], "gone.bib")).toBe("a.bib");
    expect(preferredBibliography(["a.bib"], null)).toBe("a.bib");
    expect(preferredBibliography([], "a.bib")).toBeNull();
  });
});
