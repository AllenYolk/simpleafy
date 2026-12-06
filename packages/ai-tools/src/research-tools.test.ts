import { describe, it, expect, vi, beforeEach } from "vitest";
import { createResearchTools, type ResearchToolsHost } from "./research-tools";

describe("literature search and citation verification tools", () => {
  const searchLiterature = vi.fn();
  const verifyCitation = vi.fn();
  let host: ResearchToolsHost;

  beforeEach(() => {
    searchLiterature.mockReset();
    verifyCitation.mockReset();
    host = {
      searchLiterature,
      verifyCitation,
      retrieveProjectChunks: vi.fn(),
    };
  });

  it("literature_search asks the host's unified search with the clamped limit", async () => {
    searchLiterature.mockResolvedValue({ records: [{ id: "openalex:W123", title: "A Work" }], failures: [] });
    const tools = createResearchTools(host);
    const res = await tools.literature_search.execute({ query: "graph neural networks", limit: 99 });
    expect(searchLiterature).toHaveBeenCalledWith("graph neural networks", { limit: 25 });
    expect(res).toMatchObject({ records: [{ id: "openalex:W123" }] });
  });

  it("literature_search returns whole JSON the chat can keep, however many papers came back", async () => {
    const records = Array.from({ length: 60 }, (_, index) => ({
      id: `openalex:W${index}`,
      title: `Paper ${index}`,
      authors: ["A. Author", "B. Author"],
      abstract: "word ".repeat(400),
    }));
    searchLiterature.mockResolvedValue({ records, failures: [], cached: [] });
    const tools = createResearchTools(host);
    const res = (await tools.literature_search.execute({ query: "diffusion" })) as {
      records: { id: string; abstract: string }[];
      omitted: number;
    };
    expect(JSON.stringify(res).length).toBeLessThanOrEqual(11_000);
    expect(JSON.stringify(res, null, 2).length).toBeLessThan(40_000);
    expect(res.records[0].id).toBe("openalex:W0");
    expect(res.records[0].abstract.length).toBeLessThanOrEqual(301);
    expect(res.records.length + res.omitted).toBe(60);
    expect(res.omitted).toBeGreaterThan(0);
  });

  it("literature_search keeps smaller papers after one too big to fit, and shortens long author lists", async () => {
    const records = [
      { id: "huge", title: "T".repeat(20_000) },
      { id: "crowd", title: "Collaboration", authors: Array.from({ length: 3_000 }, (_, index) => `Author ${index}`) },
      { id: "small", title: "Small" },
    ];
    searchLiterature.mockResolvedValue({ records, failures: [], cached: [] });
    const tools = createResearchTools(host);
    const res = (await tools.literature_search.execute({ query: "x" })) as {
      records: { id: string; authors?: string[]; moreAuthors?: number }[];
      omitted: number;
    };
    expect(res.records.map((record) => record.id)).toEqual(["crowd", "small"]);
    expect(res.omitted).toBe(1);
    expect(res.records[0].authors).toHaveLength(10);
    expect(res.records[0].moreAuthors).toBe(2_990);
  });

  it("literature_search leaves a small result as it came", async () => {
    const result = { records: [{ id: "openalex:W1", title: "Short", abstract: "Brief." }], failures: [], cached: [] };
    searchLiterature.mockResolvedValue(result);
    const tools = createResearchTools(host);
    expect(await tools.literature_search.execute({ query: "x" })).toEqual(result);
  });

  it("literature_search passes known sources only", async () => {
    searchLiterature.mockResolvedValue({ records: [], failures: [] });
    const tools = createResearchTools(host);
    await tools.literature_search.execute({ query: "graph neural networks", sources: ["pubmed", "nowhere"] });
    expect(searchLiterature).toHaveBeenCalledWith("graph neural networks", { limit: 10, sources: ["pubmed"] });
  });

  it("literature_search defaults to ten results", async () => {
    searchLiterature.mockResolvedValue({ records: [], failures: [] });
    const tools = createResearchTools(host);
    await tools.literature_search.execute({ query: "graph neural networks" });
    expect(searchLiterature).toHaveBeenCalledWith("graph neural networks", { limit: 10 });
  });

  it("offers no alphaXiv tools of its own", () => {
    const tools = createResearchTools(host);
    expect(Object.keys(tools).sort()).toEqual([
      "literature_search",
      "project_library_search",
      "verify_citation",
    ]);
  });

  it("does not start an internet request before approval", async () => {
    searchLiterature.mockResolvedValue({ records: [], failures: [] });
    const confirm = vi.fn().mockResolvedValue(false);
    const tools = createResearchTools(host, { confirm });

    const res = await tools.literature_search.execute({ query: "graph neural networks" });

    expect(confirm).toHaveBeenCalledWith({
      tool: "literature_search",
      summary: "Search scholarly indexes for graph neural networks",
    });
    expect(searchLiterature).not.toHaveBeenCalled();
    expect(res).toMatchObject({ declined: true, tool: "literature_search" });
  });

  it("verify_citation passes doi and title to the host verifier", async () => {
    verifyCitation.mockResolvedValue({ verified: true, source: "doi", doi: "10.1000/example", bibtex: "@article{key, title={A Paper}}" });
    const tools = createResearchTools(host);
    await tools.verify_citation.execute({ doi: "10.1000/example", title: "A Paper" });
    expect(verifyCitation).toHaveBeenCalledWith({ doi: "10.1000/example", title: "A Paper" });
  });

  it("returns the host verdict unchanged", async () => {
    const verdict = {
      verified: false,
      source: "crossref-search",
      doi: "10.1/a",
      matchedTitle: "Attention is not all you need",
      score: 0.86,
      bibtex: null,
      reason: "No matching Crossref record found.",
    };
    verifyCitation.mockResolvedValue(verdict);
    const tools = createResearchTools(host);
    expect(await tools.verify_citation.execute({ title: "Attention Is All You Need" })).toEqual(verdict);
  });

  it("does not contact the verifier before approval", async () => {
    const confirm = vi.fn().mockResolvedValue(false);
    const tools = createResearchTools(host, { confirm });

    const res = await tools.verify_citation.execute({ doi: "10.1000/example" });

    expect(confirm).toHaveBeenCalledWith({
      tool: "verify_citation",
      summary: "Verify citation with Crossref",
    });
    expect(verifyCitation).not.toHaveBeenCalled();
    expect(res).toMatchObject({ declined: true, tool: "verify_citation" });
  });
});

describe("project library search", () => {
  const retrieveProjectChunks = vi.fn();
  let host: ResearchToolsHost;

  beforeEach(() => {
    retrieveProjectChunks.mockReset();
    host = {
      searchLiterature: vi.fn(),
      verifyCitation: vi.fn(),
      retrieveProjectChunks,
    };
  });

  it("searches the current project's own files, no external call", async () => {
    retrieveProjectChunks.mockResolvedValue([
      { path: "related-work.tex", startLine: 10, endLine: 20, text: "prior work on...", score: 4.2 },
    ]);
    const tools = createResearchTools(host);
    const res = await tools.project_library_search.execute({ query: "prior work" });
    expect(retrieveProjectChunks).toHaveBeenCalledWith("prior work", { topK: 5 });
    expect(res).toMatchObject({ chunks: [{ path: "related-work.tex" }] });
  });

  it("reports no open project cleanly rather than throwing", async () => {
    retrieveProjectChunks.mockRejectedValue(new Error("no project is currently open"));
    const tools = createResearchTools(host);
    const res = await tools.project_library_search.execute({ query: "anything" });
    expect(res).toMatchObject({ error: expect.stringContaining("no project is currently open") });
  });
});

describe("research tool input and failure handling", () => {
  function hostWith(overrides: Partial<ResearchToolsHost> = {}): ResearchToolsHost {
    return {
      searchLiterature: vi.fn(),
      verifyCitation: vi.fn(),
      retrieveProjectChunks: vi.fn(),
      ...overrides,
    };
  }

  it("rejects blank queries before asking or searching", async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    const host = hostWith();
    const tools = createResearchTools(host, { confirm });
    expect(await tools.literature_search.execute({ query: "   " })).toEqual({ error: "query must not be empty" });
    expect(await tools.literature_search.execute({})).toEqual({ error: "query must not be empty" });
    expect(await tools.project_library_search.execute({ query: "" })).toEqual({ error: "query must not be empty" });
    expect(await tools.project_library_search.execute({})).toEqual({ error: "query must not be empty" });
    expect(confirm).not.toHaveBeenCalled();
    expect(host.searchLiterature).not.toHaveBeenCalled();
    expect(host.retrieveProjectChunks).not.toHaveBeenCalled();
  });

  it("clamps the result limit to at least one", async () => {
    const host = hostWith({ searchLiterature: vi.fn().mockResolvedValue({ records: [], failures: [] }) });
    await createResearchTools(host).literature_search.execute({ query: "q", limit: -4 });
    expect(host.searchLiterature).toHaveBeenCalledWith("q", { limit: 1 });
  });

  it("runs an approved search", async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    const host = hostWith({
      searchLiterature: vi.fn().mockResolvedValue({ records: [{ id: "openalex:W1" }], failures: [] }),
    });
    expect(await createResearchTools(host, { confirm }).literature_search.execute({ query: "q" })).toEqual({
      records: [{ id: "openalex:W1" }],
      failures: [],
    });
  });

  it("returns search failures as errors, Error or not", async () => {
    const tools = createResearchTools(
      hostWith({
        searchLiterature: vi.fn().mockRejectedValue(new Error("rate limited")),
        retrieveProjectChunks: vi.fn().mockRejectedValue("index missing"),
      }),
    );
    expect(await tools.literature_search.execute({ query: "q" })).toEqual({ error: "rate limited" });
    expect(await tools.project_library_search.execute({ query: "q" })).toEqual({ error: "index missing" });
  });

  it("returns non-Error rejections from the literature and Crossref lookups as text", async () => {
    const tools = createResearchTools(
      hostWith({
        searchLiterature: vi.fn().mockRejectedValue("offline"),
        verifyCitation: vi.fn().mockRejectedValue(503),
      }),
    );
    expect(await tools.literature_search.execute({ query: "q" })).toEqual({ error: "offline" });
    expect(await tools.verify_citation.execute({ doi: "10.1/x" })).toEqual({ error: "503" });
  });

  it("needs a DOI or a title to verify", async () => {
    const host = hostWith();
    const tools = createResearchTools(host);
    expect(await tools.verify_citation.execute({ doi: "  ", title: 42 })).toEqual({
      error: "Provide either doi or title.",
    });
    expect(host.verifyCitation).not.toHaveBeenCalled();
  });

  it("sends only the title when the DOI is blank", async () => {
    const host = hostWith({ verifyCitation: vi.fn().mockResolvedValue({ verified: true }) });
    await createResearchTools(host).verify_citation.execute({ doi: " ", title: "  Attention  " });
    expect(host.verifyCitation).toHaveBeenCalledWith({ title: "Attention" });
  });

  it("returns lookup failures as errors", async () => {
    const tools = createResearchTools(
      hostWith({ verifyCitation: vi.fn().mockRejectedValue(new Error("DOI not found")) }),
    );
    expect(await tools.verify_citation.execute({ doi: "10.1/missing" })).toEqual({ error: "DOI not found" });
  });
});
