// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantShellHeader } from "@/components/ai/AssistantShellHeader";
import { AssistantShellAcpIdentity } from "@/components/ai/AssistantShellAcpActions";
import { AcpComposer } from "./AcpComposer";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useSettingsStore } from "@/store/settings";
import { ThemeProvider } from "@/lib/theme";

vi.mock("@/lib/skills", () => ({
  useSkills: () => ({ data: [] }),
  isSkillAvailable: () => true,
}));

beforeEach(() => {
  useSettingsStore.setState({ assistantOpen: true });
  useAcpSessionsStore.setState({
    catalog: [
      {
        definition: { id: "pi", name: "Pi", command: "pi" },
        availability: "ready",
      } as never,
    ],
    activeByProject: { p1: "s1" },
    sessions: {
      s1: {
        id: "s1",
        projectId: "p1",
        agentId: "pi",
        title: "Tighten method proof",
        status: "ready",
        createdAt: 1,
        updatedAt: 1,
        capabilities: {},
        availableCommands: [],
        availableModels: [],
      } as never,
    },
    composers: {
      p1: { agentId: "pi" } as never,
    },
  });
});

describe("Agent panel card Direction A redesign (#225)", () => {
  it("renders a 36px card header with 7px signal dot, agent name, truncated session title, and 26px hide button", () => {
    render(
      <ThemeProvider>
        <AssistantShellHeader
          data-testid="acp-assistant-header"
          leading={<AssistantShellAcpIdentity projectId="p1" />}
        />
      </ThemeProvider>,
    );
    const header = screen.getByTestId("acp-assistant-header");
    expect(header).toHaveClass("h-[36px]", "bg-[var(--surface-card)]");
    expect(screen.getByTestId("agent-status-dot")).toHaveClass("size-[7px]", "bg-[var(--signal)]");
    const identity = screen.getByTestId("agent-header-identity");
    expect(identity).toHaveTextContent("Pi");
    expect(identity).toHaveTextContent("Tighten method proof");
    expect(screen.getByTestId("assistant-hide")).toHaveClass("size-[26px]", "rounded-[6px]");
  });

  it("embeds AcpScopeBar inside the rounded composer shell while keeping the ai-composer container-query ancestor intact", () => {
    render(
      <ThemeProvider>
        <AcpComposer
          projectId="p1"
          session={undefined}
          agent={undefined}
          agentId="pi"
          onStart={vi.fn()}
          onSend={vi.fn()}
          onError={vi.fn()}
          leftControls={null}
        />
      </ThemeProvider>,
    );
    const shell = screen.getByTestId("chat-composer-shell");
    expect(shell).toHaveClass(
      "rounded-[10px]",
      "bg-[var(--composer-surface)]",
      "focus-within:border-[rgba(15,23,42,0.22)]",
      "dark:focus-within:border-[rgba(255,255,255,0.22)]",
    );
    const scopeBar = screen.getByTestId("acp-scope-bar");
    expect(shell).toContainElement(scopeBar);

    const controls = screen.getByTestId("acp-composer-controls");
    expect(shell).toContainElement(controls);
    expect(controls).toHaveClass("[container-name:ai-composer]", "[container-type:inline-size]");

    // Regression: ComposerHighlight overlay and Textarea must share identical font size, line height, and padding,
    // while the inner textarea suppresses native outline / focus rings so focus feedback stays on the outer shell (#240).
    const highlight = screen.getByTestId("ai-composer-highlight");
    const textarea = screen.getByRole("combobox");
    for (const cls of ["px-[2px]", "py-[1px]", "text-[0.75rem]", "leading-[1.4]"]) {
      expect(highlight).toHaveClass(cls);
      expect(textarea).toHaveClass(cls);
    }
    expect(textarea).toHaveClass(
      "border-0",
      "outline-none",
      "ring-0",
      "shadow-none",
      "focus-visible:outline-none",
      "focus-visible:ring-0",
      "focus-visible:shadow-none",
    );
  });
});
