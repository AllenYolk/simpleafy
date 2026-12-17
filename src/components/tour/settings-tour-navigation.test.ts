import { describe, expect, it } from "vitest";
import { settingsTourDestination } from "./settings-tour-navigation";

describe("settings tour navigation", () => {
  it("keeps the former MCP tour step on the assistant MCP destination", () => {
    expect(settingsTourDestination("settings-mcp")).toEqual({
      section: "cliAgents",
      scrollTarget: "ai-mcp",
    });
  });

  it("routes every AI settings step to the Writing AI section", () => {
    for (const step of [
      "ai-settings-tabs",
      "ai-settings-providers",
      "ai-settings-custom-provider",
      "ai-settings-open-instructions",
      "ai-settings-default-model",
      "ai-settings-instructions",
    ]) {
      expect(settingsTourDestination(step)).toEqual({ section: "ai" });
    }
  });

  it("routes ordinary settings steps without a tab target", () => {
    expect(settingsTourDestination("settings-integrations")).toEqual({
      section: "integrations",
    });
    expect(settingsTourDestination("unknown-step")).toBeNull();
  });
});
