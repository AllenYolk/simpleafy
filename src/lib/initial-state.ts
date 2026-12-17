import type { AppConfig } from "@simpleafy/backend-port";
import { primeConfigCache } from "@/lib/config-cache";
import { appQueryClient } from "@/lib/query";
import { projectsKey } from "@/lib/queries/projects";
import { i18n } from "@/i18n";
import { logError } from "@/lib/log";
import { initialState, type PendingOpenRequest } from "@/lib/tauri";
import { toast } from "@/lib/toast";
import { rememberAppRun } from "@/lib/window-events";
import { useFilesStore } from "@/store/files";

let snapshotConfig: AppConfig | null = null;
let snapshotPendingOpen: PendingOpenRequest[] = [];

export function getSnapshotConfig(): AppConfig | null {
  return snapshotConfig;
}

export function getSnapshotPendingOpen(): PendingOpenRequest[] {
  return snapshotPendingOpen;
}

export async function hydrateFromSnapshot(): Promise<void> {
  try {
    const snapshot = await initialState();
    snapshotConfig = snapshot.config;
    snapshotPendingOpen = snapshot.pending_open ?? [];
    rememberAppRun(snapshot.run);
    appQueryClient().setQueryData(projectsKey, snapshot.projects);
    const projects = [...snapshot.projects];
    projects.sort((a, b) => b.updated_at - a.updated_at);
    useFilesStore.setState({ projects, projectsLoaded: true });
    if (snapshotConfig) primeConfigCache(snapshotConfig);
    if (snapshot.damaged_config) {
      toast.error(i18n.t(($) => $.shell.settings.data.damagedConfig.startupNotice), undefined, true);
    }
  } catch (error) {
    void logError("initial-state hydration", error);
  }
}
