import { registerConnector } from "./connectors";
import { declined, type ConfirmFn } from "./tools";

type RawSchema = {
  type: "object";
  properties: Record<string, unknown>;
  required: string[];
  additionalProperties: boolean;
};

type RawToolDef = {
  description: string;
  inputSchema: RawSchema;
  execute: (input: Record<string, unknown>) => Promise<unknown>;
};

export const LITERATURE_SOURCES = [
  "openalex",
  "semantic-scholar",
  "crossref",
  "pubmed",
  "arxiv",
  "google-scholar",
  "alphaxiv",
] as const;

export interface ResearchToolsHost {
  searchLiterature(query: string, opts: { limit: number; sources?: string[] }): Promise<unknown>;
  verifyCitation(input: { doi?: string; title?: string }): Promise<unknown>;
  retrieveProjectChunks(
    query: string,
    opts?: { topK?: number },
  ): Promise<Array<{ path: string; startLine: number; endLine: number; text: string; score: number }>>;
}

registerConnector({
  id: "openalex",
  name: "Scholarly indexes",
  capability: "read",
  auth: "none",
  toolNames: ["literature_search", "verify_citation"],
});

registerConnector({
  id: "project-library",
  name: "This project's files",
  capability: "read",
  auth: "none",
  toolNames: ["project_library_search"],
});

const NO_INTERNET = "The user declined internet access.";
const LITERATURE_OUTPUT_CHARS = 11_000;
const ABSTRACT_CHARS = 300;
const AUTHORS_LISTED = 10;

function shortRecord(record: unknown): unknown {
  if (!record || typeof record !== "object") return record;
  const { abstract, authors } = record as { abstract?: unknown; authors?: unknown };
  let short: Record<string, unknown> = record as Record<string, unknown>;
  if (typeof abstract === "string" && abstract.length > ABSTRACT_CHARS) {
    short = { ...short, abstract: `${abstract.slice(0, ABSTRACT_CHARS).trimEnd()}…` };
  }
  if (Array.isArray(authors) && authors.length > AUTHORS_LISTED) {
    short = { ...short, authors: authors.slice(0, AUTHORS_LISTED), moreAuthors: authors.length - AUTHORS_LISTED };
  }
  return short;
}

function fitLiteratureResults(results: unknown): unknown {
  if (!results || typeof results !== "object") return results;
  const found = (results as { records?: unknown }).records;
  if (!Array.isArray(found)) return results;
  const records = found.map(shortRecord);
  let size = JSON.stringify({ ...results, records: [], omitted: records.length }).length;
  const kept: unknown[] = [];
  for (const record of records) {
    const cost = JSON.stringify(record).length + 1;
    if (size + cost > LITERATURE_OUTPUT_CHARS) continue;
    kept.push(record);
    size += cost;
  }
  return kept.length === records.length
    ? { ...results, records }
    : { ...results, records: kept, omitted: records.length - kept.length };
}

export function createResearchTools(
  host: ResearchToolsHost,
  opts?: { confirm?: ConfirmFn },
): Record<string, { description: string; inputSchema: RawSchema; execute: RawToolDef["execute"] }> {
  const confirm = opts?.confirm;
  const tools: Record<string, RawToolDef> = {
    literature_search: {
      description:
        "Search the scholarly indexes at once by natural-language query: OpenAlex, Semantic Scholar, Crossref, arXiv and PubMed, plus alphaXiv when it is connected. The same paper found in several indexes is merged by DOI, arXiv id and title. Returns records (title, authors, year, venue, DOI, arXiv id, a shortened abstract, citation count, open access, the indexes that found it) and failures for indexes that did not answer. Author lists longer than ten are cut, and moreAuthors counts the rest. When the records don't all fit, omitted says how many were left out, so search again with a narrower query, fewer sources or a lower limit. Keys saved in Settings raise rate limits. Use for literature discovery.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Natural-language search query" },
          limit: { type: "number", description: "Max results per index (default 10, capped at 25)" },
          sources: {
            type: "array",
            items: { type: "string", enum: [...LITERATURE_SOURCES] },
            description: "Search only these indexes. Leave out to search the default ones.",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
      execute: async (input) => {
        const query = String((input.query as string | undefined) ?? "");
        if (!query.trim()) return { error: "query must not be empty" };
        const limit = Math.min(Math.max(1, Math.floor(Number(input.limit) || 10)), 25);
        const sources = Array.isArray(input.sources)
          ? input.sources.filter(
              (source): source is string =>
                typeof source === "string" && (LITERATURE_SOURCES as readonly string[]).includes(source),
            )
          : [];
        if (
          confirm &&
          !(await confirm({
            tool: "literature_search",
            summary: `Search scholarly indexes for ${query}`,
          }))
        ) {
          return declined("literature_search", NO_INTERNET);
        }
        try {
          return fitLiteratureResults(
            await host.searchLiterature(query, sources.length > 0 ? { limit, sources } : { limit }),
          );
        } catch (e) {
          return { error: String(e instanceof Error ? e.message : e) };
        }
      },
    },

    verify_citation: {
      description:
        "Verify a citation is real before it is inserted anywhere. Given a DOI, resolves it to BibTeX and checks that its record carries the title, when one is given. Given only a title, searches Crossref and reports whether a record with that title exists, with the closest candidate when none matches. Never fabricate a citation the agent cannot verify with this tool.",
      inputSchema: {
        type: "object",
        properties: {
          doi: { type: "string", description: "DOI, if known (fastest, most reliable path)" },
          title: { type: "string", description: "Paper title. With a DOI it is checked against the DOI's record." },
        },
        required: [],
        additionalProperties: false,
      },
      execute: async (input) => {
        const doi = typeof input.doi === "string" ? input.doi.trim() : "";
        const title = typeof input.title === "string" ? input.title.trim() : "";
        if (!doi && !title) return { error: "Provide either doi or title." };
        if (
          confirm &&
          !(await confirm({
            tool: "verify_citation",
            summary: "Verify citation with Crossref",
          }))
        ) {
          return declined("verify_citation", NO_INTERNET);
        }
        try {
          return await host.verifyCitation({ ...(doi ? { doi } : {}), ...(title ? { title } : {}) });
        } catch (e) {
          return { error: String(e instanceof Error ? e.message : e) };
        }
      },
    },

    project_library_search: {
      description:
        "Search the currently open project's own files (sections, notes, .bib entries) by keyword. This is local and instant, unlike the other research tools which reach external services. Prefer this first when the user asks about something they may have already written or imported.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query" },
        },
        required: ["query"],
        additionalProperties: false,
      },
      execute: async (input) => {
        const query = String((input.query as string | undefined) ?? "");
        if (!query.trim()) return { error: "query must not be empty" };
        try {
          const chunks = await host.retrieveProjectChunks(query, { topK: 5 });
          return { chunks };
        } catch (e) {
          return { error: String(e instanceof Error ? e.message : e) };
        }
      },
    },
  };

  return tools;
}

export interface ResearchTaskApprovalDetails {
  title: string;
  prompt: string;
  goal: string | null;
  skills: string[];
  commands: "ask";
  network: boolean;
  reviewPlanFirst: boolean;
  timeBudgetMinutes: number | null;
  start: boolean;
}

const SUMMARY_PROMPT_CHARS = 1_500;

export function researchTaskSummary(details: ResearchTaskApprovalDetails): string {
  const { title, prompt, start, network } = details;
  const shown = prompt.length > SUMMARY_PROMPT_CHARS ? `${prompt.slice(0, SUMMARY_PROMPT_CHARS)}…` : prompt;
  return [
    `Create the research task "${title}"${start ? " and start it" : ""}.`,
    `It works on its own in a copy of the project. Each command it runs asks first; network access is ${network ? "on" : "off"}.`,
    `Prompt:\n${shown}`,
  ].join("\n");
}

