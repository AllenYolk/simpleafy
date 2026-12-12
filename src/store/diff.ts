import { create } from "zustand";
import { nextTabSeq } from "@/store/tab-order";
import { readString, writeString } from "@/lib/local-storage";
import { followStorage } from "@/lib/storage-sync";

export type DiffSide = "working" | "staged" | "disk" | "compare";
export type DiffMode = "split" | "unified";

export type DiffRevision =
  | { kind: "worktree"; label?: string }
  | { kind: "index"; label?: string }
  | { kind: "git"; rev: string; label?: string }
  | { kind: "checkpoint"; snapshotRoot: string; label?: string }
  | { kind: "disk"; label?: string };

export type DiffFileStatus = "A" | "M" | "D" | "R" | "U";

export interface DiffFileItem {
  path: string;
  status: DiffFileStatus;
  oldPath?: string | null;
  insertions?: number;
  deletions?: number;
  binary?: boolean;
  unstored?: boolean;
}

export interface OpenDiff {
  path: string;
  side: DiffSide;
  order: number;
  id?: string;
  left?: DiffRevision;
  right?: DiffRevision;
  files?: DiffFileItem[];
  showFileList?: boolean;
  title?: string;
}

export interface OpenCompareOptions {
  id?: string;
  path?: string;
  left: DiffRevision;
  right: DiffRevision;
  files?: DiffFileItem[];
  showFileList?: boolean;
  title?: string;
}

export function revisionKey(rev: DiffRevision): string {
  switch (rev.kind) {
    case "worktree":
      return "worktree";
    case "index":
      return "index";
    case "disk":
      return "disk";
    case "git":
      return `git:${rev.rev}`;
    case "checkpoint":
      return `checkpoint:${rev.snapshotRoot}`;
  }
}

export function sameDiffRevision(a: DiffRevision, b: DiffRevision): boolean {
  return revisionKey(a) === revisionKey(b);
}

export function resolveDiffRevisions(d: OpenDiff): {
  left: DiffRevision;
  right: DiffRevision;
  editable: boolean;
} {
  if (d.left && d.right) {
    return {
      left: d.left,
      right: d.right,
      editable: d.right.kind === "worktree",
    };
  }
  if (d.side === "disk") {
    return {
      left: { kind: "disk" },
      right: { kind: "worktree" },
      editable: true,
    };
  }
  if (d.side === "staged") {
    return {
      left: { kind: "git", rev: "HEAD" },
      right: { kind: "index" },
      editable: false,
    };
  }
  return {
    left: { kind: "index" },
    right: { kind: "worktree" },
    editable: true,
  };
}

export function diffKey(d: Pick<OpenDiff, "path" | "side" | "id">): string {
  if (d.id) return d.id;
  return `${d.side}:${d.path}`;
}

interface DiffState {
  diffs: OpenDiff[];
  activeKey: string | null;
  mode: DiffMode;
  wordWrap: boolean;
  collapseUnchanged: boolean;
  ignoreWhitespace: boolean;
  openDiff: (path: string, side: DiffSide) => void;
  openCompare: (options: OpenCompareOptions) => void;
  updateActiveDiff: (
    patch: Partial<Pick<OpenDiff, "path" | "left" | "right" | "files" | "showFileList" | "title">>,
  ) => void;
  swapActiveRevisions: () => void;
  closeDiff: (key: string) => void;
  closeDiffs: (keys: readonly string[]) => void;
  setActiveDiff: (key: string) => void;
  clearActiveDiff: () => void;
  setMode: (mode: DiffMode) => void;
  setWordWrap: (wordWrap: boolean) => void;
  setCollapseUnchanged: (collapseUnchanged: boolean) => void;
  setIgnoreWhitespace: (ignoreWhitespace: boolean) => void;
}

const MODE_KEY = "simpleafy.diffMode";
const WRAP_KEY = "simpleafy.diffWordWrap";
const COLLAPSE_KEY = "simpleafy.diffCollapseUnchanged";
const WHITESPACE_KEY = "simpleafy.diffIgnoreWhitespace";

function loadMode(): DiffMode {
  return readString(MODE_KEY) === "unified" ? "unified" : "split";
}

function loadBool(key: string, fallback: boolean): boolean {
  const raw = readString(key);
  if (raw === "true") return true;
  if (raw === "false") return false;
  return fallback;
}

export const useDiffStore = create<DiffState>((set) => ({
  diffs: [],
  activeKey: null,
  mode: loadMode(),
  wordWrap: loadBool(WRAP_KEY, true),
  collapseUnchanged: loadBool(COLLAPSE_KEY, true),
  ignoreWhitespace: loadBool(WHITESPACE_KEY, false),
  openDiff: (path, side) =>
    set((s) => {
      const key = diffKey({ path, side });
      const exists = s.diffs.some((d) => diffKey(d) === key);
      return {
        diffs: exists ? s.diffs : [...s.diffs, { path, side, order: nextTabSeq() }],
        activeKey: key,
      };
    }),
  openCompare: (options) =>
    set((s) => {
      const id =
        options.id ??
        `compare:${revisionKey(options.left)}..${revisionKey(options.right)}`;
      const existing = s.diffs.find((d) => diffKey(d) === id);
      const next: OpenDiff = {
        id,
        side: "compare",
        path: options.path ?? existing?.path ?? "",
        left: options.left,
        right: options.right,
        files: options.files ?? existing?.files,
        showFileList: options.showFileList ?? existing?.showFileList ?? true,
        title: options.title ?? existing?.title,
        order: existing?.order ?? nextTabSeq(),
      };
      return {
        diffs: existing
          ? s.diffs.map((d) => (diffKey(d) === id ? next : d))
          : [...s.diffs, next],
        activeKey: id,
      };
    }),
  updateActiveDiff: (patch) =>
    set((s) => {
      if (!s.activeKey) return s;
      const targetKey = s.activeKey;
      return {
        diffs: s.diffs.map((d) => {
          if (diffKey(d) !== targetKey) return d;
          return {
            ...d,
            ...patch,
            id: d.id ?? targetKey,
          };
        }),
      };
    }),
  swapActiveRevisions: () =>
    set((s) => {
      if (!s.activeKey) return s;
      const targetKey = s.activeKey;
      return {
        diffs: s.diffs.map((d) => {
          if (diffKey(d) !== targetKey) return d;
          const { left, right } = resolveDiffRevisions(d);
          return {
            ...d,
            id: d.id ?? targetKey,
            left: right,
            right: left,
          };
        }),
      };
    }),
  closeDiff: (key) =>
    set((s) => ({
      diffs: s.diffs.filter((d) => diffKey(d) !== key),
      activeKey: s.activeKey === key ? null : s.activeKey,
    })),
  closeDiffs: (keys) => {
    if (keys.length === 0) return;
    const closing = new Set(keys);
    set((s) => ({
      diffs: s.diffs.filter((d) => !closing.has(diffKey(d))),
      activeKey: s.activeKey !== null && closing.has(s.activeKey) ? null : s.activeKey,
    }));
  },
  setActiveDiff: (key) => set({ activeKey: key }),
  clearActiveDiff: () => set({ activeKey: null }),
  setMode: (mode) => {
    writeString(MODE_KEY, mode);
    set({ mode });
  },
  setWordWrap: (wordWrap) => {
    writeString(WRAP_KEY, String(wordWrap));
    set({ wordWrap });
  },
  setCollapseUnchanged: (collapseUnchanged) => {
    writeString(COLLAPSE_KEY, String(collapseUnchanged));
    set({ collapseUnchanged });
  },
  setIgnoreWhitespace: (ignoreWhitespace) => {
    writeString(WHITESPACE_KEY, String(ignoreWhitespace));
    set({ ignoreWhitespace });
  },
}));

followStorage([MODE_KEY, WRAP_KEY, COLLAPSE_KEY, WHITESPACE_KEY], () =>
  useDiffStore.setState({
    mode: loadMode(),
    wordWrap: loadBool(WRAP_KEY, true),
    collapseUnchanged: loadBool(COLLAPSE_KEY, true),
    ignoreWhitespace: loadBool(WHITESPACE_KEY, false),
  }),
);

export function activeDiff(s: DiffState): OpenDiff | null {
  return s.diffs.find((d) => diffKey(d) === s.activeKey) ?? null;
}
