import { describe, it, expect } from "vitest";
import { parseEntry, generateCiteKey, setKey, stringifyBibEntry } from "./bibtex";
import { findKeyByDoi } from "./dedup";
import { required } from "../test-utils";

describe("parseEntry", () => {
  const bib = "@article{smith21, title = {A {Great} Paper}, author = {Smith, Jane and Doe, John}, year = {2021}, doi = {10.1/x}}";
  it("parses type, key, and fields (including nested braces)", () => {
    const p = required(parseEntry(bib));
    expect(p.type).toBe("article");
    expect(p.key).toBe("smith21");
    expect(p.fields.title).toBe("A {Great} Paper");
    expect(p.fields.year).toBe("2021");
    expect(p.fields.doi).toBe("10.1/x");
  });
  it("returns null for non-bibtex", () => {
    expect(parseEntry("not bibtex")).toBeNull();
  });
  it("reads quoted and bare values and skips junk before a field name", () => {
    const p = required(
      parseEntry('@misc{k, junk 9 note = "quoted", year = 2020}'),
    );
    expect(p.fields).toEqual({ note: "quoted", year: "2020" });
  });
  it("starts a field name at the beginning of a letter run", () => {
    const p = required(parseEntry("@misc{k, abctitle = {T}}"));
    expect(p.fields).toEqual({ abctitle: "T" });
  });
});

describe("stringifyBibEntry", () => {
  it("renders a valid bibtex entry, skipping empty fields", () => {
    const out = stringifyBibEntry({
      type: "article",
      key: "smith2021great",
      fields: { title: "A Great Paper", author: "Smith, Jane", year: "2021", journal: "" },
    });
    expect(out).toBe("@article{smith2021great,\n  title = {A Great Paper},\n  author = {Smith, Jane},\n  year = {2021}\n}");
    expect(required(parseEntry(out)).fields).toEqual({
      title: "A Great Paper",
      author: "Smith, Jane",
      year: "2021",
    });
  });
});

describe("generateCiteKey", () => {
  it("builds authorYEARword from the first author, year, and first title word", () => {
    const fields = { author: "Smith, Jane and Doe, John", year: "2021", title: "Deep learning of things" };
    expect(generateCiteKey(fields, new Set())).toBe("smith2021deep");
  });
  it("dedupes against existing keys with a letter suffix", () => {
    const fields = { author: "Smith, Jane", year: "2021", title: "Deep nets" };
    expect(generateCiteKey(fields, new Set(["smith2021deep"]))).toBe("smith2021deepa");
  });
  it("handles 'First Last' author format", () => {
    const fields = { author: "Jane Smith", year: "2020", title: "Vision" };
    expect(generateCiteKey(fields, new Set())).toBe("smith2020vision");
  });
  it("decodes TeX accents and folds Latin diacritics", () => {
    const key = (author: string, year: string, title: string) => generateCiteKey({ author, year, title }, new Set());
    expect(key(String.raw`\v{C}apek, Karel`, "1920", "R.U.R. Rossumovi univerzální roboti")).toBe("capek1920rur");
    expect(key("Čapek, Karel", "1936", "Válka s mloky")).toBe("capek1936valka");
    expect(key(String.raw`Nov{\'a}k, Jan`, "2000", "Česká škola")).toBe("novak2000ceska");
    expect(key(String.raw`\c{C}elik, Ali`, "2010", "Ölçüm")).toBe("celik2010olcum");
    expect(key("Łukasiewicz, Jan", "1920", "Żółw")).toBe("lukasiewicz1920zolw");
    expect(key("Müller, Jörg", "2019", String.raw`\"Uber die Stra\ss e`)).toBe("muller2019uber");
  });
  it("keeps keys ASCII for classic BibTeX and never returns a bare year", () => {
    const key = (author: string, year: string, title: string) => generateCiteKey({ author, year, title }, new Set());
    expect(key("Novák, Jan", "2020", "Česká škola")).toBe("novak2020ceska");
    expect(key("Иванов, Иван", "2020", "Теория")).toBe("ref2020");
    expect(key("王小明", "2020", "机器学习")).toBe("ref2020");
    expect(key("शर्मा, राम", "2020", "सिद्धांत")).toBe("ref2020");
    expect(key("Иванов, Иван", "2020", "Deep learning")).toBe("2020deep");
    expect(key("", "2021", "")).toBe("ref2021");
    expect(key("---", "2021", "a b")).toBe("ref2021");
  });
  it("stays within [a-z] past 26 collisions (no invalid chars)", () => {
    const fields = { author: "Smith, Jane", year: "2021", title: "Deep nets" };
    const base = "smith2021deep";
    const existing = new Set([base]);
    for (let i = 0; i < 26; i++) existing.add(base + String.fromCharCode(97 + i));
    const key = generateCiteKey(fields, existing);
    expect(key).toBe(`${base}aa`);
    expect(key).toMatch(/^[a-z0-9]+$/);
  });
});

describe("setKey", () => {
  it("replaces the citation key", () => {
    const out = setKey("@article{OLD, title={x}}", "newkey");
    expect(out).toContain("@article{newkey,");
    expect(out).not.toContain("OLD");
  });
});

describe("findKeyByDoi", () => {
  const bib = "@article{a2020, doi={10.1/AA}, title={x}}\n@book{b2019, title={y}}";
  it("finds an existing entry by DOI (case-insensitive)", () => {
    expect(findKeyByDoi(bib, "10.1/aa")).toBe("a2020");
  });
  it("returns null when the DOI is not present", () => {
    expect(findKeyByDoi(bib, "10.9/zz")).toBeNull();
  });
});

describe("citation helpers on sparse input", () => {
  it("finds no key for an empty DOI", () => {
    expect(findKeyByDoi("@article{a, doi={10.1/a}}", "  ")).toBeNull();
  });

  it("stops reading fields after a trailing comma", () => {
    expect(parseEntry("@misc{k, title = {T}, }")?.fields).toEqual({ title: "T" });
  });

  it("builds a key from whatever fields exist", () => {
    expect(generateCiteKey({}, new Set())).toBe("ref");
    expect(generateCiteKey({ author: "Jane Doe" }, new Set())).toBe("doe");
  });
});
