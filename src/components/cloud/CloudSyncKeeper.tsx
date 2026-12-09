import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  getBusyAgentProjectIds,
  selectBusyAgentProjectIds,
} from "@/components/ai/turns/use-project-agent-busy";
import { CLOUD_ATTENTION_HINT_ID } from "@/components/cloud/cloud-attention";
import { CloudSettingsChoiceDialog } from "@/components/cloud/CloudSettingsChoiceDialog";
import {
  CHANGE_DELAY_MS,
  FIRST_ROUND_DELAY_MS,
  MIN_ROUND_GAP_MS,
  nextCheckDelay,
  SETTINGS_DEBOUNCE_MS,
  waitRetryDelay,
} from "@/components/cloud/cloud-schedule";
import { useTauriEvent } from "@/hooks/use-tauri-event";
import { loadNamespace } from "@/i18n";
import { useCatalogUpdates } from "@/i18n/use-catalog-updates";
import {
  CLOUD_PROGRESS_EVENT,
  type CloudProgress,
  type CloudState,
  cloudWaitForChanges,
} from "@/lib/cloud";
import { useLeadWindow } from "@/lib/lead-window";
import { logError } from "@/lib/log";
import { watchSettingsSources } from "@/lib/settings-file/transfer";
import { SET_THEME_PREFERENCE_EVENT, TOGGLE_THEME_EVENT } from "@/lib/theme";
import { THEME_CUSTOMIZATION_CHANGED_EVENT } from "@/lib/theme-customization";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { cloudAttentionReasons, useCloudStore } from "@/store/cloud";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { useTourStore } from "@/store/tours";

const SETTINGS_EVENTS = [
  "simpleafy:ai-config-changed",
  THEME_CUSTOMIZATION_CHANGED_EVENT,
  SET_THEME_PREFERENCE_EVENT,
  TOGGLE_THEME_EVENT,
] as const;

function attentionKey(): string {
  return cloudAttentionReasons(useCloudStore.getState()).join("\n");
}

function CloudAttentionHint() {
  const { t } = useTranslation(["cloud"]);
  useCatalogUpdates("cloud");
  return (
    <p id={CLOUD_ATTENTION_HINT_ID} hidden>
      {t(($) => $.cloud.attention)}
    </p>
  );
}

function useCloudAttention(): boolean {
  const attention = useCloudStore((s) => cloudAttentionReasons(s).length > 0);

  useEffect(() => {
    if (!attention) return;
    const root = document.documentElement;
    root.dataset.cloudAttention = "true";
    return () => {
      delete root.dataset.cloudAttention;
    };
  }, [attention]);

  useEffect(() => {
    let shown = "";
    return useSettingsStore.subscribe((settings, previous) => {
      if (
        !settings.settingsOpen ||
        previous.settingsOpen ||
        settings.settingsInitialSection !== null
      ) {
        return;
      }
      if (useTourStore.getState().activeTourId !== null) return;
      const key = attentionKey();
      if (key === "" || key === shown) return;
      shown = key;
      settings.setSettingsInitialSection("integrations");
      settings.setSettingsScrollTarget("cloud");
    });
  }, []);

  return attention;
}

function savedSomething(
  files: Readonly<Record<string, { dirty: boolean }>>,
  previous: Readonly<Record<string, { dirty: boolean }>>,
): boolean {
  if (files === previous) return false;
  return Object.entries(previous).some(
    ([path, before]) => before.dirty && files[path] !== undefined && !files[path].dirty,
  );
}

function allSyncableProjectsBusy(
  cloudState: CloudState | null,
  busyIds: readonly string[],
): boolean {
  if (busyIds.length === 0) return false;
  const busy = new Set(busyIds);
  const syncable = (cloudState?.projects ?? []).filter(
    (project) => project.mode === "sync" && project.localId !== null,
  );
  if (syncable.length === 0) return true;
  return syncable.every((project) => project.localId !== null && busy.has(project.localId));
}

export default function CloudSyncKeeper() {
  const auto = useCloudStore((s) => s.autoSync);
  const active = useCloudStore((s) => s.status === "connected" && s.state?.enabled === true);
  const noteProgress = useCloudStore((s) => s.noteProgress);
  const attention = useCloudAttention();
  const lead = useLeadWindow();
  const mountedAt = useRef(Date.now());
  const lastRoundAt = useRef<number | null>(null);

  useEffect(() => {
    loadNamespace("cloud").catch((error: unknown) => logError("load cloud sync strings", error));
    void useCloudStore.getState().refresh();
  }, []);

  useTauriEvent<CloudProgress>(
    CLOUD_PROGRESS_EVENT,
    (progress) => {
      if (progress) noteProgress(progress);
    },
    isTauri(),
  );

  // Always keep suspendedProjects aligned with active CLI agent turns so UI & manual Sync now see it.
  useEffect(() => {
    const syncBusy = () => {
      useCloudStore.getState().setSuspendedProjects(getBusyAgentProjectIds());
    };
    syncBusy();
    return useAcpSessionsStore.subscribe((state, previous) => {
      if (state.sessions === previous.sessions) return;
      useCloudStore.getState().setSuspendedProjects(selectBusyAgentProjectIds(state.sessions));
    });
  }, []);

  useEffect(() => {
    if (!active || !auto || !lead) {
      useCloudStore.getState().setRetrySchedule(null, null);
      return;
    }
    let timer: number | undefined;
    let pause: number | undefined;
    let wake: (() => void) | null = null;
    let running = false;
    let again = false;
    let stopped = false;
    let waiting: Array<() => void> = [];
    let previousBusy = new Set(getBusyAgentProjectIds());

    const settle = () => {
      const done = waiting;
      waiting = [];
      for (const resolve of done) resolve();
    };

    const delay = () => {
      const last = lastRoundAt.current;
      if (last === null) {
        return Math.max(0, mountedAt.current + FIRST_ROUND_DELAY_MS - Date.now());
      }
      const wait = nextCheckDelay(document.hidden, useCloudStore.getState().failureStreak);
      return Math.max(0, last + wait - Date.now());
    };

    const schedule = (ms: number) => {
      window.clearTimeout(timer);
      if (stopped) return;
      const streak = useCloudStore.getState().failureStreak;
      if (streak > 0) {
        useCloudStore.getState().setRetrySchedule(Date.now() + ms, ms);
      } else {
        useCloudStore.getState().setRetrySchedule(null, null);
      }
      timer = window.setTimeout(() => void round(), ms);
    };

    const round = async () => {
      if (stopped) return;
      if (running) {
        again = true;
        return;
      }
      const busyIds = getBusyAgentProjectIds();
      useCloudStore.getState().setSuspendedProjects(busyIds);
      if (allSyncableProjectsBusy(useCloudStore.getState().state, busyIds)) {
        for (const id of busyIds) {
          useCloudStore.getState().markProjectPending(id);
        }
        if (useCloudStore.getState().pendingSettingsSync) {
          await useCloudStore.getState().syncSettings();
        }
        if (!stopped) {
          schedule(nextCheckDelay(document.hidden, useCloudStore.getState().failureStreak));
        }
        return;
      }
      running = true;
      try {
        await useCloudStore.getState().syncNow(false);
      } finally {
        running = false;
        lastRoundAt.current = Date.now();
        settle();
        if (!stopped) {
          if (again) {
            again = false;
            schedule(MIN_ROUND_GAP_MS);
          } else {
            schedule(delay());
          }
        }
      }
    };

    const soon = () => {
      if (running) {
        again = true;
        return;
      }
      const last = lastRoundAt.current;
      const gap = last === null ? 0 : last + MIN_ROUND_GAP_MS - Date.now();
      schedule(Math.max(CHANGE_DELAY_MS, gap));
    };

    const roundDone = () =>
      new Promise<void>((resolve) => {
        if (stopped) resolve();
        else waiting.push(resolve);
      });

    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        wake = resolve;
        pause = window.setTimeout(resolve, ms);
      });

    const checkCloud = async (failures: number) => {
      try {
        const result = await cloudWaitForChanges();
        if (result.changes && !stopped) {
          soon();
          await roundDone();
        }
        return { failures: 0, wait: result.retryAfterMs ?? 0 };
      } catch (error) {
        if (failures === 0 && !stopped) void logError("cloud wait for changes", error);
        return { failures: failures + 1, wait: waitRetryDelay(failures + 1) };
      }
    };

    const watchCloud = async (failures: number) => {
      if (stopped) return;
      const next = await checkCloud(failures);
      if (next.wait > 0 && !stopped) await sleep(next.wait);
      void watchCloud(next.failures);
    };

    const stopWatchingRounds = useCloudStore.subscribe((state, previous) => {
      if (previous.syncing && !state.syncing) {
        lastRoundAt.current = Date.now();
        settle();
        if (!running) schedule(delay());
        return;
      }
      if (!running && state.failureStreak > previous.failureStreak) {
        lastRoundAt.current = Date.now();
        schedule(delay());
      }
    });

    const stopWatchingSaves = useFilesStore.subscribe((state, previous) => {
      if (!savedSomething(state.files, previous.files)) return;
      const projectId = state.projectId;
      if (projectId) {
        useCloudStore.getState().markProjectPending(projectId);
        if (getBusyAgentProjectIds().includes(projectId)) return;
      }
      soon();
    });

    const stopWatchingAgents = useAcpSessionsStore.subscribe((state, previous) => {
      if (state.sessions === previous.sessions) return;
      const currentBusy = new Set(selectBusyAgentProjectIds(state.sessions));
      const settled: string[] = [];
      for (const id of previousBusy) {
        if (!currentBusy.has(id)) settled.push(id);
      }
      previousBusy = currentBusy;
      if (settled.length === 0) return;
      for (const id of settled) {
        useCloudStore.getState().markProjectPending(id);
      }
      soon();
    });

    const onVisibility = () => {
      if (running) return;
      const last = lastRoundAt.current;
      if (!document.hidden && last !== null && Date.now() - last >= nextCheckDelay(false, 0)) {
        soon();
      } else {
        schedule(delay());
      }
    };

    const onOnline = () => {
      const busy = getBusyAgentProjectIds();
      if (allSyncableProjectsBusy(useCloudStore.getState().state, busy)) {
        if (useCloudStore.getState().pendingSettingsSync) {
          void useCloudStore.getState().syncSettings();
        }
        return;
      }
      soon();
    };

    schedule(delay());
    void watchCloud(0);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(pause);
      wake?.();
      settle();
      stopWatchingRounds();
      stopWatchingSaves();
      stopWatchingAgents();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      useCloudStore.getState().setRetrySchedule(null, null);
    };
  }, [active, auto, lead]);

  useEffect(() => {
    if (!active || !auto || !lead) return;
    let debounce: number | undefined;
    const onChange = () => {
      if (useCloudStore.getState().applyingSettings) return;
      useCloudStore.getState().markSettingsPending();
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        if (useCloudStore.getState().applyingSettings) return;
        void useCloudStore.getState().syncSettings();
      }, SETTINGS_DEBOUNCE_MS);
    };
    const stopWatching = watchSettingsSources(onChange);
    for (const name of SETTINGS_EVENTS) window.addEventListener(name, onChange);
    return () => {
      window.clearTimeout(debounce);
      stopWatching();
      for (const name of SETTINGS_EVENTS) window.removeEventListener(name, onChange);
    };
  }, [active, auto, lead]);

  return (
    <>
      {attention ? <CloudAttentionHint /> : null}
      <CloudSettingsChoiceDialog />
    </>
  );
}
