import { activeSelectionText } from "@/components/editor/selection-text";
import {
  documentStats,
  sumDocumentStats,
  type DocumentStats,
} from "@/lib/document-stats";
import { readDocumentSources } from "@/lib/document-sources";
import * as tauri from "@/lib/tauri";
import { resolveEffectiveMainDoc } from "@/lib/tex-root";
import { countWords } from "@/lib/wordcount";
import { useFilesStore } from "@/store/files";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";
import { useIndexStore } from "@/store/project-index";

export interface ProjectInfoSnapshot {
  root: string;
  fileCount: number;
  unreadable: string[];
  stats: DocumentStats;
  selectionWords: number | null;
}

export interface DocumentStatsRequest {
  mainDocument: string;
  overrides: Record<string, string>;
}

export interface DocumentStatsFile {
  path: string;
  stats: DocumentStats;
}

export interface DocumentStatsResult {
  root: string;
  fileCount: number;
  unreadable: string[];
  stats: DocumentStats;
  files: DocumentStatsFile[];
}

type DocumentStatsBinding = (
  projectId: string,
  request: DocumentStatsRequest,
) => Promise<DocumentStatsResult>;

function documentStatsBinding(): DocumentStatsBinding | null {
  const candidate = (tauri as unknown as { documentStats?: unknown }).documentStats;
  return typeof candidate === "function"
    ? (candidate as DocumentStatsBinding)
    : null;
}

function dirtyBuffers(): Record<string, string> {
  const overrides: Record<string, string> = {};
  for (const [path, file] of Object.entries(useFilesStore.getState().files)) {
    if (file.dirty) overrides[path] = file.content;
  }
  return overrides;
}

async function collectNatively(
  projectId: string,
  root: string,
): Promise<Omit<ProjectInfoSnapshot, "selectionWords"> | null> {
  const binding = documentStatsBinding();
  if (!binding) return null;
  try {
    const result = await binding(projectId, {
      mainDocument: root,
      overrides: dirtyBuffers(),
    });
    return {
      root,
      fileCount: result.fileCount,
      unreadable: result.unreadable,
      stats: result.stats,
    };
  } catch {
    return null;
  }
}

export async function collectProjectInfo(): Promise<ProjectInfoSnapshot> {
  const files = useFilesStore.getState();
  const { mainDoc } = resolveEffectiveMainDoc();
  const root = files.projectId ? mainDoc : (files.activePath ?? mainDoc);
  const selected = activeSelectionText();
  let selectionWords: number | null = null;
  if (selected !== null) {
    selectionWords = countWords(selected).words;
  }

  if (!files.projectId) {
    const content = files.activePath
      ? (files.files[files.activePath]?.content ?? "")
      : "";
    return {
      root,
      fileCount: 1,
      unreadable: [],
      stats: documentStats(content),
      selectionWords,
    };
  }

  const projectUpdatedAt =
    files.projects?.find((project) => project.id === files.projectId)?.updated_at ??
    Math.floor(Date.now() / 1000);

  const native = await collectNatively(files.projectId, root);
  if (native) {
    useManuscriptMetaStore.getState().setWordCount(files.projectId, native.stats.words, projectUpdatedAt);
    return { ...native, selectionWords };
  }

  const sources = await readDocumentSources(
    files.projectId,
    useIndexStore.getState().index,
    root,
  );
  const stats = sumDocumentStats(sources.texts.map((text) => documentStats(text)));
  useManuscriptMetaStore.getState().setWordCount(files.projectId, stats.words, projectUpdatedAt);
  return {
    root,
    fileCount: sources.paths.length,
    unreadable: sources.unreadable,
    stats,
    selectionWords,
  };
}
