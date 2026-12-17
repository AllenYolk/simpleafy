import { describe, expect, it } from "vitest";
import enLibrary from "@/i18n/locales/en/library.json" with { type: "json" };
import {
  AI_TOUR_IDS,
  AVAILABLE_TOUR_IDS,
  isTourAvailable,
  resolveTourText,
  stepNeedsReachableTarget,
  TOUR_IDS,
  TOUR_SCHEMA_VERSION,
  type TourDefinition,
  tourNeedsAi,
  tourRegistry,
  toursForContext,
  type TourStepDefinition,
} from "./registry";

describe("tour registry", () => {
  it("models the real Home creation flow with stable targets and interaction gates", () => {
    expect(tourRegistry.home.steps.map((step) => [step.id, step.kind, step.target])).toEqual([
      ["home-overview", "informational", '[data-tour="home"]'],
      ["home-create", "required-click", '[data-tour="new-project"]'],
      ["home-kind", "informational", '[data-tour="project-kind-chooser"]'],
      ["home-kind-blank", "required-click", '[data-tour="project-kind-blank"]'],
      ["home-name", "required-input", '[data-tour="project-name"]'],
      ["home-color", "informational", '[data-tour="project-cover-color"]'],
      ["home-create-project", "required-click", '[data-tour="create-project"]'],
    ]);
    expect(tourRegistry.home.steps[5].interactionArea).toBe(
      '[data-tour="project-cover-color"]',
    );
  });

  it("keeps active Home tour steps and new-project start copy free of disabled template promises", () => {
    for (const step of tourRegistry.home.steps) {
      expect(resolveTourText(step.title), step.id).not.toMatch(/template/i);
      expect(resolveTourText(step.content), step.id).not.toMatch(/template/i);
    }
    const kindStep = tourRegistry.home.steps.find((step) => step.id === "home-kind");
    expect(kindStep ? resolveTourText(kindStep.title) : null).toBe("Two ways to begin");
    expect(enLibrary.start.newProjectDescription).not.toMatch(/template/i);
  });

  it("never parks a tooltip on a target the user has to reach", () => {
    const centered = Object.values(tourRegistry)
      .flatMap((tour) => tour.steps as readonly TourStepDefinition[])
      .filter((step) => stepNeedsReachableTarget(step) && step.placement === "center")
      .map((step) => step.id);
    expect(centered).toEqual([]);
  });

  it("uses only stable data-tour targets", () => {
    for (const tour of Object.values(tourRegistry)) {
      for (const step of tour.steps) {
        expect(step.target).toMatch(/^\[data-tour="[^"]+"\]$/);
      }
    }
  });

  it("covers the complete workspace without requiring project mutations", () => {
    expect(tourRegistry.workspace.steps.map((step) => [step.id, step.target])).toEqual([
      ["workspace-toolbar", '[data-tour="project-toolbar"]'],
      ["workspace-sidebar", '[data-tour="project-sidebar"]'],
      ["workspace-editor", '[data-tour="project-editor"]'],
      ["workspace-compile", '[data-tour="project-compile"]'],
      ["workspace-logs", '[data-tour="project-compile-logs"]'],
      ["workspace-preview", '[data-tour="project-preview"]'],
      ["workspace-zoom", '[data-tour="project-preview-zoom"]'],
      ["workspace-source-navigation", '[data-tour="project-preview-content"]'],
      ["workspace-assistant", '[data-tour="rail-assistant-toggle"]'],
    ]);
    expect(tourRegistry.workspace.steps.every((step) => step.kind === "informational")).toBe(true);
  });

  it("covers every settings area through explicit transitions", () => {
    expect(tourRegistry.settings.steps.map((step) => [step.id, step.kind])).toEqual([
      ["settings-navigation", "informational"],
      ["settings-general", "transition"],
      ["settings-appearance", "transition"],
      ["settings-dictionary", "transition"],
      ["settings-data", "transition"],
      ["settings-ai", "transition"],
      ["settings-cli-agents", "transition"],
      ["settings-compiler", "transition"],
      ["settings-downloads", "transition"],
      ["settings-integrations", "transition"],
      ["settings-shortcuts", "transition"],
      ["settings-mcp", "transition"],
      ["settings-help", "transition"],
    ]);
    expect(tourRegistry.settings.steps.map((step) => step.placement)).toEqual([
      "right",
      ...Array.from({ length: 10 }, () => "left"),
      "bottom",
      "left",
    ]);
  });

  it("walks the Agent panel without sending a request", () => {
    expect(tourRegistry.ai.steps.map((step) => [step.id, step.target])).toEqual([
      ["ai-panel", '[data-tour="ai-panel-body"]'],
      ["ai-agent", '[data-tour="ai-panel-header"]'],
      ["ai-timeline", '[data-tour="ai-timeline"]'],
      ["ai-scope", '[data-tour="ai-scope"]'],
      ["ai-input", '[data-tour="ai-input"]'],
    ]);
    expect(tourRegistry.ai.steps.every((step) => step.kind === "informational")).toBe(true);
    expect(tourRegistry.ai.steps.every((step) => step.waitForTarget === true)).toBe(true);
    expect(tourRegistry.ai.steps[0].spotlightTarget).toBe('[data-tour="ai-panel"]');
  });

  it("names the Agent panel and its CLI agent without the retired assistant wording", () => {
    expect(resolveTourText(tourRegistry.ai.label)).toBe("Agent panel");
    for (const step of tourRegistry.ai.steps) {
      expect(resolveTourText(step.title), step.id).not.toMatch(/assistant|chat/i);
      expect(resolveTourText(step.content), step.id).not.toMatch(/assistant|chat/i);
    }
  });

  it("keeps the AI settings walkthrough definition intact", () => {
    expect(tourRegistry["ai-settings"].contexts).toEqual(["settings"]);
    expect(tourRegistry["ai-settings"].priority).toBeGreaterThan(
      tourRegistry.settings.priority,
    );
    expect(tourRegistry["ai-settings"].steps[0].target).toBe(
      '[data-tour="ai-settings-tabs"]',
    );
  });

});

describe("tour registry copy", () => {
  it("resolves a label and every step title and content for every tour", () => {
    const tours = Object.values(tourRegistry) as readonly TourDefinition[];
    expect(tours).toHaveLength(TOUR_IDS.length);
    for (const tour of tours) {
      expect(TOUR_IDS).toContain(tour.id);
      const label = resolveTourText(tour.label);
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toContain("onboarding.");
      expect(tour.steps.length).toBeGreaterThan(0);
      for (const step of tour.steps) {
        const title = resolveTourText(step.title);
        const content = resolveTourText(step.content);
        expect(title.length, `${tour.id}/${step.id} title`).toBeGreaterThan(0);
        expect(content.length, `${tour.id}/${step.id} content`).toBeGreaterThan(0);
        expect(title).not.toContain("onboarding.");
        expect(content).not.toContain("onboarding.");
      }
    }
  });

  it("gives every step a unique id inside its tour", () => {
    for (const tour of Object.values(tourRegistry) as readonly TourDefinition[]) {
      const ids = tour.steps.map((step) => step.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("resolves plain string text through the same helper", () => {
    expect(resolveTourText("plain")).toBe("plain");
    expect(resolveTourText(() => "thunk")).toBe("thunk");
  });

  it("makes every tour available and keeps the AI ones behind the switch", () => {
    expect(AVAILABLE_TOUR_IDS).toEqual(["home", "workspace", "settings", "ai-settings", "ai"]);
    expect(AVAILABLE_TOUR_IDS.map((id) => resolveTourText(tourRegistry[id].label))).toEqual([
      "Getting started",
      "Your workspace",
      "Settings",
      "AI settings",
      "Agent panel",
    ]);
    expect(TOUR_IDS.filter(isTourAvailable)).toEqual(AVAILABLE_TOUR_IDS);
    expect(isTourAvailable("ai")).toBe(true);
    expect(isTourAvailable("research")).toBe(false);
    expect(toursForContext("home", true).map((tour) => tour.id)).toEqual(["home"]);
    expect(toursForContext("project", true).map((tour) => tour.id)).toEqual(["workspace"]);
    expect(toursForContext("settings", true).map((tour) => tour.id)).toEqual([
      "settings",
      "ai-settings",
    ]);
    expect(toursForContext("settings", false).map((tour) => tour.id)).toEqual(["settings"]);
    expect(toursForContext("ai", true).map((tour) => tour.id)).toEqual(["ai"]);
    expect(toursForContext("ai", false)).toEqual([]);
    expect(toursForContext("project", false).map((tour) => tour.id)).toEqual(["workspace"]);
  });

  it("starts the settings tours only on request", () => {
    const tours = Object.fromEntries(
      (Object.values(tourRegistry) as readonly TourDefinition[]).map((tour) => [tour.id, tour]),
    );
    expect(tours.settings.autoStart).toBe(false);
    expect(tours["ai-settings"].autoStart).toBe(false);
    expect(tours.home.autoStart).toBeUndefined();
    expect(tours.workspace.autoStart).toBeUndefined();
    expect(tours.ai.autoStart).toBeUndefined();
  });

  it("marks the tours and steps that describe AI surfaces", () => {
    expect(AI_TOUR_IDS).toEqual(["ai-settings", "ai"]);
    expect(TOUR_IDS.filter(tourNeedsAi)).toEqual(["ai-settings", "ai"]);
    const aiSteps = Object.values(tourRegistry)
      .flatMap((tour) => tour.steps as readonly TourStepDefinition[])
      .filter((step) => step.requiresAi === true)
      .map((step) => step.id);
    expect(aiSteps).toEqual([
      "workspace-assistant",
      "settings-ai",
      "settings-cli-agents",
      "settings-mcp",
    ]);
  });

  it("reports the schema version the coordinator persists against", () => {
    expect(TOUR_SCHEMA_VERSION).toBeGreaterThan(0);
  });
});
