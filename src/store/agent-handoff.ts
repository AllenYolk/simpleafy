import { create } from "zustand";
import type { ComposerContextItem } from "@/lib/composer-context";
import { E2E_HOOKS } from "@/lib/e2e-flags";

export type HandoffTarget = "acp";

interface AgentHandoffState {
  pendingPrompt: string | null;
  autoSend: boolean;
  pendingImages: string[];
  pendingContext: readonly ComposerContextItem[];
  /** The assistant that takes the pending prompt. */
  target: HandoffTarget;
  handoff: (
    prompt: string,
    opts?: { autoSend?: boolean; images?: string[]; context?: readonly ComposerContextItem[] },
  ) => void;
  consume: () => {
    prompt: string;
    autoSend: boolean;
    images: string[];
    context: readonly ComposerContextItem[];
  } | null;
}

export const useAgentHandoffStore = create<AgentHandoffState>((set, get) => ({
  pendingPrompt: null,
  autoSend: false,
  pendingImages: [],
  pendingContext: [],
  target: "acp",
  handoff: (prompt, opts) => {
    set({
      pendingPrompt: prompt,
      autoSend: opts?.autoSend ?? true,
      pendingImages: opts?.images ?? [],
      pendingContext: opts?.context ?? [],
      target: "acp",
    });
  },
  consume: () => {
    const { pendingPrompt, autoSend, pendingImages, pendingContext } = get();
    if (pendingPrompt === null) return null;
    set({ pendingPrompt: null, autoSend: false, pendingImages: [], pendingContext: [], target: "acp" });
    return { prompt: pendingPrompt, autoSend, images: pendingImages, context: pendingContext };
  },
}));

if (typeof window !== "undefined" && E2E_HOOKS) {
  const w = window as unknown as {
    __agentHandoff?: (prompt: string, autoSend?: boolean) => void;
  };
  w.__agentHandoff = (prompt, autoSend = false) =>
    useAgentHandoffStore.getState().handoff(prompt, { autoSend });
}
