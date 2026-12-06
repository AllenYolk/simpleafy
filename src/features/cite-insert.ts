import { getEditorView, insertAtCursor, replaceRange } from "@/components/editor/cm/controller";
import { formattingProfileForPath } from "@/lib/document-engine";
import {
  citationInsert,
  citeSiteAtCaret,
  dominantLatexCommand,
  type CiteFormat,
  type CiteSite,
} from "@/lib/zotero/cite-syntax";
import { useFilesStore } from "@/store/files";
import { latexCiteSources } from "./zotero-cite";

function activeCiteFormat(): CiteFormat | null {
  const files = useFilesStore.getState();
  const profile = formattingProfileForPath(files.engine, files.engineLoaded, files.activePath);
  return profile === "latex" ? "latex" : null;
}

export function citationText(doc: string, format: CiteFormat, site: CiteSite, key: string): string {
  const prose = site.kind === "prose";
  return citationInsert(format, site, key, {
    latexCommand: prose && format === "latex" ? dominantLatexCommand(latexCiteSources(doc)) : "cite",
    markdownBare: false,
  });
}

export function insertCitationKey(key: string): string | null {
  const format = activeCiteFormat();
  const view = getEditorView();
  if (!format || !view) return null;
  const doc = view.state.doc.toString();
  const { from, to } = view.state.selection.main;
  const site = citeSiteAtCaret(doc, from, to, format);
  const text = citationText(doc, format, site, key);
  if (site.from === from && site.to === to) insertAtCursor(text);
  else replaceRange(site.from, site.to, text);
  return text.slice(site.separator.length);
}
