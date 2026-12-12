import { invoke } from "@tauri-apps/api/core";
import { i18n } from "@/i18n";
import { notifyError, toast } from "@/lib/toast";
import { useFilesStore } from "@/store/files";
import { useReferencesStore } from "@/store/references";

export interface VerifiedEntry {
  key: string;
  contentHash: string;
  tier: string;
  source: string;
  fields: Record<string, string>;
  differences: string[];
  reason: string | null;
}

export interface ProjectVerification {
  projectId: string;
  full: boolean;
  libraries: Record<string, { entries: VerifiedEntry[]; unchecked: number }>;
  errors: string[];
}

export function receiveVerification(report: ProjectVerification) {
  if (useFilesStore.getState().projectId !== report.projectId) return;
  useReferencesStore.getState().receiveVerification(report);
  const libraries = Object.values(report.libraries);
  const unchecked = libraries.reduce((sum, lib) => sum + lib.unchecked, 0);
  const count = libraries.reduce((sum, lib) => sum + lib.entries.length, 0);
  if (unchecked) {
    toast.info(i18n.t(report.full ? ($) => $.references.verification.offline : ($) => $.references.verification.turnOffline, { count: unchecked }));
  }
  if (count || (report.full && !unchecked && !report.errors.length)) {
    toast.info(i18n.t(($) => $.references.verification.checked, { count }));
  }
  if (report.errors.length) toast.error(report.errors.join("\n"));
}

export async function verifyProjectBibliography(projectId: string) {
  try {
    receiveVerification(await invoke<ProjectVerification>("verify_project_bibliography", { projectId }));
  } catch (error) {
    notifyError("verify project bibliography", error);
  }
}
