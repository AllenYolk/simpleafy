import { Text } from "@codemirror/state";
import { Chunk } from "@codemirror/merge";
import { describe, expect, it } from "vitest";
import { countChunkLineStats, diffConfigFor, diffIgnoringWhitespace } from "./diff-config";

describe("diffIgnoringWhitespace", () => {
  it("returns no changes when lines differ only in horizontal whitespace", () => {
    const a = "\\section{Intro}\n  Some   LaTeX\ttext  \n";
    const b = "\\section{Intro}\nSome LaTeX text\n";
    expect(diffIgnoringWhitespace(a, b)).toEqual([]);
  });

  it("maps substantive changes back to exact original offsets", () => {
    const a = "  alpha   beta\n";
    const b = "alpha gamma\n";
    const changes = diffIgnoringWhitespace(a, b);
    expect(changes.length).toBeGreaterThan(0);
    for (const c of changes) {
      expect(c.fromA).toBeGreaterThanOrEqual(0);
      expect(c.toA).toBeLessThanOrEqual(a.length);
      expect(c.fromB).toBeGreaterThanOrEqual(0);
      expect(c.toB).toBeLessThanOrEqual(b.length);
    }
    const chunks = Chunk.build(Text.of(a.split("\n")), Text.of(b.split("\n")), diffConfigFor({ ignoreWhitespace: true }));
    expect(chunks).toHaveLength(1);
    expect(countChunkLineStats(chunks, Text.of(a.split("\n")), Text.of(b.split("\n")))).toEqual({
      insertions: 1,
      deletions: 1,
    });
  });

  it("ignores whitespace-only changes when building chunks through diffConfigFor", () => {
    const a = Text.of(["line one", "  indented   line  ", "line three"]);
    const b = Text.of(["line one", "indented line", "line three"]);
    expect(Chunk.build(a, b, diffConfigFor({ ignoreWhitespace: false }))).toHaveLength(1);
    expect(Chunk.build(a, b, diffConfigFor({ ignoreWhitespace: true }))).toHaveLength(0);
  });
});
