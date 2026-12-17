import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsRow } from "@/components/settings/SettingsRow";
import { SettingsToggleRow } from "@/components/settings/SettingsToggleRow";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTauriEvent } from "@/hooks/use-tauri-event";
import { acpError, acpPreferences, acpSetPreferences, type AcpPreferences } from "@/lib/acp";
import { ACP_PREFERENCES_EVENT, announceAcpPreferences } from "./agent-preferences";

/** The waits offered for the silent-agent limit. The backend clamps to 5–240 minutes. */
const INACTIVITY_CHOICES = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240];

export function AcpPreferencesSection() {
  const { t } = useTranslation(["settings"]);
  const [prefs, setPrefs] = useState<AcpPreferences | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    acpPreferences()
      .then((value) => { if (current) setPrefs(value); })
      .catch((error_: unknown) => { if (current) setLoadError(acpError(error_)); });
    return () => { current = false; };
  }, []);

  // A save made in another window lands here too, so these controls never
  // keep a snapshot the backend has moved past.
  useTauriEvent<AcpPreferences>(
    ACP_PREFERENCES_EVENT,
    (stored) => {
      setPrefs(stored);
      announceAcpPreferences(stored);
    },
    isTauri(),
  );

  const save = (change: Partial<AcpPreferences>) => {
    if (!prefs) return;
    setSaving(true);
    setError(null);
    // Only the changed field goes out: the backend merges it with what is
    // stored, so a save here cannot overwrite a change made in another window.
    void acpSetPreferences(change)
      .then((stored) => {
        setPrefs(stored);
        // An open agent card shows or hides its key picker from this.
        announceAcpPreferences(stored);
      })
      .catch(async (error_: unknown) => {
        setError(acpError(error_));
        try {
          setPrefs(await acpPreferences());
        } catch {
          // The controls keep what they showed.
        }
      })
      .finally(() => setSaving(false));
  };

  if (loadError) {
    return (
      <p role="alert" data-testid="acp-preferences-error" className="text-xs text-destructive">
        {loadError}
      </p>
    );
  }
  if (!prefs) return null;
  const choices = INACTIVITY_CHOICES.includes(prefs.inactivityMinutes)
    ? INACTIVITY_CHOICES
    : [...INACTIVITY_CHOICES, prefs.inactivityMinutes].sort((a, b) => a - b);
  return (
    <div data-testid="acp-preferences" className="space-y-2.5">
      <SettingsRow
        testId="acp-inactivity"
        label={t(($) => $.settings.ai.agents.inactivity.label)}
        description={t(($) => $.settings.ai.agents.inactivity.description)}
        control={
          <Select
            value={String(prefs.inactivityMinutes)}
            disabled={saving}
            onValueChange={(value) => save({ inactivityMinutes: Number(value) })}
          >
            <SelectTrigger
              aria-label={t(($) => $.settings.ai.agents.inactivity.label)}
              className="h-8 w-40 text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="z-[100]">
              {choices.map((minutes) => (
                <SelectItem key={minutes} value={String(minutes)}>
                  {t(($) => $.settings.ai.agents.inactivity.minutes, { count: minutes })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      <CollapsibleSection
        id="acp-section-experimental"
        headingLevel="h4"
        title={t(($) => $.settings.ai.agents.experimental.title)}
        description={t(($) => $.settings.ai.agents.experimental.description)}
        defaultOpen
      >
        <div className="space-y-2">
          <SettingsToggleRow
            testId="acp-experimental-v2"
            label={t(($) => $.settings.ai.agents.experimental.v2)}
            description={t(($) => $.settings.ai.agents.experimental.v2Description)}
            checked={prefs.experimentalV2}
            disabled={saving}
            onChange={(value) => save({ experimentalV2: value })}
          />
          <SettingsToggleRow
            testId="acp-experimental-providers"
            label={t(($) => $.settings.ai.agents.experimental.providers)}
            description={t(($) => $.settings.ai.agents.experimental.providersDescription)}
            checked={prefs.experimentalProviders}
            disabled={saving}
            onChange={(value) => save({ experimentalProviders: value })}
          />
        </div>
      </CollapsibleSection>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export default AcpPreferencesSection;
