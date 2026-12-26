import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  compileLogCleared,
  isCompileCheckpointCurrent,
  useCompileStore,
  type CompileState,
  type LivePreviewState,
} from "@/store/compile";
import { engineSwitchToastKey, useFilesStore } from "@/store/files";
import { useCompileRootStore } from "@/store/compile-root";
import { usePreviewDetachedStore } from "@/store/preview-detached";
import { useSettingsStore } from "@/store/settings";
import { useTourStore } from "@/store/tours";
import { askAiAboutCompileErrors } from "@/features/ask-ai-compile-errors";
import { i18n } from "@/i18n";
import { logError } from "@/lib/log";
import { toast } from "@/lib/toast";
import { decodeAppError, describeError } from "@/lib/app-error";
import type { TexFlavor } from "@/lib/tauri";
import { isCompileSuccessCheckpoint, type CompileSuccessCheckpoint } from "@/lib/compile-checkpoint";
import { previewWindowState } from "@/lib/preview-state";
import { currentProjectStateRevision } from "@/lib/project-state-revision";
import type { PreviewWindowState } from "@/lib/preview-window";
import { mainDocumentMissing } from "@/lib/main-document";
import { effectiveMainDocMissing, resolveCompileTarget } from "@/lib/tex-root";
import { folderIsRestricted, useFolderAccessStore } from "@/store/folder-access";
import { usePdfViewStore } from "@/store/pdf-view";
import { offerTexSetupAfterSwitch } from "@/lib/latex-compile-actions";
import { childWindowLabel, ownerWindowLabel } from "@/lib/child-windows";
import { sendPreviewInverseFailure } from "@/lib/preview-forward";
import { useProjectAnalysisStore } from "@/store/project-analysis";
import { currentProjectSourcePaths } from "@/store/project-index";
import { compilePathResolver } from "@/lib/compile-file-path";
import { normalizeProjectPath } from "@/lib/project-intelligence/source";
import { openProjectLocation } from "@/lib/open-location";
import { listenHere } from "@/lib/window-events";

type FileState = ReturnType<typeof useFilesStore.getState>;
export interface PreviewWorkspaceSnapshot extends
  Pick<CompileState, "status" | "log" | "errors" | "diagnostics" | "compileTimeMs" |
    "autoCompile" | "compileMode" | "checkSyntaxBeforeCompile" | "stopOnFirstError">,
  Pick<FileState, "engine" | "engineLoaded" | "mainDoc"> {
  projectId: string;
  projectName?: string;
  compileRevision: number;
  pdfStale?: boolean;
  noMainDocument: boolean;
  systemTexLocked: boolean;
  logCleared?: boolean;
  livePreview?: LivePreviewState;
  previewState?: PreviewWindowState;
}

export type PreviewWorkspaceCommand =
  | { action: "compile"; fromScratch?: boolean }
  | { action: "stop" | "ready" | "pdf-settings" | "settings" | "refresh-files" | "ask-ai" | "trust-folder" | "clear-log" }
  | { action: "preview-page"; page: number }
  | { action: "auto-compile" | "syntax-check" | "stop-on-error"; value: boolean }
  | { action: "compile-mode"; value: "normal" | "fast" }
  | { action: "engine"; engine: string; flavor?: TexFlavor | null }
  | { action: "first-error"; requestGeneration: number }
  | { action: "source-location"; file: string | null; line: number; column?: number }
  | {
    action: "inverse";
    page: number;
    x: number;
    y: number;
    word?: string;
    wordContext?: { before: string; after: string };
    checkpoint: CompileSuccessCheckpoint;
  };

function inverseClick({ page, x, y, word, wordContext, checkpoint }: { page?: unknown; x?: unknown; y?: unknown; word?: unknown; wordContext?: unknown; checkpoint?: unknown }) {
  if (!Number.isInteger(page) || (page as number) < 1 || !Number.isFinite(x) || !Number.isFinite(y) || !isCompileSuccessCheckpoint(checkpoint)) return null;
  const { before, after } = (wordContext ?? {}) as { before?: unknown; after?: unknown };
  return {
    page: page as number,
    x: x as number,
    y: y as number,
    word: typeof word === "string" ? word : undefined,
    wordContext: typeof before === "string" && typeof after === "string" ? { before, after } : undefined,
    checkpoint,
  };
}

export async function openFirstCompileError(requestGeneration: number): Promise<boolean> {
  const { lastAttemptIdentity: attempt, errors, status } = useCompileStore.getState();
  if (!attempt || attempt.requestGeneration !== requestGeneration || status === "compiling") return false;
  const stillCurrent = () =>
    useFilesStore.getState().projectId === attempt.projectId &&
    resolveCompileTarget().mainDoc === attempt.mainDocument &&
    useCompileStore.getState().lastAttemptIdentity === attempt;
  if (!stillCurrent()) return false;
  const resolve = compilePathResolver(currentProjectSourcePaths(), { longerPaths: false });
  for (const { kind, file, line, column } of errors) {
    if (kind !== "error" || !file || !line || !Number.isSafeInteger(line) || line < 1) continue;
    const relative = normalizeProjectPath(file);
    const path = relative && resolve(relative);
    if (!path || useFilesStore.getState().tree.some((entry) =>
      entry.path === path && (entry.unreadable || entry.placeholder))) continue;
    try {
      return await openProjectLocation({ path, line, column: column ?? undefined }, { stillCurrent });
    } catch (error) {
      void logError("open compile error", error);
      return false;
    }
  }
  return false;
}

export function sendPreviewCommand(projectId: string, command: PreviewWorkspaceCommand): Promise<void> {
  return emitTo(ownerWindowLabel(), "preview:command", { projectId, ...command });
}

export async function startPreviewWorkspaceBridge(): Promise<() => void> {
  if (!isTauri()) return () => {};
  const preview = childWindowLabel("preview");
  let publishedCurrent = false;
  const publish = () => {
    const files = useFilesStore.getState();
    const projectId = files.projectId;
    if (!projectId || usePreviewDetachedStore.getState().projectId !== projectId) return;
    const compile = useCompileStore.getState();
    publishedCurrent = isCompileCheckpointCurrent(compile.lastCompileCheckpoint);
    const previewState = previewWindowState(compile.status, compile.lastAttemptIdentity, compile.lastCompileCheckpoint, compile.failureReason);
    void emitTo(preview, "preview:workspace", {
      projectId, projectName: files.projectName, engine: files.engine, engineLoaded: files.engineLoaded, mainDoc: files.mainDoc,
      status: compile.status, log: compile.log, errors: compile.errors, diagnostics: compile.diagnostics,
      compileTimeMs: compile.compileTimeMs, compileRevision: compile.lastCompileCheckpoint?.outputRevision ?? 0,
      ...(compile.lastCompileCheckpoint && !publishedCurrent ? { pdfStale: true } : {}),
      autoCompile: compile.autoCompile, compileMode: compile.compileMode,
      checkSyntaxBeforeCompile: compile.checkSyntaxBeforeCompile, stopOnFirstError: compile.stopOnFirstError,
      noMainDocument: effectiveMainDocMissing(resolveCompileTarget()),
      systemTexLocked: folderIsRestricted(useFolderAccessStore.getState(), projectId),
      livePreview: compile.livePreview,
      ...(compileLogCleared(compile) ? { logCleared: true } : {}),
      previewState: previewState?.identity.projectId === projectId
        ? { ...previewState, projectStateRevision: currentProjectStateRevision() } : undefined,
    } satisfies PreviewWorkspaceSnapshot).catch(() => {});
  };
  const offRequest = await listenHere<PreviewWorkspaceCommand & { projectId?: string }>("preview:command", ({ payload }) => {
    const projectId = payload?.projectId;
    if (!projectId || projectId !== useFilesStore.getState().projectId) return;
    const run = async () => {
      const compile = useCompileStore.getState();
      const files = useFilesStore.getState();
      switch (payload.action) {
        case "compile":
          if (payload.fromScratch === true) await compile.recompile({ fromScratch: true });
          else await compile.recompile();
          break;
        case "stop": await compile.stopCompile(); break;
        case "ready": publish(); break;
        case "clear-log": compile.clearLog(); break;
        case "preview-page":
          if (Number.isInteger(payload.page) && payload.page >= 1) usePdfViewStore.getState().setPage(payload.page);
          break;
        case "auto-compile":
          if (typeof payload.value === "boolean") compile.setAutoCompile(payload.value);
          break;
        case "syntax-check":
          if (typeof payload.value === "boolean") compile.setCheckSyntaxBeforeCompile(payload.value);
          break;
        case "stop-on-error":
          if (typeof payload.value === "boolean") compile.setStopOnFirstError(payload.value);
          break;
        case "compile-mode":
          if (payload.value === "normal" || payload.value === "fast") compile.setCompileMode(payload.value);
          break;
        case "engine":
          if (payload.engine === "xetex" || (payload.engine === "latexmk" &&
            [null, undefined, "pdflatex", "xelatex", "lualatex", "uplatex", "platex"].includes(payload.flavor))) {
            await files.setEngine(payload.engine, payload.flavor);
            if (payload.engine === "latexmk") await offerTexSetupAfterSwitch();
          }
          break;
        case "refresh-files": await files.refreshTree(); break;
        case "trust-folder": await useFolderAccessStore.getState().grant("folder"); break;
        case "pdf-settings": {
          useSettingsStore.getState().openSettingsAt("appearance", "pdf");
          await getCurrentWindow().setFocus();
          break;
        }
        case "settings": {
          if (useTourStore.getState().activeTourId) break;
          useSettingsStore.getState().setSettingsOpen(true);
          await getCurrentWindow().setFocus();
          break;
        }
        case "first-error": {
          if (await openFirstCompileError(payload.requestGeneration)) await getCurrentWindow().setFocus();
          else await emitTo(preview, "preview:show-logs", payload);
          break;
        }
        case "source-location": {
          if ((payload.file !== null && typeof payload.file !== "string") || !Number.isInteger(payload.line) || payload.line < 1) break;
          const { openFileAndGotoLine } = await import("@/features/synctex");
          const column = Number.isInteger(payload.column) && (payload.column ?? 0) >= 1 ? payload.column : undefined;
          await openFileAndGotoLine(payload.file, payload.line, column);
          await getCurrentWindow().setFocus();
          break;
        }
        case "inverse": {
          const click = inverseClick(payload);
          if (!click) break;
          const { inverseFromClick } = await import("@/features/synctex");
          const jumped = await inverseFromClick(click.page, click.x, click.y, click.word, click.checkpoint, click.wordContext, {
            // The author clicked in the preview window, so say it there too.
            onFailure: (problem, detail) => {
              void sendPreviewInverseFailure({ projectId, problem, detail }).catch(() => {});
            },
          });
          if (!jumped) break;
          await getCurrentWindow().setFocus();
          break;
        }
        case "ask-ai": {
          await askAiAboutCompileErrors();
          await getCurrentWindow().setFocus();
          break;
        }
      }
    };
    void run().catch((error) => {
      void logError(`preview command ${payload.action}`, error);
      if (payload.action !== "engine") return;
      const fallback = i18n.t(($) => $.shell.enginePicker.switchFailed);
      toast.errorUnique(
        engineSwitchToastKey(projectId),
        decodeAppError(error) ? describeError(error) : fallback,
      );
    });
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if (timer !== undefined) return;
    timer = setTimeout(() => { timer = undefined; publish(); }, 100);
  };
  const offAnalysis = useProjectAnalysisStore.subscribe((next, previous) => {
    const revision = next.snapshot.identity.projectRevision;
    if (revision === previous.snapshot.identity.projectRevision || !usePreviewDetachedStore.getState().projectId) return;
    const checkpoint = useCompileStore.getState().lastCompileCheckpoint;
    // Avoid resending the whole log on every edit while the preview remains stale.
    if (checkpoint && isCompileCheckpointCurrent(checkpoint) !== publishedCurrent) schedule();
  });
  const offCompile = useCompileStore.subscribe(schedule);
  const offRoots = useCompileRootStore.subscribe(schedule);
  const offDetached = usePreviewDetachedStore.subscribe(schedule);
  let noMainDocument = effectiveMainDocMissing(resolveCompileTarget());
  let compileTarget = resolveCompileTarget().mainDoc;
  const offFiles = useFilesStore.subscribe((next, previous) => {
    const target = resolveCompileTarget();
    const missing = effectiveMainDocMissing(target);
    const missingChanged = missing !== noMainDocument || target.mainDoc !== compileTarget;
    noMainDocument = missing;
    compileTarget = target.mainDoc;
    if (next.engine !== previous.engine || next.engineLoaded !== previous.engineLoaded || next.mainDoc !== previous.mainDoc ||
      next.projectName !== previous.projectName || missingChanged ||
      mainDocumentMissing(next) !== mainDocumentMissing(previous)) schedule();
  });
  const offAccess = useFolderAccessStore.subscribe((next, previous) => {
    const projectId = useFilesStore.getState().projectId;
    if (folderIsRestricted(next, projectId) !== folderIsRestricted(previous, projectId)) schedule();
  });
  return () => { offRequest(); offAnalysis(); offCompile(); offRoots(); offDetached(); offFiles(); offAccess(); clearTimeout(timer); };
}
