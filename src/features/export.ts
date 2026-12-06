import {
  exportPdf,
  revealInDir,
  exportProjectImage,
  renderNotebookPdf,
  uint8ToBase64,
} from "@/lib/tauri";
import { decodeAppError, describeError } from "@/lib/app-error";
import { pickSavePath } from "@/lib/native-file-dialog";
import { useFilesStore } from "@/store/files";
import { isCompileCheckpointCurrent, useCompileStore } from "@/store/compile";
import { usePdfViewStore } from "@/store/pdf-view";
import { notifyError, toast } from "@/lib/toast";
import { resolveEffectiveMainDoc } from "@/lib/tex-root";
import { i18n } from "@/i18n";
import { basename, exportFileStem } from "@/lib/path-utils";
import { noteUnreviewedSuggestions } from "@/lib/collab-live-bridge";
import { askInApp } from "@/store/confirm-dialog";

export type DocumentExportFormat = "pdf";

const EXPORT_TOAST_KEY = "export-result";
const STEP_LENGTH = 120;

let documentExportInFlight = false;

function exportStepReader(onStep: (step: string) => void): (chunk: string) => void {
  let partial = "";
  return (chunk) => {
    const lines = `${partial}${chunk}`.split(/\r\n|\n|\r/);
    partial = (lines.pop() ?? "").slice(-STEP_LENGTH * 4);
    for (let index = lines.length - 1; index >= 0; index--) {
      const step = lines[index].trim();
      if (!step) continue;
      onStep(step.length > STEP_LENGTH ? `${step.slice(0, STEP_LENGTH - 1)}…` : step);
      return;
    }
  };
}

function stopExport(projectId: string): void {
  void cancelCompile(projectId).catch((error: unknown) => notifyError("stop export", error));
}

function exportFailed(error: unknown): void {
  if (decodeAppError(error)?.code === EXPORT_STOPPED) toast.info(describeError(error));
  else notifyError("export document", error);
}

function assertProjectOpen(projectId: string): void {
  if (useFilesStore.getState().projectId !== projectId) {
    throw new Error(i18n.t(($) => $.core.export.projectChanged));
  }
}



async function exportProjectArchive(projectId: string, destination: string): Promise<ExportResult> {
  const { skippedLinks } = await downloadProjectZip(projectId, destination);
  const notice: ExportNotice | undefined =
    skippedLinks > 0
      ? (names) => i18n.t(($) => $.core.export.savedWithoutLinks, { ...names, count: skippedLinks })
      : undefined;
  return { notice, warnings: [] };
}

async function exportConvertedDocument({
  projectId,
  mainDoc,
  format,
  destination,
  engine,
  showStep,
}: ConvertedExport): Promise<ExportResult> {
  const variant = activeTypstVariant(projectId, engine);
  const outcome = await withEventListener(EXPORT_LOG_EVENT, exportStepReader(showStep), () =>
    useSettingsStore.getState().offline
      ? exportDocument(projectId, mainDoc, format, destination, variant, true)
      : exportDocument(projectId, mainDoc, format, destination, variant),
  );
  const warnings = (outcome?.warnings ?? []).map(describeError);
  const sourceNotice: ExportNotice | undefined =
    SOURCE_FORMATS.has(format) && engine.id !== "typst"
      ? (names) => i18n.t(($) => $.core.export.savedSource, names)
      : undefined;
  return { notice: typstContentNotice(outcome) ?? sourceNotice, warnings };
}


function errorDetail(e: unknown): string {
  if (decodeAppError(e)) return describeError(e);
  if (e instanceof Error) return e.message;
  return typeof e === "string" ? e : "";
}

function revealExportedFile(dest: string): void {
  void revealInDir(dest).catch(() => {
    toast.info(i18n.t(($) => $.core.export.revealFailed));
  });
}

type SavedNames = {
  kind: string;
  fileName: string;
};

type ExportNotice = (names: SavedNames) => string;

async function showExportWarnings(warnings: readonly string[], dest: string): Promise<void> {
  const reveal = await askInApp({
    title: i18n.t(($) => $.core.export.warningsTitle),
    message: warnings.join("\n"),
    confirmLabel: i18n.t(($) => $.core.export.showInFolder),
    cancelLabel: i18n.t(($) => $.common.actions.close),
  });
  if (reveal) revealExportedFile(dest);
}

export function exportResultToast(
  kind: string,
  dest: string,
  notice?: ExportNotice,
  warnings: readonly string[] = [],
): void {
  const names = { kind, fileName: basename(dest) || kind.toLowerCase() };
  const action = {
    label: i18n.t(($) => $.core.export.showInFolder),
    onClick: () => revealExportedFile(dest),
  };
  if (warnings.length > 0) {
    toast.infoUnique(
      EXPORT_TOAST_KEY,
      i18n.t(($) => $.core.export.savedWithWarnings, { ...names, count: warnings.length }),
      {
        label: i18n.t(($) => $.core.export.showWarnings),
        onClick: () => void showExportWarnings(warnings, dest),
      },
      true,
    );
  } else if (notice) toast.infoUnique(EXPORT_TOAST_KEY, notice(names), action, true);
  else toast.successUnique(EXPORT_TOAST_KEY, i18n.t(($) => $.core.export.saved, names), action, true);
}

function typstContentNotice(notes: Partial<ExportOutcome> | undefined): ExportNotice | undefined {
  const sourceVersion = notes?.readFromSource;
  if (sourceVersion) {
    return (names) => i18n.t(($) => $.core.export.savedFromSource, { ...names, version: sourceVersion });
  }
  const version = notes?.outdatedTypst;
  if (version) return (names) => i18n.t(($) => $.core.export.savedWithoutEquations, { ...names, version });
  const skipped = notes?.skipped ?? [];
  if (skipped.length === 0) return undefined;
  const elements = formatList(skipped);
  return (names) => i18n.t(($) => $.core.export.savedWithoutContent, { ...names, elements });
}

function compiledOutputNotice(): ExportNotice | undefined {
  const { status, lastCompileCheckpoint } = useCompileStore.getState();
  if (status === "error" || status === "unavailable") {
    return (names) => i18n.t(($) => $.core.export.savedAfterFailedCompile, names);
  }
  if (isCompileCheckpointCurrent(lastCompileCheckpoint)) return undefined;
  return (names) => i18n.t(($) => $.core.export.savedStale, names);
}

function compiledPdfMatchesPreview(): boolean {
  const { status, lastCompileCheckpoint: checkpoint } = useCompileStore.getState();
  if (status !== "success" || checkpoint === null) return false;
  const mainDoc = useFilesStore.getState().mainDoc || "main.tex";
  return checkpoint.mainDocument === mainDoc && isCompileCheckpointCurrent(checkpoint);
}

export async function exportCurrentPdf(): Promise<void> {
  const { projectId, projectName } = useFilesStore.getState();
  if (!projectId) return;
  if (!useCompileStore.getState().pdfBytes) {
    toast.info(i18n.t(($) => $.shell.toolbar.compilePdfFirst));
    return;
  }
  const name = exportFileStem(projectName, "document");
  if (documentExportInFlight) return;
  noteUnreviewedSuggestions(projectId, "export");
  documentExportInFlight = true;
  try {
    const dest = await pickSavePath({
      defaultPath: `${name}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (!dest) return;
    assertProjectOpen(projectId);
    const { pdfBytes } = useCompileStore.getState();
    if (!pdfBytes) return;
    const notice = compiledOutputNotice();
    await exportPdf(projectId, dest, compiledPdfMatchesPreview() ? undefined : uint8ToBase64(pdfBytes));
    exportResultToast("PDF", dest, notice);
  } catch (e) {
    const detail = errorDetail(e);
    notifyError(
      "export pdf",
      e,
      detail
        ? i18n.t(($) => $.core.export.pdfFailedDetail, { detail })
        : i18n.t(($) => $.core.export.pdfFailed),
    );
  } finally {
    documentExportInFlight = false;
  }
}

async function renderExportedPage(bytes: Uint8Array, page: number, scale: number): Promise<string> {
  const { pdfPageToPng } = await import("@/lib/pdf-image");
  try {
    return await pdfPageToPng(bytes, page, scale);
  } catch (error) {
    if (page === 1) throw error;
    return pdfPageToPng(bytes, 1, scale);
  }
}

export async function exportCurrentPagePng(scale = 3, mainDoc = resolveEffectiveMainDoc().mainDoc): Promise<void> {
  const { projectId, projectName } = useFilesStore.getState();
  if (!projectId || documentExportInFlight) return;
  noteUnreviewedSuggestions(projectId, "export");
  documentExportInFlight = true;
  let progress: number | undefined;
  try {
    const dest = await pickSavePath({
      defaultPath: `${exportFileStem(projectName, "document")}.png`,
      filters: [{ name: i18n.t(($) => $.core.dialog.filters.pngImage), extensions: ["png"] }],
    });
    if (!dest) return;
    assertProjectOpen(projectId);
    await useFilesStore.getState().flushForQuit();
    progress = toast.infoUnique(
      EXPORT_TOAST_KEY,
      i18n.t(($) => $.shell.toolbar.exporting, { format: "png" }),
      { label: i18n.t(($) => $.shell.toolbar.stopExport), onClick: () => stopExport(projectId) },
      true,
    );
    const pdf = new Uint8Array(await renderNotebookPdf(projectId, mainDoc));
    const dataUrl = await renderExportedPage(pdf, 1, scale);
    assertProjectOpen(projectId);
    await exportProjectImage(projectId, dest, dataUrl.slice(dataUrl.indexOf(",") + 1));
    exportResultToast("PNG", dest);
    progress = undefined;
  } catch (e) {
    if (decodeAppError(e)?.code === EXPORT_STOPPED) {
      toast.info(describeError(e));
      return;
    }
    const detail = errorDetail(e);
    notifyError(
      "export page png",
      e,
      detail
        ? i18n.t(($) => $.core.export.pngFailedDetail, { detail })
        : i18n.t(($) => $.core.export.pngFailed),
    );
  } finally {
    if (progress !== undefined) toast.dismiss(progress);
    documentExportInFlight = false;
  }
}

export async function exportCurrentImagePng(scale = 3): Promise<void> {
  const { projectId, projectName } = useFilesStore.getState();
  if (!projectId || !useCompileStore.getState().pdfBytes || documentExportInFlight) return;
  noteUnreviewedSuggestions(projectId, "export");
  const name = exportFileStem(projectName, "figure");
  documentExportInFlight = true;
  try {
    const dest = await pickSavePath({
      defaultPath: `${name}.png`,
      filters: [
        { name: i18n.t(($) => $.core.dialog.filters.pngImage), extensions: ["png"] },
      ],
    });
    if (!dest) return;
    assertProjectOpen(projectId);
    const { pdfBytes } = useCompileStore.getState();
    if (!pdfBytes) return;
    const notice = compiledOutputNotice();
    const dataUrl = await renderExportedPage(pdfBytes, usePdfViewStore.getState().page, scale);
    assertProjectOpen(projectId);
    await exportProjectImage(projectId, dest, dataUrl.slice(dataUrl.indexOf(",") + 1));
    exportResultToast("PNG", dest, notice);
  } catch (e) {
    const detail = errorDetail(e);
    notifyError(
      "export png",
      e,
      detail
        ? i18n.t(($) => $.core.export.pngFailedDetail, { detail })
        : i18n.t(($) => $.core.export.pngFailed),
    );
  } finally {
    documentExportInFlight = false;
  }
}
