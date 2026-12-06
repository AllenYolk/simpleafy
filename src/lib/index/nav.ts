import { i18n } from "@/i18n";
import { eachInOrder } from "@/lib/each-in-order";
import { formatList } from "@/lib/intl";
import type { EditorView } from "@codemirror/view";
import { editBackgroundDocument, type BackgroundDocumentChange } from "@oleafly/editor";
import { useIndexStore } from "@/store/project-index";
import { useFilesStore } from "@/store/files";
import { sharedBaseOption, sharedDocumentLive } from "@/lib/shared-document-writes";
import { projectFolderIsReadOnly, readOnlyFolderMessage } from "@/store/folder-access";
import { isReadOnlyProjectPath } from "@/lib/project-paths";
import { useReferencesStore } from "@/store/references";
import { useRenameStore } from "@/store/rename";
import { useSettingsStore } from "@/store/settings";
import {
  acceptedProjectSnapshot,
  currentSourceProjectIntelligence,
} from "@/lib/project-intelligence/current";
import { navigateToProjectRange } from "@/lib/project-intelligence/navigation";
import {
  definitionsForUse,
  referencesFor,
  symbolAt,
} from "@/lib/project-intelligence/selectors";
import type {
  ProjectDefinition,
  ProjectIntelligenceSnapshot,
  ProjectIntelligenceState,
  ProjectUse,
} from "@/lib/project-intelligence/types";
import { toast } from "@/lib/toast";
import type { DefKind, Edit, ProjectIndex, RenamePlan, Sym } from "./types";
import { projectIntelligenceReasonText } from "@/lib/project-intelligence/reason";

export const NAVIGATION_LOOKUP_TOAST_KEY = "navigation:lookup";

export type RenameOutcome =
  | "renamed"
  | "partial"
  | "collision"
  | "unchanged"
  | "skipped";

const RENAMABLE = new Set<DefKind>(["label", "macro", "bibentry", "theorem", "glossary", "environment"]);

function legacySymbolAtCursor(view: EditorView): Sym | null {
  const path = useFilesStore.getState().activePath;
  if (!path) return null;
  useIndexStore.getState().updateFile(path, view.state.doc.toString());
  const index = useIndexStore.getState().index;
  return index?.symbolAt(path, view.state.selection.main.head) ?? null;
}

function isUse(
  symbol: ProjectDefinition | ProjectUse,
): symbol is ProjectUse {
  return "definitionIds" in symbol;
}

function intelligenceAtCursor(view: EditorView): {
  snapshot: ProjectIntelligenceSnapshot;
  symbol: ProjectDefinition | ProjectUse | null;
} | null {
  const current = currentSourceProjectIntelligence(
    view.state.doc.toString(),
  );
  if (!current) return null;
  const offset = view.state.selection.main.head;
  const symbol =
    symbolAt(current.snapshot, current.path, offset) ??
    (offset > 0
      ? symbolAt(current.snapshot, current.path, offset - 1)
      : null);
  return { snapshot: current.snapshot, symbol };
}

function showReferenceQuery(
  snapshot: ProjectIntelligenceSnapshot,
  mode: "references" | "definitions",
  targetId: string,
  title: string,
) {
  useReferencesStore.getState().show({
    ...snapshot.identity,
    mode,
    targetId,
    title,
  });
  const settings = useSettingsStore.getState();
  settings.setRailTab("refs");
  if (!settings.showTree) settings.toggleTree();
}

export function showLookupResult(message: string): void {
  toast.infoUnique(NAVIGATION_LOOKUP_TOAST_KEY, message);
}

function analysisIsUpdating(
  state: ProjectIntelligenceState,
  editorText: string | undefined,
): boolean {
  if (state.status === "running" || state.stale) return true;
  const files = useFilesStore.getState();
  const path = files.activePath;
  if (!path) return false;
  const snapshot = acceptedProjectSnapshot(state, files.projectId);
  if (snapshot?.fileStates[path] === undefined) return false;
  const text = editorText ?? files.files[path]?.content;
  return text !== undefined && useIndexStore.getState().texts[path] !== text;
}

export function explainMissingAnalysis(
  editorText?: string,
  editPending = false,
): boolean {
  const state = useIndexStore.getState().intelligenceState;
  if (state.status === "error" || state.status === "unavailable") {
    toast.errorUnique(
      NAVIGATION_LOOKUP_TOAST_KEY,
      projectIntelligenceReasonText(state.failure?.reason) ??
        projectIntelligenceReasonText(state.reason) ??
        i18n.t(($) => $.core.navigation.analysisUnavailable),
    );
    return true;
  }
  if (!editPending && !analysisIsUpdating(state, editorText)) return false;
  showLookupResult(i18n.t(($) => $.core.navigation.analysisUpdating));
  return true;
}

const SYMBOL_START = /[\\@<]/g;
const COMMAND_LIKE = /^\\[A-Za-z@]+\*?(?:\[[^\]\n]*\])?(?:\{[^}\n]*\}?)?/;
const KEY_LIKE = /^(?:@[\w:.-]+|<[\w:.-]+>)/;

function symbolLikeLengthAt(text: string, start: number): number {
  const rest = text.slice(start);
  const pattern = rest.startsWith("\\") ? COMMAND_LIKE : KEY_LIKE;
  return pattern.exec(rest)?.[0].length ?? 0;
}

export function symbolLikeRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let end = 0;
  for (const { index } of text.matchAll(SYMBOL_START)) {
    if (index < end) continue;
    const length = symbolLikeLengthAt(text, index);
    if (length === 0) continue;
    end = index + length;
    ranges.push([index, end]);
  }
  return ranges;
}

function cursorOnSymbolLikeText(view: EditorView): boolean {
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  const column = head - line.from;
  return symbolLikeRanges(line.text).some(([start, end]) => column >= start && column <= end);
}

export type LookupSource = "keyboard" | "pointer";

function explainMissingAnalysisAt(view: EditorView, source: LookupSource): boolean {
  const { status } = useIndexStore.getState().intelligenceState;
  const failed = status === "error" || status === "unavailable";
  if (!failed && (source === "pointer" || !cursorOnSymbolLikeText(view))) return false;
  return explainMissingAnalysis(view.state.doc.toString());
}

function definitionsForSymbol(
  snapshot: ProjectIntelligenceSnapshot,
  symbol: ProjectDefinition | ProjectUse,
): readonly ProjectDefinition[] {
  return isUse(symbol)
    ? definitionsForUse(snapshot, symbol.id)
    : [symbol];
}

export function goToDefinition(view: EditorView, source: LookupSource = "keyboard"): boolean {
  return localGoToDefinition(view, source);
}

function localGoToDefinition(view: EditorView, source: LookupSource): boolean {
  const current = intelligenceAtCursor(view);
  if (!current) return explainMissingAnalysisAt(view, source);
  const { snapshot, symbol } = current;
  if (!symbol) return false;
  if (!isUse(symbol)) return findReferences(view);

  const definitions = definitionsForUse(snapshot, symbol.id);
  if (definitions.length === 0) {
    showLookupResult(
      i18n.t(($) => $.core.navigation.noDefinition, { name: symbol.name }),
    );
    return true;
  }
  if (definitions.length > 1) {
    showReferenceQuery(
      snapshot,
      "definitions",
      symbol.id,
      i18n.t(($) => $.core.navigation.definitionsFor, { name: symbol.name }),
    );
    return true;
  }
  const definition = definitions[0];
  void navigateToProjectRange({
    path: definition.location.file,
    range: definition.location.range,
    source: "editor",
  });
  return true;
}

export function findReferences(view: EditorView): boolean {
  return localFindReferences(view);
}

function localFindReferences(view: EditorView): boolean {
  const current = intelligenceAtCursor(view);
  if (!current) return explainMissingAnalysisAt(view, "keyboard");
  const { snapshot, symbol } = current;
  if (!symbol) return false;
  const definitions = definitionsForSymbol(snapshot, symbol);
  if (definitions.length === 0) {
    showLookupResult(
      i18n.t(($) => $.core.navigation.noDefinition, { name: symbol.name }),
    );
    return true;
  }
  if (definitions.length > 1 && isUse(symbol)) {
    showReferenceQuery(
      snapshot,
      "definitions",
      symbol.id,
      i18n.t(($) => $.core.navigation.definitionsFor, { name: symbol.name }),
    );
    return true;
  }
  const definition = definitions[0];
  const references = referencesFor(snapshot, definition.id);
  if (references.length === 0) {
    showLookupResult(
      i18n.t(($) => $.core.navigation.noReferences, { name: definition.name }),
    );
    return true;
  }
  showReferenceQuery(
    snapshot,
    "references",
    definition.id,
    i18n.t(($) => $.core.navigation.referencesFor, { name: definition.name }),
  );
  return true;
}

export function renamePreview(
  index: ProjectIndex | null,
  sym: Sym,
  newName: string,
): RenamePlan | null {
  return index && newName && newName !== sym.name ? index.renamePlan(sym, newName) : null;
}

export function startRename(view: EditorView): boolean {
  return startLocalRename(view);
}

function startLocalRename(view: EditorView): boolean {
  const sym = legacySymbolAtCursor(view);
  if (!sym) return false;
  if (projectFolderIsReadOnly(useFilesStore.getState().projectId)) {
    showLookupResult(readOnlyFolderMessage());
    return true;
  }
  const index = useIndexStore.getState().index;
  const known = index?.definitionFor(sym) ?? null;
  const target = index?.renameTarget ? index.renameTarget(sym) : known;
  const def = (target ?? sym) as Sym;
  // A known name with no target is one only a whole extent marks.
  if (!RENAMABLE.has(def.kind as DefKind) || (known && !target) || index?.renameIsAmbiguous?.(sym)) {
    showLookupResult(i18n.t(($) => $.core.navigation.notRenamable));
    return true;
  }
  useRenameStore.getState().open(def);
  return true;
}

function groupEditsByFile(edits: readonly Edit[]): Map<string, Edit[]> {
  const byFile = new Map<string, Edit[]>();
  for (const e of edits) {
    const arr = byFile.get(e.file) ?? [];
    arr.push(e);
    byFile.set(e.file, arr);
  }
  return byFile;
}

function applyEditsToText(base: string, edits: readonly Edit[]): string {
  let text = base;
  for (const e of [...edits].sort((a, b) => b.from - a.from)) {
    text = text.slice(0, e.from) + e.newText + text.slice(e.to);
  }
  return text;
}

function ascendingChanges(edits: readonly Edit[]): BackgroundDocumentChange[] {
  return [...edits]
    .sort((a, b) => a.from - b.from)
    .map((e) => ({ from: e.from, to: e.to, insert: e.newText }));
}

async function writeRenamedFile(
  files: ReturnType<typeof useFilesStore.getState>,
  projectId: string | null,
  file: string,
  base: string,
  edits: readonly Edit[],
): Promise<"edited" | "ignored" | "failed"> {
  const text = applyEditsToText(base, edits);
  const open = useFilesStore.getState().files[file];
  if (open !== undefined) {
    if (open.content === base) {
      if (!files.setContent(file, text)) return "failed";
    } else if (!open.dirty && sharedDocumentLive(projectId)) {
      if (!files.setContent(file, text, { base })) return "failed";
    } else {
      return "failed";
    }
    editBackgroundDocument(file, base, ascendingChanges(edits));
    return "edited";
  }
  if (!projectId) return "ignored";
  try {
    await useFilesStore.getState().writeProjectFile(projectId, file, text, ...sharedBaseOption(projectId, base));
    return "edited";
  } catch {
    return "failed";
  }
}

interface RenameWriteResult {
  editedFiles: number;
  editedCount: number;
  unwritten: string[];
}

type RenameFileOutcome = "edited" | "ignored" | "failed";

interface RenameWriteContext {
  readonly view: EditorView;
  readonly files: ReturnType<typeof useFilesStore.getState>;
  readonly baseFor: (file: string) => string | undefined;
}

function writeRenameFile(
  context: RenameWriteContext,
  file: string,
  edits: readonly Edit[],
): Promise<RenameFileOutcome> {
  const { view, files, baseFor } = context;
  if (isReadOnlyProjectPath(file, files.manifestHome, files.tree)) return Promise.resolve("failed");
  if (file === files.activePath) {
    view.dispatch({ changes: ascendingChanges(edits) });
    return Promise.resolve("edited");
  }
  const base = baseFor(file);
  if (base === undefined) return Promise.resolve("ignored");
  return writeRenamedFile(files, files.projectId, file, base, edits);
}

async function writeRenameEdits(
  view: EditorView,
  edits: readonly Edit[],
  baseFor: (file: string) => string | undefined,
): Promise<RenameWriteResult> {
  const context: RenameWriteContext = { view, files: useFilesStore.getState(), baseFor };
  const result: RenameWriteResult = { editedFiles: 0, editedCount: 0, unwritten: [] };
  await eachInOrder([...groupEditsByFile(edits)], async ([file, fileEdits]) => {
    const outcome = await writeRenameFile(context, file, fileEdits);
    if (outcome === "failed") result.unwritten.push(file);
    else if (outcome === "edited") {
      result.editedFiles++;
      result.editedCount += fileEdits.length;
    }
  });
  return result;
}

function reportRename(
  newName: string,
  result: RenameWriteResult,
  totalFiles: number,
): RenameOutcome {
  if (result.unwritten.length > 0) {
    toast.error(
      i18n.t(($) => $.core.navigation.renamePartial, {
        name: newName,
        edited: result.editedFiles,
        total: totalFiles,
        files: formatList(result.unwritten),
      }),
    );
    return "partial";
  }
  toast.success(
    i18n.t(($) => $.core.navigation.renamed, {
      name: newName,
      edits: result.editedCount,
      files: result.editedFiles,
    }),
  );
  return "renamed";
}

export async function applyRename(
  view: EditorView,
  sym: Sym,
  newName: string,
): Promise<RenameOutcome> {
  if (projectFolderIsReadOnly(useFilesStore.getState().projectId)) {
    toast.error(readOnlyFolderMessage());
    return "skipped";
  }
  const store = useIndexStore.getState();
  const index = store.index;
  if (!index) return "skipped";
  const plan = index.renamePlan(sym, newName);
  if (plan.collision) {
    toast.error(i18n.t(($) => $.core.navigation.nameExists, { name: newName }));
    return "collision";
  }
  if (plan.edits.length === 0) {
    toast.info(i18n.t(($) => $.core.navigation.nothingToRename));
    return "unchanged";
  }

  const result = await writeRenameEdits(view, plan.edits, (file) => store.texts[file]);

  await store.rebuildFromDisk();
  return reportRename(newName, result, plan.fileCount);
}
