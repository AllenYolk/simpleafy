import { describe, expect, it } from "vitest";
import { aiAgentsTarget, aiSettingsDestination, SAVED_INSTRUCTIONS_TARGET } from "./ai-settings-navigation";

describe("AI settings navigation", () => {
  it("routes approval links to CLI Agents tool settings", () => {
    expect(aiSettingsDestination("ai-approvals")).toEqual({
      section: "cliAgents",
      tab: "mcp",
      elementId: "ai-project-approvals",
    });
  });

  it("ignores removed persona and unrelated targets", () => {
    expect(aiSettingsDestination("ai-personas")).toBeNull();
    expect(aiSettingsDestination("editor-fonts")).toBeNull();
  });

  it("opens the Instructions tab at the saved instructions", () => {
    expect(aiSettingsDestination(SAVED_INSTRUCTIONS_TARGET)).toEqual({
      section: "ai",
      tab: "instructions",
      elementId: "ai-saved-instructions",
    });
  });

  it("routes skill recording links to the Skills preview", () => {
    expect(aiSettingsDestination("ai-skills")).toEqual({ section: "cliAgents", tab: "skills" });
  });

  it("routes assistant MCP links to the MCP tab", () => {
    expect(aiSettingsDestination("ai-mcp")).toEqual({ section: "cliAgents", tab: "mcp" });
  });

  it("opens CLI Agents MCP tools from the ai-tools link", () => {
    expect(aiSettingsDestination("ai-tools")).toEqual({ section: "cliAgents", tab: "mcp", elementId: "ai-tools" });
  });
  it("opens the agents tab on one agent's card for a per-agent link", () => {
    expect(aiSettingsDestination("ai-agents")).toEqual({ section: "cliAgents", tab: "agents" });
    expect(aiSettingsDestination("ai-agents:pi")).toEqual({ section: "cliAgents", tab: "agents", agentId: "pi" });
    expect(aiSettingsDestination("ai-agents:")).toEqual({ section: "cliAgents", tab: "agents" });
    expect(aiSettingsDestination(aiAgentsTarget("claude"))).toEqual({ section: "cliAgents", tab: "agents", agentId: "claude" });
    expect(aiAgentsTarget()).toBe("ai-agents");
  });
});
