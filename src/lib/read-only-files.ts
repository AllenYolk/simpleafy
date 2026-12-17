import { i18n } from "@/i18n";
import {
  isManagedProjectPath,
  isReadOnlyLink,
  isReadOnlyProjectPath,
  symbolicLinkTarget,
} from "@/lib/project-paths";
import { useReferencesStore } from "@/store/references";
import { useFilesStore } from "@/store/files";
import {
  projectFolderIsReadOnly,
  readOnlyFolderMessage,
  useProjectFolderReadOnly,
} from "@/store/folder-access";

export function activeFileReadOnly(): boolean {
  const { projectId, activePath, manifestHome, tree } = useFilesStore.getState();
  return (
    projectFolderIsReadOnly(projectId) ||
    (!!activePath && isReadOnlyProjectPath(activePath, manifestHome, tree))
  );
}

export function useActiveFileReadOnly(): boolean {
  const projectId = useFilesStore((s) => s.projectId);
  const readOnlyPath = useFilesStore(
    (s) => !!s.activePath && isReadOnlyProjectPath(s.activePath, s.manifestHome, s.tree),
  );
  const readOnlyFolder = useProjectFolderReadOnly(projectId);
  return readOnlyFolder || readOnlyPath;
}

/** Why a file the tree marks read-only can't be edited here. */
export function linkedFileNotice(path: string): string {
  const target = symbolicLinkTarget(path, useFilesStore.getState().tree);
  if (target === undefined) {
    return i18n.t(($) => $.editor.shell.linkedFileReadOnly, { file: path });
  }
  return target
    ? i18n.t(($) => $.editor.shell.symbolicLinkReadOnly, { file: path, target })
    : i18n.t(($) => $.editor.shell.symbolicLinkReadOnlyUnnamed, { file: path });
}

export function readOnlyEditMessage(path: string | null): string | null {
  const { projectId, manifestHome, tree } = useFilesStore.getState();
  if (projectFolderIsReadOnly(projectId)) return readOnlyFolderMessage();
  if (!path) return null;
  const references = useReferencesStore.getState();
  if (references.frozenProjectId === projectId && references.bibliographyFrozen && /\.bib$/i.test(path)) {
    return i18n.t(($) => $.references.verification.frozenMessage);
  }
  if (isManagedProjectPath(path, manifestHome)) {
    return i18n.t(($) => $.editor.shell.managedFileReadOnly, { file: path });
  }
  if (isReadOnlyLink(path, tree)) {
    return linkedFileNotice(path);
  }
  return null;
}
