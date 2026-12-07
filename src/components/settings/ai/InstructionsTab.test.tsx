// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ setConfig: vi.fn() }));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  setConfig: mocks.setConfig,
}));

import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import type { AppConfig } from "@/lib/tauri";
import { InstructionsTab, type InstructionsTabProps } from "./InstructionsTab";

const instructions = enSettings.ai.instructions;

const cfg = {
  ai_provider: "openai",
  ai_model: "gpt-4o-mini",
  ai_system_prompt: "",
  ai_pdf_capture: true,
  ai_keys: {},
  ai_provider_models: {},
  ai_custom_providers: [],
} as unknown as AppConfig;

function baseProps(overrides: Partial<InstructionsTabProps> = {}): InstructionsTabProps {
  return {
    cfg,
    configLoaded: true,
    savedKeys: {},
    persist: vi.fn().mockResolvedValue(undefined),
    sysPrompt: "",
    setSysPrompt: vi.fn(),
    sysPromptSaved: false,
    saveSystemPrompt: vi.fn().mockResolvedValue(undefined),
    setMsg: vi.fn(),
    ...overrides,
  };
}

function renderTab(overrides: Partial<InstructionsTabProps> = {}) {
  const props = baseProps(overrides);
  render(<InstructionsTab {...props} />);
  return props;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.setConfig.mockResolvedValue(undefined);
});

describe("InstructionsTab", () => {
  it("always lists the AI completion model under the default writing model", () => {
    render(<InstructionsTab {...baseProps()} />);
    const completion = screen.getByTestId("settings-ai-completion-model");
    expect(completion).toHaveTextContent(instructions.completionModel.title);
    expect(screen.getByTestId("ai-default-model").compareDocumentPosition(completion)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("explains each section and disables the model picker with no configured provider", () => {
    renderTab();

    expect(screen.getByText(instructions.defaultModel.title)).toBeInTheDocument();
    expect(screen.getByText(instructions.defaultModel.description)).toBeInTheDocument();
    expect(screen.getByText(instructions.custom.title)).toBeInTheDocument();
    expect(screen.getByText(instructions.custom.description)).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(instructions.custom.placeholder),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: instructions.save }),
    ).toBeDisabled();
    expect(screen.queryByText(instructions.saved)).not.toBeInTheDocument();
  });

  it("saves edited instructions and confirms the save", async () => {
    const user = userEvent.setup();
    const setSysPrompt = vi.fn();
    const saveSystemPrompt = vi.fn().mockResolvedValue(undefined);
    renderTab({
      sysPrompt: "Write in British English.",
      sysPromptSaved: true,
      setSysPrompt,
      saveSystemPrompt,
    });

    expect(screen.getByText(instructions.saved)).toBeInTheDocument();
    await user.type(
      screen.getByPlaceholderText(instructions.custom.placeholder),
      "!",
    );
    expect(setSysPrompt).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: instructions.save }));
    expect(saveSystemPrompt).toHaveBeenCalled();
  });

  it("offers the models of a provider that has a saved key", () => {
    renderTab({
      savedKeys: { openai: "sk-live" },
      cfg: {
        ...cfg,
        ai_provider_models: {
          openai: [{ id: "gpt-4o-mini", name: "GPT-4o mini", enabled: true }],
        },
      } as unknown as AppConfig,
    });

    expect(screen.getByTestId("ai-default-model")).toBeInTheDocument();
  });
});
