import { invoke } from "@tauri-apps/api/core";
import type { TurnChanges } from "@/lib/agent-turns";
import type { ProjectStateChanged } from "@/lib/tauri";
import type { Finding } from "@simpleafy/preflight";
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

export function verificationLabel(tier: string): string {
  switch (tier) {
    case "consistent": return i18n.t(($) => $.references.verification.consistent);
    case "fieldMismatch": return i18n.t(($) => $.references.verification.fieldMismatch);
    case "notFound": return i18n.t(($) => $.references.verification.notFound);
    default: return i18n.t(($) => $.references.verification.unverified);
  }
}

export function verificationFinding(file: string, entry: VerifiedEntry): Finding {
  const fields = Object.entries(entry.fields).map(([key, value]) => `${key} = ${value}`).join(", ");
  return {
    id: `refs-verification-${entry.tier}`,
    lens: "refs",
    severity: entry.tier === "consistent" ? "info" : "warning",
    file,
    title: { key: "verification.title", params: { key: entry.key, status: verificationLabel(entry.tier) } },
    detail: { key: "verification.evidence", params: {
      source: entry.source, fields: fields || "—", differences: entry.differences.join(", ") || "—", reason: entry.reason || "—",
    } },
  };
}

export async function updateVerifiedEntry(projectId: string, path: string, entry: VerifiedEntry) {
  const result = await useFilesStore.getState().runExternalProjectMutation(projectId, (expectedGeneration) =>
    invoke<{ projectState: ProjectStateChanged; changes: TurnChanges }>("update_verified_entry", {
      projectId, expectedGeneration, update: { path, key: entry.key, contentHash: entry.contentHash, source: entry.source },
    }));
  useReferencesStore.getState().recordReview(projectId, path, entry, result.changes);
}

export async function loadBibliographyFreeze(projectId: string) {
  const frozen = await invoke<boolean>("get_bibliography_frozen", { projectId });
  if (useFilesStore.getState().projectId === projectId) {
    useReferencesStore.setState({ frozenProjectId: projectId, bibliographyFrozen: frozen });
  }
  return frozen;
}

export async function toggleBibliographyFreeze(projectId: string) {
  try {
    const frozen = !await loadBibliographyFreeze(projectId);
    await useFilesStore.getState().runExternalProjectMutation(projectId, async () => ({
      projectState: await invoke<ProjectStateChanged>("set_bibliography_frozen", { projectId, frozen }),
    }));
    if (useFilesStore.getState().projectId === projectId) {
      useReferencesStore.setState({ frozenProjectId: projectId, bibliographyFrozen: frozen });
    }
  } catch (error) {
    notifyError("change bibliography freeze", error);
  }
}
