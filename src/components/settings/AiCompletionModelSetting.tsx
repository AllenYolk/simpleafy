import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ModelSelector } from "@/components/ai/ModelSelector";
import { configuredModelGroups } from "@/lib/ai-model-groups";
import {
  effectiveProviderKeys,
  hasConfiguredProvider,
  isProviderConfigured,
  pickActiveProvider,
} from "@/lib/ai-providers";
import type { AppConfig } from "@/lib/tauri";
import { AI_COMPLETION_OFF, aiCompletionOff, useSettingsStore } from "@/store/settings";

export function AiCompletionModelSetting({ config }: Readonly<{ config: AppConfig }>) {
  const { t } = useTranslation(["settings", "common"]);
  const providerId = useSettingsStore((s) => s.aiCompletionProvider);
  const modelId = useSettingsStore((s) => s.aiCompletionModel);
  const setModel = useSettingsStore((s) => s.setAiCompletionModel);
  const { chosen, groups } = useMemo(() => {
    if (!hasConfiguredProvider(config)) return { chosen: null, groups: [] };
    const keys = effectiveProviderKeys(config);
    const customProviders = config.ai_custom_providers ?? [];
    const saved = providerId && modelId && isProviderConfigured(providerId, keys, customProviders)
      ? { providerId, modelId }
      : null;
    const active = saved ?? pickActiveProvider(config);
    return {
      chosen: active,
      groups: configuredModelGroups(
        { keys, customProviders, providerModels: config.ai_provider_models ?? {} },
        { keep: { providerId: active.providerId, modelId: active.modelId } },
      ),
    };
  }, [config, providerId, modelId]);

  const off = useSettingsStore(aiCompletionOff);
  return (
    <div className="space-y-2" data-testid="settings-ai-completion-model">
      <p className="font-medium">{t(($) => $.settings.ai.instructions.completionModel.title)}</p>
      <p className="text-xs text-muted-foreground">
        {t(($) => $.settings.ai.instructions.completionModel.description)}
      </p>
      <ModelSelector
        providerId={off ? "" : chosen?.providerId ?? ""}
        modelId={off ? AI_COMPLETION_OFF : chosen?.modelId ?? ""}
        groups={[
          {
            id: "",
            name: t(($) => $.settings.ai.instructions.completionModel.title),
            models: [{ id: AI_COMPLETION_OFF, name: t(($) => $.common.state.off) }],
          },
          ...groups,
        ]}
        contentClassName="z-[100]"
        disabled={groups.length === 0}
        onChange={setModel}
      />
    </div>
  );
}
