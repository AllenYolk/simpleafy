import { describe, expect, it } from "vitest";
import {
  bibtexHasSimpleafyEntry,
  findSimpleafyCitationKey,
  simpleafyBibtex,
  simpleafyBibtexTokens,
  SIMPLEAFY_CITATION_AUTHOR,
  SIMPLEAFY_CITATION_KEY,
  SIMPLEAFY_CITATION_TITLE,
  SIMPLEAFY_REPOSITORY_URL,
  UPSTREAM_REPOSITORY_URL,
} from "./cite-simpleafy";

describe("simpleafyBibtex", () => {
  it("produces one Simpleafy software entry with aligned metadata and the running version", () => {
    const text = simpleafyBibtex("0.6.0");
    expect(SIMPLEAFY_CITATION_KEY).toBe("simpleafy");
    expect(text.startsWith("@software{simpleafy,")).toBe(true);
    expect(text).toContain(`author  = {${SIMPLEAFY_CITATION_AUTHOR}}`);
    expect(text).toContain(`title   = {${SIMPLEAFY_CITATION_TITLE}}`);
    expect(text).toContain("version = {0.6.0}");
    expect(text).toContain("url     = {https://github.com/AllenYolk/simpleafy}");
    expect(text.endsWith("\n}")).toBe(true);
    const opens = text.split("{").length;
    const closes = text.split("}").length;
    expect(opens).toBe(closes);
  });

  it("leaves the version out when it is unknown", () => {
    expect(simpleafyBibtex("  ")).not.toContain("version");
  });

  it("tokenises into the same text it prints", () => {
    const joined = simpleafyBibtexTokens("0.6.0")
      .map((line) => line.map((token) => token.text).join(""))
      .join("\n");
    expect(joined).toBe(simpleafyBibtex("0.6.0"));
    expect(simpleafyBibtexTokens("0.6.0")[0]?.map((token) => token.kind)).toEqual([
      "entry",
      "punctuation",
      "key",
      "punctuation",
    ]);
  });

  it("recognises the simpleafy citation key regardless of entry type and spacing", () => {
    expect(findSimpleafyCitationKey("@software{simpleafy,\n title={x}}")).toBe("simpleafy");
    expect(findSimpleafyCitationKey("@misc{ Simpleafy ,\n title={x}}")).toBe("Simpleafy");
    expect(bibtexHasSimpleafyEntry("@software{simpleafy,\n title={x}}")).toBe(true);
    expect(bibtexHasSimpleafyEntry("@article{simpleafy2026,\n title={x}}")).toBe(false);
    expect(bibtexHasSimpleafyEntry("")).toBe(false);
  });

  it("keeps the Simpleafy repository URL distinct from the upstream fork URL", () => {
    expect(SIMPLEAFY_REPOSITORY_URL).toBe("https://github.com/AllenYolk/simpleafy");
    expect(UPSTREAM_REPOSITORY_URL).not.toBe(SIMPLEAFY_REPOSITORY_URL);
    expect(UPSTREAM_REPOSITORY_URL).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+$/);
  });
});
