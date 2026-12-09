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
import { McpToolsSettings, type McpToolsSettingsProps } from "./McpToolsSettings";

const instructions = enSettings.ai.cliAgents;

const cfg = {
  ai_provider: "openai",
  ai_model: "gpt-4o-mini",
  ai_system_prompt: "",
  ai_pdf_capture: true,
  ai_keys: {},
  ai_provider_models: {},
  ai_custom_providers: [],
} as unknown as AppConfig;

function baseProps(overrides: Partial<McpToolsSettingsProps> = {}): McpToolsSettingsProps {
  return {
    cfg,
    configLoaded: true,
    persist: vi.fn().mockResolvedValue(undefined),
    setMsg: vi.fn(),
    ...overrides,
  };
}

function renderTab(overrides: Partial<McpToolsSettingsProps> = {}) {
  const props = baseProps(overrides);
  render(<McpToolsSettings {...props} />);
  return props;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.setConfig.mockResolvedValue(undefined);
});

describe("McpToolsSettings", () => {
  it("saves the PDF capture switch through the merging save", async () => {
    const user = userEvent.setup();
    localStorage.removeItem("simpleafy:ai_pdf_capture");
    const props = renderTab();

    const checkbox = screen.getByRole("checkbox", {
      name: new RegExp(instructions.pdfCapture.label),
    });
    expect(checkbox).toBeChecked();

    await user.click(checkbox);
    expect(props.persist).toHaveBeenCalledWith({ ...cfg, ai_pdf_capture: false });
    expect(mocks.setConfig).not.toHaveBeenCalled();
    expect(localStorage.getItem("simpleafy:ai_pdf_capture")).toBe("0");
  });

  it("reports a save that fails and leaves the PDF mirror alone", async () => {
    const user = userEvent.setup();
    const setMsg = vi.fn();
    localStorage.setItem("simpleafy:ai_pdf_capture", "1");
    renderTab({ setMsg, persist: vi.fn().mockRejectedValue(new Error("disk full")) });

    await user.click(
      screen.getByRole("checkbox", {
        name: new RegExp(instructions.pdfCapture.label),
      }),
    );
    expect(setMsg).toHaveBeenCalledWith({ ok: false, text: "disk full" });
    expect(localStorage.getItem("simpleafy:ai_pdf_capture")).toBe("1");
    expect(screen.getByRole("checkbox", { name: new RegExp(instructions.pdfCapture.label) })).toBeChecked();
  });

  it("disables PDF capture until stored config has loaded", async () => {
    const user = userEvent.setup();
    const props = renderTab({ configLoaded: false });

    const pdf = screen.getByRole("checkbox", { name: new RegExp(instructions.pdfCapture.label) });
    expect(pdf).toBeDisabled();
    await user.click(pdf);
    expect(props.persist).not.toHaveBeenCalled();
  });

  it("reveals the tool table on request", async () => {
    const user = userEvent.setup();
    renderTab();

    const toggle = screen.getByRole("button", { name: instructions.tools.title });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("ai-tools-table")).not.toBeInTheDocument();

    await user.click(toggle);
    expect(screen.getByText(instructions.tools.description)).toBeInTheDocument();
    expect(screen.getByTestId("ai-tools-table")).toBeInTheDocument();
  });

});
