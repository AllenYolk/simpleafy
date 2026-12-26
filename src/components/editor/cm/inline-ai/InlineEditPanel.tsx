import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useTranslation } from "react-i18next";
import { getConfig, setConfig as saveConfig } from "@/lib/tauri";
import {
  effectiveProviderKeys,
  pickActiveProvider,
} from "@/lib/ai-providers";
import { aiFeaturesReady, cliAgentRoute } from "@/lib/ai-route";
import { i18n } from "@/i18n";
import { configuredModelGroups } from "@/lib/ai-model-groups";
import { instructionBlock, runInlineCompletion } from "@/lib/ai-inline";
import { extractSentenceContext, runSentenceTrack } from "@/lib/ai-sentence";
import type { ModelSelectorGroup } from "@/components/ai/ModelSelector";
import { logError } from "@/lib/log";
import { addSavedInstruction, recordSavedInstructionUse } from "@/features/saved-instructions";
import {
  canSaveMore,
  hasSavedText,
  pickedInstructions,
  rankSavedInstructions,
} from "@/lib/saved-instructions";
import { notifyError } from "@/lib/toast";
import { useProviderConfig } from "@/hooks/use-provider-config";
import { useInlineEditStore } from "@/store/inlineEdit";
import { useSettingsStore } from "@/store/settings";
import { listOllamaModels } from "@/lib/ollama";
import { getEditorView } from "@/components/editor/cm/controller";
import { SAVED_INSTRUCTIONS_TARGET } from "@/components/settings/ai-settings-navigation";
import { AiChrome, AiMark } from "@/components/ai/AiChrome";
import { handoffToAssistant } from "@/features/assistant-handoff";
import { useFilesStore } from "@/store/files";
import { useTourStore } from "@/store/tours";
import { acceptInlineEdit, rejectInlineEdit } from "./plugin";
import { NAMING_SELECTOR, PromptPopover } from "./PromptPopover";
import { DiffActionBar, DiffErrorBar, DiffWithdrawnBar } from "./DiffActionBar";
import { SentencePanel } from "./SentencePanel";
import { rewriteChanges } from "./rewrite-changes";

const ELSEWHERE = `${NAMING_SELECTOR}, [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]`;

function keyBelongsElsewhere(event: KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const host = target.closest(ELSEWHERE);
  return host !== null && !host.contains(getEditorView()?.dom ?? null);
}

function SetUpProviderCard({ onOpenSettings }: Readonly<{ onOpenSettings: () => void }>) {
  const { t } = useTranslation(["editor"]);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    buttonRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <AiChrome
      className="w-full p-3 text-popover-foreground"
    >
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <AiMark /> {t(($) => $.editor.inlineAi.setUpProvider)}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {t(($) => $.editor.inlineAi.setUpProviderHint)}
      </p>
      <button
        ref={buttonRef}
        type="button"
        onClick={onOpenSettings}
        className="mt-2 rounded-[4px] bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
      >
        {t(($) => $.editor.inlineAi.openAiSettings)}
      </button>
    </AiChrome>
  );
}

export function InlineEditPanel() {
  const { t } = useTranslation(["editor"]);
  // CodeMirror renders the streamed proposal. The controls only need session changes.
  const session = useInlineEditStore(useShallow(({ session }) => {
    if (!session || session.phase === "reviewing") return session;
    return { ...session, proposed: "" };
  }));
  const picked = useInlineEditStore((s) => s.picked);
  const { config } = useProviderConfig();
  const providerReady = config ? aiFeaturesReady(config) : true;
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = config?.ai_keys?.ollama;
    if (!host) {
      setOllamaModels([]);
      return;
    }
    void listOllamaModels(host).then(setOllamaModels).catch(() => setOllamaModels([]));
  }, [config?.ai_keys?.ollama]);

  useEffect(() => {
    const cancel = () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
    // React can batch a withdrawal and a new prompt into one render.
    const unsubscribe = useInlineEditStore.subscribe(({ session }) => {
      if (!session || session.phase === "withdrawn" || session.phase === "prompting") cancel();
    });
    return () => {
      unsubscribe();
      cancel();
    };
  }, []);

  const close = () => {
    useInlineEditStore.getState().reset();
    getEditorView()?.focus();
  };
  const accept = () => {
    const v = getEditorView();
    if (v) acceptInlineEdit(v);
  };
  const reject = () => {
    const v = getEditorView();
    if (v) rejectInlineEdit(v);
  };

  const run = async (preset?: string) => {
    const store = useInlineEditStore.getState();
    const s = store.session;
    if (!s || s.phase === "streaming") return;
    const instruction = [preset?.trim(), s.instruction.trim()].filter(Boolean).join("\n");
    const standing = s.mode === "rewrite" ? pickedInstructions(config, store.picked) : [];
    if (s.mode === "rewrite") {
      if (!instruction && !standing.length) return;
      store.setInstruction(instruction);
    }

    const view = getEditorView();
    const selection = view ? view.state.sliceDoc(s.from, s.to) : s.original;
    const files = useFilesStore.getState();
    store.startStreaming(selection);
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    const request = {
      engine: files.engineLoaded ? files.engine : undefined,
      preferences: config?.ai_system_prompt,
      selection,
      signal,
    };
    try {
      if (s.mode === "sentence") {
        const result = await runSentenceTrack({
          ...request,
          mode: s.sentenceMode ?? "suggest",
          context: view ? extractSentenceContext(view.state.doc.toString(), s.from, s.to) : undefined,
        });
        if (!signal.aborted) store.finishSentenceResult(result);
        return;
      }
      if (standing.length) {
        void recordSavedInstructionUse(standing.map((entry) => entry.id)).catch((error) => logError("ai", error));
      }
      await runInlineCompletion({
        ...request,
        instruction,
        saved: standing.map((entry) => entry.text),
        onToken: (text) => {
          if (!signal.aborted) store.appendProposed(text);
        },
      });
      if (!signal.aborted) store.finishReviewing();
    } catch (error) {
      if (signal.aborted) return;
      void logError("ai", error);
      store.fail(String((error as Error)?.message ?? error));
    }
  };

  const retry = () => {
    const current = useInlineEditStore.getState().session;
    if (!current) return;
    if (current.mode === "sentence") {
      void run();
      return;
    }
    useInlineEditStore.setState((st) =>
      st.session ? { session: { ...st.session, phase: "prompting", proposed: "" } } : st,
    );
  };
  const dismiss = () => {
    const phase = useInlineEditStore.getState().session?.phase;
    if (phase === "reviewing") reject();
    else close();
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: `run` reads the live store; re-creating the effect on its identity would re-fire the request.
  useEffect(() => {
    if (!session?.autoRun || session.phase !== "prompting") return;
    // A detached CodeMirror widget can still receive the next selection before React unmounts it.
    if (!panelRef.current?.isConnected) return;
    if (!providerReady || !config) return;
    useInlineEditStore.setState((st) =>
      st.session ? { session: { ...st.session, autoRun: false } } : st,
    );
    void run();
  }, [session?.autoRun, session?.phase, session?.instruction, session?.mode, session?.sentenceMode, providerReady, config]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-subscribes on each session change; handlers read the live store/view.
  useEffect(() => {
    if (!session) return;
    const onKey = (e: KeyboardEvent) => {
      if (useTourStore.getState().activeTourId) return;
      if (keyBelongsElsewhere(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
      } else if (e.key === "Enter") {
        const live = useInlineEditStore.getState().session;
        if (live?.phase !== "reviewing") return;
        if (live.mode === "sentence" && !live.proposed) return;
        e.preventDefault();
        e.stopPropagation();
        accept();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [session]);

  if (!session) return null;

  const openSettings = (scrollTarget: string | null) => {
    useInlineEditStore.getState().reset();
    const settings = useSettingsStore.getState();
    if (scrollTarget) settings.setSettingsScrollTarget(scrollTarget);
    settings.setSettingsInitialSection("ai");
    settings.setSettingsOpen(true);
  };

  const saveInstruction = async (name: string) => {
    const text = useInlineEditStore.getState().session?.instruction.trim() ?? "";
    if (!text) return;
    try {
      const added = await addSavedInstruction(name, text);
      if (!added) return;
      const store = useInlineEditStore.getState();
      if (store.session?.instruction.trim() === text) store.setInstruction("");
      if (!store.picked.includes(added.id)) store.togglePicked(added.id);
    } catch (e) {
      notifyError("ai", e, t(($) => $.editor.savedInstructions.saveFailed));
    }
  };

  const typed = session.instruction.trim();
  const canSave = config !== null && typed !== "" && !hasSavedText(config, typed) && canSaveMore(config);

  const openInAgent = () => {
    const s = useInlineEditStore.getState().session;
    if (!s) return;
    const texts = pickedInstructions(config, useInlineEditStore.getState().picked).map((entry) => entry.text);
    const instruction = s.instruction.trim() || (texts.length > 0 ? "" : "(no instruction)");
    const original = s.original.slice(0, 4000);
    const proposed = s.proposed.slice(0, 4000);
    const prompt = [
      "Continue this inline edit with full project tools (read/write/compile/verify).",
      "",
      instructionBlock(instruction, texts),
      "",
      "Original selection:",
      "```",
      original,
      "```",
      proposed
        ? ["", "Proposed rewrite so far:", "```", proposed, "```"].join("\n")
        : "",
      "",
      "Please improve or finish this change across the project as needed, then compile if relevant.",
    ]
      .filter(Boolean)
      .join("\n");
    handoffToAssistant(prompt, { autoSend: true });
    useInlineEditStore.getState().reset();
  };

  const selectModel = async (providerId: string, modelId: string) => {
    const current = await getConfig();
    const next = { ...current, ai_provider: providerId, ai_model: modelId };
    await saveConfig(next);
    window.dispatchEvent(new CustomEvent("simpleafy:ai-config-changed", { detail: next }));
  };

  const renderPanel = () => {
    if (session.phase === "withdrawn") {
      return <DiffWithdrawnBar onDismiss={close} />;
    }
    if (!providerReady) {
      return <SetUpProviderCard onOpenSettings={() => openSettings(null)} />;
    }
    if (session.phase === "error") {
      return <DiffErrorBar message={session.error ?? ""} onRetry={retry} onDismiss={close} />;
    }
    if (session.mode !== "sentence" && session.phase === "reviewing") {
      return (
        <DiffActionBar
          changes={rewriteChanges(session.original, session.proposed)}
          onAccept={accept}
          onReject={reject}
          onRetry={retry}
          onOpenInAgent={openInAgent}
        />
      );
    }

    const agent = config ? cliAgentRoute(config) : null;
    let providerId = "";
    let modelId = "";
    let modelGroups: ModelSelectorGroup[] = [];
    if (agent) {
      providerId = agent.provider_id;
      modelId = agent.model_id;
      const name = modelId === "default" ? i18n.t(($) => $.researchTools.converterModel.agentDefaultModel) : modelId;
      modelGroups = [{ id: providerId, name: agent.agent, models: [{ id: modelId, name }] }];
    } else if (config) {
      ({ providerId, modelId } = pickActiveProvider(config));
      modelGroups = configuredModelGroups(
        {
          keys: effectiveProviderKeys(config),
          customProviders: config.ai_custom_providers ?? [],
          providerModels: config.ai_provider_models ?? {},
        },
        { liveOllama: ollamaModels, keep: { providerId, modelId } },
      );
    }
    const modelProps = {
      providerId,
      modelId,
      modelGroups,
      onModelChange: (provider: string, model: string) => {
        if (!agent) void selectModel(provider, model);
      },
    };

    if (session.mode === "sentence") {
      return (
        <SentencePanel
          sentenceMode={session.sentenceMode ?? "suggest"}
          loading={session.phase === "prompting" || session.phase === "streaming"}
          result={session.sentenceResult ?? null}
          restatementConfirmed={Boolean(session.restatementConfirmed)}
          selectedCandidateIndex={session.selectedCandidateIndex ?? null}
          {...modelProps}
          onModeChange={(mode) => useInlineEditStore.getState().setSentenceMode(mode)}
          onConfirmRestatement={() => useInlineEditStore.getState().confirmRestatement()}
          onSelectCandidate={(index) => useInlineEditStore.getState().selectCandidate(index)}
          onApply={accept}
          onRetry={retry}
          onStop={close}
          onClose={dismiss}
        />
      );
    }

    return (
      <PromptPopover
        instruction={session.instruction}
        onInstruction={(v) => useInlineEditStore.getState().setInstruction(v)}
        onSubmit={() => void run()}
        onPreset={(instr) => void run(instr)}
        onClose={dismiss}
        streaming={session.phase === "streaming"}
        onStop={close}
        {...modelProps}
        saved={rankSavedInstructions(config)}
        picked={pickedInstructions(config, picked).map((instruction) => instruction.id)}
        onToggleSaved={(id) => useInlineEditStore.getState().togglePicked(id)}
        canSave={canSave}
        onSave={(name) => void saveInstruction(name)}
        onManage={() => openSettings(SAVED_INSTRUCTIONS_TARGET)}
      />
    );
  };

  return <div ref={panelRef} className="my-1 w-full">{renderPanel()}</div>;
}
