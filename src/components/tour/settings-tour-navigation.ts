type SettingsTourSection =
  | "general"
  | "appearance"
  | "dictionary"
  | "data"
  | "ai"
  | "cliAgents"
  | "engine"
  | "downloads"
  | "integrations"
  | "shortcuts"
  | "help";

export interface SettingsTourDestination {
  section: SettingsTourSection;
  scrollTarget?: string;
}

const DESTINATIONS: Partial<Record<string, SettingsTourDestination>> = {
  "settings-general": { section: "general" },
  "settings-appearance": { section: "appearance" },
  "settings-dictionary": { section: "dictionary" },
  "settings-data": { section: "data" },
  "settings-ai": { section: "ai" },
  "settings-cli-agents": { section: "cliAgents" },
  "settings-compiler": { section: "engine" },
  "settings-downloads": { section: "downloads" },
  "settings-integrations": { section: "integrations" },
  "settings-shortcuts": { section: "shortcuts" },
  "settings-mcp": { section: "cliAgents", scrollTarget: "ai-mcp" },
  "settings-help": { section: "help" },
  "ai-settings-tabs": { section: "ai" },
  "ai-settings-providers": { section: "ai" },
  "ai-settings-custom-provider": { section: "ai" },
  "ai-settings-open-instructions": { section: "ai" },
  "ai-settings-default-model": { section: "ai" },
  "ai-settings-instructions": { section: "ai" },
};

export function settingsTourDestination(
  stepId: string,
): SettingsTourDestination | null {
  return DESTINATIONS[stepId] ?? null;
}
