import {
  synctexForward,
  synctexInverse,
  synctexMapLine,
  type SynctexForwardHit,
  type SynctexRect,
} from "@/lib/tauri";
import {
  findWordOnPages,
  getCurrentLine,
  gotoLine,
  pickForwardLine,
  selectWordAt,
  selectWordNearLine,
  wordAtCursor,
  type WordContext,
} from "@/components/editor/cm/controller";
import { gotoRect, pdfPageText, type PdfTextRun } from "@/components/pdf/pdfController";
import { useFilesStore } from "@/store/files";
import { usePreviewDetachedStore } from "@/store/preview-detached";
import { sendPreviewForward, type PreviewForwardJump } from "@/lib/preview-forward";
import { useSettingsStore } from "@/store/settings";
import {
  isCompileCheckpointCurrent,
  type CompileSourceSnapshot,
  useCompileStore,
} from "@/store/compile";
import {
  sameCompileOutput,
  type CompileSuccessCheckpoint,
} from "@/lib/compile-checkpoint";
import {
  currentProjectSourcePaths,
  useIndexStore,
} from "@/store/project-index";
import { resolveEffectiveMainDoc } from "@/lib/tex-root";
import { engineSyncsPath } from "@/lib/document-engine";
import { resolveCompilePath } from "@/lib/compile-file-path";
import { describeError } from "@/lib/app-error";
import { logError } from "@/lib/log";
import { openProjectLocation } from "@/lib/open-location";
import {
  notifyForwardProblem,
  notifyInverseProblem,
  type ContextProblem,
  type InverseProblem,
} from "./synctex-notice";

type SyncTexContext = readonly [
  CompileSuccessCheckpoint,
  CompileSourceSnapshot | null,
];

interface ContextResult {
  readonly context: SyncTexContext | null;
  readonly problem: ContextProblem | null;
}

function currentSyncTexContext(
  expectedCheckpoint: CompileSuccessCheckpoint | null = null,
): ContextResult {
  const compile = useCompileStore.getState();
  const checkpoint = compile.lastCompileCheckpoint;
  const files = useFilesStore.getState();
  if (!checkpoint) return { context: null, problem: "not-compiled" };
  if (
    expectedCheckpoint &&
    !sameCompileOutput(checkpoint, expectedCheckpoint)
  ) {
    return { context: null, problem: "other-output" };
  }
  if (files.projectId !== checkpoint.projectId) {
    return { context: null, problem: "other-project" };
  }
  if (resolveEffectiveMainDoc().mainDoc !== checkpoint.mainDocument) {
    return { context: null, problem: "main-doc-changed" };
  }
  const fresh: boolean = isCompileCheckpointCurrent(checkpoint);
  if (fresh) {
    return { context: [checkpoint, null], problem: null };
  }
  const snapshot = compile.compiledSources;
  if (!snapshot) return { context: null, problem: "stale" };
  return { context: [checkpoint, snapshot], problem: null };
}

function sameOutputShown(context: SyncTexContext): boolean {
  return currentSyncTexContext(context[0]).context !== null;
}

function currentSource(path: string): string | null {
  const files = useFilesStore.getState();
  return (
    files.files[path]?.content ??
    useIndexStore.getState().texts[path] ??
    null
  );
}

type StaleLineMapping = readonly [
  compiledPath: string,
  currentPath: string,
  line: number,
  source: string,
];

async function mapStaleLine(
  snapshot: CompileSourceSnapshot,
  path: string,
  line: number,
  currentToCompiled: boolean,
): Promise<StaleLineMapping | null> {
  const compiledPath = resolveCompilePath(path, Object.keys(snapshot.texts));
  const currentPath = compiledPath
    ? resolveCompilePath(compiledPath, currentProjectSourcePaths())
    : null;
  if (!compiledPath || !currentPath) return null;
  const source = currentSource(currentPath);
  if (source === null) return null;
  const mapped = await synctexMapLine(
    snapshot.texts[compiledPath],
    source,
    line,
    currentToCompiled,
  );
  return mapped ? [compiledPath, currentPath, mapped, source] : null;
}

export function canUseSyncTexForCheckpoint(
  checkpoint: CompileSuccessCheckpoint | null,
): boolean {
  return currentSyncTexContext(checkpoint).context !== null;
}

function pdfInOwnWindow(projectId: string | null): boolean {
  return projectId !== null && usePreviewDetachedStore.getState().projectId === projectId;
}

export function goToSyncTex() {
  const s = useSettingsStore.getState();
  if (s.viewMode === "editor" && !pdfInOwnWindow(useFilesStore.getState().projectId)) {
    s.setViewMode("split");
    requestAnimationFrame(() => void forwardFromCursor());
  } else {
    void forwardFromCursor();
  }
}

/**
 * The typeset line with the cursor's word in it. SyncTeX maps a source line to
 * every typeset line it fills, and its first box can be many lines from the
 * cursor when one source line holds a paragraph. With no SyncTeX line at all
 * (`\title` text, typeset at `\maketitle`), the word is looked for on the page
 * SyncTeX fell back to. Keeps SyncTeX's box when the word is not found.
 */
async function pageTexts(pages: readonly number[]): Promise<Map<number, PdfTextRun[]> | null> {
  const runsByPage = new Map<number, PdfTextRun[]>();
  try {
    const fetched = await Promise.all(pages.map(async (page) => [page, await pdfPageText(page)] as const));
    for (const [page, runs] of fetched) {
      if (runs) runsByPage.set(page, runs);
    }
  } catch (e) {
    void logError("synctex forward", e);
    return null;
  }
  return runsByPage;
}

async function lineWithCursorWord(
  hit: SynctexForwardHit,
  spot: ReturnType<typeof wordAtCursor>,
): Promise<SynctexRect> {
  if (!spot) return hit;
  const lines = hit.lines ?? [];
  const pages = lines.length ? [...new Set(lines.map((line) => line.page))] : [hit.page];
  const runsByPage = await pageTexts(pages);
  if (!runsByPage) return hit;
  const found = lines.length
    ? pickForwardLine(lines, runsByPage, spot)
    : findWordOnPages(pages, runsByPage, spot);
  return found ?? hit;
}

type ForwardJump = Pick<PreviewForwardJump, "hit" | "spot" | "typst">;

function forwardTarget({ hit, spot }: ForwardJump): Promise<SynctexRect> {
  return lineWithCursorWord(hit, spot);
}

export async function showForwardTarget(jump: ForwardJump) {
  gotoRect(await forwardTarget(jump));
}

export async function forwardFromCursor() {
  const files = useFilesStore.getState();
  const { projectId, activePath } = files;
  const mainDoc = resolveEffectiveMainDoc().mainDoc;
  if (!files.engineLoaded) return;
  if (!engineSyncsPath(files.engine, activePath)) {
    return notifyForwardProblem("unsupported");
  }
  if (!projectId || !activePath) {
    return notifyForwardProblem("no-file");
  }
  const { context, problem } = currentSyncTexContext();
  if (!context) {
    return notifyForwardProblem(problem ?? "stale");
  }
  const line = getCurrentLine();
  if (line == null) {
    void logError("synctex forward", "could not determine cursor line");
    return notifyForwardProblem("no-line");
  }
  const spot = wordAtCursor();
  try {
    let compiledPath = activePath;
    let compiledLine = line;
    if (context[1]) {
      const mapped = await mapStaleLine(context[1], activePath, line, true);
      if (!mapped) return notifyForwardProblem("unmapped");
      compiledPath = mapped[0];
      compiledLine = mapped[2];
    }
    const rect = await synctexForward(projectId, mainDoc, compiledPath, compiledLine);
    const stillCurrent = () => sameOutputShown(context);
    if (!stillCurrent()) return notifyForwardProblem("superseded");
    if (!rect) {
      void logError(
        "synctex forward",
        `no SyncTeX rect for ${compiledPath}:${compiledLine}`,
      );
      return notifyForwardProblem("no-hit");
    }
    if (pdfInOwnWindow(projectId)) {
      await sendPreviewForward({ projectId, checkpoint: context[0], hit: rect, spot, typst: false });
      return;
    }
    const target = await forwardTarget({ hit: rect, spot, typst: false });
    if (stillCurrent()) gotoRect(target);
  } catch (e) {
    void logError("synctex forward", e);
    notifyForwardProblem("failed", describeError(e));
  }
}

function nextFrames(n: number): Promise<void> {
  return new Promise((resolve) => {
    const step = (k: number) =>
      k <= 0 ? resolve() : requestAnimationFrame(() => step(k - 1));
    step(n);
  });
}

export async function openFileAndGotoLine(file: string | null, line: number, column?: number) {
  if (!file) {
    if (column === undefined) gotoLine(line);
    else gotoLine(line, column);
    return;
  }
  const target = resolveCompilePath(file, currentProjectSourcePaths());
  if (target) await openProjectLocation(column === undefined ? { path: target, line } : { path: target, line, column });
}

const INVERSE_MAP_ATTEMPTS = 4;

type InverseResolution =
  | { readonly target: { path: string | null; line: number } }
  | { readonly problem: "outside-project" | "unmapped" | "superseded" };

async function resolveInverseTarget(
  context: SyncTexContext,
  hitFile: string,
  hitLine: number,
): Promise<InverseResolution> {
  const snapshot = context[1];
  if (!snapshot) {
    const path = hitFile
      ? resolveCompilePath(hitFile, currentProjectSourcePaths())
      : useFilesStore.getState().activePath;
    if (hitFile && !path) return { problem: "outside-project" };
    return { target: { path, line: hitLine } };
  }
  for (let attempt = 0; attempt < INVERSE_MAP_ATTEMPTS; attempt += 1) {
    const mapped = await mapStaleLine(snapshot, hitFile, hitLine, false);
    if (!mapped) return { problem: "unmapped" };
    if (!sameOutputShown(context)) return { problem: "superseded" };
    if (currentSource(mapped[1]) === mapped[3]) return { target: { path: mapped[1], line: mapped[2] } };
  }
  return { problem: "unmapped" };
}

async function focusInverseTarget(
  store: ReturnType<typeof useFilesStore.getState>,
  context: SyncTexContext,
  targetPath: string | null,
): Promise<boolean> {
  const activePath = useFilesStore.getState().activePath;
  if (!targetPath || targetPath === activePath) return true;
  await store.openFile(targetPath);
  await nextFrames(2);
  return sameOutputShown(context);
}

/**
 * Puts the cursor where a PDF click points in the source. A click on link text
 * can come back elsewhere in the line, and then the clicked word is looked for
 * around that line. SyncTeX only resolves to a line (its column is coarse and
 * often lands on a `\begin`/`\end`), so the nearest matching word is
 * selected, or else the line start.
 */
function placeInverseCursor(line: number, column: number | null, word?: string, wordContext?: WordContext) {
  if (column !== null) {
    if (word && (selectWordAt(line, column, word) || selectWordNearLine(line, word, wordContext))) return;
    gotoLine(line, column + 1);
    return;
  }
  if (word && selectWordNearLine(line, word, wordContext)) return;
  gotoLine(line);
}

interface InverseTarget {
  path: string | null;
  line: number;
  column: number | null;
}

interface InverseProblemResult {
  readonly problem: InverseProblem;
  readonly detail?: string;
}

async function resolveInverse(
  page: number,
  x: number,
  y: number,
  expectedCheckpoint: CompileSuccessCheckpoint | null,
  beforeLookup?: () => void,
): Promise<{ context: SyncTexContext; target: InverseTarget } | InverseProblemResult | null> {
  const store = useFilesStore.getState();
  const { projectId } = store;
  if (!projectId) return null;
  if (!store.engineLoaded || !store.engine.capabilities.supports_synctex) return null;
  const { context, problem } = currentSyncTexContext(expectedCheckpoint);
  if (!context) return { problem: problem ?? "stale" };
  beforeLookup?.();
  const mainDoc = resolveEffectiveMainDoc().mainDoc;
  try {
    const hit = await synctexInverse(projectId, mainDoc, page, x, y);
    if (!hit) return { problem: "no-hit" };
    const latest = currentSyncTexContext(context[0]).context;
    if (!latest) return { problem: "superseded" };
    const resolved = await resolveInverseTarget(latest, hit.file, hit.line);
    if ("problem" in resolved) return { problem: resolved.problem, detail: hit.file };
    return { context: latest, target: { ...resolved.target, column: null } };
  } catch (e) {
    void logError("synctex inverse", e);
    return { problem: "failed", detail: describeError(e) };
  }
}

export async function sourceLineAt(
  page: number,
  x: number,
  y: number,
  expectedCheckpoint: CompileSuccessCheckpoint | null = null,
): Promise<InverseTarget | null> {
  const resolved = await resolveInverse(page, x, y, expectedCheckpoint);
  return resolved && "target" in resolved ? resolved.target : null;
}

export interface InverseOptions {
  /** Skip the notice, for a jump the author did not ask for. */
  readonly silent?: boolean;
  readonly onFailure?: (problem: InverseProblem, detail: string) => void;
}

export async function inverseFromClick(
  page: number,
  x: number,
  y: number,
  word?: string,
  expectedCheckpoint: CompileSuccessCheckpoint | null = null,
  wordContext?: WordContext,
  options: InverseOptions = {},
) {
  const store = useFilesStore.getState();
  const resolved = await resolveInverse(page, x, y, expectedCheckpoint, () => {
    const currentLine = getCurrentLine();
    if (word && currentLine != null) selectWordNearLine(currentLine, word, wordContext);
  });
  if (!resolved) return false;
  if ("problem" in resolved) {
    const detail = resolved.detail ?? "";
    if (!options.silent) notifyInverseProblem(resolved.problem, detail);
    options.onFailure?.(resolved.problem, detail);
    return false;
  }
  const { context, target } = resolved;
  try {
    if (!(await focusInverseTarget(store, context, target.path))) {
      if (!options.silent) notifyInverseProblem("superseded");
      return false;
    }
    placeInverseCursor(target.line, target.column, word, wordContext);
    return true;
  } catch (e) {
    void logError("synctex inverse", e);
    if (!options.silent) notifyInverseProblem("failed", describeError(e));
    return false;
  }
}

const MAX_FORWARD_LINES = 40;

export interface CompiledSource {
  path: string;
  text: string;
  current: boolean;
}

export function compiledSourceText(
  path: string,
  expectedCheckpoint: CompileSuccessCheckpoint | null = null,
): CompiledSource | null {
  const context = currentSyncTexContext(expectedCheckpoint).context;
  const snapshot = context?.[1] ?? useCompileStore.getState().compiledSources;
  const compiledPath = snapshot ? resolveCompilePath(path, Object.keys(snapshot.texts)) : null;
  const current = currentSource(path);
  if (snapshot && compiledPath) {
    const text = snapshot.texts[compiledPath];
    return { path: compiledPath, text, current: current === text };
  }
  if (context && !context[1] && current !== null) return { path, text: current, current: true };
  return null;
}

export async function typesetLinesOf(
  compiledPath: string,
  startLine: number,
  endLine: number,
  expectedCheckpoint: CompileSuccessCheckpoint | null = null,
): Promise<SynctexRect[] | null> {
  const files = useFilesStore.getState();
  const { projectId } = files;
  if (!projectId || !files.engineLoaded || !files.engine.capabilities.supports_synctex) return null;
  const checkpoint = useCompileStore.getState().lastCompileCheckpoint;
  if (!checkpoint || (expectedCheckpoint && !sameCompileOutput(checkpoint, expectedCheckpoint))) return null;
  const sameOutput = () => sameCompileOutput(useCompileStore.getState().lastCompileCheckpoint, checkpoint);
  const mainDoc = resolveEffectiveMainDoc().mainDoc;
  if (mainDoc !== checkpoint.mainDocument) return null;
  const first = Math.min(startLine, endLine);
  const last = Math.min(Math.max(startLine, endLine), first + MAX_FORWARD_LINES - 1);
  const rects: SynctexRect[] = [];
  try {
    for (let line = first; line <= last; line += 1) {
      const hit: SynctexForwardHit | null = await synctexForward(projectId, mainDoc, compiledPath, line);
      if (!sameOutput()) return null;
      if (!hit) continue;
      const lines: readonly SynctexRect[] = hit.lines?.length ? hit.lines : [hit];
      for (const rect of lines) {
        if (!rects.some((seen) => seen.page === rect.page && seen.x === rect.x && seen.y === rect.y)) {
          rects.push({ page: rect.page, x: rect.x, y: rect.y, width: rect.width, height: rect.height });
        }
      }
    }
  } catch (e) {
    void logError("synctex forward", e);
    return null;
  }
  return rects;
}

export function sourceText(path: string): string | null {
  return currentSource(path);
}

export function sourceTexts(): Record<string, string> {
  const snapshot = useCompileStore.getState().compiledSources?.texts ?? {};
  const mainDoc = resolveEffectiveMainDoc().mainDoc;
  const paths = [...new Set([...(mainDoc ? [mainDoc] : []), ...Object.keys(snapshot)])];
  const texts: Record<string, string> = {};
  for (const path of paths) {
    const text = currentSource(path) ?? snapshot[path];
    if (text !== undefined && text !== null) texts[path] = text;
  }
  return texts;
}
