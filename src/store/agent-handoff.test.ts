// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { useAgentHandoffStore } from "./agent-handoff";

describe("agent handoff", () => {
  beforeEach(() => {
    localStorage.clear();
    useAgentHandoffStore.setState({
      pendingPrompt: null,
      autoSend: false,
      pendingImages: [],
      pendingContext: [],
      target: "acp",
    });
  });

  it("always hands the prompt to the CLI assistant", () => {
    useAgentHandoffStore.getState().handoff("Fix the compile error", { autoSend: true });

    expect(useAgentHandoffStore.getState()).toMatchObject({
      pendingPrompt: "Fix the compile error",
      autoSend: true,
      target: "acp",
    });
  });

  it("keeps a hand-off that carries images on the CLI assistant", () => {
    useAgentHandoffStore.getState().handoff("Draw a figure", { images: ["data:image/png;base64,AA"] });

    expect(useAgentHandoffStore.getState().target).toBe("acp");
    expect(useAgentHandoffStore.getState().pendingImages).toEqual(["data:image/png;base64,AA"]);
  });

  it("gives the waiting hand-off to the assistant once and clears it", () => {
    useAgentHandoffStore.getState().handoff("Fix the compile error", { autoSend: false });

    const handoff = useAgentHandoffStore.getState().consume();
    expect(handoff).toMatchObject({ prompt: "Fix the compile error", autoSend: false });
    expect(useAgentHandoffStore.getState().pendingPrompt).toBeNull();
    expect(useAgentHandoffStore.getState().consume()).toBeNull();
  });
});
