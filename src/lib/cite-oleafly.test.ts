import { describe, expect, it } from "vitest";
import {
  bibtexHasOleaflyEntry,
  findOleaflyCitationKey,
  LEGACY_OLEAFLY_CITATION_KEY,
  oleaflyBibtex,
  oleaflyBibtexTokens,
  OLEAFLY_CITATION_AUTHOR,
  OLEAFLY_CITATION_KEY,
  OLEAFLY_CITATION_TITLE,
  OLEAFLY_REPOSITORY_URL,
  OLEAFLY_UPSTREAM_URL,
} from "./cite-oleafly";

describe("oleaflyBibtex", () => {
  it("produces one Simpleafy software entry with aligned metadata and the running version", () => {
    const text = oleaflyBibtex("0.4.0");
    expect(OLEAFLY_CITATION_KEY).toBe("simpleafy");
    expect(LEGACY_OLEAFLY_CITATION_KEY).toBe("oleafly");
    expect(text.startsWith("@software{simpleafy,")).toBe(true);
    expect(text).toContain(`author  = {${OLEAFLY_CITATION_AUTHOR}}`);
    expect(text).toContain(`title   = {${OLEAFLY_CITATION_TITLE}}`);
    expect(text).toContain("version = {0.4.0}");
    expect(text).toContain("url     = {https://github.com/AllenYolk/simpleafy}");
    expect(text).not.toContain("Venkateshmurthy");
    expect(text.endsWith("\n}")).toBe(true);
    const opens = text.split("{").length;
    const closes = text.split("}").length;
    expect(opens).toBe(closes);
  });

  it("leaves the version out when it is unknown", () => {
    expect(oleaflyBibtex("  ")).not.toContain("version");
  });

  it("tokenises into the same text it prints", () => {
    const joined = oleaflyBibtexTokens("0.4.0")
      .map((line) => line.map((token) => token.text).join(""))
      .join("\n");
    expect(joined).toBe(oleaflyBibtex("0.4.0"));
    expect(oleaflyBibtexTokens("0.4.0")[0]?.map((token) => token.kind)).toEqual([
      "entry",
      "punctuation",
      "key",
      "punctuation",
    ]);
  });

  it("recognises both the current simpleafy key and legacy oleafly key regardless of type and spacing", () => {
    expect(findOleaflyCitationKey("@software{simpleafy,\n title={x}}")).toBe("simpleafy");
    expect(findOleaflyCitationKey("@misc{ Simpleafy ,\n title={x}}")).toBe("Simpleafy");
    expect(findOleaflyCitationKey("@misc{ Oleafly ,\n title={x}}")).toBe("Oleafly");
    expect(
      findOleaflyCitationKey("@software{oleafly,\n title={old}}\n@software{simpleafy,\n title={new}}"),
    ).toBe("simpleafy");
    expect(bibtexHasOleaflyEntry("@software{simpleafy,\n title={x}}")).toBe(true);
    expect(bibtexHasOleaflyEntry("@misc{ Oleafly ,\n title={x}}")).toBe(true);
    expect(bibtexHasOleaflyEntry("@article{simpleafy2026,\n title={x}}")).toBe(false);
    expect(bibtexHasOleaflyEntry("@article{oleafly2026,\n title={x}}")).toBe(false);
    expect(bibtexHasOleaflyEntry("")).toBe(false);
  });

  it("keeps Simpleafy repository and Oleafly upstream URLs distinct", () => {
    expect(OLEAFLY_REPOSITORY_URL).toBe("https://github.com/AllenYolk/simpleafy");
    expect(OLEAFLY_UPSTREAM_URL).toBe("https://github.com/Oleafly/Oleafly");
  });
});
