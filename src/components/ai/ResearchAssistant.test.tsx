// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ResearchAssistant } from "./ResearchAssistant";
import { useAgentHandoffStore } from "@/store/agent-handoff";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";

vi.mock("@/components/ai/acp/AcpWorkspaceAssistant", () => ({
  AcpWorkspaceAssistant: () => <div data-testid="acp-assistant" />,
}));



describe("ResearchAssistant shell", () => {
  beforeEach(() => {
    cleanup();
    useAgentHandoffStore.setState({
      pendingPrompt: null,
      autoSend: false,
      pendingImages: [],
      pendingContext: [],
      target: "acp",
    });
    useFilesStore.setState({ projectId: "project-1" });
    useSettingsStore.setState({ chatFloating: false });
  });

  it("opens straight on the CLI agent, keeping only new, history, float and hide in the header", async () => {
    render(<ResearchAssistant />);

    expect(await screen.findByTestId("acp-assistant")).toBeTruthy();
    const header = screen.getByTestId("acp-assistant-header");
    expect(header.querySelector('[aria-label="Assistant runtime"]')).toBeNull();
    for (const name of ["New conversation", "Saved conversations"]) {
      expect(header.querySelector(`[aria-label="${name}"]`), name).not.toBeNull();
    }
    expect(header.querySelector('[data-testid="ai-chat-float"]')).not.toBeNull();
    expect(header.querySelector('[aria-label="Agent setup"]')).toBeNull();
    expect(header.querySelector('[aria-label="Usage report"]')).toBeNull();
  });

  it("floats the assistant from the CLI row", () => {
    render(<ResearchAssistant />);

    fireEvent.click(screen.getByTestId("ai-chat-float"));
    expect(useSettingsStore.getState().chatFloating).toBe(true);
    expect(screen.queryByTestId("ai-chat-float")).toBeNull();
  });

  it("asks for a project before offering a CLI agent", () => {
    useFilesStore.setState({ projectId: null });
    render(<ResearchAssistant />);

    expect(screen.getByText("Open a project to work with a CLI agent.")).toBeTruthy();
    expect(screen.getByTestId("acp-assistant-header")).toBeTruthy();
    expect(screen.getByTestId("ai-chat-float")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Agent setup" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Usage report" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New conversation" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Saved conversations" })).toBeNull();
  });
});
