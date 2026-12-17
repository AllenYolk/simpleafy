import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { getConfigCached, invalidateConfigCache } from "@/lib/config-cache";
import { i18n } from "@/i18n";

/** The event the backend sends to every window when the switch moves. */
export const AI_DISABLED_EVENT = "simpleafy:ai-disabled";

/** What turning the switch off stopped, so the app can say so. */
export interface AiSwitchReport {
  stoppedTurns: number;
  stoppedRequests: number;
  mcpStopped: boolean;
}

interface AiGateState {
  /** True once the switch is off. Until the settings load, AI is on, as it
   * always was; the backend refuses requests either way. */
  disabled: boolean;
  loaded: boolean;
  load: () => Promise<void>;
  setDisabled: (disabled: boolean) => Promise<AiSwitchReport>;
}

export const useAiGateStore = create<AiGateState>((set) => ({
  disabled: false,
  loaded: false,
  load: async () => {
    try {
      const config = await getConfigCached();
      set({ disabled: config.ai_disabled === true, loaded: true });
    } catch {
      // Settings that cannot be read leave AI on, as the backend does.
      set({ loaded: true });
    }
  },
  setDisabled: async (disabled) => {
    const report = await invoke<AiSwitchReport>("set_ai_disabled", { disabled });
    applyAiDisabled(disabled);
    return report;
  },
}));

function applyAiDisabled(disabled: boolean): void {
  invalidateConfigCache();
  useAiGateStore.setState({ disabled, loaded: true });
}

/** AI is on unless the switch says otherwise. */
export function aiEnabled(): boolean {
  return !useAiGateStore.getState().disabled;
}

export function useAiEnabled(): boolean {
  return useAiGateStore((state) => !state.disabled);
}

export function aiDisabledMessage(): string {
  return i18n.t(($) => $.errors.aiDisabled);
}

/** The same refusal the backend gives, raised before a request is sent. */
export function requireAiEnabled(): void {
  if (!aiEnabled()) throw new Error(aiDisabledMessage());
}

/** Keeps every window in step when the switch moves in one of them. */
export function watchAiGate(): Promise<() => void> {
  return listen<boolean>(AI_DISABLED_EVENT, (event) => applyAiDisabled(event.payload === true));
}
