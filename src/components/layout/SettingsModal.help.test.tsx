// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { UPSTREAM_REPOSITORY_URL } from "@/lib/upstream";
import { useSettingsStore } from "@/store/settings";

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  appVersion: vi.fn(),
  libraryRoot: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-shell", () => ({ open: mocks.open }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false }));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  appVersion: mocks.appVersion,
  libraryRoot: mocks.libraryRoot,
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({
    preference: "dark",
    theme: "dark",
    setPreference: vi.fn(),
    toggleTheme: vi.fn(),
  }),
}));

import { SettingsModal } from "./SettingsModal";
import { useAiGateStore } from "@/store/ai-gate";

describe("Settings Help & About", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.open.mockResolvedValue(undefined);
    mocks.appVersion.mockResolvedValue("0.3.6");
    mocks.libraryRoot.mockResolvedValue("");
    useSettingsStore.setState({
      settingsOpen: true,
      settingsInitialSection: "help",
    });
    useAiGateStore.setState({ disabled: false, loaded: true });
  });

  it("offers both settings tours on request and hides the AI one while AI is off", async () => {
    const requests: unknown[] = [];
    const listener = (event: Event) => requests.push((event as CustomEvent).detail);
    window.addEventListener("simpleafy:start-tour", listener);
    try {
      render(<SettingsModal />);

      fireEvent.click(await screen.findByRole("button", { name: "Take the settings tour" }));
      fireEvent.click(screen.getByRole("button", { name: "Take the AI settings tour" }));

      expect(requests).toEqual(["settings", "ai-settings"]);

      useAiGateStore.setState({ disabled: true, loaded: true });
      render(<SettingsModal />);

      expect(
        screen.getAllByRole("button", { name: "Take the settings tour" }),
      ).toHaveLength(2);
      expect(
        screen.queryByRole("button", { name: "Take the AI settings tour" }),
      ).toBeNull();
    } finally {
      window.removeEventListener("simpleafy:start-tour", listener);
    }
  });

  it("shows Simpleafy info, repo resources, citation, and Simpleafy upstream acknowledgment without Simpleafy branding or community placeholders", async () => {
    render(<SettingsModal />);

    const aboutHeading = await screen.findByRole("heading", { name: "Simpleafy" });
    const aboutSection = screen.getByTestId("about-simpleafy-section");
    expect(aboutSection).toHaveClass(
      "grid",
      "grid-cols-[minmax(0,1fr)_auto]",
      "rounded-lg",
      "border",
      "p-4",
    );
    expect(aboutSection).toContainElement(aboutHeading);
    expect(await within(aboutSection).findByText("v0.3.6")).toBeInTheDocument();
    expect(
      screen.getByText(/Write, compile, proofread, manage citations/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Simpleafy AI assistant mascot" })).toBeNull();
    expect(screen.queryByRole("note", { name: "Support Simpleafy" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Discord/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Follow releases and development/ })).toBeNull();
    expect(screen.queryByText("@SimpleafyHQ")).toBeNull();

    const resourcesGrid = screen.getByTestId("help-resources-grid");
    expect(resourcesGrid).toHaveClass("grid", "sm:grid-cols-2");

    expect(screen.queryByTestId("cite-simpleafy-card")).toBeNull();
    const ackCard = screen.getByTestId("upstream-acknowledgment");
    expect(
      screen.getByText("Resources").compareDocumentPosition(ackCard) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(ackCard.parentElement?.lastElementChild).toBe(ackCard);
    expect(ackCard).toHaveTextContent(enSettings.cite.acknowledgment.description);

    fireEvent.click(within(aboutSection).getByRole("button", { name: "Star and explore on GitHub" }));
    await waitFor(() => {
      expect(mocks.open).toHaveBeenCalledWith("https://github.com/AllenYolk/simpleafy");
    });

    fireEvent.click(within(ackCard).getByRole("button", { name: enSettings.cite.acknowledgment.link }));
    await waitFor(() => {
      expect(mocks.open).toHaveBeenCalledWith(UPSTREAM_REPOSITORY_URL);
    });
  });

  it("does not render duplicate external link icons in a sidebar footer", async () => {
    render(<SettingsModal />);

    await screen.findByRole("heading", { name: "Simpleafy" });
    expect(screen.queryByTestId("settings-footer")).toBeNull();
    expect(screen.queryByTestId("settings-footer-links")).toBeNull();
    expect(screen.queryByTestId("settings-footer-github")).toBeNull();
    expect(screen.queryByTestId("settings-footer-docs")).toBeNull();
  });

  it("marks the active section with a border, not a shadow", () => {
    render(<SettingsModal />);

    const active = screen.getByTestId("settings-section-help");
    expect(active).toHaveAttribute("aria-current", "page");
    expect(active).toHaveClass("border", "border-border", "bg-background");
    expect(active.className).not.toMatch(/(^|\s)shadow/);
    expect(screen.getByTestId("settings-section-appearance")).toHaveClass("border", "border-transparent");
  });

  it("keeps the settings section list scrollable at larger app font sizes", () => {
    useSettingsStore.setState({
      settingsOpen: true,
      settingsInitialSection: "appearance",
      appFontSize: 20,
    });

    render(<SettingsModal />);

    const sectionList = screen.getByTestId("settings-section-scroll");
    expect(sectionList).toHaveClass("min-h-0", "flex-1", "overflow-y-auto");
    expect(screen.queryByTestId("settings-toggle-advanced")).toBeNull();
    expect(screen.getByTestId("settings-section-dictionary")).toBeInTheDocument();
    expect(screen.getByTestId("settings-section-engine")).toBeInTheDocument();
  });

  it("uses the responsive Settings layout with a width and height floor", () => {
    render(<SettingsModal />);

    expect(screen.getByRole("dialog", { name: "Settings" })).toHaveClass(
      "w-[min(1180px,94vw)]",
      "min-w-[min(640px,94vw)]",
      "[--settings-height:min(900px,88vh)]",
      "h-(--settings-height)",
      "min-h-[min(540px,88vh)]",
    );
  });

  it("opens each section at the top instead of the previous section's scroll position", () => {
    render(<SettingsModal />);
    const body = screen.getByTestId("settings-body");
    let scrollTop = 0;
    Object.defineProperty(body, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    body.scrollTop = 640;

    fireEvent.click(screen.getByTestId("settings-section-dictionary"));

    expect(body.scrollTop).toBe(0);
  });

  it("lists Data Storage directly after Dictionary without a Snippets section", () => {
    render(<SettingsModal />);
    const ids = [...screen.getByTestId("settings-section-scroll").querySelectorAll("[data-testid^='settings-section-']")].map(
      (item) => item.getAttribute("data-testid"),
    );
    const at = ids.indexOf("settings-section-dictionary");
    expect(ids.slice(at, at + 2)).toEqual(["settings-section-dictionary", "settings-section-data"]);
    expect(screen.queryByTestId("settings-section-snippets")).not.toBeInTheDocument();
  });

  it("does not show the settings file card in General", () => {
    useSettingsStore.setState({ settingsInitialSection: "general" });
    render(<SettingsModal />);

    expect(screen.getByTestId("settings-section-general")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText("Application Settings")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-file-card")).not.toBeInTheDocument();
  });

  it("does not list MCP as a top-level settings section", () => {
    render(<SettingsModal />);

    const navigation = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(navigation).queryByRole("button", { name: "MCP" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-section-mcp")).not.toBeInTheDocument();
  });

  it("says that Simpleafy does not update itself and where each kind of project lives", async () => {
    render(<SettingsModal />);

    expect(
      await screen.findByRole("heading", { name: enShell.settings.help.dataTitle }),
    ).toBeInTheDocument();
    const note = screen.getByText(enShell.settings.help.dataNote);
    expect(note).toHaveTextContent("Library projects and all checkpoints stay in ~/.simpleafy");
    expect(note).toHaveTextContent("Folders opened in place stay where they are");
    expect(note).toHaveTextContent("Nothing backs them up automatically");
  });

});