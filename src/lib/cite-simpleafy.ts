export const SIMPLEAFY_CITATION_KEY = "simpleafy";
export const SIMPLEAFY_CITATION_YEAR = 2026;
export const SIMPLEAFY_REPOSITORY_URL = "https://github.com/AllenYolk/simpleafy";
export const UPSTREAM_REPOSITORY_URL = "https://github.com/Oleafly/Oleafly";
export const SIMPLEAFY_CITATION_TITLE =
  "Simpleafy: a local-first LaTeX workspace for research writing";
export const SIMPLEAFY_CITATION_AUTHOR =
  "Huang, Yifan and {The Simpleafy contributors}";
export const SIMPLEAFY_CITATION_LICENSE = "AGPL-3.0-or-later";

export type BibtexTokenKind = "entry" | "key" | "field" | "punctuation" | "value";

export interface BibtexToken {
  readonly text: string;
  readonly kind: BibtexTokenKind;
}

export function simpleafyBibtexFields(version: string): readonly (readonly [string, string])[] {
  const cleaned = version.trim();
  return [
    ["author", SIMPLEAFY_CITATION_AUTHOR],
    ["title", SIMPLEAFY_CITATION_TITLE],
    ["year", String(SIMPLEAFY_CITATION_YEAR)],
    ...(cleaned ? [["version", cleaned] as const] : []),
    ["url", SIMPLEAFY_REPOSITORY_URL],
    ["license", SIMPLEAFY_CITATION_LICENSE],
  ];
}

export function simpleafyBibtexTokens(version: string): readonly (readonly BibtexToken[])[] {
  const fields = simpleafyBibtexFields(version);
  const width = Math.max(...fields.map(([name]) => name.length));
  const lines: BibtexToken[][] = [
    [
      { text: "@software", kind: "entry" },
      { text: "{", kind: "punctuation" },
      { text: SIMPLEAFY_CITATION_KEY, kind: "key" },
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

export function simpleafyBibtex(version: string): string {
  return simpleafyBibtexTokens(version)
    .map((line) => line.map((token) => token.text).join(""))
    .join("\n");
}

function matchBibtexCitationKey(bibtex: string, key: string): string | null {
  const match = new RegExp(`@\\w+\\s*\\{\\s*(${key})\\s*,`, "iu").exec(bibtex);
  return match?.[1] ?? null;
}

export function findSimpleafyCitationKey(bibtex: string): string | null {
  return matchBibtexCitationKey(bibtex, SIMPLEAFY_CITATION_KEY);
}

export function bibtexHasSimpleafyEntry(bibtex: string): boolean {
  return findSimpleafyCitationKey(bibtex) !== null;
}
