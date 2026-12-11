import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sourceFilesUnder } from "@/lib/test-utils";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SOURCE_DIRS = ["src", "packages"];
const VARIANTS = String.raw`(?:(?:[\w-]+|\[[^\]\s]*\])(?:\/[\w-]+)?:)*`;
const RING_OR_OUTLINE = new RegExp(
  String.raw`(?:^|[\s"'\`])(` +
    VARIANTS +
    String.raw`!?(?:ring-(?:\d|ring|offset|inset|primary|secondary|black|white|border|transparent|foreground|muted|accent|destructive|\[)[^\s"'\`]*|outline-(?:none|hidden|offset|dashed|dotted|solid|double|\d|\[)[^\s"'\`]*)` +
    String.raw`|(?:(?:[\w-]+|\[[^\]\s]*\]):)+!?(?:ring|outline))(?=[\s"'\`]|$)`,
  "gm",
);

const ALLOWED_DESIGN_TOKENS = new Set([
  "outline-none",
  "focus:outline-none",
  "focus-visible:outline-none",
  "ring-0",
  "focus:ring-0",
  "focus-visible:ring-0",
  "focus-visible:ring-2",
  "focus-visible:ring-[var(--signal)]/15",
  "focus-within:ring-2",
  "focus-within:ring-[var(--signal)]/15",
]);

function sourceFiles(): string[] {
  return sourceFilesUnder(ROOT, SOURCE_DIRS);
}

function findOutlineUtilities(text: string): string[] {
  return [...text.matchAll(RING_OR_OUTLINE)].map((match) => match[1]);
}

function findDisallowedOutlineUtilities(text: string): string[] {
  return findOutlineUtilities(text).filter((token) => !ALLOWED_DESIGN_TOKENS.has(token));
}

describe("focus styles stay in the global design system", () => {
  it("recognises ring and outline utilities with any variant", () => {
    expect(
      findOutlineUtilities(
        'cn("focus-visible:ring-2 focus-visible:ring-ring ring-offset-background outline-none", `focus:outline-none [&_button:focus-visible]:ring-inset group-hover:ring-primary/50 focus-visible:ring`)',
      ),
    ).toEqual([
      "focus-visible:ring-2",
      "focus-visible:ring-ring",
      "ring-offset-background",
      "outline-none",
      "focus:outline-none",
      "[&_button:focus-visible]:ring-inset",
      "group-hover:ring-primary/50",
      "focus-visible:ring",
    ]);
  });

  it("leaves focus tints, border colours and prose alone", () => {
    expect(
      findOutlineUtilities(
        '"focus-visible:border-ring focus-visible:bg-accent/60 border-ring" "a ring all-reduce" "outline" "--ring"',
      ),
    ).toEqual([]);
  });

  it("allows only the design-system signal focus ring and explicit outline/ring suppression", () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(500);
    const offenders = files.flatMap((file) =>
      findDisallowedOutlineUtilities(readFileSync(file, "utf8")).map(
        (token) => `${relative(ROOT, file)}: ${token}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it.each([
    ["src/components/ui/input.tsx", "focus-visible"],
    ["src/components/ui/textarea.tsx", "focus-visible"],
    ["src/components/ui/query-search.tsx", "focus-within"],
  ])("still shows focus in %s, with a tint or a border colour", (file, variant) => {
    expect(readFileSync(join(ROOT, file), "utf8")).toMatch(new RegExp(String.raw`\b${variant}:(?:bg|border)-`));
  });
});
