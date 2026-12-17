import { create } from "zustand";
import type { ComposerContextItem } from "@/lib/composer-context";
import { E2E_HOOKS } from "@/lib/e2e-flags";
import type { EditScope } from "@/lib/edit-scope";
import { aiEnabled } from "@/store/ai-gate";

export type HandoffTarget = "acp";

interface AgentHandoffState {
  pendingPrompt: string | null;
  autoSend: boolean;
  pendingImages: string[];
  pendingContext: readonly ComposerContextItem[];
  pendingScope: EditScope | undefined;
  /** The assistant that takes the pending prompt. */
  target: HandoffTarget;
  handoff: (
    prompt: string,
    opts?: { autoSend?: boolean; images?: string[]; context?: readonly ComposerContextItem[]; scope?: EditScope },
  ) => void;
  consume: () => {
    prompt: string;
    autoSend: boolean;
    images: string[];
    context: readonly ComposerContextItem[];
    scope?: EditScope;
  } | null;
}

export const useAgentHandoffStore = create<AgentHandoffState>((set, get) => ({
  pendingPrompt: null,
  autoSend: false,
  pendingImages: [],
  pendingContext: [],
  pendingScope: undefined,
  target: "acp",
  handoff: (prompt, opts) => {
    if (!aiEnabled()) return;
    set({
      pendingPrompt: prompt,
      autoSend: opts?.autoSend ?? true,
      pendingImages: opts?.images ?? [],
      pendingContext: opts?.context ?? [],
      pendingScope: opts?.scope,
      target: "acp",
    });
  },
  consume: () => {
    const { pendingPrompt, autoSend, pendingImages, pendingContext, pendingScope } = get();
    if (pendingPrompt === null) return null;
    set({ pendingPrompt: null, autoSend: false, pendingImages: [], pendingContext: [], pendingScope: undefined, target: "acp" });
    return { prompt: pendingPrompt, autoSend, images: pendingImages, context: pendingContext, ...(pendingScope ? { scope: pendingScope } : {}) };
  },
}));

if (typeof window !== "undefined" && E2E_HOOKS) {
  const w = window as unknown as {
    __agentHandoff?: (prompt: string, autoSend?: boolean) => void;
  };
  w.__agentHandoff = (prompt, autoSend = false) =>
    useAgentHandoffStore.getState().handoff(prompt, { autoSend });
}
