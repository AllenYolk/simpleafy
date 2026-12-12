import { create } from "zustand";
import type {
  CompileError,
  LatexdiffGenerateResult,
  LatexdiffRevisionPayload,
  LogDiagnostic,
} from "@simpleafy/backend-port";
import * as tauri from "@/lib/tauri";
import { useDiffStore, type DiffRevision } from "@/store/diff";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";

export type DiffPdfStatus =
  | "idle"
  | "running"
  | "ready"
  | "error"
  | "missing"
  | "cancelled";

export interface DiffPdfRequestParams {
  projectId: string;
  left: DiffRevision;
  right: DiffRevision;
  leftLabel?: string;
  rightLabel?: string;
  mainDoc?: string | null;
  safeMode?: boolean;
}

interface DiffPdfState {
  active: boolean;
  projectId: string | null;
  status: DiffPdfStatus;
  stage: LatexdiffGenerateResult["stage"] | null;
  left: DiffRevision | null;
  right: DiffRevision | null;
  leftLabel: string;
  rightLabel: string;
  mainDoc: string | null;
  runId: string | null;
  pdfBytes: Uint8Array | null;
  hasDiffTex: boolean;
  toolSource: LatexdiffGenerateResult["toolSource"] | null;
  errorSummary: string | null;
  log: string;
  errors: CompileError[];
  diagnostics: LogDiagnostic[];
  elapsedMs: number;
  workspaceStale: boolean;
  generate: (params: DiffPdfRequestParams) => Promise<void>;
  retrySafeMode: () => Promise<void>;
  regenerate: () => Promise<void>;
  cancel: () => Promise<void>;
  exit: () => void;
  markWorkspaceStale: (projectId: string) => void;
  switchToSourceDiff: () => void;
  reset: () => void;
}

let generationSeq = 0;

export function diffRevisionLabel(rev: DiffRevision): string {
  if (rev.label?.trim()) return rev.label.trim();
  switch (rev.kind) {
    case "worktree":
      return "Working Tree";
    case "index":
      return "Staged (Index)";
    case "disk":
      return "On Disk";
    case "git":
      return rev.rev === "EMPTY_TREE"
        ? "Empty"
        : rev.rev.length > 12
          ? rev.rev.slice(0, 7)
          : rev.rev;
    case "checkpoint":
      return rev.snapshotRoot.slice(0, 8);
  }
}

function toPayload(rev: DiffRevision): LatexdiffRevisionPayload | null {
  switch (rev.kind) {
    case "worktree":
      return { kind: "worktree" };
    case "index":
      return { kind: "index" };
    case "git":
      return { kind: "git", rev: rev.rev };
    case "checkpoint":
      return { kind: "checkpoint", snapshotRoot: rev.snapshotRoot };
    case "disk":
      return null;
  }
}

function collectUnsavedBuffers(projectId: string): Record<string, string> {
  const state = useFilesStore.getState();
  if (state.projectId !== projectId) return {};
  const unsaved: Record<string, string> = {};
  for (const [path, file] of Object.entries(state.files)) {
    if (file.dirty) {
      unsaved[path] = file.content;
    }
  }
  return unsaved;
}

const INITIAL_STATE = {
  active: false,
  projectId: null as string | null,
  status: "idle" as DiffPdfStatus,
  stage: null as LatexdiffGenerateResult["stage"] | null,
  left: null as DiffRevision | null,
  right: null as DiffRevision | null,
  leftLabel: "",
  rightLabel: "",
  mainDoc: null as string | null,
  runId: null as string | null,
  pdfBytes: null as Uint8Array | null,
  hasDiffTex: false,
  toolSource: null as LatexdiffGenerateResult["toolSource"] | null,
  errorSummary: null as string | null,
  log: "",
  errors: [] as CompileError[],
  diagnostics: [] as LogDiagnostic[],
  elapsedMs: 0,
  workspaceStale: false,
};

export const useDiffPdfStore = create<DiffPdfState>((set, get) => ({
  ...INITIAL_STATE,
  generate: async (params) => {
    const leftPayload = toPayload(params.left);
    const rightPayload = toPayload(params.right);
    const leftLabel = params.leftLabel ?? diffRevisionLabel(params.left);
    const rightLabel = params.rightLabel ?? diffRevisionLabel(params.right);

    if (!leftPayload || !rightPayload) {
      set({
        active: true,
        projectId: params.projectId,
        status: "error",
        stage: "extract",
        left: params.left,
        right: params.right,
        leftLabel,
        rightLabel,
        mainDoc: params.mainDoc ?? null,
        errorSummary: "Diff PDF is not supported for disk conflict comparisons.",
        log: "",
        errors: [],
        diagnostics: [],
        hasDiffTex: false,
        pdfBytes: null,
        workspaceStale: false,
      });
      return;
    }

    const seq = ++generationSeq;
    const settings = useSettingsStore.getState();
    if (settings.viewMode === "editor") {
      settings.setViewMode("split");
    }

    const prevRunId = get().runId;
    if (prevRunId && typeof tauri.latexdiffCleanup === "function") {
      void tauri.latexdiffCleanup(prevRunId).catch(() => {});
    }

    set({
      active: true,
      projectId: params.projectId,
      status: "running",
      stage: null,
      left: params.left,
      right: params.right,
      leftLabel,
      rightLabel,
      mainDoc: params.mainDoc ?? null,
      runId: null,
      pdfBytes: null,
      hasDiffTex: false,
      errorSummary: null,
      log: "",
      errors: [],
      diagnostics: [],
      elapsedMs: 0,
      workspaceStale: false,
    });

    try {
      const result = await tauri.latexdiffGenerate({
        projectId: params.projectId,
        mainDoc: params.mainDoc ?? null,
        left: leftPayload,
        right: rightPayload,
        options: {
          markupStyle: settings.latexdiffMarkupStyle,
          mathMarkup: settings.latexdiffMathMarkup,
          flatten: settings.latexdiffFlatten,
          excludeTextcmd: settings.latexdiffExcludeTextcmd,
          safeMode: Boolean(params.safeMode),
          offline: settings.offline,
        },
        unsavedFiles: collectUnsavedBuffers(params.projectId),
      });
      if (seq !== generationSeq) return;

      if (result.stage === "probe" && result.toolSource === "missing") {
        set({
          status: "missing",
          stage: result.stage,
          toolSource: result.toolSource,
          errorSummary: result.errorSummary,
          log: result.log,
          errors: result.errors,
          diagnostics: result.diagnostics,
          elapsedMs: result.elapsedMs,
        });
        return;
      }

      if (result.stage === "cancelled") {
        set({
          status: "cancelled",
          stage: result.stage,
          toolSource: result.toolSource,
          errorSummary: result.errorSummary,
          log: result.log,
          errors: result.errors,
          diagnostics: result.diagnostics,
          elapsedMs: result.elapsedMs,
        });
        return;
      }

      if (result.ok && result.hasPdf && result.runId) {
        const buffer = await tauri.latexdiffReadPdf(result.runId);
        if (seq !== generationSeq) return;
        const bytes = new Uint8Array(buffer);
        if (bytes.byteLength === 0) {
          set({
            status: "error",
            stage: "compile",
            runId: result.runId,
            hasDiffTex: result.hasDiffTex,
            toolSource: result.toolSource,
            errorSummary: "Generated Diff PDF was empty.",
            log: result.log,
            errors: result.errors,
            diagnostics: result.diagnostics,
            elapsedMs: result.elapsedMs,
          });
          return;
        }
        set({
          status: "ready",
          stage: "ok",
          runId: result.runId,
          pdfBytes: bytes,
          hasDiffTex: result.hasDiffTex,
          toolSource: result.toolSource,
          errorSummary: null,
          log: result.log,
          errors: result.errors,
          diagnostics: result.diagnostics,
          elapsedMs: result.elapsedMs,
          workspaceStale: false,
        });
        return;
      }

      set({
        status: "error",
        stage: result.stage,
        runId: result.runId,
        pdfBytes: null,
        hasDiffTex: result.hasDiffTex,
        toolSource: result.toolSource,
        errorSummary: result.errorSummary ?? "Failed to generate Diff PDF.",
        log: result.log,
        errors: result.errors,
        diagnostics: result.diagnostics,
        elapsedMs: result.elapsedMs,
      });
    } catch (err) {
      if (seq !== generationSeq) return;
      set({
        status: "error",
        stage: "compile",
        pdfBytes: null,
        errorSummary: String(err),
      });
    }
  },
  retrySafeMode: async () => {
    const s = get();
    if (!s.projectId || !s.left || !s.right) return;
    await get().generate({
      projectId: s.projectId,
      left: s.left,
      right: s.right,
      leftLabel: s.leftLabel,
      rightLabel: s.rightLabel,
      mainDoc: s.mainDoc,
      safeMode: true,
    });
  },
  regenerate: async () => {
    const s = get();
    if (!s.projectId || !s.left || !s.right) return;
    await get().generate({
      projectId: s.projectId,
      left: s.left,
      right: s.right,
      leftLabel: s.leftLabel,
      rightLabel: s.rightLabel,
      mainDoc: s.mainDoc,
      safeMode: false,
    });
  },
  cancel: async () => {
    if (get().status !== "running") return;
    if (typeof tauri.latexdiffCancel === "function") {
      await tauri.latexdiffCancel().catch(() => false);
    }
  },
  exit: () => {
    const runId = get().runId;
    if (runId && typeof tauri.latexdiffCleanup === "function") {
      void tauri.latexdiffCleanup(runId).catch(() => {});
    }
    generationSeq += 1;
    set({ ...INITIAL_STATE });
  },
  markWorkspaceStale: (projectId) => {
    const s = get();
    if (!s.active || s.projectId !== projectId || s.status !== "ready") return;
    if (s.left?.kind !== "worktree" && s.right?.kind !== "worktree") return;
    if (!s.workspaceStale) {
      set({ workspaceStale: true });
    }
  },
  switchToSourceDiff: () => {
    const s = get();
    if (s.left && s.right) {
      useDiffStore.getState().openCompare({
        left: s.left,
        right: s.right,
        showFileList: true,
        title: `${s.leftLabel} ↔ ${s.rightLabel}`,
      });
    }
  },
  reset: () => {
    generationSeq += 1;
    set({ ...INITIAL_STATE });
  },
}));
