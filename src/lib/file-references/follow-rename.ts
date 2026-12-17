import type { FileEntry } from "@simpleafy/backend-port";
import { editBackgroundDocument, getEditorDocumentPath, getEditorView } from "@simpleafy/editor";
import {
  applyTextEdits,
  type FileReferenceFileEdits,
  type FileReferencePlan,
  planReferenceUpdates,
  type ProjectFiles,
  referenceLanguageForPath,
} from "@simpleafy/editor/file-references";
import { i18n } from "@/i18n";
import { logError } from "@/lib/log";
import { isReadOnlyProjectPath } from "@/lib/project-paths";
import { readFileContent } from "@/lib/tauri";
import { toast } from "@/lib/toast";
import { remapPlan, useFileReferencesStore } from "@/store/file-references";
import { type EntryRenamedEvent, onEntryRenamed, useFilesStore } from "@/store/files";
import { projectFolderIsReadOnly } from "@/store/folder-access";
import { readProjectSources, useIndexStore } from "@/store/project-index";
import { useSettingsStore } from "@/store/settings";

type FileOutcome = "buffer" | "disk" | "failed";

interface LoggedRename {
  readonly sequence: number;
  readonly projectId: string;
  readonly from: string;
  readonly to: string;
}

interface RenameScan {
  readonly plan: FileReferencePlan | null;
  /** Reference sources that could not be read, so were never checked. */
  readonly unreadable: readonly string[];
}

const RENAME_LOG_LIMIT = 50;
const NOTIFIED_NAME_LIMIT = 3;
const renameLog: LoggedRename[] = [];
let renameSequence = 0;
let scans: Promise<void> = Promise.resolve();

export function projectFilesOf(tree: readonly FileEntry[], mainDoc: string): ProjectFiles {
  return {
    files: tree.filter((entry) => !entry.is_dir).map((entry) => entry.path),
    directories: tree.filter((entry) => entry.is_dir).map((entry) => entry.path),
    mainDoc,
  };
}

export function referenceSourcePaths(tree: readonly FileEntry[]): string[] {
  const { manifestHome } = useFilesStore.getState();
  return tree
    .filter((entry) => !entry.is_dir && !entry.unreadable && !entry.placeholder)
    .map((entry) => entry.path)
    .filter(
      (path) =>
        referenceLanguageForPath(path) !== null &&
        !isReadOnlyProjectPath(path, manifestHome, tree),
    );
}

async function scanReferences(event: EntryRenamedEvent): Promise<RenameScan | null> {
  if (useFilesStore.getState().projectId !== event.projectId) return null;
  if (projectFolderIsReadOnly(event.projectId)) return null;
  const paths = referenceSourcePaths(event.tree);
  if (paths.length === 0) return null;
  const { texts, unreadable } = await readProjectSources(event.projectId, paths);
  if (useFilesStore.getState().projectId !== event.projectId) return null;
  const plan = planReferenceUpdates({
    move: { from: event.from, to: event.to },
    before: projectFilesOf(event.previousTree, event.previousMainDoc),
    after: projectFilesOf(event.tree, event.mainDoc),
    sources: paths.flatMap((path) => (texts[path] === undefined ? [] : [{ path, text: texts[path] }])),
  });
  return {
    plan: plan.references > 0 ? plan : null,
    unreadable: paths.filter((path) => unreadable.has(path)),
  };
}

function followLaterRenames(plan: FileReferencePlan, projectId: string, sequence: number): FileReferencePlan {
  return renameLog
    .filter((entry) => entry.sequence > sequence && entry.projectId === projectId)
    .reduce((current, entry) => remapPlan(current, entry.from, entry.to), plan);
}

function logRename(event: EntryRenamedEvent): number {
  renameSequence += 1;
  renameLog.push({ sequence: renameSequence, projectId: event.projectId, from: event.from, to: event.to });
  if (renameLog.length > RENAME_LOG_LIMIT) renameLog.shift();
  return renameSequence;
}

function listedNames(paths: readonly string[]): string {
  const shown = paths.slice(0, NOTIFIED_NAME_LIMIT).join(", ");
  const rest = paths.length - NOTIFIED_NAME_LIMIT;
  if (rest <= 0) return shown;
  return `${shown} ${i18n.t(($) => $.workspace.fileReferences.moreCount, { count: rest })}`;
}

function alwaysToastKey(event: EntryRenamedEvent): string {
  return `file-references:${event.projectId}:${event.from}`;
}

/**
 * With "Always update" nothing asks first, so say what was rewritten and name
 * every file that was left on the old path.
 */
function notifyAlwaysUpdate(
  event: EntryRenamedEvent,
  plan: FileReferencePlan | null,
  notUpdated: readonly string[],
): void {
  const updatedFiles = (plan?.files ?? []).filter((file) => !notUpdated.includes(file.path));
  const references = updatedFiles.reduce((total, file) => total + file.references, 0);
  const move = { from: event.from, to: event.to };
  if (notUpdated.length === 0) {
    if (references === 0) return;
    toast.infoUnique(
      alwaysToastKey(event),
      i18n.t(($) => $.workspace.fileReferences.alwaysUpdated, {
        count: references,
        files: listedNames(updatedFiles.map((file) => file.path)),
        ...move,
      }),
    );
    return;
  }
  const names = { notUpdated: listedNames(notUpdated), ...move };
  if (references === 0) {
    toast.errorUnique(
      alwaysToastKey(event),
      i18n.t(($) => $.workspace.fileReferences.alwaysFailed, names),
      undefined,
      true,
    );
    return;
  }
  toast.errorUnique(
    alwaysToastKey(event),
    i18n.t(($) => $.workspace.fileReferences.alwaysIncomplete, { count: references, ...names }),
    undefined,
    true,
  );
}

async function scanRename(event: EntryRenamedEvent, sequence: number): Promise<void> {
  const scan = await scanReferences(event);
  if (!scan || useFilesStore.getState().projectId !== event.projectId) return;
  // The toast names only the first few, so the log keeps the complete list.
  if (scan.unreadable.length > 0) {
    void logError("update file references", `not read: ${scan.unreadable.join(", ")}`);
  }
  const mode = useSettingsStore.getState().fileMoveReferences;
  if (mode === "never") return;
  const current = scan.plan ? followLaterRenames(scan.plan, event.projectId, sequence) : null;
  if (mode === "always") {
    const failed = current ? await applyReferencePlan(event.projectId, current) : [];
    if (failed.length > 0) void logError("update file references", `not updated: ${failed.join(", ")}`);
    notifyAlwaysUpdate(event, current, [...new Set([...failed, ...scan.unreadable])]);
    return;
  }
  if (!current) return;
  useFileReferencesStore.getState().enqueue({
    projectId: event.projectId,
    from: event.from,
    to: event.to,
    plan: current,
  });
}

export function followRename(event: EntryRenamedEvent): Promise<void> {
  const sequence = logRename(event);
  useFileReferencesStore.getState().remap(event.projectId, event.from, event.to);
  if (useSettingsStore.getState().fileMoveReferences === "never") return Promise.resolve();
  const run = scans
    .then(() => scanRename(event, sequence))
    .catch((error: unknown) => {
      void logError("update file references", error);
      if (useSettingsStore.getState().fileMoveReferences !== "always") return;
      toast.errorUnique(
        alwaysToastKey(event),
        i18n.t(($) => $.workspace.fileReferences.alwaysScanFailed, { from: event.from, to: event.to }),
        undefined,
        true,
      );
    });
  scans = run;
  return run;
}

export function startFileReferenceUpdates(): () => void {
  const stopRenames = onEntryRenamed((event) => {
    void followRename(event);
  });
  const stopProjects = useFilesStore.subscribe((state, previous) => {
    if (state.projectId !== previous.projectId) useFileReferencesStore.getState().clear();
  });
  return () => {
    stopRenames();
    stopProjects();
  };
}

function ascendingChanges(file: FileReferenceFileEdits) {
  return [...file.edits]
    .sort((left, right) => left.from - right.from)
    .map((edit) => ({ from: edit.from, to: edit.to, insert: edit.insert }));
}

function editOpenBuffer(file: FileReferenceFileEdits, next: string): boolean {
  const files = useFilesStore.getState();
  const changes = ascendingChanges(file);
  const active = file.path === files.activePath;
  const view = getEditorView();
  if (active && view && getEditorDocumentPath() === file.path && view.state.doc.toString() === file.text) {
    view.dispatch({ changes });
    return true;
  }
  if (!files.setContent(file.path, next, { bumpVersion: active })) return false;
  if (!active) editBackgroundDocument(file.path, file.text, changes);
  return true;
}

async function applyFileEdits(projectId: string, file: FileReferenceFileEdits): Promise<FileOutcome> {
  const files = useFilesStore.getState();
  if (files.projectId !== projectId) return "failed";
  if (isReadOnlyProjectPath(file.path, files.manifestHome, files.tree)) return "failed";
  const next = applyTextEdits(file.text, file.edits);
  const open = files.files[file.path];
  if (open !== undefined) {
    if (open.content !== file.text) return "failed";
    return editOpenBuffer(file, next) ? "buffer" : "failed";
  }
  try {
    const raw = await readFileContent(projectId, file.path);
    if (raw.replace(/\r\n?/g, "\n") !== file.text) return "failed";
    const latest = useFilesStore.getState();
    if (latest.projectId !== projectId || latest.files[file.path] !== undefined) return "failed";
    await latest.writeProjectFile(projectId, file.path, next, {
      crlf: raw.includes("\r\n"),
    });
    if (useFilesStore.getState().projectId === projectId) useIndexStore.getState().updateFile(file.path, next);
    return "disk";
  } catch (error) {
    void logError("update file references", error);
    return "failed";
  }
}

async function applyEachFileEdits(
  projectId: string,
  files: readonly FileReferenceFileEdits[],
  outcomes: FileOutcome[] = [],
): Promise<FileOutcome[]> {
  const file = files[outcomes.length];
  if (file === undefined) return outcomes;
  outcomes.push(await applyFileEdits(projectId, file));
  return applyEachFileEdits(projectId, files, outcomes);
}

export async function applyReferencePlan(projectId: string, plan: FileReferencePlan): Promise<string[]> {
  const outcomes = await applyEachFileEdits(projectId, plan.files);
  const failed = plan.files.filter((_file, index) => outcomes[index] === "failed").map((file) => file.path);
  const wroteDisk = outcomes.includes("disk");
  if (wroteDisk && useFilesStore.getState().projectId === projectId) {
    void useIndexStore.getState().rebuildFromDisk();
  }
  return failed;
}

export async function answerReferenceUpdate(update: boolean, remember: boolean): Promise<void> {
  const store = useFileReferencesStore.getState();
  const pending = store.queue[0];
  if (!pending || store.phase !== "ask") return;
  if (remember) useSettingsStore.getState().setFileMoveReferences(update ? "always" : "never");
  if (!update) {
    store.finish();
    return;
  }
  store.startApplying();
  const failed = await applyReferencePlan(pending.projectId, pending.plan);
  if (failed.length > 0) useFileReferencesStore.getState().fail(failed);
  else useFileReferencesStore.getState().finish();
}
