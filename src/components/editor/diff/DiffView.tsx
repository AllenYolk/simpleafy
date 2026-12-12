import {
  isEditorMutationLocked,
  registerEditorMutationOwner,
} from "@/lib/editor-mutation-lease";
import { functionKeyTextInput } from "@/lib/function-key-text";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { history, historyKeymap } from "@codemirror/commands";
import { getChunks, getOriginalDoc, MergeView, unifiedMergeView } from "@codemirror/merge";
import { scrollEditorPositionLocally } from "@simpleafy/editor";
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Columns2,
  FoldVertical,
  GitCompare,
  PanelLeft,
  Plus,
  RotateCcw,
  Rows3,
  Space,
  WrapText,
} from "lucide-react";
import type { CheckpointSummary, GitWorkspaceSnapshot } from "@simpleafy/backend-port";
import { Tooltip } from "@/components/ui/tooltip";
import { editorTheme } from "../cm/theme";
import { languageForPath } from "../cm/languages";
import { countChunkLineStats, diffConfigFor } from "./diff-config";
import * as tauri from "@/lib/tauri";
import { isReadOnlyProjectPath } from "@/lib/project-paths";
import {
  activeDiff,
  diffKey,
  resolveDiffRevisions,
  revisionKey,
  useDiffStore,
  type DiffFileItem,
  type DiffRevision,
  type DiffSide,
} from "@/store/diff";
import { useFilesStore } from "@/store/files";
import { projectFolderIsReadOnly, useProjectFolderReadOnly } from "@/store/folder-access";
import { i18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { presetDiffSide } from "./sides";
import { attachSplitResizer } from "./split-resizer";
import {
  computeDiffFiles,
  hasNullByte,
  isBinaryDiffPath,
  pickPreferredDiffFile,
  readRevisionText,
} from "./revisions";
import { DiffFileList } from "./DiffFileList";

function optionalTauri<K extends keyof typeof tauri>(key: K): (typeof tauri)[K] | undefined {
  try {
    const fn = tauri[key];
    return typeof fn === "function" ? fn : undefined;
  } catch {
    return undefined;
  }
}

type ChunkInfo = NonNullable<ReturnType<typeof getChunks>>;

function diffFileReadOnly(projectId: string, path: string): boolean {
  const { manifestHome, tree } = useFilesStore.getState();
  return (
    projectFolderIsReadOnly(projectId) ||
    isReadOnlyProjectPath(path, manifestHome, tree)
  );
}

const DIFF_SIDE_HEADING = {
  working: "workingHeading",
  staged: "stagedHeading",
  disk: "diskHeading",
} as const satisfies Record<Exclude<DiffSide, "compare">, string>;

function chunkIndexFor(
  chunks: ChunkInfo["chunks"],
  side: NonNullable<ChunkInfo["side"]>,
  head: number,
  dir: "next" | "prev",
): number | null {
  for (let i = chunks.length - 1; i >= 0; i--) {
    const chunk = chunks[i];
    const [from, to] = side === "b" ? [chunk.fromB, chunk.toB] : [chunk.fromA, chunk.toA];
    if (to < head) return i + 1;
    if (from <= head) {
      if (chunks.length === 1) return null;
      return i + (dir === "prev" ? 0 : 1);
    }
  }
  return 0;
}

function activeChunkPosition(
  chunks: ChunkInfo["chunks"],
  side: NonNullable<ChunkInfo["side"]>,
  head: number,
): number {
  if (chunks.length === 0) return 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const [from, to] = side === "b" ? [chunk.fromB, chunk.toB] : [chunk.fromA, chunk.toA];
    if (head >= from && head <= to) return i + 1;
  }
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const from = side === "b" ? chunk.fromB : chunk.fromA;
    if (from >= head) return i + 1;
  }
  return chunks.length;
}

interface RevisionOption {
  key: string;
  label: string;
  revision: DiffRevision;
}

function buildRevisionOptions(
  gitSnapshot: GitWorkspaceSnapshot | null,
  checkpoints: readonly CheckpointSummary[],
  currentLeft: DiffRevision,
  currentRight: DiffRevision,
  labels: {
    worktree: string;
    index: string;
    disk: string;
    head: string;
    emptyTree: string;
    branchPrefix: string;
    checkpointPrefix: string;
  },
): RevisionOption[] {
  const options: RevisionOption[] = [];
  const seen = new Set<string>();
  const add = (revision: DiffRevision, label: string) => {
    const key = revisionKey(revision);
    if (seen.has(key)) return;
    seen.add(key);
    options.push({ key, label, revision });
  };

  add({ kind: "worktree" }, labels.worktree);
  if (gitSnapshot?.initialized) {
    add({ kind: "index" }, labels.index);
    add({ kind: "git", rev: "HEAD" }, labels.head);
    for (const branch of gitSnapshot.branches) {
      add({ kind: "git", rev: branch }, `${labels.branchPrefix} ${branch}`);
    }
    for (const commit of gitSnapshot.commits.slice(0, 30)) {
      const subject = commit.message.split("\n", 1)[0]?.slice(0, 36) ?? "";
      add(
        { kind: "git", rev: commit.oid, label: commit.short },
        `${commit.short}${subject ? ` · ${subject}` : ""}`,
      );
    }
  }
  for (const cp of checkpoints) {
    const name =
      cp.label?.trim() ||
      (cp.number != null ? `${labels.checkpointPrefix} #${cp.number}` : cp.snapshot_root.slice(0, 8));
    add({ kind: "checkpoint", snapshotRoot: cp.snapshot_root, label: name }, name);
  }
  if (currentLeft.kind === "disk" || currentRight.kind === "disk") {
    add({ kind: "disk" }, labels.disk);
  }
  for (const rev of [currentLeft, currentRight]) {
    if (rev.kind === "git" && rev.rev === "EMPTY_TREE") {
      add(rev, labels.emptyTree);
    } else if (!seen.has(revisionKey(rev))) {
      const fallback =
        rev.label ??
        (rev.kind === "git"
          ? rev.rev.slice(0, 8)
          : rev.kind === "checkpoint"
            ? rev.snapshotRoot.slice(0, 8)
            : rev.kind);
      add(rev, fallback);
    }
  }
  return options;
}

function createSplitRevertButton(): HTMLElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "simpleafy-diff-revert-btn";
  button.textContent = "↩";
  button.setAttribute("aria-label", i18n.t(($) => $.editor.diff.revertChunkAria));
  return button;
}

function createUnifiedMergeControl(
  type: "reject" | "accept",
  action: (e: MouseEvent) => void,
): HTMLElement {
  if (type === "accept") {
    const hidden = document.createElement("span");
    hidden.style.display = "none";
    hidden.setAttribute("aria-hidden", "true");
    return hidden;
  }
  const button = document.createElement("button");
  button.type = "button";
  button.name = "reject";
  button.className = "simpleafy-diff-revert-btn";
  button.textContent = i18n.t(($) => $.editor.diff.revertChunk);
  button.setAttribute("aria-label", i18n.t(($) => $.editor.diff.revertChunkAria));
  button.addEventListener("click", (event) => {
    event.preventDefault();
    action(event);
  });
  return button;
}

export interface DiffViewProps {
  /** Extension slot for #238 (Diff PDF generation button). */
  renderDiffPdfAction?: (context: {
    left: DiffRevision;
    right: DiffRevision;
    path: string;
  }) => ReactNode;
}

export function DiffView({ renderDiffPdfAction }: Readonly<DiffViewProps> = {}) {
  const { t } = useTranslation(["common", "editor"]);
  const diff = useDiffStore(activeDiff);
  const mode = useDiffStore((s) => s.mode);
  const setMode = useDiffStore((s) => s.setMode);
  const wordWrap = useDiffStore((s) => s.wordWrap);
  const setWordWrap = useDiffStore((s) => s.setWordWrap);
  const collapseUnchanged = useDiffStore((s) => s.collapseUnchanged);
  const setCollapseUnchanged = useDiffStore((s) => s.setCollapseUnchanged);
  const ignoreWhitespace = useDiffStore((s) => s.ignoreWhitespace);
  const setIgnoreWhitespace = useDiffStore((s) => s.setIgnoreWhitespace);
  const updateActiveDiff = useDiffStore((s) => s.updateActiveDiff);
  const swapActiveRevisions = useDiffStore((s) => s.swapActiveRevisions);

  const projectId = useFilesStore((s) => s.projectId);
  const folderReadOnly = useProjectFolderReadOnly(projectId);
  const pathReadOnly = useFilesStore(
    (s) => diff !== null && Boolean(diff.path) && isReadOnlyProjectPath(diff.path, s.manifestHome, s.tree),
  );
  const diffReadOnly = folderReadOnly || pathReadOnly;
  const diffReadOnlyRef = useRef(diffReadOnly);
  const refreshEditabilityRef = useRef<(() => void) | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const navViewRef = useRef<EditorView | null>(null);
  const mergeViewRef = useRef<MergeView | null>(null);
  const wrapCompartmentRef = useRef(new Compartment());
  const autoJumpOnLoadRef = useRef(false);
  const wordWrapRef = useRef(wordWrap);
  wordWrapRef.current = wordWrap;

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const baselineRef = useRef<string | null>(null);

  const [gitSnapshot, setGitSnapshot] = useState<GitWorkspaceSnapshot | null>(null);
  const [checkpoints, setCheckpoints] = useState<CheckpointSummary[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [changedFiles, setChangedFiles] = useState<DiffFileItem[]>([]);
  const [stageBusy, setStageBusy] = useState(false);
  const [chunkStats, setChunkStats] = useState<{
    current: number;
    total: number;
    insertions: number;
    deletions: number;
  }>({ current: 0, total: 0, insertions: 0, deletions: 0 });

  const resolved = useMemo(() => (diff ? resolveDiffRevisions(diff) : null), [diff]);
  const leftRev = resolved?.left ?? null;
  const rightRev = resolved?.right ?? null;
  const leftKey = leftRev ? revisionKey(leftRev) : "";
  const rightKey = rightRev ? revisionKey(rightRev) : "";
  const editable = resolved?.editable ?? false;
  const preset = leftRev && rightRev ? presetDiffSide(leftRev, rightRev) : null;
  const showFileList = diff?.showFileList ?? false;
  const currentDiffPath = diff?.path ?? "";

  const refreshChunkStats = useCallback((view: EditorView | null, mv: MergeView | null) => {
    if (!view) {
      setChunkStats({ current: 0, total: 0, insertions: 0, deletions: 0 });
      return;
    }
    const info = getChunks(view.state);
    if (!info || !info.side) {
      setChunkStats({ current: 0, total: 0, insertions: 0, deletions: 0 });
      return;
    }
    const head = view.state.selection.main.head;
    const current = activeChunkPosition(info.chunks, info.side, head);
    const docA = mv ? mv.a.state.doc : getOriginalDoc(view.state);
    const docB = mv ? mv.b.state.doc : view.state.doc;
    const { insertions, deletions } = countChunkLineStats(info.chunks, docA, docB);
    setChunkStats({ current, total: info.chunks.length, insertions, deletions });
  }, []);

  // Load available Git revisions & checkpoints for the version pickers (degrades gracefully).
  useEffect(() => {
    if (!projectId) {
      setGitSnapshot(null);
      setCheckpoints([]);
      return;
    }
    let cancelled = false;
    const loadSources = async () => {
      const snapshotFn = optionalTauri("gitWorkspaceSnapshot");
      const listCheckpointsFn = optionalTauri("checkpointList");
      const [snap, cps] = await Promise.all([
        snapshotFn ? snapshotFn(projectId).catch(() => null) : Promise.resolve(null),
        listCheckpointsFn ? listCheckpointsFn(projectId).catch(() => []) : Promise.resolve([]),
      ]);
      if (cancelled) return;
      setGitSnapshot(snap);
      setCheckpoints(Array.isArray(cps) ? cps : []);
    };
    void loadSources();
    const onGitChanged = () => void loadSources();
    window.addEventListener("simpleafy:git-changed", onGitChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("simpleafy:git-changed", onGitChanged);
    };
  }, [projectId]);

  // Load multi-file change list for the current revision pair.
  useEffect(() => {
    if (!projectId || !leftRev || !rightRev) {
      setChangedFiles([]);
      setFilesLoading(false);
      return;
    }
    if (diff?.files && diff.files.length > 0 && preset === null && diff.side !== "compare") {
      setChangedFiles(diff.files);
      return;
    }
    let cancelled = false;
    setFilesLoading(true);
    void computeDiffFiles(projectId, leftRev, rightRev)
      .then((list) => {
        if (cancelled) return;
        const effective = list.length > 0 ? list : (diff?.files ?? []);
        setChangedFiles(effective);
        setFilesLoading(false);
        const current = activeDiff(useDiffStore.getState());
        if (current && !current.path && effective.length > 0) {
          const picked = pickPreferredDiffFile(effective, null);
          if (picked) {
            autoJumpOnLoadRef.current = true;
            useDiffStore.getState().updateActiveDiff({ path: picked });
          }
        }
      })
      .catch(() => {
        if (cancelled) return;
        setChangedFiles(diff?.files ?? []);
        setFilesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, leftKey, rightKey, reloadKey, diff?.files, diff?.side, preset]);

  // Listen for external git changes (preserve exact working/staged reload behavior).
  useEffect(() => {
    const onChanged = () => {
      const current = activeDiff(useDiffStore.getState());
      if (!current) return;
      const { left, right } = resolveDiffRevisions(current);
      if (left.kind === "disk" || right.kind === "disk") return;
      if (left.kind === "checkpoint" && right.kind === "checkpoint") return;
      if (presetDiffSide(left, right) === "staged") {
        setReloadKey((k) => k + 1);
        return;
      }
      if (presetDiffSide(left, right) === "working") {
        const activeProject = useFilesStore.getState().projectId;
        if (!activeProject || !current.path) return;
        const baseline = baselineRef.current;
        void tauri
          .gitShow(activeProject, "INDEX", current.path)
          .then((next) => {
            const still = activeDiff(useDiffStore.getState());
            if (!still || diffKey(still) !== diffKey(current) || still.path !== current.path) return;
            if (baselineRef.current !== baseline || next === baseline) return;
            setReloadKey((k) => k + 1);
          })
          .catch(() => setReloadKey((k) => k + 1));
        return;
      }
      setReloadKey((k) => k + 1);
    };
    window.addEventListener("simpleafy:git-changed", onChanged);
    return () => window.removeEventListener("simpleafy:git-changed", onChanged);
  }, []);

  // Follow folder/path read-only permissions in place without rebuilding the diff view.
  useEffect(() => {
    if (diffReadOnlyRef.current === diffReadOnly) return;
    diffReadOnlyRef.current = diffReadOnly;
    refreshEditabilityRef.current?.();
  }, [diffReadOnly]);

  // Dynamically toggle line wrapping in place without destroying the diff view.
  useEffect(() => {
    const wrapExt = wordWrap ? [EditorView.lineWrapping] : [];
    const comp = wrapCompartmentRef.current;
    const mv = mergeViewRef.current;
    if (mv) {
      mv.a.dispatch({ effects: comp.reconfigure(wrapExt) });
      mv.b.dispatch({ effects: comp.reconfigure(wrapExt) });
      mv.a.requestMeasure();
      mv.b.requestMeasure();
      return;
    }
    const nav = navViewRef.current;
    if (nav) {
      nav.dispatch({ effects: comp.reconfigure(wrapExt) });
      nav.requestMeasure();
    }
  }, [wordWrap]);

  const currentFileEntry = useMemo(
    () => changedFiles.find((file) => file.path === currentDiffPath) ?? null,
    [changedFiles, currentDiffPath],
  );
  const currentFileUnstored = Boolean(currentFileEntry?.unstored);

  // Main editor build effect.
  useEffect(() => {
    void reloadKey;
    if (!diff || !projectId || !leftRev || !rightRev) return;
    const path = diff.path;
    const currentKey = diffKey(diff);
    let cancelled = false;
    let view: { destroy: () => void } | null = null;
    let detachResizer: () => void = () => {};

    if (!path) {
      setLoading(false);
      setError(null);
      setNotice(i18n.t(($) => $.editor.diff.noChangedFiles));
      setChunkStats({ current: 0, total: 0, insertions: 0, deletions: 0 });
      if (hostRef.current) hostRef.current.innerHTML = "";
      return;
    }

    if (currentFileUnstored) {
      setLoading(false);
      setError(null);
      setNotice(i18n.t(($) => $.editor.diff.unstoredNotice));
      setChunkStats({ current: 0, total: 0, insertions: 0, deletions: 0 });
      if (hostRef.current) hostRef.current.innerHTML = "";
      return;
    }

    setLoading(true);
    setError(null);
    setNotice(null);
    baselineRef.current = null;

    let synchronizing = false;
    const editability = new Compartment();
    const unifiedControls = new Compartment();
    const isWritableNow = (locked: boolean) =>
      editable && !locked && !diffFileReadOnly(projectId, path);
    const editabilityExtensions = (locked: boolean) => {
      const writable = isWritableNow(locked);
      return [EditorState.readOnly.of(!writable), EditorView.editable.of(writable)];
    };

    const currentDiffConfig = diffConfigFor({ ignoreWhitespace });
    const collapseOpt = collapseUnchanged ? { margin: 3, minSize: 4 } : undefined;
    let originalTextForUnified = "";

    const unifiedMergeExtension = (original: string, writable: boolean) =>
      unifiedMergeView({
        original,
        highlightChanges: true,
        gutter: true,
        allowInlineDiffs: true,
        collapseUnchanged: collapseOpt,
        diffConfig: currentDiffConfig,
        mergeControls: writable ? createUnifiedMergeControl : false,
      });

    const applyEditability = (locked: boolean) => {
      const writable = isWritableNow(locked);
      const nav = navViewRef.current;
      if (!nav) return;
      const mv = mergeViewRef.current;
      if (mv) {
        nav.dispatch({ effects: editability.reconfigure(editabilityExtensions(locked)) });
        mv.reconfigure({
          revertControls: writable ? "a-to-b" : undefined,
          renderRevertControl: writable ? createSplitRevertButton : undefined,
        });
      } else {
        nav.dispatch({
          effects: [
            editability.reconfigure(editabilityExtensions(locked)),
            unifiedControls.reconfigure(unifiedMergeExtension(originalTextForUnified, writable)),
          ],
        });
      }
    };

    refreshEditabilityRef.current = () => applyEditability(isEditorMutationLocked(projectId));

    const onEdit = EditorView.updateListener.of((update) => {
      if (
        update.docChanged &&
        !synchronizing &&
        useFilesStore.getState().projectId === projectId
      ) {
        useFilesStore.getState().setContent(path, update.state.doc.toString());
      }
      if (update.docChanged || update.selectionSet) {
        refreshChunkStats(update.view, mergeViewRef.current);
      }
    });

    const onReadOnlySelection = EditorView.updateListener.of((update) => {
      if (update.selectionSet) {
        refreshChunkStats(update.view, mergeViewRef.current);
      }
    });

    const unregisterMutationOwner = registerEditorMutationOwner({
      projectId: () => projectId,
      setLocked: (locked) => applyEditability(locked),
      reconcile: async () => {
        if (!editable || cancelled) return;
        const files = useFilesStore.getState();
        if (!files.tree.some((entry) => entry.path === path && !entry.is_dir)) {
          useDiffStore.getState().closeDiff(currentKey);
          return;
        }
        const content =
          files.files[path]?.content ??
          (await tauri.readFileContent(projectId, path).catch((err) => {
            view?.destroy();
            view = null;
            mergeViewRef.current = null;
            navViewRef.current = null;
            if (hostRef.current) hostRef.current.innerHTML = "";
            setError(i18n.t(($) => $.editor.diff.reloadFailed));
            throw err;
          }));
        if (cancelled || useFilesStore.getState().projectId !== projectId) return;
        const current = navViewRef.current;
        if (!current || current.state.doc.toString() === content) return;
        synchronizing = true;
        try {
          current.dispatch({
            filter: false,
            changes: { from: 0, to: current.state.doc.length, insert: content },
          });
        } finally {
          synchronizing = false;
        }
      },
    });

    const build = async () => {
      try {
        const leftPath = currentFileEntry?.status === "R" && currentFileEntry.oldPath
          ? currentFileEntry.oldPath
          : path;
        const oldText = await readRevisionText(projectId, leftRev, leftPath);
        baselineRef.current = oldText;
        const newText = await readRevisionText(projectId, rightRev, path);
        if (cancelled) return;

        if (isBinaryDiffPath(path) || hasNullByte(oldText) || hasNullByte(newText)) {
          setNotice(i18n.t(($) => $.editor.diff.binaryNotice));
          setChunkStats({ current: 0, total: 0, insertions: 0, deletions: 0 });
          setLoading(false);
          return;
        }
        const MAX = 2_000_000;
        if (oldText.length > MAX || newText.length > MAX) {
          setNotice(i18n.t(($) => $.editor.diff.tooLarge));
          setChunkStats({ current: 0, total: 0, insertions: 0, deletions: 0 });
          setLoading(false);
          return;
        }

        const host = hostRef.current;
        if (!host) return;
        host.innerHTML = "";

        const lang = languageForPath(path);
        const wrapExt = wordWrapRef.current ? [EditorView.lineWrapping] : [];
        const wrapComp = wrapCompartmentRef.current;
        const readOnly: Extension[] = [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
        ];
        const base: Extension[] = [
          lineNumbers(),
          editorTheme(),
          wrapComp.of(wrapExt),
          ...(lang ? [lang] : []),
        ];
        const locked = isEditorMutationLocked(projectId);
        const writable = isWritableNow(locked);
        const oldExt: Extension[] = [...base, ...readOnly];
        const newExt: Extension[] = [
          ...base,
          editability.of(editabilityExtensions(locked)),
          EditorState.transactionFilter.of((transaction) =>
            transaction.docChanged &&
            (isEditorMutationLocked(projectId) || diffFileReadOnly(projectId, path))
              ? []
              : transaction,
          ),
          ...(editable
            ? [history(), keymap.of(historyKeymap), onEdit, functionKeyTextInput]
            : [...readOnly, onReadOnlySelection]),
        ];

        if (mode === "split") {
          const mv = new MergeView({
            a: { doc: oldText, extensions: oldExt },
            b: { doc: newText, extensions: newExt },
            parent: host,
            highlightChanges: true,
            gutter: true,
            collapseUnchanged: collapseOpt,
            diffConfig: currentDiffConfig,
            revertControls: writable ? "a-to-b" : undefined,
            renderRevertControl: writable ? createSplitRevertButton : undefined,
          });
          view = mv;
          mergeViewRef.current = mv;
          navViewRef.current = mv.b;
          detachResizer = attachSplitResizer(host);
          refreshChunkStats(mv.b, mv);
        } else {
          originalTextForUnified = oldText;
          const ev = new EditorView({
            doc: newText,
            extensions: [
              unifiedControls.of(unifiedMergeExtension(oldText, writable)),
              ...newExt,
            ],
            parent: host,
          });
          view = ev;
          mergeViewRef.current = null;
          navViewRef.current = ev;
          refreshChunkStats(ev, null);
        }

        if (autoJumpOnLoadRef.current) {
          autoJumpOnLoadRef.current = false;
          const targetView = navViewRef.current;
          if (targetView) {
            const info = getChunks(targetView.state);
            const first = info?.chunks[0];
            if (first && info.side) {
              const from = info.side === "b" ? first.fromB : first.fromA;
              targetView.dispatch({
                selection: { anchor: from },
                userEvent: "select.byChunk",
              });
              scrollEditorPositionLocally(targetView, from);
              refreshChunkStats(targetView, mergeViewRef.current);
            }
          }
        }

        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setError(String(e));
          setLoading(false);
        }
      }
    };
    void build();

    return () => {
      cancelled = true;
      refreshEditabilityRef.current = null;
      unregisterMutationOwner();
      detachResizer();
      detachResizer = () => {};
      view?.destroy();
      mergeViewRef.current = null;
      navViewRef.current = null;
      if (hostRef.current) hostRef.current.innerHTML = "";
    };
  }, [
    currentDiffPath,
    leftKey,
    rightKey,
    editable,
    mode,
    projectId,
    reloadKey,
    collapseUnchanged,
    ignoreWhitespace,
    currentFileUnstored,
    currentFileEntry?.oldPath,
    currentFileEntry?.status,
    refreshChunkStats,
  ]);

  const goChunk = useCallback(
    (dir: "next" | "prev") => {
      const v = navViewRef.current;
      if (!v) return;
      const info = getChunks(v.state);
      if (!info?.chunks.length || !info.side) return;
      const chunks = info.chunks;
      const head = v.state.selection.main.head;
      const index = chunkIndexFor(chunks, info.side, head, dir);
      if (index === null) return;
      const offset = dir === "prev" ? chunks.length - 1 : 0;
      const next = chunks[(index + offset) % chunks.length];
      const from = info.side === "b" ? next.fromB : next.fromA;
      v.dispatch({
        selection: { anchor: from },
        userEvent: "select.byChunk",
      });
      scrollEditorPositionLocally(v, from);
      v.focus();
      refreshChunkStats(v, mergeViewRef.current);
    },
    [refreshChunkStats],
  );

  const onContainerKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "F7") {
        event.preventDefault();
        goChunk(event.shiftKey ? "prev" : "next");
        return;
      }
      if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          goChunk("next");
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          goChunk("prev");
        }
      }
    },
    [goChunk],
  );

  const revisionOptions = useMemo(() => {
    if (!leftRev || !rightRev) return [];
    return buildRevisionOptions(gitSnapshot, checkpoints, leftRev, rightRev, {
      worktree: t(($) => $.editor.diff.revWorktree),
      index: t(($) => $.editor.diff.revIndex),
      disk: t(($) => $.editor.diff.revDisk),
      head: t(($) => $.editor.diff.revHead),
      emptyTree: t(($) => $.editor.diff.revEmpty),
      branchPrefix: t(($) => $.editor.diff.revBranchPrefix),
      checkpointPrefix: t(($) => $.editor.diff.revCheckpointPrefix),
    });
  }, [gitSnapshot, checkpoints, leftRev, rightRev, t]);

  const handleSelectRevision = (side: "left" | "right", selectedKey: string) => {
    const option = revisionOptions.find((item) => item.key === selectedKey);
    if (!option) return;
    if (side === "left") {
      updateActiveDiff({ left: option.revision, right: rightRev ?? { kind: "worktree" } });
    } else {
      updateActiveDiff({ left: leftRev ?? { kind: "index" }, right: option.revision });
    }
  };

  const handleSelectFile = (nextPath: string) => {
    if (nextPath === currentDiffPath) return;
    autoJumpOnLoadRef.current = true;
    updateActiveDiff({ path: nextPath });
  };

  const stageFn = optionalTauri("gitStage");
  const unstageFn = optionalTauri("gitUnstage");
  const canStage =
    Boolean(projectId) &&
    Boolean(currentDiffPath) &&
    !diffReadOnly &&
    preset === "working" &&
    Boolean(stageFn);
  const canUnstage =
    Boolean(projectId) &&
    Boolean(currentDiffPath) &&
    !diffReadOnly &&
    preset === "staged" &&
    Boolean(unstageFn);

  const handleStageToggle = async () => {
    if (!projectId || !currentDiffPath || stageBusy) return;
    setStageBusy(true);
    try {
      if (canStage && stageFn) {
        await stageFn(projectId, currentDiffPath);
      } else if (canUnstage && unstageFn) {
        await unstageFn(projectId, currentDiffPath);
      }
      window.dispatchEvent(new CustomEvent("simpleafy:git-changed"));
    } catch (err) {
      setError(String(err));
    } finally {
      setStageBusy(false);
    }
  };

  if (!diff || !leftRev || !rightRev) return null;

  const headingText = preset ? t(($) => $.editor.diff[DIFF_SIDE_HEADING[preset]]) : null;

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      onKeyDown={onContainerKeyDown}
      data-testid="diff-view"
    >
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-2 py-1">
        <Tooltip label={t(($) => $.editor.diff.toggleFileList)}>
          <button
            type="button"
            onClick={() => updateActiveDiff({ showFileList: !showFileList })}
            aria-label={t(($) => $.editor.diff.toggleFileList)}
            aria-pressed={showFileList}
            className={cn(
              "flex h-6 items-center gap-1 rounded-md px-1.5 text-[0.6875rem] transition-colors",
              showFileList
                ? "bg-accent text-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            <PanelLeft className="size-3.5" />
            {changedFiles.length > 0 ? (
              <span className="tabular-nums">{changedFiles.length}</span>
            ) : null}
          </button>
        </Tooltip>

        <GitCompare className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />

        {headingText ? (
          <span className="text-[0.6875rem] text-muted-foreground">{headingText}</span>
        ) : null}

        {revisionOptions.length > 1 ? (
          <div className="flex items-center gap-1">
            <select
              aria-label={t(($) => $.editor.diff.leftRevision)}
              data-testid="diff-left-revision"
              value={leftKey}
              onChange={(event) => handleSelectRevision("left", event.target.value)}
              className="h-6 max-w-36 rounded-md border border-border bg-background px-1.5 text-[0.6875rem] text-foreground focus-visible:outline-none"
            >
              {revisionOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
            <Tooltip label={t(($) => $.editor.diff.swapRevisions)}>
              <button
                type="button"
                aria-label={t(($) => $.editor.diff.swapRevisions)}
                onClick={swapActiveRevisions}
                className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <ArrowLeftRight className="size-3" />
              </button>
            </Tooltip>
            <select
              aria-label={t(($) => $.editor.diff.rightRevision)}
              data-testid="diff-right-revision"
              value={rightKey}
              onChange={(event) => handleSelectRevision("right", event.target.value)}
              className="h-6 max-w-36 rounded-md border border-border bg-background px-1.5 text-[0.6875rem] text-foreground focus-visible:outline-none"
            >
              {revisionOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {chunkStats.insertions > 0 || chunkStats.deletions > 0 ? (
          <span
            data-testid="diff-line-stats"
            className="flex items-center gap-1 font-mono text-[0.6875rem] tabular-nums"
          >
            <span className="text-emerald-600 dark:text-emerald-400">
              {`+${chunkStats.insertions}`}
            </span>
            <span className="text-destructive">{`−${chunkStats.deletions}`}</span>
          </span>
        ) : null}

        <div className="ml-auto flex items-center gap-1">
          {canStage || canUnstage ? (
            <Tooltip
              label={
                canStage
                  ? t(($) => $.editor.diff.stageFile)
                  : t(($) => $.editor.diff.unstageFile)
              }
            >
              <button
                type="button"
                disabled={stageBusy}
                onClick={() => void handleStageToggle()}
                aria-label={
                  canStage
                    ? t(($) => $.editor.diff.stageFile)
                    : t(($) => $.editor.diff.unstageFile)
                }
                className="flex h-6 items-center gap-1 rounded-md border border-border px-2 text-[0.6875rem] text-foreground hover:bg-accent disabled:opacity-50"
              >
                {canStage ? <Plus className="size-3" /> : <RotateCcw className="size-3" />}
                <span>
                  {canStage
                    ? t(($) => $.editor.diff.stageFile)
                    : t(($) => $.editor.diff.unstageFile)}
                </span>
              </button>
            </Tooltip>
          ) : null}

          <div
            data-testid="diff-pdf-slot"
            className="flex items-center"
          >
            {renderDiffPdfAction?.({ left: leftRev, right: rightRev, path: currentDiffPath }) ?? null}
          </div>

          <span
            data-testid="diff-chunk-counter"
            className="px-1 font-mono text-[0.6875rem] tabular-nums text-muted-foreground"
          >
            {chunkStats.total > 0 ? `${chunkStats.current} / ${chunkStats.total}` : "0 / 0"}
          </span>

          <Tooltip label={t(($) => $.editor.diff.previousChange)}>
            <button
              type="button"
              onClick={() => goChunk("prev")}
              aria-label={t(($) => $.editor.diff.previousChange)}
              className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronUp className="size-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t(($) => $.editor.diff.nextChange)}>
            <button
              type="button"
              onClick={() => goChunk("next")}
              aria-label={t(($) => $.editor.diff.nextChange)}
              className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronDown className="size-3.5" />
            </button>
          </Tooltip>

          <Tooltip label={t(($) => $.editor.diff.toggleWordWrap)}>
            <button
              type="button"
              onClick={() => setWordWrap(!wordWrap)}
              aria-label={t(($) => $.editor.diff.toggleWordWrap)}
              aria-pressed={wordWrap}
              className={cn(
                "flex size-6 items-center justify-center rounded-md",
                wordWrap
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <WrapText className="size-3.5" />
            </button>
          </Tooltip>

          <Tooltip label={t(($) => $.editor.diff.toggleCollapseUnchanged)}>
            <button
              type="button"
              onClick={() => setCollapseUnchanged(!collapseUnchanged)}
              aria-label={t(($) => $.editor.diff.toggleCollapseUnchanged)}
              aria-pressed={collapseUnchanged}
              className={cn(
                "flex size-6 items-center justify-center rounded-md",
                collapseUnchanged
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <FoldVertical className="size-3.5" />
            </button>
          </Tooltip>

          <Tooltip label={t(($) => $.editor.diff.toggleIgnoreWhitespace)}>
            <button
              type="button"
              onClick={() => setIgnoreWhitespace(!ignoreWhitespace)}
              aria-label={t(($) => $.editor.diff.toggleIgnoreWhitespace)}
              aria-pressed={ignoreWhitespace}
              className={cn(
                "flex size-6 items-center justify-center rounded-md",
                ignoreWhitespace
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Space className="size-3.5" />
            </button>
          </Tooltip>

          <div className="flex overflow-hidden rounded-md border border-border">
            <Tooltip label={t(($) => $.editor.diff.splitView)}>
              <button
                type="button"
                onClick={() => setMode("split")}
                aria-label={t(($) => $.editor.diff.splitView)}
                aria-pressed={mode === "split"}
                className={cn(
                  "flex size-6 items-center justify-center",
                  mode === "split"
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent",
                )}
              >
                <Columns2 className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={t(($) => $.editor.diff.unifiedView)}>
              <button
                type="button"
                onClick={() => setMode("unified")}
                aria-label={t(($) => $.editor.diff.unifiedView)}
                aria-pressed={mode === "unified"}
                className={cn(
                  "flex size-6 items-center justify-center",
                  mode === "unified"
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent",
                )}
              >
                <Rows3 className="size-3.5" />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {showFileList ? (
          <DiffFileList
            files={changedFiles}
            selectedPath={currentDiffPath}
            loading={filesLoading}
            onSelect={handleSelectFile}
          />
        ) : null}

        <div className="relative min-h-0 min-w-0 flex-1 overflow-auto">
          <div ref={hostRef} className="h-full select-text" />
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
              {t(($) => $.editor.diff.loading)}
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-destructive">
              {error}
            </div>
          )}
          {notice && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
              {notice}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
