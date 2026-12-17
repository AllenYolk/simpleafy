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
export function linkedFileNotice(path: string, target?: string): string {
  const linkTarget = target ?? symbolicLinkTarget(path, useFilesStore.getState().tree);
  if (linkTarget === undefined) {
    return i18n.t(($) => $.editor.shell.linkedFileReadOnly, { file: path });
  }
  return linkTarget
    ? i18n.t(($) => $.editor.shell.symbolicLinkReadOnly, { file: path, target: linkTarget })
    : i18n.t(($) => $.editor.shell.symbolicLinkReadOnlyUnnamed, { file: path });
}

/** The same notice for a rendered file, kept current when the tree changes. */
export function useLinkedFileNotice(path: string | null): string | null {
  const readOnly = useFilesStore((s) => !!path && isReadOnlyLink(path, s.tree));
  const target = useFilesStore((s) => (path ? symbolicLinkTarget(path, s.tree) : undefined));
  if (!path || !readOnly) return null;
  return linkedFileNotice(path, target);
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
