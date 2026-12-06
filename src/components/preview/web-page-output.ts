import { isTauri } from "@tauri-apps/api/core";
import { i18n } from "@/i18n";
import { writeClipboardText } from "@/lib/clipboard";
import { logError } from "@/lib/log";
import { compiledOutputPath, pdfSyncNoteSaved, saveFileBase64, uint8ToBase64 } from "@/lib/tauri";
import { toast } from "@/lib/toast";

export async function copyOutputPath(projectId: string, mainDocument: string): Promise<void> {
  try {
    await writeClipboardText(await compiledOutputPath(projectId, mainDocument));
    toast.success(i18n.t(($) => $.workspace.files.pathCopied));
  } catch (error) {
    void logError("copy output path", error);
    toast.error(i18n.t(($) => $.workspace.files.copyPathFailed));
  }
}

export async function savePdfToProject(projectId: string, typed: string, fallback: string, bytes: Uint8Array): Promise<void> {
  const name = `${(typed.trim() || fallback).replace(/\.pdf$/i, "")}.pdf`;
  await saveFileBase64(projectId, name, uint8ToBase64(bytes));
  if (isTauri()) void pdfSyncNoteSaved(projectId, name).catch((error) => logError("remember saved PDF", error));
}