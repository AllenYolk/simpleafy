import { describe, expect, it } from "vitest";
import { isBinaryConflictPath, parseConflictOriginalPath } from "./cloud-conflicts";

describe("parseConflictOriginalPath", () => {
  it("extracts original path for standard, numbered, and hex conflict copies", () => {
    expect(parseConflictOriginalPath("main (mbp 2026-12-09).tex")).toBe("main.tex");
    expect(parseConflictOriginalPath("sections/intro (mini 2026-12-09 2).tex")).toBe(
      "sections/intro.tex",
    );
    expect(parseConflictOriginalPath("refs/paper (MacBook Pro 2026-12-09 1a2b3c4d).bib")).toBe(
      "refs/paper.bib",
    );
    expect(parseConflictOriginalPath("Makefile (mbp 2026-12-09)")).toBe("Makefile");
  });

  it("returns null for non-conflict filenames", () => {
    expect(parseConflictOriginalPath("sections/intro.tex")).toBeNull();
    expect(parseConflictOriginalPath("sections/notes (draft).tex")).toBeNull();
  });
});

describe("isBinaryConflictPath", () => {
  it("distinguishes binary assets from LaTeX text files", () => {
    expect(isBinaryConflictPath("figures/plot (mbp 2026-12-09).png")).toBe(true);
    expect(isBinaryConflictPath("figures/chart (mbp 2026-12-09).pdf")).toBe(true);
    expect(isBinaryConflictPath("data/results (mbp 2026-12-09).npy")).toBe(true);
    expect(isBinaryConflictPath("sections/method (mbp 2026-12-09).tex")).toBe(false);
    expect(isBinaryConflictPath("references (mbp 2026-12-09).bib")).toBe(false);
  });
});
