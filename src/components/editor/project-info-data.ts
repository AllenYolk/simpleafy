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
  files: DocumentStatsFile[];
  selectionWords: number | null;
}

export interface CollectProjectInfoOptions {
  shouldCommit?: () => boolean;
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
      files: Array.isArray(result.files) ? result.files : [],
    };
  } catch {
    return null;
  }
}

export async function collectProjectInfo(
  options?: CollectProjectInfoOptions,
): Promise<ProjectInfoSnapshot> {
  const shouldCommit = options?.shouldCommit ?? (() => true);
  const files = useFilesStore.getState();
  const targetProjectId = files.projectId;
  const { mainDoc } = resolveEffectiveMainDoc();
  const root = targetProjectId ? mainDoc : (files.activePath ?? mainDoc);
  const selected = activeSelectionText();
  let selectionWords: number | null = null;
  if (selected !== null) {
    selectionWords = countWords(selected).words;
  }

  if (!targetProjectId) {
    const content = files.activePath
      ? (files.files[files.activePath]?.content ?? "")
      : "";
    const stats = documentStats(content);
    return {
      root,
      fileCount: 1,
      unreadable: [],
      stats,
      files: root ? [{ path: root, stats }] : [],
      selectionWords,
    };
  }

  const projectUpdatedAt =
    files.projects?.find((project) => project.id === targetProjectId)?.updated_at ??
    Math.floor(Date.now() / 1000);

  const commitMeta = (words: number) => {
    if (!shouldCommit()) return;
    if (useFilesStore.getState().projectId !== targetProjectId) return;
    useManuscriptMetaStore.getState().setWordCount(targetProjectId, words, projectUpdatedAt);
  };

  const native = await collectNatively(targetProjectId, root);
  if (native) {
    commitMeta(native.stats.words);
    return { ...native, selectionWords };
  }

  const sources = await readDocumentSources(
    targetProjectId,
    useIndexStore.getState().index,
    root,
  );
  const fileEntries: DocumentStatsFile[] = sources.paths.map((path, index) => ({
    path,
    stats: documentStats(sources.texts[index] ?? ""),
  }));
  const stats = sumDocumentStats(fileEntries.map((entry) => entry.stats));
  commitMeta(stats.words);
  return {
    root,
    fileCount: sources.paths.length,
    unreadable: sources.unreadable,
    stats,
    files: fileEntries,
    selectionWords,
  };
}
