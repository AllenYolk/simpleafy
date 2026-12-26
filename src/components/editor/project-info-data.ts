import { activeSelectionText } from "@/components/editor/selection-text";
import { documentStats, sumDocumentStats } from "@/lib/document-stats";
import { readDocumentSources } from "@/lib/document-sources";
import { documentStats as readNativeStats, type DocumentStatsResult } from "@/lib/tauri";
import { resolveEffectiveMainDoc } from "@/lib/tex-root";
import { countWords } from "@/lib/wordcount";
import { useFilesStore } from "@/store/files";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";
import { useIndexStore } from "@/store/project-index";

export interface ProjectInfoSnapshot extends DocumentStatsResult {
  selectionWords: number | null;
}

export interface CollectProjectInfoOptions {
  shouldCommit?: () => boolean;
}

async function projectStats(projectId: string, root: string): Promise<DocumentStatsResult> {
  const overrides: Record<string, string> = {};
  for (const [path, file] of Object.entries(useFilesStore.getState().files)) {
    if (file.dirty) overrides[path] = file.content;
  }
  try {
    const { fileCount, unreadable, stats, files } = await readNativeStats(projectId, { mainDocument: root, overrides });
    return { root, fileCount, unreadable, stats, files: Array.isArray(files) ? files : [] };
  } catch {
    // Keep stats available when the native counter cannot read the project.
    const sources = await readDocumentSources(projectId, useIndexStore.getState().index, root);
    const files = sources.paths.map((path, index) => ({
      path,
      stats: documentStats(sources.texts[index] ?? ""),
    }));
    return {
      root,
      fileCount: files.length,
      unreadable: sources.unreadable,
      stats: sumDocumentStats(files.map((entry) => entry.stats)),
      files,
    };
  }
}

export async function collectProjectInfo({ shouldCommit }: CollectProjectInfoOptions = {}): Promise<ProjectInfoSnapshot> {
  const files = useFilesStore.getState();
  const targetProjectId = files.projectId;
  const { mainDoc } = resolveEffectiveMainDoc();
  const root = targetProjectId ? mainDoc : (files.activePath ?? mainDoc);
  const selected = activeSelectionText();
  const selectionWords = selected === null ? null : countWords(selected).words;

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

  const result = await projectStats(targetProjectId, root);
  if (result.fileCount === 0 && result.unreadable.length > 0) {
    throw new Error(`Could not read ${root}`);
  }
  if ((!shouldCommit || shouldCommit()) && useFilesStore.getState().projectId === targetProjectId) {
    useManuscriptMetaStore.getState().setWordCount(targetProjectId, result.stats.words, projectUpdatedAt);
  }
  return { ...result, selectionWords };
}
