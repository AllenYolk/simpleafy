import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsToggleRow } from "@/components/settings/SettingsToggleRow";
import { describeError } from "@/lib/app-error";
import { toast } from "@/lib/toast";
import { queuedPromptCount } from "@/store/acp-sessions";
import { useAiGateStore } from "@/store/ai-gate";

/** The one control that turns every AI feature off, and says what it stopped. */
export function DisableAiSetting() {
  const { t } = useTranslation(["shell"]);
  const disabled = useAiGateStore((state) => state.disabled);
  const setDisabled = useAiGateStore((state) => state.setDisabled);
  const [saving, setSaving] = useState(false);

  const change = async (next: boolean) => {
    setSaving(true);
    try {
      // Counted before the switch moves: turning it off drops the queue.
      const queued = next ? queuedPromptCount() : 0;
      const report = await setDisabled(next);
      if (!next) {
        toast.info(t(($) => $.shell.settings.general.ai.on));
        return;
      }
      const parts = [t(($) => $.shell.settings.general.ai.off)];
      if (report.stoppedTurns > 0) {
        parts.push(t(($) => $.shell.settings.general.ai.stoppedTurns, { count: report.stoppedTurns }));
      }
      if (report.stoppedRequests > 0) {
        parts.push(t(($) => $.shell.settings.general.ai.stoppedRequests, { count: report.stoppedRequests }));
      }
      if (queued > 0) {
        parts.push(t(($) => $.shell.settings.general.ai.droppedQueued, { count: queued }));
      }
      if (report.mcpStopped) parts.push(t(($) => $.shell.settings.general.ai.mcpStopped));
      toast.info(parts.join(" "));
    } catch (error) {
      toast.error(t(($) => $.shell.settings.general.ai.failed, { error: describeError(error) }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsToggleRow
      testId="settings-disable-ai"
      label={t(($) => $.shell.settings.general.ai.label)}
      description={t(($) => $.shell.settings.general.ai.description)}
      checked={disabled}
      disabled={saving}
      onChange={(value) => void change(value)}
    />
  );
}
