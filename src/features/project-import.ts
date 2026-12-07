import { gitCloneProject, importArxivEprint } from "@/lib/tauri";
import { useFilesStore } from "@/store/files";
import { i18n } from "@/i18n";

export const IMPORT_FILE_SOURCES = [
  { kind: "project", extensions: ["zip"] },
] as const;

export function importPickerOptions(kind: ProjectImportFileKind) {
  const source = IMPORT_FILE_SOURCES.find((item) => item.kind === kind);
  if (!source) throw new Error(i18n.t(($) => $.core.import.supportedDocumentTypes));
  const copy = {
    project: {
      filter: i18n.t(($) => $.library.import.picker.projectFilter),
      title: i18n.t(($) => $.library.import.picker.projectTitle),
    },
  }[kind];
  return {
    multiple: false as const,
    filters: [{ name: copy.filter, extensions: [...source.extensions] }],
    title: copy.title,
  };
}

export type ProjectImportFileKind = "project";

export function importFileKind(path: string): ProjectImportFileKind | null {
  const normalized = path.toLowerCase();
  if (normalized.endsWith(".zip")) return "project";
  return null;
}

export async function importSelectedFile(path: string): Promise<boolean> {
  if (!importFileKind(path)) throw new Error(i18n.t(($) => $.core.import.unsupportedFile));
  const files = useFilesStore.getState();
  await files.importProject(path);
  return true;
}

export function normalizeArxivImportId(input: string): string {
  let id = input.trim().replace(/^arxiv:\s*/i, "");
  if (/^https?:\/\//i.test(id)) {
    try {
      const url = new URL(id);
      if (url.hostname !== "arxiv.org" && url.hostname !== "www.arxiv.org" && url.hostname !== "export.arxiv.org") throw new Error();
      id = url.pathname.replace(/^\/(?:abs|pdf|src|e-print)\//, "").replace(/\.pdf$/, "");
    } catch {
      throw new Error(i18n.t(($) => $.core.import.invalidArxivId));
    }
  }
  if (!/^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v[1-9]\d*)?$/i.test(id)) {
    throw new Error(i18n.t(($) => $.core.import.invalidArxivId));
  }
  return id;
}

export async function importArxivPaper(arxivId: string): Promise<boolean> {
  const id = normalizeArxivImportId(arxivId);
  const projectId = await importArxivEprint(id);
  const files = useFilesStore.getState();
  await files.refreshProjects();
  await files.openProject(projectId);
  return true;
}

async function openImported(projectId: string): Promise<void> {
  const files = useFilesStore.getState();
  await files.refreshProjects();
  await files.openProject(projectId);
}

export async function cloneRepository(url: string): Promise<void> {
  await openImported(await gitCloneProject(url.trim()));
}
