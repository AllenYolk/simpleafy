import {
  downloadProjectZip,
  exportPdf,
  revealInDir,
  exportProjectImage,
  uint8ToBase64,
} from "@/lib/tauri";
import { decodeAppError, describeError } from "@/lib/app-error";
import { pickSavePath } from "@/lib/native-file-dialog";
import { useFilesStore } from "@/store/files";
import { projectFolderIsReadOnly } from "@/store/folder-access";
import { isCompileCheckpointCurrent, useCompileStore } from "@/store/compile";
import { usePdfViewStore } from "@/store/pdf-view";
import { notifyError, toast } from "@/lib/toast";
import { i18n } from "@/i18n";
import { basename, exportFileStem } from "@/lib/path-utils";
import { askInApp } from "@/store/confirm-dialog";

const EXPORT_TOAST_KEY = "export-result";

let documentExportInFlight = false;

function assertProjectOpen(projectId: string): void {
  if (useFilesStore.getState().projectId !== projectId) {
    throw new Error(i18n.t(($) => $.core.export.projectChanged));
  }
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

function compiledOutputNotice(): ExportNotice | undefined {
  const { status, lastCompileCheckpoint } = useCompileStore.getState();
  if (status === "error" || status === "unavailable") {
    return (names) => i18n.t(($) => $.core.export.savedAfterFailedCompile, names);
  }
  if (isCompileCheckpointCurrent(lastCompileCheckpoint)) return undefined;
  return (names) => i18n.t(($) => $.core.export.savedStale, names);
}

export function confirmOlderPdf(action: "preview" | "export") {
  return askInApp({
    title: i18n.t(($) => $.core.export.olderPdfTitle),
    message: action === "preview"
      ? i18n.t(($) => $.core.export.olderPreview)
      : i18n.t(($) => $.core.export.olderExport),
    confirmLabel: i18n.t(($) => $.core.export.saveOlderPdf),
  });
}

export async function exportCurrentPdf(): Promise<void> {
  const { projectId, projectName } = useFilesStore.getState();
  if (!projectId) return;
  const { pdfBytes, lastCompileCheckpoint } = useCompileStore.getState();
  if (lastCompileCheckpoint && lastCompileCheckpoint.projectId !== projectId) return;
  if (!pdfBytes) {
    toast.info(i18n.t(($) => $.shell.toolbar.compilePdfFirst));
    return;
  }
  const name = exportFileStem(projectName, "document");
  if (documentExportInFlight) return;
  documentExportInFlight = true;
  try {
    const dest = await pickSavePath({
      defaultPath: `${name}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (!dest) return;
    assertProjectOpen(projectId);
    if (!useCompileStore.getState().pdfBytes) return;
    const notice = compiledOutputNotice();
    if (notice && !await confirmOlderPdf("export")) return;
    assertProjectOpen(projectId);
    if (useCompileStore.getState().pdfBytes !== pdfBytes) {
      toast.info(i18n.t(($) => $.core.export.pdfChanged));
      return;
    }
    // The build folder can change again before the backend copies it.
    await exportPdf(projectId, dest, uint8ToBase64(pdfBytes));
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

export async function exportCurrentImagePng(scale = 3): Promise<void> {
  const { projectId, projectName } = useFilesStore.getState();
  if (!projectId || !useCompileStore.getState().pdfBytes || documentExportInFlight) return;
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

export interface ProjectZipTarget {
  projectId: string;
  projectName: string;
}

export async function exportProjectZip(target?: ProjectZipTarget): Promise<void> {
  const explicitTarget = target !== undefined;
  const openState = useFilesStore.getState();
  const projectId = explicitTarget ? target.projectId : openState.projectId;
  const projectName = explicitTarget ? target.projectName : openState.projectName;
  if (!projectId || documentExportInFlight) return;

  const name = exportFileStem(projectName, "project");
  documentExportInFlight = true;
  try {
    const dest = await pickSavePath({
      defaultPath: `${name}.zip`,
      filters: [
        { name: i18n.t(($) => $.core.dialog.filters.zipArchive), extensions: ["zip"] },
      ],
    });
    if (!dest) return;
    if (!explicitTarget) assertProjectOpen(projectId);

    const isOpenInEditor = !explicitTarget || useFilesStore.getState().projectId === projectId;
    const readOnly = isOpenInEditor && projectFolderIsReadOnly(projectId);
    if (isOpenInEditor && !readOnly) {
      const hasDirty = Object.values(useFilesStore.getState().files).some((file) => file.dirty);
      if (hasDirty) {
        try {
          await useFilesStore.getState().saveAllDirty();
        } catch (saveError) {
          const detail = errorDetail(saveError);
          notifyError(
            "export zip",
            saveError,
            detail
              ? i18n.t(($) => $.core.export.zipSaveBeforeExportFailedDetail, { detail })
              : i18n.t(($) => $.core.export.zipSaveBeforeExportFailed),
          );
          return;
        }
        if (!explicitTarget) assertProjectOpen(projectId);
      }
    }

    const report = await downloadProjectZip(projectId, dest);
    const warnings: string[] = [];
    if (report.skippedLinks > 0) {
      const names = report.skippedLinkPaths ?? [];
      const more = report.skippedLinks - names.length;
      warnings.push(
        names.length > 0
          ? [
              i18n.t(($) => $.core.export.zipSkippedLinksNamed, {
                count: report.skippedLinks,
                names: names.join(", "),
              }),
              ...(more > 0 ? [i18n.t(($) => $.core.export.zipSkippedLinksMore, { count: more })] : []),
            ].join(" ")
          : i18n.t(($) => $.core.export.zipSkippedLinksWarning, { count: report.skippedLinks }),
      );
    }
    let notice: ExportNotice | undefined;
    if (readOnly) {
      if (warnings.length > 0) {
        warnings.push(i18n.t(($) => $.core.export.zipReadOnlyDiskWarning));
      } else {
        notice = (names) => i18n.t(($) => $.core.export.savedReadOnlyDiskVersion, names);
      }
    }
    exportResultToast("ZIP", dest, notice, warnings);
  } catch (e) {
    const detail = errorDetail(e);
    notifyError(
      "export zip",
      e,
      detail
        ? i18n.t(($) => $.core.export.zipFailedDetail, { detail })
        : i18n.t(($) => $.core.export.zipFailed),
    );
  } finally {
    documentExportInFlight = false;
  }
}
