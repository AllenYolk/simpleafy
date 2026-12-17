// @vitest-environment jsdom

import { invoke } from "@tauri-apps/api/core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import type { AppConfig } from "@/lib/tauri";
import { useAiGateStore } from "@/store/ai-gate";
import { useSettingsStore } from "@/store/settings";
import { IntegrationsSection } from "./IntegrationsSection";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@/lib/mcp-bridge", () => ({
  refreshMcpRegistry: vi.fn(),
  revokeMcpBridgeCalls: vi.fn(),
}));
vi.mock("@/components/settings/OverleafSection", () => ({
  OverleafSection: () => <div data-testid="overleaf-settings-stub" />,
}));
vi.mock("@/components/settings/ZoteroSection", () => ({
  ZoteroSection: () => <div data-testid="zotero-settings-stub" />,
}));
vi.mock("@/components/settings/cloud/CloudSyncSection", () => ({
  CloudSyncSection: () => <div data-testid="cloud-sync-settings-stub" />,
}));

const mockInvoke = vi.mocked(invoke);

beforeEach(() => {
  useSettingsStore.setState({ settingsScrollTarget: null, settingsOpen: true });
  useAiGateStore.setState({ disabled: false, loaded: false });
  Element.prototype.scrollIntoView = vi.fn();
  mockInvoke.mockReset().mockImplementation(async (command) => {
    if (command === "get_config") {
      return {
        mcp_enabled: false,
        mcp_port: 5323,
        mcp_read_only: false,
        mcp_approval_policy: "ask",
      } as unknown as AppConfig;
    }
    if (command === "mcp_status") {
      return { running: false, port: null, url: null, enabled: false };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
});

describe("IntegrationsSection", () => {
  it("switches between every integration", async () => {
    const user = userEvent.setup();
    render(<IntegrationsSection />);
    expect(screen.getByTestId("overleaf-settings-stub")).toBeInTheDocument();
    expect(screen.getByTestId("integrations-tab-overleaf")).toHaveAttribute("aria-selected", "true");

    expect(screen.queryByTestId("integrations-tab-alphaxiv")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Zotero" }));
    expect(screen.getByTestId("zotero-settings-stub")).toBeInTheDocument();
    expect(screen.queryByTestId("integrations-tab-citation-search")).toBeNull();
    expect(screen.queryByTestId("integrations-tab-web-search")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Simpleafy MCP" }));
    expect(
      await screen.findByRole("heading", { name: enSettings.mcp.section.title }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: enSettings.mcp.section.enable.ariaLabel }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Cloud Sync" }));
    expect(screen.getByTestId("cloud-sync-settings-stub")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Overleaf" }));
    await user.click(screen.getByRole("tab", { name: "Simpleafy MCP" }));
    expect(
      mockInvoke.mock.calls.filter(([command]) => command === "get_config"),
    ).toHaveLength(1);
  });

  it("turns off online verification at the backend", async () => {
    const user = userEvent.setup();
    mockInvoke.mockImplementation(async (command) => {
      if (command === "get_config") return { citation_verification_online: true } as AppConfig;
      if (command === "set_citation_verification_online") return;
      throw new Error(`Unexpected command: ${command}`);
    });
    render(<IntegrationsSection />);
    await user.click(screen.getByRole("tab", { name: "Bibliography" }));
    const toggle = await screen.findByRole("switch", { name: "Verify bibliography entries online" });
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
    await user.click(toggle);
    expect(mockInvoke).toHaveBeenCalledWith("set_citation_verification_online", { enabled: false });
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("scrolls the integration tabs inside their own strip", () => {
    render(<IntegrationsSection />);
    const strip = screen.getByRole("tablist");
    expect(strip).toHaveClass("w-fit", "max-w-full", "overflow-x-auto", "no-scrollbar");
    expect(strip).not.toHaveClass("inline-flex");
  });

  it("honors and clears settings deep links", async () => {
    useSettingsStore.setState({ settingsScrollTarget: "zotero" });
    const { rerender } = render(<IntegrationsSection />);
    expect(screen.getByTestId("zotero-settings-stub")).toBeInTheDocument();
    expect(useSettingsStore.getState().settingsScrollTarget).toBeNull();

    useSettingsStore.setState({ settingsScrollTarget: "simpleafy-mcp" });
    rerender(<IntegrationsSection />);
    expect(screen.getByRole("tab", { name: "Simpleafy MCP" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(useSettingsStore.getState().settingsScrollTarget).toBeNull();
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: enSettings.mcp.section.title }),
      ).toBeInTheDocument();
    });

    useSettingsStore.setState({ settingsScrollTarget: "cloud" });
    rerender(<IntegrationsSection />);
    expect(screen.getByTestId("integrations-tab-cloud")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("cloud-sync-settings-stub")).toBeInTheDocument();
    expect(useSettingsStore.getState().settingsScrollTarget).toBeNull();
  });

  it("leaves a link set while Settings closes for the next time it opens", () => {
    const { rerender } = render(<IntegrationsSection />);
    useSettingsStore.setState({ settingsOpen: false, settingsScrollTarget: "zotero" });
    rerender(<IntegrationsSection />);
    expect(useSettingsStore.getState().settingsScrollTarget).toBe("zotero");
    expect(screen.getByTestId("integrations-tab-zotero")).toHaveAttribute("aria-selected", "false");

    useSettingsStore.setState({ settingsOpen: true });
    rerender(<IntegrationsSection />);
    expect(screen.getByTestId("integrations-tab-zotero")).toHaveAttribute("aria-selected", "true");
    expect(useSettingsStore.getState().settingsScrollTarget).toBeNull();
  });

  it("offers no Simpleafy MCP tab and drops a link to it while AI is turned off", () => {
    useAiGateStore.setState({ disabled: true, loaded: true });
    useSettingsStore.setState({ settingsScrollTarget: "simpleafy-mcp" });

    render(<IntegrationsSection />);

    expect(screen.queryByRole("tab", { name: "Simpleafy MCP" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("integrations-tab-simpleafy-mcp")).not.toBeInTheDocument();
    expect(useSettingsStore.getState().settingsScrollTarget).toBeNull();
  });

  it("leaves a remembered Simpleafy MCP tab once AI is turned off", () => {
    useSettingsStore.setState({ settingsInitialSection: null });
    useSettingsStore.getState().rememberSettingsTab("integrations", "simpleafy-mcp");
    const { rerender } = render(<IntegrationsSection />);
    expect(screen.getByTestId("integrations-tab-simpleafy-mcp")).toHaveAttribute(
      "aria-selected",
      "true",
    );

    useAiGateStore.setState({ disabled: true, loaded: true });
    rerender(<IntegrationsSection />);

    expect(screen.queryByTestId("integrations-tab-simpleafy-mcp")).not.toBeInTheDocument();
    expect(screen.getByTestId("integrations-tab-overleaf")).toHaveAttribute("aria-selected", "true");
  });
});
