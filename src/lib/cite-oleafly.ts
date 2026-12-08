export const OLEAFLY_CITATION_KEY = "simpleafy";
export const LEGACY_OLEAFLY_CITATION_KEY = "oleafly";
export const OLEAFLY_CITATION_YEAR = 2026;
export const OLEAFLY_REPOSITORY_URL = "https://github.com/AllenYolk/simpleafy";
export const OLEAFLY_UPSTREAM_URL = "https://github.com/Oleafly/Oleafly";
export const OLEAFLY_CITATION_TITLE =
  "Simpleafy: a local-first LaTeX workspace for research writing";
export const OLEAFLY_CITATION_AUTHOR =
  "Huang, Yifan and {The Simpleafy contributors}";
export const OLEAFLY_CITATION_LICENSE = "AGPL-3.0-or-later";

export type BibtexTokenKind = "entry" | "key" | "field" | "punctuation" | "value";

export interface BibtexToken {
  readonly text: string;
  readonly kind: BibtexTokenKind;
}

export function oleaflyBibtexFields(version: string): readonly (readonly [string, string])[] {
  const cleaned = version.trim();
  return [
    ["author", OLEAFLY_CITATION_AUTHOR],
    ["title", OLEAFLY_CITATION_TITLE],
    ["year", String(OLEAFLY_CITATION_YEAR)],
    ...(cleaned ? [["version", cleaned] as const] : []),
    ["url", OLEAFLY_REPOSITORY_URL],
    ["license", OLEAFLY_CITATION_LICENSE],
  ];
}

export function oleaflyBibtexTokens(version: string): readonly (readonly BibtexToken[])[] {
  const fields = oleaflyBibtexFields(version);
  const width = Math.max(...fields.map(([name]) => name.length));
  const lines: BibtexToken[][] = [
    [
      { text: "@software", kind: "entry" },
      { text: "{", kind: "punctuation" },
      { text: OLEAFLY_CITATION_KEY, kind: "key" },
      { text: ",", kind: "punctuation" },
    ],
  ];
  fields.forEach(([name, value], index) => {
    lines.push([
      { text: `  ${name.padEnd(width)} = `, kind: "field" },
      { text: "{", kind: "punctuation" },
      { text: value, kind: "value" },
      { text: index === fields.length - 1 ? "}" : "},", kind: "punctuation" },
    ]);
  });
  lines.push([{ text: "}", kind: "punctuation" }]);
  return lines;
}

export function oleaflyBibtex(version: string): string {
  return oleaflyBibtexTokens(version)
    .map((line) => line.map((token) => token.text).join(""))
    .join("\n");
}

function matchBibtexCitationKey(bibtex: string, key: string): string | null {
  const match = new RegExp(String.raw`@\w+\s*\{\s*(${key})\s*,`, "iu").exec(bibtex);
  return match?.[1] ?? null;
}

/**
 * Finds an existing Simpleafy citation key in a bibliography file.
 * Checks the current key (`simpleafy`) first, then falls back to the legacy key (`oleafly`)
 * so existing bibliographies are deduplicated without rewriting user entries.
 */
export function findOleaflyCitationKey(bibtex: string): string | null {
  return (
    matchBibtexCitationKey(bibtex, OLEAFLY_CITATION_KEY) ??
    matchBibtexCitationKey(bibtex, LEGACY_OLEAFLY_CITATION_KEY)
  );
}

export function bibtexHasOleaflyEntry(bibtex: string): boolean {
  return findOleaflyCitationKey(bibtex) !== null;
}
