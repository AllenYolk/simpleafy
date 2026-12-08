// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatPanel } from "./ChatPanel";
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

  it("opens straight on the CLI agent, keeping only the menu and hide in the header without float", async () => {
    render(<ResearchAssistant />);

    expect(await screen.findByTestId("acp-assistant")).toBeTruthy();
    const header = screen.getByTestId("acp-assistant-header");
    expect(header.querySelector('[aria-label="Assistant runtime"]')).toBeNull();
    expect(header.querySelector('[data-testid="acp-session-menu"]')).not.toBeNull();
    expect(header.querySelector('[data-testid="acp-new-conversation"]')).toBeNull();
    expect(header.querySelector('[data-testid="acp-history-picker"]')).toBeNull();
    expect(header.querySelector('[data-testid="ai-chat-float"]')).toBeNull();
    expect(header.querySelector('[aria-label="Agent setup"]')).toBeNull();
    expect(header.querySelector('[aria-label="Usage report"]')).toBeNull();
  });

  it("renders the docked assistant in ChatPanel even when legacy chatFloating is set", async () => {
    useSettingsStore.setState({ chatFloating: true });
    render(<ChatPanel />);

    expect(await screen.findByTestId("acp-assistant")).toBeTruthy();
    expect(screen.queryByTestId("ai-chat-float")).toBeNull();
    expect(useSettingsStore.getState().chatFloating).toBe(true);
  });

  it("asks for a project before offering a CLI agent", () => {
    useFilesStore.setState({ projectId: null });
    render(<ResearchAssistant />);

    expect(screen.getByText("Open a project to work with a CLI agent.")).toBeTruthy();
    expect(screen.getByTestId("acp-assistant-header")).toBeTruthy();
    expect(screen.queryByTestId("ai-chat-float")).toBeNull();
    expect(screen.queryByRole("button", { name: "Agent setup" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Usage report" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New conversation" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Saved conversations" })).toBeNull();
  });
});
