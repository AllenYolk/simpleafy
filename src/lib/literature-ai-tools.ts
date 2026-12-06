import { invoke } from "@tauri-apps/api/core";
import { createResearchTools, type ConfirmFn, type ResearchToolsHost } from "@oleafly/ai-tools";
import { retrieveProjectChunks } from "@/lib/ai-rag";

export interface CitationCheck {
  verified: boolean;
  source: "doi" | "crossref-search";
  doi: string | null;
  matchedTitle: string | null;
  score: number | null;
  bibtex: string | null;
  reason: string | null;
}

export const verifyCitation = (input: { doi?: string; title?: string }) =>
  invoke<CitationCheck>("verify_citation", { doi: input.doi ?? null, title: input.title ?? null });

const HOST: ResearchToolsHost = {
  searchLiterature: (query, { limit, sources }) =>
    invoke("literature_search_all", { query: { query, limit, sources: sources ?? [] } }),
  verifyCitation,
  retrieveProjectChunks,
};

export function createLiteratureAiTools(opts?: { confirm?: ConfirmFn }) {
  return createResearchTools(HOST, opts);
}
