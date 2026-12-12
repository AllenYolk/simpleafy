import { Change, type Chunk, type DiffConfig, presentableDiff } from "@codemirror/merge";
import type { Text } from "@codemirror/state";

export const MERGE_DIFF_CONFIG: DiffConfig = { scanLimit: 20_000, timeout: 1_000 };

interface NormalizedText {
  text: string;
  /** Maps each offset in `text` (0..=text.length) back to an offset in the original string. */
  map: number[];
}

/**
 * Normalize horizontal whitespace per line (trim leading/trailing spaces & tabs and
 * collapse internal horizontal whitespace runs to a single space) while preserving
 * line breaks and recording an exact monotonic mapping back to original offsets.
 */
function normalizeWhitespace(input: string): NormalizedText {
  let out = "";
  const map: number[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    // Find line end (handle \r\n and \n)
    let lineEnd = i;
    while (lineEnd < len && input[lineEnd] !== "\n" && input[lineEnd] !== "\r") {
      lineEnd += 1;
    }

    // Trim leading horizontal whitespace
    let start = i;
    while (start < lineEnd && (input[start] === " " || input[start] === "\t")) {
      start += 1;
    }

    // Trim trailing horizontal whitespace
    let end = lineEnd;
    while (end > start && (input[end - 1] === " " || input[end - 1] === "\t")) {
      end -= 1;
    }

    // Collapse internal runs of spaces/tabs to a single space
    let cursor = start;
    while (cursor < end) {
      const ch = input[cursor];
      if (ch === " " || ch === "\t") {
        map.push(cursor);
        out += " ";
        while (cursor < end && (input[cursor] === " " || input[cursor] === "\t")) {
          cursor += 1;
        }
      } else {
        map.push(cursor);
        out += ch;
        cursor += 1;
      }
    }

    // Preserve newline
    if (lineEnd < len) {
      map.push(lineEnd);
      out += "\n";
      i = input[lineEnd] === "\r" && input[lineEnd + 1] === "\n" ? lineEnd + 2 : lineEnd + 1;
    } else {
      i = lineEnd;
    }
  }

  map.push(len);
  return { text: out, map };
}

export function diffIgnoringWhitespace(
  a: string,
  b: string,
  config: DiffConfig = MERGE_DIFF_CONFIG,
): readonly Change[] {
  const normA = normalizeWhitespace(a);
  const normB = normalizeWhitespace(b);
  if (normA.text === normB.text) return [];
  const raw = presentableDiff(normA.text, normB.text, {
    scanLimit: config.scanLimit,
    timeout: config.timeout,
  });
  return raw.map(
    (change) =>
      new Change(
        normA.map[change.fromA] ?? a.length,
        normA.map[change.toA] ?? a.length,
        normB.map[change.fromB] ?? b.length,
        normB.map[change.toB] ?? b.length,
      ),
  );
}

export function diffConfigFor(options: { ignoreWhitespace: boolean }): DiffConfig {
  if (!options.ignoreWhitespace) return MERGE_DIFF_CONFIG;
  return {
    ...MERGE_DIFF_CONFIG,
    override: (a, b) => diffIgnoringWhitespace(a, b, MERGE_DIFF_CONFIG),
  };
}

function lineSpanCount(doc: Text, from: number, end: number, to: number): number {
  if (to <= from) return 0;
  const startLine = doc.lineAt(Math.min(from, doc.length)).number;
  const endPos = Math.max(from, Math.min(end, doc.length));
  const endLine = doc.lineAt(endPos).number;
  return Math.max(0, endLine - startLine + 1);
}

export function countChunkLineStats(
  chunks: readonly Chunk[],
  docA: Text,
  docB: Text,
): { insertions: number; deletions: number } {
  let insertions = 0;
  let deletions = 0;
  for (const chunk of chunks) {
    deletions += lineSpanCount(docA, chunk.fromA, chunk.endA, chunk.toA);
    insertions += lineSpanCount(docB, chunk.fromB, chunk.endB, chunk.toB);
  }
  return { insertions, deletions };
}
