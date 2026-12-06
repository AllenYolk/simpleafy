import type { NoteBlockHit, NoteSearchHit } from "@/lib/tauri";

/**
 * Local stand-in for the removed notes search. The notes mode of the omnibar
 * is unreachable now that the Notes feature is gone, so every lookup is empty.
 */
export interface OmnibarNoteResults {
  hits: NoteSearchHit[][];
  truncated: boolean;
  loading: boolean;
}

export type OmnibarNoteSearch = (term: string, limit: number, mode: string) => Promise<OmnibarNoteResults>;

export function omnibarNoteSearch(): Promise<OmnibarNoteSearch> {
  return Promise.resolve(async () => ({ hits: [], truncated: false, loading: false }));
}

export function blockFragment(_block: NoteBlockHit): string {
  return "";
}

export function textFragment(_hit: NoteSearchHit): string {
  return "";
}

export function NoteSnippet(_props: Record<string, unknown>): null {
  return null;
}
