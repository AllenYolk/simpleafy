import type { EditorState, Text } from "@codemirror/state";
import { decodeLatexAccents, latexHeadingTitleBrace } from "@simpleafy/latex";

export interface SectionCrumb {
  line: number;
  level: number;
  pos: number;
  title: string;
}

const SECTION_LEVELS: Record<string, number> = {
  part: 0,
  chapter: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
  paragraph: 5,
  subparagraph: 6,
};

export const SECTION_LINE_RE =
  /^[ \t]*\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?[ \t]*(?=[[{])/u;

const MAX_SCANNED_LINES = 50_000;

function balancedTitle(text: string, openBrace: number): { title: string; start: number } | null {
  let depth = 0;
  for (let index = openBrace; index < text.length; index++) {
    const char = text[index];
    if (char === "\\") {
      index++;
      continue;
    }
    if (char === "{") {
      depth++;
      continue;
    }
    if (char === "}") {
      depth--;
      if (depth === 0) {
        return { title: text.slice(openBrace + 1, index), start: openBrace + 1 };
      }
    }
  }
  if (depth > 0) return { title: text.slice(openBrace + 1), start: openBrace + 1 };
  return null;
}

export function readableTitle(raw: string): string {
  return decodeLatexAccents(raw)
    .replaceAll(
      /\\(?:([%$&#_{}])|([,;:! ~\\])|[\p{L}\p{M}@]+\s*|.?)|[{}]/gu,
      (_whole, escaped?: string, space?: string) => escaped ?? (space ? " " : ""),
    )
    .replaceAll(/\s+/gu, " ")
    .trim();
}

function headingFromLine(
  text: string,
  lineNumber: number,
  lineFrom: number,
): SectionCrumb | null {
  const match = SECTION_LINE_RE.exec(text);
  const head = match ? latexHeadingTitleBrace(text, match[0].indexOf("\\")) : null;
  if (!match || !head) return null;
  const open = head.titleOpen;
  const extracted = balancedTitle(text, open);
  if (!extracted) return null;
  const title = readableTitle(extracted.title);
  return {
    line: lineNumber,
    level: SECTION_LEVELS[match[1]],
    pos: lineFrom + extracted.start,
    title,
  };
}

export function scanSectionHeadings(doc: Text): SectionCrumb[] {
  if (doc.lines > MAX_SCANNED_LINES) return [];
  const headings: SectionCrumb[] = [];
  let lineNumber = 0;
  let offset = 0;
  for (const text of doc.iterLines()) {
    lineNumber++;
    const heading = text.trimStart().startsWith("%")
      ? null
      : headingFromLine(text, lineNumber, offset);
    if (heading) headings.push(heading);
    offset += text.length + 1;
  }
  return headings;
}

export function ancestorsAtLine(
  headings: readonly SectionCrumb[],
  cursorLine: number,
): SectionCrumb[] {
  const stack: SectionCrumb[] = [];
  for (const heading of headings) {
    if (heading.line > cursorLine) break;
    let top = stack.at(-1);
    while (top && top.level >= heading.level) {
      stack.pop();
      top = stack.at(-1);
    }
    stack.push(heading);
  }
  return stack;
}

export function sectionCrumbsForState(state: EditorState): SectionCrumb[] {
  const cursorLine = state.doc.lineAt(state.selection.main.head).number;
  return ancestorsAtLine(scanSectionHeadings(state.doc), cursorLine);
}
