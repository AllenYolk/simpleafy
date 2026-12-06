export type CiteFormat = "latex";

export interface CiteSite {
  readonly kind: "prose" | "argument";
  readonly from: number;
  readonly to: number;
  readonly query: string;
  readonly bracketed: boolean;
  readonly separator: string;
}

export interface CiteInsertOptions {
  readonly latexCommand: string;
}

const WINDOW = 600;
const LATEX_ARGUMENT = /\\([a-z]*cite[a-z]*)\*?\s*(?:\[[^\]\n]*\]\s*){0,2}\{([^{}]*)$/i;
const LATEX_PROSE = /(?:^|[\s([{~,;])@((?:[\p{L}\p{M}\p{N}_:.\-+/']+(?: [\p{L}\p{M}\p{N}_:.\-+/']+){0,5} ?)?)$/u;
const NON_CITING = /author|year|title|url|date|field|list|name|full|alias|^nocite$/i;
const LATEX_KEY_TAIL = /^[^,{}\s%\\]*/;

function lineBefore(before: string): string {
  return before.slice(before.lastIndexOf("\n") + 1);
}

function inLatexComment(before: string): boolean {
  return /(?:^|[^\\])(?:\\\\)*%/.test(lineBefore(before));
}

function latexArgument(before: string): string | null {
  const match = LATEX_ARGUMENT.exec(before);
  if (!match || match[2].includes("\n\n")) return null;
  return match[2];
}

function latexSeparator(argument: string): string {
  return !argument.includes(", ") && argument.includes(",") ? "," : ", ";
}

function latexArgumentSite(before: string, pos: number): CiteSite | null {
  const argument = latexArgument(before);
  if (argument === null) return null;
  const segment = argument.slice(argument.lastIndexOf(",") + 1);
  const at = segment.lastIndexOf("@");
  if (at >= 0) {
    const query = segment.slice(at + 1);
    if (/(?:^\s)|[\n,]|\s\s/.test(query) || query.trim().split(" ").length > 6) return null;
    const prefix = segment.slice(0, at);
    if (prefix.trim() === "") {
      return { kind: "argument", from: pos - query.length - 1, to: pos, query, bracketed: false, separator: "" };
    }
    const trailing = prefix.length - prefix.trimEnd().length;
    return {
      kind: "argument",
      from: pos - query.length - 1 - trailing,
      to: pos,
      query,
      bracketed: false,
      separator: latexSeparator(argument),
    };
  }
  const query = segment.trimStart();
  if (/\s/.test(query)) return null;
  return { kind: "argument", from: pos - query.length, to: pos, query, bracketed: false, separator: "" };
}

function proseSite(pattern: RegExp, before: string, pos: number): CiteSite | null {
  const match = pattern.exec(before);
  if (!match) return null;
  const query = match[1] ?? "";
  return { kind: "prose", from: pos - query.length - 1, to: pos, query, bracketed: false, separator: "" };
}

export function citeSiteAt(text: string, pos: number, _format: CiteFormat): CiteSite | null {
  const before = text.slice(Math.max(0, pos - WINDOW), pos);
  if (inLatexComment(before)) return null;
  return latexArgumentSite(before, pos) ?? proseSite(LATEX_PROSE, before, pos);
}

function caretCiteSite(from: number, to: number): CiteSite {
  return { kind: "prose", from, to, query: "", bracketed: false, separator: "" };
}

function keyEnd(text: string, pos: number): number {
  const after = text.slice(pos, pos + WINDOW);
  return pos + (LATEX_KEY_TAIL.exec(after)?.[0].length ?? 0);
}

function latexListSite(text: string, pos: number): CiteSite {
  const argument = latexArgument(text.slice(Math.max(0, pos - WINDOW), pos)) ?? "";
  const rest = /^[^{}]*/.exec(text.slice(pos, pos + WINDOW))?.[0] ?? "";
  return { kind: "argument", from: pos, to: pos, query: "", bracketed: false, separator: latexSeparator(argument + rest) };
}

export function citeSiteAtCaret(text: string, from: number, to: number, format: CiteFormat): CiteSite {
  const caret = caretCiteSite(from, to);
  const end = keyEnd(text, to);
  const site = citeSiteAt(text, end, format);
  if (site?.query === "") return site.kind === "argument" || from === to ? site : caret;
  if (site?.kind === "argument") return latexListSite(text, end);
  return caret;
}

export function joinsCitation(site: CiteSite, from: number, to: number): boolean {
  return site.kind === "argument" || site.separator !== "" || site.from !== from || site.to !== to;
}

export function citationInsert(
  _format: CiteFormat,
  site: CiteSite,
  key: string,
  options: CiteInsertOptions,
): string {
  if (site.kind === "argument") return `${site.separator}${key}`;
  return `${site.separator}\\${options.latexCommand}{${key}}`;
}

function maskComments(source: string): string {
  return source.replace(/(^|[^\\])%[^\n]*/g, "$1");
}

export function dominantLatexCommand(sources: readonly string[]): string {
  const counts = new Map<string, number>();
  const pattern = /\\([A-Za-z]*cite[A-Za-z]*)\*?\s*(?:\[[^\]\n]*\]\s*){0,2}\{/g;
  for (const source of sources) {
    for (const match of maskComments(source).matchAll(pattern)) {
      const command = match[1];
      if (NON_CITING.test(command)) continue;
      counts.set(command, (counts.get(command) ?? 0) + 1);
    }
  }
  let best = "cite";
  let bestCount = 0;
  for (const [command, count] of counts) {
    if (count > bestCount) {
      best = command;
      bestCount = count;
    }
  }
  return best;
}
