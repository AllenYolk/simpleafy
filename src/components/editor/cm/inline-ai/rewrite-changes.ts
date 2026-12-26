import { maskLatexIgnoredRegions } from "@simpleafy/editor/latex-analysis";
import { scanMathEnvironments, scanMathExpressions } from "@simpleafy/editor/math-source";
import { commonAffixBounds } from "@/lib/myers-diff";
import { latexCommandKeyTokens } from "@/lib/project-intelligence/analyze-file";

// Require known unit symbols so a change to the word after a count stays quiet.
const UNIT = "(?:[fpnumµμkMGTcd]?(?:m|g|s|A|K|mol|cd|Hz|Pa|N|J|W|V|F|L|l|B|bit|Ω|eV)|min|h|hr|dB|rpm|fps|°[CF]?|bps)";
const NUMBER = /(?<![\p{L}\p{N}_])[+−-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+−-]?\d+)?/gu;
const UNIT_SUFFIX = new RegExp(
  String.raw`(?:[ \t~]|\\[,; ])*(?:\\?[%‰]|\\(?:mathrm|text)\{${UNIT}\}|${UNIT}(?:/${UNIT})?(?:[²³]|\^\{?-?\d+\}?)?(?![\p{L}\p{N}_]))`,
  "uy",
);

function reviewItems(source: string): string[] {
  // Keep offsets intact when a plain-text percentage would start a TeX comment.
  const text = maskLatexIgnoredRegions(source.replace(/(?<=\d)%/gu, "‰"));
  const environments = scanMathEnvironments(text);
  const spans: { from: number; to: number; command?: string }[] = [
    ...environments,
    ...scanMathExpressions(text, { format: "latex", excluded: environments }).filter((m) => m.status === "complete"),
    ...latexCommandKeyTokens(text),
  ];
  const commands = /\\(?:label\s*\{[^{}]+\}|(?:SI|qty)\s*\{[^{}]+\}\s*\{[^{}]+\})/gu;
  for (const pattern of [commands, NUMBER]) {
    for (const match of text.matchAll(pattern)) {
      spans.push({ from: match.index, to: match.index + match[0].length });
    }
  }

  // A formula or key owns any numbers inside it.
  const items: string[] = [];
  let end = 0;
  for (const { from, to, command } of spans.sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (from < end) continue;
    end = to;
    if (command) {
      items.push(`\\${command}{${source.slice(from, to)}}`);
    } else {
      UNIT_SUFFIX.lastIndex = to;
      if (UNIT_SUFFIX.test(source)) end = UNIT_SUFFIX.lastIndex;
      items.push(source.slice(from, end));
    }
  }
  return items;
}

export function rewriteChanges(original: string, proposed: string) {
  const before = reviewItems(original);
  const after = reviewItems(proposed);
  const { prefix, oldEnd, newEnd } = commonAffixBounds(before, after);
  if (prefix === oldEnd && prefix === newEnd) return null;
  return {
    before: before.slice(prefix, oldEnd).join(" · "),
    after: after.slice(prefix, newEnd).join(" · "),
  };
}
