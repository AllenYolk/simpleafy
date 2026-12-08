// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OLEAFLY_UPSTREAM_URL } from "@/lib/cite-oleafly";
import { useSettingsStore } from "@/store/settings";
import { useSnippetStore } from "@/features/snippets/store";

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
  });

  it("shows Simpleafy info, repo resources, citation, and Oleafly upstream acknowledgment without Oleafly branding or community placeholders", async () => {
    render(<SettingsModal />);

    const aboutHeading = await screen.findByRole("heading", { name: "Simpleafy" });
    const aboutSection = screen.getByTestId("about-oleafly-section");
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
    expect(screen.queryByText("@OleaflyHQ")).toBeNull();

    const resourcesGrid = screen.getByTestId("help-resources-grid");
    expect(resourcesGrid).toHaveClass("grid", "sm:grid-cols-2");

    const citeCard = screen.getByTestId("cite-oleafly-card");
    const ackCard = screen.getByTestId("upstream-acknowledgment");
    expect(
      screen.getByText("Resources").compareDocumentPosition(citeCard) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(citeCard).queryByTestId("upstream-acknowledgment")).toBeNull();
    expect(
      citeCard.compareDocumentPosition(ackCard) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(citeCard.parentElement).toBe(ackCard.parentElement);
    expect(ackCard.parentElement?.lastElementChild).toBe(ackCard);
    expect(ackCard).toHaveTextContent("hard fork of Oleafly (AGPL-3.0-or-later)");

    fireEvent.click(within(aboutSection).getByRole("button", { name: "Star and explore on GitHub" }));
    await waitFor(() => {
      expect(mocks.open).toHaveBeenCalledWith("https://github.com/AllenYolk/simpleafy");
    });

    fireEvent.click(within(ackCard).getByRole("button", { name: "Oleafly on GitHub" }));
    await waitFor(() => {
      expect(mocks.open).toHaveBeenCalledWith(OLEAFLY_UPSTREAM_URL);
    });
  });

  it("pins only source and docs icon buttons under the navigation", async () => {
    render(<SettingsModal />);

    const footer = await screen.findByTestId("settings-footer-links");
    const navigation = screen.getByRole("navigation", { name: "Settings sections" });
    expect(navigation).toContainElement(footer);
    expect(screen.getByTestId("settings-section-scroll")).not.toContainElement(footer);
    expect(footer).toHaveTextContent(/^$/);

    const links: [string, string][] = [
      ["View source", "https://github.com/AllenYolk/simpleafy"],
      ["Documentation", "https://github.com/AllenYolk/simpleafy"],
    ];
    expect(within(footer).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      ...links.map(([label]) => label),
    ]);
    expect(footer).toHaveClass("flex", "justify-between");
    expect(footer.querySelectorAll("span[aria-hidden].w-px")).toHaveLength(1);
    for (const [label, url] of links) {
      mocks.open.mockClear();
      fireEvent.click(within(footer).getByRole("button", { name: label }));
      await waitFor(() => expect(mocks.open).toHaveBeenCalledWith(url));
    }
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

  it("lists Snippets between Dictionary and Data Storage and opens its section", async () => {
    useSnippetStore.setState({ status: "ready" });
    render(<SettingsModal />);
    const ids = [...screen.getByTestId("settings-section-scroll").querySelectorAll("[data-testid^='settings-section-']")].map(
      (item) => item.getAttribute("data-testid"),
    );
    const at = ids.indexOf("settings-section-snippets");
    expect(ids.slice(at - 1, at + 2)).toEqual(["settings-section-dictionary", "settings-section-snippets", "settings-section-data"]);
    fireEvent.click(screen.getByTestId("settings-section-snippets"));
    expect(await screen.findByTestId("snippets-settings")).toBeInTheDocument();
    useSnippetStore.setState({ status: "idle" });
  });

  it("does not list MCP as a top-level settings section", () => {
    render(<SettingsModal />);

    const navigation = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(navigation).queryByRole("button", { name: "MCP" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-section-mcp")).not.toBeInTheDocument();
  });

});