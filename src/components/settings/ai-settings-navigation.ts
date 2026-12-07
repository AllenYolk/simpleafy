export const AI_SETTINGS_TABS = ["providers", "instructions"] as const;
export const CLI_AGENT_SETTINGS_TABS = ["agents", "skills", "mcp"] as const;

export type AiSettingsSection = "ai" | "cliAgents";
export type AiSettingsTab = (typeof AI_SETTINGS_TABS)[number] | (typeof CLI_AGENT_SETTINGS_TABS)[number];

export interface AiSettingsDestination {
  section: AiSettingsSection;
  tab: AiSettingsTab;
  elementId?: string;
  agentId?: string;
}

const AGENT_TARGET_PREFIX = "ai-agents:";

export const SAVED_INSTRUCTIONS_TARGET = "ai-saved-instructions";

export function aiAgentsTarget(agentId?: string | null): string {
  return agentId ? `${AGENT_TARGET_PREFIX}${agentId}` : "ai-agents";
}

export function aiSettingsDestination(
  scrollTarget: string | null,
): AiSettingsDestination | null {
  if (scrollTarget === "ai-agents") return { section: "cliAgents", tab: "agents" };
  if (scrollTarget?.startsWith(AGENT_TARGET_PREFIX)) {
    const agentId = scrollTarget.slice(AGENT_TARGET_PREFIX.length);
    return { section: "cliAgents", tab: "agents", ...(agentId ? { agentId } : {}) };
  }
  if (scrollTarget === "ai-skills") return { section: "cliAgents", tab: "skills" };
  if (scrollTarget === "ai-mcp") return { section: "cliAgents", tab: "mcp" };
  if (scrollTarget === "ai-tools" || scrollTarget === "ai-pdf-capture") {
    return { section: "cliAgents", tab: "mcp", elementId: scrollTarget };
  }
  if (scrollTarget === SAVED_INSTRUCTIONS_TARGET) {
    return { section: "ai", tab: "instructions", elementId: SAVED_INSTRUCTIONS_TARGET };
  }
  if (scrollTarget === "ai-approvals") {
    return { section: "cliAgents", tab: "mcp", elementId: "ai-project-approvals" };
  }
  return null;
}
