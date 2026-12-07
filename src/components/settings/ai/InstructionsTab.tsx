import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { AppConfig } from "@/lib/tauri";
import { describeError } from "@/lib/app-error";
import { suggestedProviderId } from "@/lib/ai-providers";
import { configuredModelGroups } from "@/lib/ai-model-groups";
import { ModelSelector } from "@/components/ai/ModelSelector";
import { AiCompletionModelSetting } from "@/components/settings/AiCompletionModelSetting";
import { SavedInstructionsSection } from "./SavedInstructionsSection";

export interface InstructionsTabProps {
  cfg: AppConfig;
  configLoaded: boolean;
  savedKeys: Record<string, string>;
  persist: (next: AppConfig) => Promise<void>;
  sysPrompt: string;
  setSysPrompt: Dispatch<SetStateAction<string>>;
  sysPromptSaved: boolean;
  saveSystemPrompt: () => Promise<void>;
  setMsg: Dispatch<SetStateAction<{ ok: boolean; text: string } | null>>;
}

export function InstructionsTab({
  cfg,
  configLoaded,
  savedKeys,
  persist,
  sysPrompt,
  setSysPrompt,
  sysPromptSaved,
  saveSystemPrompt,
  setMsg,
}: Readonly<InstructionsTabProps>) {
  const { t, i18n } = useTranslation(["settings"]);

  const defaultModelGroups = configuredModelGroups(
    {
      keys: savedKeys,
      customProviders: cfg.ai_custom_providers,
      providerModels: cfg.ai_provider_models,
    },
    { dropEmpty: false },
  );

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="font-medium">{t(($) => $.settings.ai.instructions.defaultModel.title)}</p>
        <p className="text-xs text-muted-foreground">
          {t(($) => $.settings.ai.instructions.defaultModel.description)}
        </p>
        <div data-testid="ai-default-model" data-tour="ai-default-model">
          <ModelSelector
            providerId={cfg.ai_provider || suggestedProviderId(i18n.language)}
            modelId={cfg.ai_model || ""}
            groups={defaultModelGroups}
            contentClassName="z-[100]"
            disabled={defaultModelGroups.length === 0}
            onChange={(providerId, modelId) =>
              void persist({ ...cfg, ai_provider: providerId, ai_model: modelId }).catch((error) =>
                setMsg({ ok: false, text: describeError(error) }),
              )
            }
          />
        </div>
      </div>

      <AiCompletionModelSetting config={cfg} />

      <div className="space-y-2" data-tour="ai-instructions">
        <p className="font-medium">{t(($) => $.settings.ai.instructions.custom.title)}</p>
        <p className="text-xs text-muted-foreground">
          {t(($) => $.settings.ai.instructions.custom.description)}
        </p>
        <Textarea
          value={sysPrompt}
          onChange={(e) => setSysPrompt(e.target.value)}
          rows={5}
          placeholder={t(($) => $.settings.ai.instructions.custom.placeholder)}
          className="w-full resize-y rounded-md border bg-background px-2.5 py-2 text-xs leading-relaxed"
        />
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={() => void saveSystemPrompt()}
            disabled={sysPrompt === (cfg.ai_system_prompt || "")}
          >
            {t(($) => $.settings.ai.instructions.save)}
          </Button>
          {sysPromptSaved && (
            <span className="text-xs text-emerald-600 dark:text-emerald-400">
              {t(($) => $.settings.ai.instructions.saved)}
            </span>
          )}
        </div>
      </div>

      <SavedInstructionsSection cfg={cfg} configLoaded={configLoaded} persist={persist} />

    </div>
  );
}
