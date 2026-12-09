import { parseFile } from "@/lib/index/parse-file";
import type { Sym } from "@/lib/index/types";
import {
  latexBalancedGroupEnd,
  latexIgnoredRanges,
  maskLatexIgnoredRegions,
  maskNovalidateRegions,
  scanLatexNovalidate,
  validateXparseArgumentSpecification,
} from "@simpleafy/editor/latex-analysis";
import { type BibliographyEngine, bibliographyCandidatePaths } from "@simpleafy/latex";
import { type LatexSearchPaths, latexSearchPaths } from "@simpleafy/editor/file-references";
import { astAugmentLatexFile } from "./latex-ast";
import { latexUnitFacts } from "./latex-units";
import { bibliographyEntrySummary } from "./bibliography-summary";
import { parseBibtexIntelligence } from "./parse-bibtex";
import { THEOREM_ENVIRONMENT_DETAIL } from "./resolution";
import {
  engineForPath,
  lineStarts,
  location,
  rangeFromOffsets,
  resolveProjectPath,
  sourceHash,
  stableId,
} from "./source";
import type {
  FileAnalysis,
  OutlineNode,
  ProjectDefinition,
  ProjectDefinitionKind,
  ProjectDiagnostic,
  ProjectEdge,
  ProjectIntelligenceEngine,
  ProjectUse,
  ProjectUseKind,
  LatexDefinitionArguments,
  LatexUnitFacts,
  PackageReference,
  SourceRange,
} from "./types";

interface DelimitedGroup {
  readonly open: "[" | "{";
  readonly from: number;
  readonly to: number;
  readonly contentFrom: number;
  readonly contentTo: number;
  readonly complete: boolean;
}

type CommandGroupIndex = ReadonlyMap<number, number>;

function buildCommandGroupIndex(source: string): CommandGroupIndex {
  const closingByOpening = new Map<number, number>();
  const square: number[] = [];
  const brace: number[] = [];
  for (let cursor = 0; cursor < source.length; cursor++) {
    if (source[cursor] === "\\") {
      cursor++;
      continue;
    }
    if (source[cursor] === "[") {
      square.push(cursor);
    } else if (source[cursor] === "{") {
      brace.push(cursor);
    } else if (source[cursor] === "]") {
      const opening = square.pop();
      if (opening !== undefined) {
        closingByOpening.set(opening, cursor + 1);
      }
    } else if (source[cursor] === "}") {
      const opening = brace.pop();
      if (opening !== undefined) {
        closingByOpening.set(opening, cursor + 1);
      }
    }
  }
  return closingByOpening;
}

function commandGroups(
  source: string,
  offset: number,
  closingByOpening: CommandGroupIndex,
): readonly DelimitedGroup[] {
  const groups: DelimitedGroup[] = [];
  let cursor = offset;
  for (;;) {
    // Comment masking preserves line breaks. Treat every whitespace character
    // as an argument separator so `\cite% comment\n{key}` and commands split
    // across lines retain the same argument semantics as TeX.
    while (cursor < source.length && /\s/u.test(source[cursor])) {
      cursor++;
    }
    const open = source[cursor];
    if (open !== "[" && open !== "{") break;
    const from = cursor;
    const to = closingByOpening.get(from);
    const complete = to !== undefined;
    groups.push({
      open,
      from,
      to: to ?? Math.min(source.length, from + 1),
      contentFrom: from + 1,
      contentTo: to === undefined ? from + 1 : to - 1,
      complete,
    });
    if (!complete) break;
    cursor = to;
  }
  return groups;
}

interface LogicalGroupToken {
  readonly name: string;
  readonly from: number;
  readonly to: number;
}

interface LogicalCharacter {
  readonly value: string;
  readonly offset: number;
}

function flushLogicalToken(
  logical: readonly LogicalCharacter[],
  result: LogicalGroupToken[],
): void {
  let fromIndex = 0;
  let toIndex = logical.length;
  while (fromIndex < toIndex && /\s/u.test(logical[fromIndex].value)) {
    fromIndex++;
  }
  while (toIndex > fromIndex && /\s/u.test(logical[toIndex - 1].value)) {
    toIndex--;
  }
  const visible = logical.slice(fromIndex, toIndex);
  const name = visible.map((character) => character.value).join("");
  const last = visible.at(-1);
  if (name && name !== "*" && last) {
    result.push({
      name,
      from: visible[0].offset,
      to: last.offset + 1,
    });
  }
}

function precedingBackslashCount(
  source: string,
  cursor: number,
  contentFrom: number,
): number {
  let slashes = 0;
  for (
    let preceding = cursor - 1;
    preceding >= contentFrom && source[preceding] === "\\";
    preceding--
  ) {
    slashes++;
  }
  return slashes;
}

function skipLatexGroupComment(
  source: string,
  cursor: number,
  contentTo: number,
): number {
  let next = cursor + 1;
  while (
    next < contentTo &&
    source[next] !== "\n" &&
    source[next] !== "\r"
  ) {
    next++;
  }
  if (next < contentTo && source[next] === "\r" && source[next + 1] === "\n") {
    return next + 2;
  }
  if (next < contentTo) return next + 1;
  return next;
}

function latexLogicalGroupTokens(
  source: string,
  group: DelimitedGroup,
  split = true,
): readonly LogicalGroupToken[] {
  if (!group.complete) return [];
  const result: LogicalGroupToken[] = [];
  let logical: LogicalCharacter[] = [];

  let cursor = group.contentFrom;
  while (cursor < group.contentTo) {
    const character = source[cursor];
    if (
      character === "%" &&
      precedingBackslashCount(source, cursor, group.contentFrom) % 2 === 0
    ) {
      cursor = skipLatexGroupComment(source, cursor, group.contentTo);
      continue;
    }
    if (split && (character === "," || character === ";")) {
      flushLogicalToken(logical, result);
      logical = [];
      cursor++;
      continue;
    }
    logical.push({ value: character, offset: cursor });
    cursor++;
  }
  flushLogicalToken(logical, result);
  return result;
}

const REFERENCE_COMMAND_NAMES = [
  "crefrange", "Crefrange", "cpagerefrange", "Cpagerefrange", "vpagerefrange", "vrefrange",
  "vpageref", "fullref", "hyperlink", "ref", "eqref", "pageref", "autoref", "cref", "Cref",
  "cpageref", "Cpageref", "vref", "Vref", "labelcref", "nameref", "namecref", "fref", "sref",
  "labelref",
];
const REFERENCE_COMMAND = new RegExp(
  String.raw`\\(${REFERENCE_COMMAND_NAMES.join("|")})\*?(?![A-Za-z@])`,
  "g",
);

const LATEX_CITATION_COMMANDS = new Set([
  "cite",
  "cites",
  "citep",
  "citet",
  "citealp",
  "citealt",
  "citeauthor",
  "citeauthor*",
  "citeyear",
  "citeyearpar",
  "parencite",
  "parencites",
  "textcite",
  "textcites",
  "autocite",
  "autocites",
  "footcite",
  "footcites",
  "smartcite",
  "smartcites",
  "supercite",
  "fullcite",
  "notecite",
  "nocite",
  "volcite",
  "volcites",
  "pvolcite",
  "pvolcites",
  "tvolcite",
  "tvolcites",
  "fvolcite",
  "fvolcites",
]);

function isLatexCitationCommand(command: string): boolean {
  return LATEX_CITATION_COMMANDS.has(
    command.toLocaleLowerCase("en-US"),
  );
}

export interface LatexCommandKeyToken {
  readonly command: string;
  readonly kind: "reference" | "citation";
  readonly name: string;
  readonly from: number;
  readonly to: number;
}

function latexCommandKeyTokensFromMasked(
  source: string,
  masked: string,
  closingByOpening: CommandGroupIndex,
): readonly LatexCommandKeyToken[] {
  const tokens: LatexCommandKeyToken[] = [];
  collectReferenceKeyTokens(source, masked, closingByOpening, tokens);
  collectHyperrefKeyTokens(source, masked, closingByOpening, tokens);
  collectCitationKeyTokens(source, masked, closingByOpening, tokens);
  return tokens.sort((left, right) => left.from - right.from);
}

function pushKeyTokens(
  source: string,
  groups: readonly DelimitedGroup[],
  command: string,
  kind: "reference" | "citation",
  tokens: LatexCommandKeyToken[],
  split = true,
): void {
  for (const group of groups) {
    for (const token of latexLogicalGroupTokens(source, group, split)) {
      tokens.push({ command, kind, ...token });
    }
  }
}

function collectReferenceKeyTokens(
  source: string,
  masked: string,
  closingByOpening: CommandGroupIndex,
  tokens: LatexCommandKeyToken[],
): void {
  for (const match of masked.matchAll(REFERENCE_COMMAND)) {
    const braced = commandGroups(
      masked,
      match.index + match[0].length,
      closingByOpening,
    ).filter((group) => group.open === "{");
    const selected = /range$/i.test(match[1])
      ? braced.slice(0, 2)
      : braced.slice(0, 1);
    pushKeyTokens(source, selected, match[1], "reference", tokens);
  }
}

function collectHyperrefKeyTokens(
  source: string,
  masked: string,
  closingByOpening: CommandGroupIndex,
  tokens: LatexCommandKeyToken[],
): void {
  const hyperref = /\\hyperref\*?(?![A-Za-z@])/g;
  for (const match of masked.matchAll(hyperref)) {
    const group = commandGroups(
      masked,
      match.index + match[0].length,
      closingByOpening,
    ).find((candidate) => candidate.open === "[");
    if (!group) continue;
    pushKeyTokens(source, [group], "hyperref", "reference", tokens, false);
  }
}

function citationKeyGroups(
  command: string,
  braced: readonly DelimitedGroup[],
): readonly DelimitedGroup[] {
  const allCites = command.endsWith("cites");
  if (command.includes("volcite")) {
    return allCites
      ? braced.filter((_group, index) => index % 2 === 1)
      : braced.slice(-1);
  }
  return allCites ? braced : braced.slice(0, 1);
}

function collectCitationKeyTokens(
  source: string,
  masked: string,
  closingByOpening: CommandGroupIndex,
  tokens: LatexCommandKeyToken[],
): void {
  const commands = /\\([\p{L}\p{M}@]+)\*?(?![\p{L}\p{M}@])/gu;
  for (const match of masked.matchAll(commands)) {
    if (!isLatexCitationCommand(match[1])) continue;
    const braced = commandGroups(
      masked,
      match.index + match[0].length,
      closingByOpening,
    ).filter((group) => group.open === "{");
    if (braced.length === 0) continue;
    const command = match[1].toLocaleLowerCase("en-US");
    pushKeyTokens(
      source,
      citationKeyGroups(command, braced),
      match[1],
      "citation",
      tokens,
    );
  }
}

export function latexCommandKeyTokens(
  source: string,
): readonly LatexCommandKeyToken[] {
  const masked = maskLatexIgnoredRegions(source);
  return latexCommandKeyTokensFromMasked(
    source,
    masked,
    buildCommandGroupIndex(masked),
  );
}

function definitionKind(
  symbol: Sym,
): ProjectDefinitionKind | null {
  switch (symbol.kind) {
    case "section":
    case "label":
    case "macro":
    case "environment":
    case "bibentry":
      return symbol.kind;
    case "theorem":
      return "environment";
    case "glossary":
      return "label";
    default:
      return null;
  }
}

function projectUseKind(
  symbol: Sym,
  source: string,
): ProjectUseKind | null {
  switch (symbol.kind) {
    case "ref":
    case "atuse":
      return "reference";
    case "cite":
      return "citation";
    case "macrouse":
      return "macro";
    case "envuse":
      return "environment";
    case "inputedge":
      return source.slice(symbol.from, symbol.to).includes("import")
        ? "import"
        : "include";
    default:
      return null;
  }
}

function uniqueById<T extends { readonly id: string }>(
  values: readonly T[],
): T[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    if (seen.has(value.id)) return false;
    seen.add(value.id);
    return true;
  });
}

interface DelimiterScanState {
  readonly pairs: Record<string, string>;
  readonly closers: ReadonlySet<string>;
  readonly stack: { char: string; offset: number }[];
}

function delimiterStepReportsClosing(
  masked: string,
  offset: number,
  state: DelimiterScanState,
): boolean {
  const char = masked[offset];
  if (precedingBackslashCount(masked, offset, 0) % 2 === 1) {
    return false;
  }
  if (char in state.pairs) {
    state.stack.push({ char, offset });
    return false;
  }
  if (!state.closers.has(char)) return false;
  const expected = state.stack.at(-1);
  if (expected && state.pairs[expected.char] === char) {
    state.stack.pop();
    return false;
  }
  return true;
}

function pushUnexpectedDelimiter(
  file: string,
  starts: readonly number[],
  offset: number,
  char: string,
  diagnostics: ProjectDiagnostic[],
): void {
  diagnostics.push({
    id: stableId("diag", file, offset, "unexpected-delimiter", char),
    source: "project-intelligence",
    severity: "error",
    code: "malformed-source",
    message: { key: "unexpectedClosingDelimiter", params: { char } },
    location: location(file, starts, offset, offset + 1),
    related: [],
  });
}

function pushUnclosedDelimiters(
  file: string,
  starts: readonly number[],
  state: DelimiterScanState,
  diagnostics: ProjectDiagnostic[],
): void {
  for (const unmatched of state.stack.slice(-32)) {
    const expected = state.pairs[unmatched.char];
    diagnostics.push({
      id: stableId(
        "diag",
        file,
        unmatched.offset,
        "unclosed-delimiter",
        unmatched.char,
      ),
      source: "project-intelligence",
      severity: "error",
      code: "malformed-source",
      message: {
        key: "unclosedDelimiter",
        params: { char: unmatched.char, expected: expected ?? "" },
      },
      location: location(
        file,
        starts,
        unmatched.offset,
        unmatched.offset + 1,
      ),
      related: [],
    });
  }
}

function addDelimiterDiagnostics(
  file: string,
  masked: string,
  starts: readonly number[],
  diagnostics: ProjectDiagnostic[],
): boolean {
  const pairs: Record<string, string> = { "{": "}" };
  const state: DelimiterScanState = {
    pairs,
    closers: new Set(Object.values(pairs)),
    stack: [],
  };
  let partial = false;
  for (let offset = 0; offset < masked.length; offset++) {
    if (!delimiterStepReportsClosing(masked, offset, state)) continue;
    partial = true;
    pushUnexpectedDelimiter(
      file,
      starts,
      offset,
      masked[offset],
      diagnostics,
    );
  }
  if (state.stack.length > 0) {
    partial = true;
    pushUnclosedDelimiters(file, starts, state, diagnostics);
  }
  return partial;
}


function latexEnvironmentDiagnostics(
  file: string,
  masked: string,
  starts: readonly number[],
  diagnostics: ProjectDiagnostic[],
): boolean {
  const stack: { name: string; from: number; to: number }[] = [];
  let partial = false;
  const expression = /\\(begin|end)\s*\{([^}]*)\}/g;
  for (const match of masked.matchAll(expression)) {
    const name = match[2].trim();
    if (!name) continue;
    if (match[1] === "begin") {
      stack.push({
        name,
        from: match.index,
        to: match.index + match[0].length,
      });
      continue;
    }
    const open = stack.at(-1);
    if (open?.name === name) {
      stack.pop();
      continue;
    }
    partial = true;
    diagnostics.push({
      id: stableId("diag", file, match.index, "environment-end", name),
      source: "project-intelligence",
      severity: "error",
      code: "malformed-source",
      message: open
        ? {
            key: "expectedEndBefore" as const,
            params: {
              expected: String.raw`\end{${open.name}}`,
              found: String.raw`\end{${name}}`,
            },
          }
        : {
            key: "endWithoutBegin" as const,
            params: { command: String.raw`\end{${name}}` },
          },
      location: location(
        file,
        starts,
        match.index,
        match.index + match[0].length,
      ),
      related: open
        ? [
            {
              message: {
                key: "beginIsHere" as const,
                params: { command: String.raw`\begin{${open.name}}` },
              },
              location: location(file, starts, open.from, open.to),
            },
          ]
        : [],
    });
  }
  for (const open of stack.slice(-32)) {
    partial = true;
    diagnostics.push({
      id: stableId("diag", file, open.from, "environment-open", open.name),
      source: "project-intelligence",
      severity: "error",
      code: "malformed-source",
      message: {
        key: "beginWithoutEnd" as const,
        params: { command: String.raw`\begin{${open.name}}` },
      },
      location: location(file, starts, open.from, open.to),
      related: [],
    });
  }
  return partial;
}

function addUse(
  list: ProjectUse[],
  engine: ProjectIntelligenceEngine,
  file: string,
  starts: readonly number[],
  kind: ProjectUseKind,
  name: string,
  from: number,
  to: number,
  target?: string,
  syntax?: ProjectUse["syntax"],
): ProjectUse {
  const use: ProjectUse = {
    id: stableId("use", "local", file, from, kind, name),
    source: "local",
    engine,
    kind,
    name,
    location: location(file, starts, from, to),
    ...(target ? { target } : {}),
    ...(syntax ? { syntax } : {}),
    resolution: "unresolved",
    definitionIds: [],
  };
  list.push(use);
  return use;
}

function addDefinition(
  list: ProjectDefinition[],
  engine: ProjectIntelligenceEngine,
  file: string,
  starts: readonly number[],
  kind: ProjectDefinitionKind,
  name: string,
  from: number,
  to: number,
  detail?: string,
  level?: number,
  latexArguments?: LatexDefinitionArguments,
): ProjectDefinition {
  const definition: ProjectDefinition = {
    id: stableId("def", "local", file, from, kind, name),
    source: "local",
    engine,
    kind,
    name,
    location: location(file, starts, from, to),
    ...(detail ? { detail } : {}),
    ...(level === undefined ? {} : { level }),
    ...(latexArguments ? { latexArguments } : {}),
  };
  list.push(definition);
  return definition;
}

function edgeForUse(
  use: ProjectUse,
  targetFile: string | null,
  bibliographyEngine?: BibliographyEngine,
): ProjectEdge {
  const kind =
    use.kind === "include" ||
    use.kind === "import" ||
    use.kind === "link" ||
    use.kind === "asset" ||
    use.kind === "bibliography"
      ? use.kind
      : "link";
  return {
    id: stableId("edge", use.location.file, use.location.range.from, kind),
    kind,
    fromFile: use.location.file,
    location: use.location,
    rawTarget: use.name,
    targetFile,
    resolution: targetFile ? "unresolved" : "external",
    candidateFiles: [],
    ...(bibliographyEngine ? { bibliographyEngine } : {}),
  };
}

function outlineForDefinitions(
  file: string,
  definitions: readonly ProjectDefinition[],
  fullRanges: ReadonlyMap<string, SourceRange>,
): OutlineNode[] {
  const ordered = definitions
    .filter((definition) =>
      [
        "section",
        "label",
        "macro",
        "environment",
        "bibentry",
      ].includes(definition.kind),
    )
    .sort(
      (left, right) =>
        left.location.range.from - right.location.range.from ||
        left.id.localeCompare(right.id),
    );
  const outline: OutlineNode[] = [];
  const sectionStack: { level: number; id: string }[] = [];
  for (const definition of ordered) {
    const isSection = definition.kind === "section";
    const enclosingLevel =
      sectionStack.length > 0 ? sectionStack.at(-1)?.level ?? 0 : 0;
    const level = isSection
      ? Math.max(0, definition.level ?? 0)
      : enclosingLevel;
    if (isSection) {
      while (
        sectionStack.length > 0 &&
        (sectionStack.at(-1)?.level ?? 0) >= level
      ) {
        sectionStack.pop();
      }
    }
    const id = stableId(
      "outline",
      file,
      definition.location.range.from,
      definition.kind,
    );
    outline.push({
      id,
      file,
      title: definition.name,
      kind: definition.kind,
      level,
      parentId: sectionStack.at(-1)?.id ?? null,
      range: fullRanges.get(definition.id) ?? definition.location.range,
      definitionId: definition.id,
    });
    if (isSection) sectionStack.push({ level, id });
  }
  return outline;
}

interface LatexGroup {
  readonly from: number;
  readonly to: number;
  readonly contentFrom: number;
  readonly contentTo: number;
}

function skipLatexWhitespace(source: string, start: number): number {
  let cursor = start;
  while (/\s/u.test(source[cursor] ?? "")) cursor += 1;
  return cursor;
}

function latexGroup(
  source: string,
  start: number,
  opening = "{",
  closing = "}",
): LatexGroup | null {
  const from = skipLatexWhitespace(source, start);
  const to = latexBalancedGroupEnd(
    source,
    from,
    opening,
    closing,
  );
  if (to === null) return null;
  return {
    from,
    to,
    contentFrom: from + 1,
    contentTo: to - 1,
  };
}

interface LatexDefinitionName {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly next: number;
}

function latexDefinitionName(
  source: string,
  start: number,
  requireBraces: boolean,
): LatexDefinitionName | null {
  const cursor = skipLatexWhitespace(source, start);
  if (source[cursor] === "{") {
    const group = latexGroup(source, cursor);
    if (!group) return null;
    const content = source.slice(
      group.contentFrom,
      group.contentTo,
    );
    const match = /\\([\p{L}\p{M}@]+|.)/u.exec(content.trim());
    if (match?.[0] !== content.trim()) return null;
    const slash = source.indexOf("\\", group.contentFrom);
    return {
      name: match[1],
      from: slash + 1,
      to: slash + 1 + match[1].length,
      next: group.to,
    };
  }
  if (requireBraces || source[cursor] !== "\\") return null;
  const match = /^\\([\p{L}\p{M}@]+|.)/u.exec(source.slice(cursor));
  if (!match) return null;
  return {
    name: match[1],
    from: cursor + 1,
    to: cursor + 1 + match[1].length,
    next: cursor + match[0].length,
  };
}

function snippetPlaceholder(
  index: number,
  defaultValue?: string,
): string {
  const escaped = defaultValue
    ?.trim()
    .replace(/[\\$}]/gu, String.raw`\$&`);
  return escaped
    ? `\${${index}:${escaped}}`
    : `\${${index}}`;
}

function classicLatexArguments(
  source: string,
  masked: string,
  start: number,
): { readonly arguments: LatexDefinitionArguments; readonly next: number } {
  let cursor = start;
  let argumentCount = 0;
  let optionalDefault: string | undefined;
  const count = latexGroup(masked, cursor, "[", "]");
  if (
    count &&
    /^\d$/u.test(
      source.slice(count.contentFrom, count.contentTo).trim(),
    )
  ) {
    argumentCount = Number(
      source.slice(count.contentFrom, count.contentTo).trim(),
    );
    cursor = count.to;
    const defaultValue = latexGroup(masked, cursor, "[", "]");
    if (defaultValue) {
      optionalDefault = source.slice(
        defaultValue.contentFrom,
        defaultValue.contentTo,
      );
      cursor = defaultValue.to;
    }
  }

  let completionSnippet = "";
  for (let index = 1; index <= argumentCount; index += 1) {
    completionSnippet +=
      index === 1 && optionalDefault !== undefined
        ? `[${snippetPlaceholder(index, optionalDefault)}]`
        : `{${snippetPlaceholder(index)}}`;
  }
  return {
    arguments: {
      syntax: "classic",
      requiredCount:
        argumentCount - (optionalDefault === undefined ? 0 : 1),
      optionalCount: optionalDefault === undefined ? 0 : 1,
      ...(optionalDefault === undefined ? {} : { optionalDefault }),
      completionSnippet,
    },
    next: cursor,
  };
}

function xparseDelimiterToken(
  source: string,
  start: number,
): { readonly value: string; readonly next: number } {
  const cursor = skipLatexWhitespace(source, start);
  if (source[cursor] === "{") {
    const group = latexGroup(source, cursor);
    if (group) {
      return {
        value: source.slice(group.contentFrom, group.contentTo),
        next: group.to,
      };
    }
  }
  if (source[cursor] === "\\") {
    const match = /^\\(?:[\p{L}\p{M}@]+|.)/u.exec(
      source.slice(cursor),
    );
    if (match) {
      return { value: match[0], next: cursor + match[0].length };
    }
  }
  return {
    value: source[cursor] ?? "",
    next: Math.min(source.length, cursor + 1),
  };
}

interface XparseState {
  completionSnippet: string;
  requiredCount: number;
  optionalCount: number;
  placeholder: number;
  cursor: number;
}

function skipXparseModifiers(
  specification: string,
  cursor: number,
): number {
  let next = skipLatexWhitespace(specification, cursor);
  while (
    specification[next] === "+" ||
    specification[next] === "!"
  ) {
    next = skipLatexWhitespace(specification, next + 1);
  }
  while (specification[next] === ">") {
    const processor = latexGroup(specification, next + 1);
    next = skipLatexWhitespace(
      specification,
      processor?.to ?? specification.length,
    );
  }
  return next;
}

function xparseSimpleArgument(type: string, state: XparseState): boolean {
  if (type === "m" || type === "b" || type === "v") {
    state.completionSnippet += `{${snippetPlaceholder(state.placeholder)}}`;
    state.placeholder += 1;
    state.requiredCount += 1;
    return true;
  }
  if (type === "o") {
    state.completionSnippet += `[${snippetPlaceholder(state.placeholder)}]`;
    state.placeholder += 1;
    state.optionalCount += 1;
    return true;
  }
  return false;
}

function xparseOptionalDefault(
  specification: string,
  state: XparseState,
): void {
  const defaultValue = latexGroup(specification, state.cursor);
  const value = defaultValue
    ? specification.slice(
        defaultValue.contentFrom,
        defaultValue.contentTo,
      )
    : undefined;
  state.cursor = defaultValue?.to ?? state.cursor;
  state.completionSnippet += `[${snippetPlaceholder(state.placeholder, value)}]`;
  state.placeholder += 1;
  state.optionalCount += 1;
}

function xparseSwitch(
  type: string,
  specification: string,
  state: XparseState,
): void {
  if (type === "t") {
    state.cursor = xparseDelimiterToken(
      specification,
      state.cursor,
    ).next;
  }
  state.completionSnippet += snippetPlaceholder(state.placeholder);
  state.placeholder += 1;
  state.optionalCount += 1;
}

function xparseDelimited(
  type: string,
  specification: string,
  state: XparseState,
): void {
  const left = xparseDelimiterToken(specification, state.cursor);
  const right = xparseDelimiterToken(specification, left.next);
  state.cursor = right.next;
  if (type === "R" || type === "D") {
    state.cursor = latexGroup(specification, state.cursor)?.to ?? state.cursor;
  }
  state.completionSnippet += `${left.value}${snippetPlaceholder(state.placeholder)}${right.value}`;
  state.placeholder += 1;
  if (type === "r" || type === "R") state.requiredCount += 1;
  else state.optionalCount += 1;
}

function xparseEmbellishment(
  type: string,
  specification: string,
  state: XparseState,
): void {
  state.cursor = latexGroup(specification, state.cursor)?.to ?? state.cursor;
  if (type === "E") {
    state.cursor = latexGroup(specification, state.cursor)?.to ?? state.cursor;
  }
  state.completionSnippet += snippetPlaceholder(state.placeholder);
  state.placeholder += 1;
  state.optionalCount += 1;
}

function xparseArgument(
  type: string,
  specification: string,
  state: XparseState,
): void {
  if (xparseSimpleArgument(type, state)) return;
  if (type === "O") {
    xparseOptionalDefault(specification, state);
    return;
  }
  if (type === "s" || type === "t") {
    xparseSwitch(type, specification, state);
    return;
  }
  if (type === "r" || type === "R" || type === "d" || type === "D") {
    xparseDelimited(type, specification, state);
    return;
  }
  if (type === "e" || type === "E") {
    xparseEmbellishment(type, specification, state);
  }
}

function xparseLatexArguments(
  specification: string,
): LatexDefinitionArguments {
  const state: XparseState = {
    completionSnippet: "",
    requiredCount: 0,
    optionalCount: 0,
    placeholder: 1,
    cursor: 0,
  };

  while (state.cursor < specification.length) {
    state.cursor = skipXparseModifiers(specification, state.cursor);
    const type = specification[state.cursor];
    if (!type) break;
    state.cursor += 1;
    xparseArgument(type, specification, state);
  }

  return {
    syntax: "xparse",
    requiredCount: state.requiredCount,
    optionalCount: state.optionalCount,
    xparseSpecification: specification,
    completionSnippet: state.completionSnippet,
  };
}

function addLatexDefinitions(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
): void {
  addClassicMacroDefinitions(file, source, masked, starts, definitions);
  addXparseMacroDefinitions(file, source, masked, starts, definitions);
  addTexDefDefinitions(file, masked, starts, definitions);
  addMathOperatorDefinitions(file, masked, starts, definitions);
  addClassicEnvironmentDefinitions(file, source, masked, starts, definitions);
  addXparseEnvironmentDefinitions(file, source, masked, starts, definitions);
  addTheoremDefinitions(file, masked, starts, definitions);
}

function addClassicMacroDefinitions(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
): void {
  for (const match of masked.matchAll(
    /\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand)\*?/gu,
  )) {
    const name = latexDefinitionName(
      masked,
      match.index + match[0].length,
      false,
    );
    if (!name) continue;
    const parsed = classicLatexArguments(
      source,
      masked,
      name.next,
    );
    if (!latexGroup(masked, parsed.next)) continue;
    addDefinition(
      definitions,
      "latex",
      file,
      starts,
      "macro",
      name.name,
      name.from,
      name.to,
      `classic · ${parsed.arguments.requiredCount} required · ${parsed.arguments.optionalCount} optional`,
      undefined,
      parsed.arguments,
    );
  }

}

function addXparseMacroDefinitions(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
): void {
  for (const match of masked.matchAll(
    /\\(?:New|Renew|Provide|Declare)DocumentCommand\*?/gu,
  )) {
    const name = latexDefinitionName(
      masked,
      match.index + match[0].length,
      true,
    );
    if (!name) continue;
    const specification = latexGroup(masked, name.next);
    if (!specification) continue;
    const value = source
      .slice(specification.contentFrom, specification.contentTo)
      .trim();
    if (
      validateXparseArgumentSpecification(value).length > 0 ||
      !latexGroup(masked, specification.to)
    ) {
      continue;
    }
    const argumentsMetadata = xparseLatexArguments(value);
    addDefinition(
      definitions,
      "latex",
      file,
      starts,
      "macro",
      name.name,
      name.from,
      name.to,
      `xparse · ${value || "no arguments"}`,
      undefined,
      argumentsMetadata,
    );
  }

}

function addTexDefDefinitions(
  file: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
): void {
  for (const match of masked.matchAll(
    /\\(?:def|gdef|edef|xdef)\s*(\\(?:[\p{L}\p{M}@]+|.))((?:\s*#[1-9])*)/gu,
  )) {
    if (!latexGroup(masked, match.index + match[0].length)) continue;
    const name = match[1].slice(1);
    const argumentCount = Math.max(
      0,
      ...[...(match[2] ?? "").matchAll(/#([1-9])/gu)].map(
        (argument) => Number(argument[1]),
      ),
    );
    let completionSnippet = "";
    for (let index = 1; index <= argumentCount; index += 1) {
      completionSnippet += `{${snippetPlaceholder(index)}}`;
    }
    const nameFrom = match.index + match[0].lastIndexOf(match[1]) + 1;
    addDefinition(
      definitions,
      "latex",
      file,
      starts,
      "macro",
      name,
      nameFrom,
      nameFrom + name.length,
      `TeX definition · ${argumentCount} required`,
      undefined,
      {
        syntax: "tex-def",
        requiredCount: argumentCount,
        optionalCount: 0,
        completionSnippet,
      },
    );
  }

}

function addMathOperatorDefinitions(
  file: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
): void {
  for (const match of masked.matchAll(
    /\\DeclareMathOperator\*?\s*\{\s*\\([\p{L}\p{M}@]+)\s*\}\s*\{/gu,
  )) {
    const nameFrom =
      match.index + match[0].lastIndexOf(`\\${match[1]}`) + 1;
    addDefinition(
      definitions,
      "latex",
      file,
      starts,
      "macro",
      match[1],
      nameFrom,
      nameFrom + match[1].length,
      "math operator",
      undefined,
      {
        syntax: "classic",
        requiredCount: 0,
        optionalCount: 0,
        completionSnippet: "",
      },
    );
  }

}

function addClassicEnvironmentDefinitions(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
): void {
  for (const match of masked.matchAll(
    /\\(?:newenvironment|renewenvironment)\*?/gu,
  )) {
    const nameGroup = latexGroup(
      masked,
      match.index + match[0].length,
    );
    if (!nameGroup) continue;
    const name = source
      .slice(nameGroup.contentFrom, nameGroup.contentTo)
      .trim();
    if (!name || /[{}\\\s]/u.test(name)) continue;
    const parsed = classicLatexArguments(
      source,
      masked,
      nameGroup.to,
    );
    const beginBody = latexGroup(masked, parsed.next);
    if (!beginBody || !latexGroup(masked, beginBody.to)) continue;
    const nameFrom =
      nameGroup.contentFrom +
      source
        .slice(nameGroup.contentFrom, nameGroup.contentTo)
        .indexOf(name);
    addDefinition(
      definitions,
      "latex",
      file,
      starts,
      "environment",
      name,
      nameFrom,
      nameFrom + name.length,
      `classic · ${parsed.arguments.requiredCount} required · ${parsed.arguments.optionalCount} optional`,
      undefined,
      parsed.arguments,
    );
  }

}

function addXparseEnvironmentDefinitions(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
): void {
  for (const match of masked.matchAll(
    /\\(?:New|Renew|Provide|Declare)DocumentEnvironment\*?/gu,
  )) {
    const nameGroup = latexGroup(
      masked,
      match.index + match[0].length,
    );
    if (!nameGroup) continue;
    const name = source
      .slice(nameGroup.contentFrom, nameGroup.contentTo)
      .trim();
    const specification = latexGroup(masked, nameGroup.to);
    if (!name || !specification) continue;
    const value = source
      .slice(specification.contentFrom, specification.contentTo)
      .trim();
    const beginBody = latexGroup(masked, specification.to);
    if (
      validateXparseArgumentSpecification(value).length > 0 ||
      !beginBody ||
      !latexGroup(masked, beginBody.to)
    ) {
      continue;
    }
    const nameFrom =
      nameGroup.contentFrom +
      source
        .slice(nameGroup.contentFrom, nameGroup.contentTo)
        .indexOf(name);
    addDefinition(
      definitions,
      "latex",
      file,
      starts,
      "environment",
      name,
      nameFrom,
      nameFrom + name.length,
      `xparse · ${value || "no arguments"}`,
      undefined,
      xparseLatexArguments(value),
    );
  }

}

function addTheoremDefinitions(
  file: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
): void {
  for (const match of masked.matchAll(
    /\\newtheorem\*?\s*\{\s*([^{}\s]+)\s*\}\s*\{/gu,
  )) {
    const nameFrom =
      match.index + match[0].lastIndexOf(match[1]);
    addDefinition(
      definitions,
      "latex",
      file,
      starts,
      "environment",
      match[1],
      nameFrom,
      nameFrom + match[1].length,
      THEOREM_ENVIRONMENT_DETAIL,
      undefined,
      {
        syntax: "classic",
        requiredCount: 0,
        optionalCount: 0,
        completionSnippet: "",
      },
    );
  }
}

function latexPackageReferences(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  closingByOpening: CommandGroupIndex,
): PackageReference[] {
  const refs: PackageReference[] = [];
  const packageCommands =
    /\\(usepackage|RequirePackage|RequirePackageWithOptions|documentclass|LoadClass|LoadClassWithOptions)\*?(?![A-Za-z@])/g;
  for (const match of masked.matchAll(packageCommands)) {
    const kind = match[1].toLowerCase().includes("class")
      ? "class"
      : "package";
    const group = commandGroups(
      masked,
      match.index + match[0].length,
      closingByOpening,
    ).find((candidate) => candidate.open === "{");
    if (!group) continue;
    for (const token of latexLogicalGroupTokens(source, group, true)) {
      refs.push({
        name: token.name,
        kind,
        location: location(file, starts, token.from, token.to),
      });
    }
  }
  return refs;
}

function latexAdditionalSyntax(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
  uses: ProjectUse[],
  edges: ProjectEdge[],
): void {
  addDefinition(
    definitions,
    "latex",
    file,
    starts,
    "file",
    file,
    0,
    0,
    "Project source file",
  );

  addLatexDefinitions(
    file,
    source,
    masked,
    starts,
    definitions,
  );

  const closingByOpening = buildCommandGroupIndex(masked);
  addLatexKeyedDefinitions(
    file,
    source,
    masked,
    starts,
    definitions,
    closingByOpening,
  );
  addLatexKeyUses(file, source, masked, starts, uses, closingByOpening);
  addLatexGlossaryUses(file, source, masked, starts, uses, closingByOpening);
  addLatexInputEdges(file, masked, starts, uses, edges);
  addLatexImportEdges(file, masked, starts, uses, edges);
  addLatexAssetEdges(file, masked, starts, uses, edges);
  addLatexLinkEdges(file, masked, starts, uses, edges);
  addLatexBibliographyEdges(file, masked, starts, uses, edges);
  addLatexCommandCandidates(file, masked, starts, uses);
}

function addLatexKeyedDefinitions(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  definitions: ProjectDefinition[],
  closingByOpening: CommandGroupIndex,
): void {
  const keyedDefinitions = /\\(label|hypertarget)\*?(?![A-Za-z@])/g;
  for (const match of masked.matchAll(keyedDefinitions)) {
    const group = commandGroups(
      masked,
      match.index + match[0].length,
      closingByOpening,
    ).find((candidate) => candidate.open === "{");
    if (!group) continue;
    for (const token of latexLogicalGroupTokens(source, group, false)) {
      addDefinition(
        definitions,
        "latex",
        file,
        starts,
        match[1] === "label" ? "label" : "anchor",
        token.name,
        token.from,
        token.to,
      );
    }
  }

}

function addLatexKeyUses(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  uses: ProjectUse[],
  closingByOpening: CommandGroupIndex,
): void {
  for (const token of latexCommandKeyTokensFromMasked(
    source,
    masked,
    closingByOpening,
  )) {
    addUse(
      uses,
      "latex",
      file,
      starts,
      token.kind,
      token.name,
      token.from,
      token.to,
      undefined,
      "explicit",
    );
  }

}

function addLatexGlossaryUses(
  file: string,
  source: string,
  masked: string,
  starts: readonly number[],
  uses: ProjectUse[],
  closingByOpening: CommandGroupIndex,
): void {
  const glossaryUses =
    /\\(glssymbol|glsdesc|glslink|glspl|Glspl|GLSpl|gls|Gls|GLS|acrshort|acrlong|acrfull|acs|acl|acf|Acs|Acl|Acf|ac|Ac)\*?(?![A-Za-z@])/g;
  for (const match of masked.matchAll(glossaryUses)) {
    const group = commandGroups(
      masked,
      match.index + match[0].length,
      closingByOpening,
    ).find((candidate) => candidate.open === "{");
    if (!group) continue;
    for (const token of latexLogicalGroupTokens(source, group, false)) {
      addUse(
        uses,
        "latex",
        file,
        starts,
        "glossary",
        token.name,
        token.from,
        token.to,
        undefined,
        "explicit",
      );
    }
  }

}

function addLatexInputEdges(
  file: string,
  masked: string,
  starts: readonly number[],
  uses: ProjectUse[],
  edges: ProjectEdge[],
): void {
  const inputCommands =
    /\\(input|include|subfile|InputIfFileExists)\s*\{([^}]*)\}/g;
  for (const match of masked.matchAll(inputCommands)) {
    if (match[1] === "input" || match[1] === "include") continue;
    const raw = match[2].trim();
    const nameOffset =
      match.index + match[0].lastIndexOf("{") + 1;
    const target = resolveProjectPath(file, raw);
    const use = addUse(
      uses,
      "latex",
      file,
      starts,
      "include",
      raw,
      nameOffset,
      nameOffset + match[2].length,
      target ?? undefined,
    );
    edges.push(edgeForUse(use, target));
  }

}

function addLatexImportEdges(
  file: string,
  masked: string,
  starts: readonly number[],
  uses: ProjectUse[],
  edges: ProjectEdge[],
): void {
  const imports =
    /\\(import|subimport|inputfrom|subinputfrom|includefrom|subincludefrom)\*?\s*\{([^}]*)\}\s*\{([^}]*)\}/gi;
  for (const match of masked.matchAll(imports)) {
    const raw = `${match[2].trim().replace(/(?<!\/)\/+$/, "")}/${match[3].trim()}`;
    const nameOffset =
      match.index + match[0].lastIndexOf("{") + 1;
    const target = resolveProjectPath(file, raw);
    const use = addUse(
      uses,
      "latex",
      file,
      starts,
      "import",
      raw,
      nameOffset,
      nameOffset + match[3].length,
      target ?? undefined,
    );
    edges.push(edgeForUse(use, target));
  }

}

const NO_SEARCH_PATHS: LatexSearchPaths = { graphics: [], svg: [] };
const SEARCH_PATH_COMMAND = /\\(?:graphicspath|svgpath)\s*\{/g;

function closingBrace(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    const character = text[index];
    if (character === "{") depth++;
    else if (character === "}" && --depth === 0) return index;
  }
  return -1;
}

function latexSearchPathsIn(file: string, masked: string): LatexSearchPaths {
  const commands: string[] = [];
  for (const match of masked.matchAll(SEARCH_PATH_COMMAND)) {
    const close = closingBrace(masked, match.index + match[0].length - 1);
    if (close !== -1) commands.push(masked.slice(match.index, close + 1));
  }
  return commands.length > 0
    ? latexSearchPaths([{ path: file, text: commands.join("\n") }])
    : NO_SEARCH_PATHS;
}

const ASSET_SEARCH_PATHS: Readonly<Record<string, "graphics" | "svg">> = {
  includegraphics: "graphics",
  includepdf: "graphics",
  includesvg: "svg",
};

function addLatexAssetEdges(
  file: string,
  masked: string,
  starts: readonly number[],
  uses: ProjectUse[],
  edges: ProjectEdge[],
): void {
  const assets =
    /\\(includegraphics|includesvg|includepdf|lstinputlisting|verbatiminput)\*?(?:\s*\[[^\]]*\])?\s*\{([^}]*)\}/g;
  for (const match of masked.matchAll(assets)) {
    const raw = match[2].trim();
    const nameOffset =
      match.index + match[0].lastIndexOf("{") + 1;
    const target = resolveProjectPath(file, raw);
    const use = addUse(
      uses,
      "latex",
      file,
      starts,
      "asset",
      raw,
      nameOffset,
      nameOffset + match[2].length,
      target ?? undefined,
    );
    const searchPath = ASSET_SEARCH_PATHS[match[1]];
    edges.push({ ...edgeForUse(use, target), ...(searchPath ? { searchPath } : {}) });
  }

  const mintedAssets =
    /\\inputminted\*?(?:\s*\[[^\]]*\])?\s*\{[^}]*\}\s*\{([^}]*)\}/g;
  for (const match of masked.matchAll(mintedAssets)) {
    const raw = match[1].trim();
    const nameOffset = match.index + match[0].lastIndexOf("{") + 1;
    const target = resolveProjectPath(file, raw);
    const use = addUse(
      uses,
      "latex",
      file,
      starts,
      "asset",
      raw,
      nameOffset,
      nameOffset + match[1].length,
      target ?? undefined,
    );
    edges.push(edgeForUse(use, target));
  }

}

function addLatexLinkEdges(
  file: string,
  masked: string,
  starts: readonly number[],
  uses: ProjectUse[],
  edges: ProjectEdge[],
): void {
  const links = /\\(?:href|url)\s*\{([^}]*)\}/g;
  for (const match of masked.matchAll(links)) {
    const raw = match[1].trim();
    if (!raw) continue;
    const nameOffset = match.index + match[0].lastIndexOf("{") + 1;
    const hash = raw.indexOf("#");
    const rawPath = hash >= 0 ? raw.slice(0, hash) : raw;
    const anchorName = hash >= 0 ? raw.slice(hash + 1) : "";
    const external = /^[a-z][a-z0-9+.-]*:/iu.test(rawPath) || rawPath.startsWith("//");
    if (anchorName && !external) {
      addUse(
        uses,
        "latex",
        file,
        starts,
        "reference",
        anchorName,
        nameOffset + hash + 1,
        nameOffset + raw.length,
        rawPath
          ? `${resolveProjectPath(file, rawPath) ?? rawPath}#${anchorName}`
          : undefined,
        "explicit",
      );
    }
    if (!rawPath) continue;
    const target = resolveProjectPath(file, rawPath);
    const use = addUse(
      uses,
      "latex",
      file,
      starts,
      "link",
      raw,
      nameOffset,
      nameOffset + raw.length,
      target ?? undefined,
    );
    edges.push(edgeForUse(use, target));
  }

}

function addLatexBibliographyEdges(
  file: string,
  masked: string,
  starts: readonly number[],
  uses: ProjectUse[],
  edges: ProjectEdge[],
): void {
  const bibliographies =
    /\\(bibliography|addbibresource)\*?(?:\s*\[[^\]]*\])?\s*\{([^}]*)\}/g;
  for (const match of masked.matchAll(bibliographies)) {
    const bibliographyEngine: BibliographyEngine =
      match[1] === "addbibresource" ? "biblatex" : "latex";
    const valueOffset =
      match.index + match[0].lastIndexOf("{") + 1;
    for (const keyMatch of match[2].matchAll(/[^,]+/g)) {
      const rawSegment = keyMatch[0];
      const raw = rawSegment.trim();
      if (!raw) continue;
      const leading = rawSegment.length - rawSegment.trimStart().length;
      const nameOffset = valueOffset + keyMatch.index + leading;
      const target =
        bibliographyCandidatePaths(raw, file, bibliographyEngine)[0] ?? null;
      const use = addUse(
        uses,
        "latex",
        file,
        starts,
        "bibliography",
        raw,
        nameOffset,
        nameOffset + raw.length,
        target ?? undefined,
      );
      edges.push(
        edgeForUse(
          use,
          target,
          bibliographyEngine === "biblatex" ? bibliographyEngine : undefined,
        ),
      );
    }
  }

}

function addLatexCommandCandidates(
  file: string,
  masked: string,
  starts: readonly number[],
  uses: ProjectUse[],
): void {
  const commandUse = /\\([\p{L}\p{M}@]+)/gu;
  for (const match of masked.matchAll(commandUse)) {
    const nameOffset = match.index + 1;
    addUse(
      uses,
      "latex",
      file,
      starts,
      "macro",
      match[1],
      nameOffset,
      nameOffset + match[1].length,
      undefined,
      "candidate",
    );
  }
}

interface LegacyContext {
  readonly engine: ProjectIntelligenceEngine;
  readonly file: string;
  readonly source: string;
  readonly starts: readonly number[];
  readonly definitions: ProjectDefinition[];
  readonly uses: ProjectUse[];
  readonly edges: ProjectEdge[];
  readonly fullRanges: Map<string, SourceRange>;
}

const EDGE_USE_KINDS = new Set<ProjectUseKind>([
  "include",
  "import",
  "link",
  "asset",
  "bibliography",
]);

function legacyDefinitionSkipped(
  engine: ProjectIntelligenceEngine,
  symbol: Sym,
): boolean {
  return engine === "latex" && symbol.kind === "label";
}

function addLegacyDefinitions(
  context: LegacyContext,
  symbols: readonly Sym[],
): void {
  const { engine, file, starts, definitions, fullRanges } = context;
  for (const symbol of symbols) {
    if (legacyDefinitionSkipped(engine, symbol)) continue;
    const kind = definitionKind(symbol);
    if (!kind) continue;
    if (
      engine === "latex" &&
      (kind === "macro" || kind === "environment")
    ) {
      continue;
    }
    const definition = addDefinition(
      definitions,
      engine,
      file,
      starts,
      kind,
      symbol.name,
      symbol.nameFrom,
      symbol.nameTo,
      undefined,
      symbol.level,
    );
    fullRanges.set(
      definition.id,
      rangeFromOffsets(starts, symbol.from, symbol.to),
    );
  }
}

function legacyUseSkipped(
  engine: ProjectIntelligenceEngine,
  kind: ProjectUseKind,
): boolean {
  return engine === "latex" && (kind === "reference" || kind === "citation");
}

function legacyUseTarget(
  engine: ProjectIntelligenceEngine,
  file: string,
  symbol: Sym,
): string | undefined {
  if (symbol.kind === "inputedge" && engine === "latex") {
    return resolveProjectPath(file, symbol.name) ?? undefined;
  }
  return symbol.target;
}

/** An `\\input` shown in verbatim text opens nothing. */
function withoutShownInputs(uses: readonly Sym[], source: string): readonly Sym[] {
  if (!uses.some((use) => use.kind === "inputedge")) return uses;
  const masked = maskLatexIgnoredRegions(source);
  return uses.filter((use) => use.kind !== "inputedge" || masked[use.from] === "\\");
}

function legacyUseSyntax(symbol: Sym): ProjectUse["syntax"] {
  return symbol.counter ? "counter" : "explicit";
}

function addLegacyUses(
  context: LegacyContext,
  symbols: readonly Sym[],
): void {
  const { engine, file, source, starts, uses, edges } = context;
  for (const symbol of symbols) {
    const kind = projectUseKind(symbol, source);
    if (!kind) continue;
    if (legacyUseSkipped(engine, kind)) continue;
    const target = legacyUseTarget(engine, file, symbol);
    const use = addUse(
      uses,
      engine,
      file,
      starts,
      kind,
      symbol.name,
      symbol.nameFrom,
      symbol.nameTo,
      target,
      legacyUseSyntax(symbol),
    );
    if (EDGE_USE_KINDS.has(kind)) {
      edges.push(edgeForUse(use, target ?? null));
    }
  }
}

function analyzeLatexBody(
  context: LegacyContext,
  diagnostics: ProjectDiagnostic[],
): {
  partial: boolean;
  packageRefs: PackageReference[];
  searchPaths: LatexSearchPaths;
  unitFacts: LatexUnitFacts | undefined;
} {
  const { file, source, starts, definitions, uses, edges } = context;
  const ignored = latexIgnoredRanges(source);
  const masked = maskLatexIgnoredRegions(source, ignored);
  const unitFacts = latexUnitFacts(file, source, masked);
  latexAdditionalSyntax(
    file,
    source,
    masked,
    starts,
    definitions,
    uses,
    edges,
  );
  const packageRefs = latexPackageReferences(
    file,
    source,
    masked,
    starts,
    buildCommandGroupIndex(masked),
  );
  const ast = astAugmentLatexFile(file, source, starts);
  if (ast) definitions.push(...ast.definitions);
  const searchPaths = latexSearchPathsIn(file, masked);
  const novalidate = scanLatexNovalidate(source, ignored);
  if (novalidate.fileDisabled) {
    return { partial: false, packageRefs, searchPaths, unitFacts };
  }
  const checked = maskNovalidateRegions(masked, novalidate.regions);
  const delimiterPartial = addDelimiterDiagnostics(
    file,
    checked,
    starts,
    diagnostics,
  );
  const environmentPartial = latexEnvironmentDiagnostics(
    file,
    checked,
    starts,
    diagnostics,
  );
  return {
    partial: delimiterPartial || environmentPartial,
    packageRefs,
    searchPaths,
    unitFacts,
  };
}

function bibitemEntries(
  definitions: readonly ProjectDefinition[],
  fullRanges: ReadonlyMap<string, SourceRange>,
) {
  return definitions
    .filter((definition) => definition.kind === "bibentry")
    .map((definition) => ({
      id: stableId(
        "bib",
        definition.location.file,
        definition.location.range.from,
        definition.name,
      ),
      key: definition.name,
      type: "bibitem",
      file: definition.location.file,
      range:
        fullRanges.get(definition.id) ?? definition.location.range,
      keyRange: definition.location.range,
      typeRange: definition.location.range,
      fields: [],
      complete: true,
      duplicate: false,
      duplicateIndex: 0,
      duplicateCount: 1,
      ...bibliographyEntrySummary(
        "bibitem",
        definition.location.file,
        [],
      ),
    }));
}

export function analyzeProjectFile(
  file: string,
  source: string,
  sourceRevision: number,
): FileAnalysis {
  const engine = engineForPath(file);
  if (!engine) {
    throw new Error(`Unsupported project-intelligence file: ${file}`);
  }
  if (engine === "bibtex") {
    return parseBibtexIntelligence(file, source, sourceRevision);
  }

  const starts = lineStarts(source);
  const legacy = parseFile(file, source);
  const diagnostics: ProjectDiagnostic[] = [];
  const context: LegacyContext = {
    engine,
    file,
    source,
    starts,
    definitions: [],
    uses: [],
    edges: [],
    fullRanges: new Map<string, SourceRange>(),
  };

  addLegacyDefinitions(context, legacy.defs);
  addLegacyUses(context, engine === "latex" ? withoutShownInputs(legacy.uses, source) : legacy.uses);

  let partial = false;
  let packageRefs: PackageReference[] = [];
  let searchPaths = NO_SEARCH_PATHS;
  let unitFacts: LatexUnitFacts | undefined;
  if (engine === "latex") {
    const latex = analyzeLatexBody(context, diagnostics);
    partial = latex.partial;
    packageRefs = latex.packageRefs;
    searchPaths = latex.searchPaths;
    unitFacts = latex.unitFacts;
  }

  const uniqueDefinitions = uniqueById(context.definitions);
  const uniqueUses = uniqueById(context.uses);
  const uniqueEdges = uniqueById(context.edges);
  const bibliographyEntries =
    engine === "latex"
      ? bibitemEntries(uniqueDefinitions, context.fullRanges)
      : [];
  return {
    file,
    engine,
    sourceRevision,
    contentHash: sourceHash(source),
    status: partial ? "partial" : "success",
    ...(partial
      ? {
          statusReason:
            "Recovery retained structure around malformed source.",
        }
      : {}),
    outline: outlineForDefinitions(
      file,
      uniqueDefinitions,
      context.fullRanges,
    ),
    definitions: uniqueDefinitions,
    uses: uniqueUses,
    edges: uniqueEdges,
    diagnostics,
    bibliographyEntries,
    ...(packageRefs.length ? { packageRefs } : {}),
    ...(searchPaths.graphics.length || searchPaths.svg.length
      ? { latexSearchPaths: searchPaths }
      : {}),
    ...(unitFacts ? { latexUnit: unitFacts } : {}),
  };
}
