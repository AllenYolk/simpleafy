import { isBackslashEscaped } from "@simpleafy/latex";

export type MathSourceFormat = "latex" | "markdown";
export type MathDelimiter = "$" | "$$" | "\\(" | "\\[";
export type MathExpressionStatus = "complete" | "incomplete";

export interface MathExpression {
  from: number;
  to: number;
  bodyFrom: number;
  bodyTo: number;
  source: string;
  body: string;
  display: boolean;
  delimiter: MathDelimiter;
  status: MathExpressionStatus;
}

export interface MathScanOptions {
  format: MathSourceFormat;
  from?: number;
  to?: number;
  excluded?: readonly { from: number; to: number }[];
  pandoc?: boolean;
}

const MAX_SCANNED_EXPRESSIONS = 10_000;

export const DISPLAY_MATH_ENVIRONMENTS: ReadonlySet<string> = new Set([
  "align",
  "align*",
  "alignat",
  "alignat*",
  "displaymath",
  "eqnarray",
  "eqnarray*",
  "equation",
  "equation*",
  "flalign",
  "flalign*",
  "gather",
  "gather*",
  "math",
  "multline",
  "multline*",
]);

const ENVIRONMENT_OPENING = /\\begin\{([A-Za-z]+\*?)\}/gu;

export interface MathEnvironment {
  from: number;
  to: number;
  source: string;
}

export function scanMathEnvironments(text: string): MathEnvironment[] {
  const found: MathEnvironment[] = [];
  const opening = new RegExp(ENVIRONMENT_OPENING);
  for (let match = opening.exec(text); match !== null; match = opening.exec(text)) {
    if (!DISPLAY_MATH_ENVIRONMENTS.has(match[1]) || isBackslashEscaped(text, match.index)) continue;
    const closing = String.raw`\end{${match[1]}}`;
    const end = text.indexOf(closing, match.index + match[0].length);
    if (end < 0) continue;
    const to = end + closing.length;
    found.push({ from: match.index, to, source: text.slice(match.index, to) });
    opening.lastIndex = to;
  }
  return found;
}

const OPEN_INLINE = "\\(";
const CLOSE_INLINE = String.raw`\)`;
const OPEN_DISPLAY = "\\[";
const CLOSE_DISPLAY = String.raw`\]`;

function startsAtLinePrefix(text: string, index: number): boolean {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  return /^[ \t]{0,3}$/u.test(text.slice(lineStart, index));
}

function fenceAt(
  text: string,
  index: number,
): { char: string; length: number } | null {
  if (!startsAtLinePrefix(text, index)) return null;
  const match = /^(`{3,}|~{3,})/u.exec(text.slice(index));
  return match ? { char: match[1][0], length: match[1].length } : null;
}

function afterMarkdownFence(
  text: string,
  index: number,
  limit: number,
  fence: { char: string; length: number },
): number {
  let cursor = text.indexOf("\n", index + fence.length);
  if (cursor < 0 || cursor >= limit) return limit;
  cursor++;
  while (cursor < limit) {
    const lineEnd = text.indexOf("\n", cursor);
    const end = lineEnd < 0 || lineEnd > limit ? limit : lineEnd;
    const line = text.slice(cursor, end);
    const match = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/u.exec(line);
    if (
      match?.[1].startsWith(fence.char) &&
      match[1].length >= fence.length
    ) {
      return end < limit ? end + 1 : end;
    }
    if (end >= limit) break;
    cursor = end + 1;
  }
  return limit;
}

function afterInlineCode(text: string, index: number, limit: number): number {
  let run = 1;
  while (text[index + run] === "`") run++;
  const marker = "`".repeat(run);
  const close = text.indexOf(marker, index + run);
  if (close < 0 || close >= limit) {
    const lineEnd = text.indexOf("\n", index + run);
    return lineEnd < 0 || lineEnd > limit ? limit : lineEnd;
  }
  return close + run;
}

function afterMarkdownLinkDestination(
  text: string,
  openingParen: number,
  limit: number,
): number {
  let depth = 1;
  for (let cursor = openingParen + 1; cursor < limit; cursor++) {
    const char = text[cursor];
    if (char === "\n") return cursor;
    if (isBackslashEscaped(text, cursor)) continue;
    if (char === "(") depth++;
    if (char === ")" && --depth === 0) return cursor + 1;
  }
  return limit;
}

function afterMarkdownTag(text: string, index: number, limit: number): number {
  const close = text.indexOf(">", index + 1);
  const lineEnd = text.indexOf("\n", index + 1);
  if (close < 0 || close >= limit || (lineEnd >= 0 && lineEnd < close)) {
    return index + 1;
  }
  return close + 1;
}

function normalizeExcluded(
  excluded: readonly { from: number; to: number }[],
  from: number,
  to: number,
): Array<{ from: number; to: number }> {
  return excluded
    .filter((range) => range.to > from && range.from < to)
    .map((range) => ({
      from: Math.max(from, range.from),
      to: Math.min(to, range.to),
    }))
    .sort((left, right) => left.from - right.from || left.to - right.to);
}

function markdownDollarCanOpen(text: string, index: number): boolean {
  const next = text[index + 1];
  return !!next && next !== "$" && !/\s/u.test(next);
}

function markdownDollarCanClose(text: string, index: number): boolean {
  const previous = text[index - 1];
  const next = text[index + 1];
  return !!previous && !/\s/u.test(previous) && !(next && /\d/u.test(next));
}

function isInLatexComment(
  text: string,
  index: number,
  lowerBound: number,
): boolean {
  const lineStart = Math.max(
    lowerBound,
    text.lastIndexOf("\n", index - 1) + 1,
  );
  for (let cursor = lineStart; cursor < index; cursor++) {
    if (text[cursor] === "%" && !isBackslashEscaped(text, cursor)) return true;
  }
  return false;
}

function closingDelimiter(delimiter: MathDelimiter): string {
  if (delimiter === OPEN_INLINE) return CLOSE_INLINE;
  if (delimiter === OPEN_DISPLAY) return CLOSE_DISPLAY;
  return delimiter;
}

function closesMath(
  text: string,
  found: number,
  close: string,
  format: MathSourceFormat,
): boolean {
  if (close === "$") {
    return (
      text[found - 1] !== "$" &&
      text[found + 1] !== "$" &&
      (format !== "markdown" || markdownDollarCanClose(text, found))
    );
  }
  if (close === "$$") {
    return text[found - 1] !== "$" && text[found + 2] !== "$";
  }
  return true;
}

function findClosingDelimiter(
  text: string,
  start: number,
  limit: number,
  delimiter: MathDelimiter,
  format: MathSourceFormat,
  excluded: readonly { from: number; to: number }[],
): number {
  const close = closingDelimiter(delimiter);
  let cursor = start;
  while (cursor < limit) {
    const found = text.indexOf(close, cursor);
    if (found < 0 || found >= limit) return -1;
    const protectedDelimiter = excluded.some(
      (range) => range.from <= found && range.to > found,
    );
    if (
      !protectedDelimiter &&
      !isBackslashEscaped(text, found) &&
      (format !== "latex" || !isInLatexComment(text, found, start)) &&
      closesMath(text, found, close, format)
    ) {
      return found;
    }
    cursor = found + close.length;
  }
  return -1;
}

function incompleteEnd(text: string, bodyFrom: number, limit: number): number {
  const lineEnd = text.indexOf("\n", bodyFrom);
  return lineEnd < 0 || lineEnd > limit ? limit : lineEnd;
}

function markdownSkipEnd(
  text: string,
  cursor: number,
  to: number,
): number | null {
  if (text.startsWith("<!--", cursor)) {
    const commentEnd = text.indexOf("-->", cursor + 4);
    return commentEnd < 0 || commentEnd >= to ? to : commentEnd + 3;
  }
  const fence =
    text[cursor] === "`" || text[cursor] === "~" ? fenceAt(text, cursor) : null;
  if (fence) return afterMarkdownFence(text, cursor, to, fence);
  if (text[cursor] === "`" && !isBackslashEscaped(text, cursor)) {
    return afterInlineCode(text, cursor, to);
  }
  if (text[cursor] === "]" && text[cursor + 1] === "(") {
    return afterMarkdownLinkDestination(text, cursor + 1, to);
  }
  if (text[cursor] === "<") return afterMarkdownTag(text, cursor, to);
  return null;
}

function latexSkipEnd(
  text: string,
  cursor: number,
  to: number,
): number | null {
  if (text[cursor] === "%" && !isBackslashEscaped(text, cursor)) {
    const lineEnd = text.indexOf("\n", cursor + 1);
    return lineEnd < 0 || lineEnd >= to ? to : lineEnd + 1;
  }
  if (text[cursor] !== "\\") return null;
  // Match in place. Running a regexp on each remaining suffix is quadratic in WebKit.
  const verbatim = /\\(?:verb\*?|begin\{(verbatim\*?|Verbatim|lstlisting|minted)\})/uy;
  verbatim.lastIndex = cursor;
  const match = verbatim.exec(text);
  if (!match || isBackslashEscaped(text, cursor)) return null;
  const environment = match[1];
  const end = environment ? `\\end{${environment}}` : text[verbatim.lastIndex];
  if (!end || /\s/u.test(end)) return null;
  const close = text.indexOf(end, verbatim.lastIndex + (environment ? 0 : 1));
  return close < 0 || close >= to ? to : close + end.length;
}

function mathOpenerAt(
  text: string,
  cursor: number,
  format: MathSourceFormat,
  pandoc: boolean,
): MathDelimiter | null {
  const char = text[cursor];
  if (char === "$") {
    if (text[cursor - 1] === "$" || isBackslashEscaped(text, cursor)) return null;
    if (text[cursor + 1] === "$") return text[cursor + 2] === "$" ? null : "$$";
    return format === "markdown" && !markdownDollarCanOpen(text, cursor) ? null : "$";
  }
  if (char !== "\\" || pandoc) return null;
  const next = text[cursor + 1];
  if ((next !== "(" && next !== "[") || isBackslashEscaped(text, cursor)) return null;
  return next === "(" ? OPEN_INLINE : OPEN_DISPLAY;
}

function appendMathExpression(
  expressions: MathExpression[],
  text: string,
  cursor: number,
  to: number,
  delimiter: MathDelimiter,
  format: MathSourceFormat,
  excluded: readonly { from: number; to: number }[],
): number {
  const display = delimiter === "$$" || delimiter === OPEN_DISPLAY;
  const bodyFrom = cursor + delimiter.length;
  const closeAt = findClosingDelimiter(
    text,
    bodyFrom,
    to,
    delimiter,
    format,
    excluded,
  );
  if (
    closeAt < 0 &&
    format === "markdown" &&
    delimiter === "$" &&
    /\d/u.test(text[bodyFrom] ?? "")
  ) {
    return bodyFrom;
  }

  const bodyTo = closeAt < 0 ? incompleteEnd(text, bodyFrom, to) : closeAt;
  const expressionTo = closeAt < 0 ? bodyTo : closeAt + delimiter.length;
  expressions.push({
    from: cursor,
    to: expressionTo,
    bodyFrom,
    bodyTo,
    source: text.slice(cursor, expressionTo),
    body: text.slice(bodyFrom, bodyTo),
    display,
    delimiter,
    status: closeAt < 0 ? "incomplete" : "complete",
  });
  return Math.max(bodyFrom, expressionTo);
}

export function scanMathExpressions(
  text: string,
  options: MathScanOptions,
): MathExpression[] {
  const from = Math.max(0, Math.min(options.from ?? 0, text.length));
  const to = Math.max(from, Math.min(options.to ?? text.length, text.length));
  const excluded = normalizeExcluded(options.excluded ?? [], from, to);
  const pandoc = options.pandoc === true;
  const expressions: MathExpression[] = [];
  let excludedIndex = 0;
  let blankLine = -1;

  const paragraphEnd = (at: number): number => {
    if (!pandoc) return to;
    if (blankLine < at) {
      const blank = /\n[ \t]*\n/gu;
      blank.lastIndex = at;
      blankLine = blank.exec(text)?.index ?? text.length;
    }
    return Math.min(to, blankLine);
  };

  const skipExcluded = (at: number): number | null => {
    while (
      excludedIndex < excluded.length &&
      excluded[excludedIndex].to <= at
    ) {
      excludedIndex++;
    }
    const range = excluded[excludedIndex];
    return range && range.from <= at && range.to > at ? range.to : null;
  };

  const window = text.slice(from, to);
  const markers = options.format === "markdown"
    ? /(?:https?:\/\/|www\.)[^\s<>()]+|[\\$`~\]<]/giu
    : /[\\$%]/g;
  let match: RegExpExecArray | null;
  while (expressions.length < MAX_SCANNED_EXPRESSIONS && (match = markers.exec(window))) {
    const cursor = from + match.index;
    const excludedEnd = skipExcluded(cursor);
    if (excludedEnd !== null) {
      markers.lastIndex = Math.ceil(excludedEnd - from);
      continue;
    }
    if (match[0].length > 1) continue; // Bare URLs consume the whole match.

    const skipped = options.format === "markdown"
      ? markdownSkipEnd(text, cursor, to)
      : latexSkipEnd(text, cursor, to);
    if (skipped !== null) {
      markers.lastIndex = skipped - from;
      continue;
    }

    const opener = mathOpenerAt(text, cursor, options.format, pandoc);
    if (!opener) continue;
    markers.lastIndex = appendMathExpression(
      expressions,
      text,
      cursor,
      paragraphEnd(cursor),
      opener,
      options.format,
      excluded,
    ) - from;
  }

  return expressions;
}
