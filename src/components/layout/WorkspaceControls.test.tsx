// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  SidebarCollapseToggle,
  SidebarViews,
  WorkspaceDockControls,
} from "@/components/layout/WorkspaceControls";
import { tourRegistry } from "@/lib/tours/registry";
import { useAiGateStore } from "@/store/ai-gate";
import { useSettingsStore } from "@/store/settings";
import { useFilesStore } from "@/store/files";
import { useGitStatusStore } from "@/store/git-status";
import { useShortcutStore } from "@/store/shortcuts";
import { i18n } from "@/i18n";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { ThemeProvider } from "@/lib/theme";
import { TOOLBAR_OVERFLOW } from "@/lib/use-toolbar-layout";
import { registerRailTabs } from "@/contributions/tabs";

registerRailTabs();

function openWorkspaceMenu(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
}

describe("WorkspaceControls", () => {
  beforeEach(() => {
    useSettingsStore.setState({
      terminalOpen: false,
      assistantOpen: false,
      showTree: true,
      railTab: "files",
    });
    useAiGateStore.setState({ disabled: false, loaded: false });
    useFilesStore.setState({ projectId: "proj-1" });
    useShortcutStore.getState().resetAll();
    localStorage.removeItem("simpleafy.theme");
  });
  afterEach(() => {
    useFilesStore.setState({ projectId: null });
  });

  it("lists the sidebar view switchers", () => {
    render(
      <ThemeProvider>
        <SidebarViews />
      </ThemeProvider>,
    );
    expect(
      screen.getByLabelText(enShell.rail.files).querySelector("svg.lucide-folder"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(enShell.rail.search)).toBeInTheDocument();
    expect(screen.getByLabelText(enShell.rail.sourceControl)).toBeInTheDocument();
  });

  it("toggles the sidebar from the collapse control", () => {
    render(
      <ThemeProvider>
        <SidebarCollapseToggle />
      </ThemeProvider>,
    );
    const toggle = screen.getByLabelText(enShell.dock.sidebar.hide);
    expect(toggle).toHaveAttribute("aria-keyshortcuts", "Control+B");
    fireEvent.click(toggle);
    expect(useSettingsStore.getState().showTree).toBe(false);
  });

  it("switches the active sidebar view and keeps the sidebar open", () => {
    render(
      <ThemeProvider>
        <SidebarViews />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByLabelText(enShell.rail.search));
    expect(useSettingsStore.getState().railTab).toBe("search");
    expect(useSettingsStore.getState().showTree).toBe(true);
  });

  it("keeps the sidebar open when the active view is clicked again", () => {
    render(
      <ThemeProvider>
        <SidebarViews />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByLabelText(enShell.rail.files));
    expect(useSettingsStore.getState().railTab).toBe("files");
    expect(useSettingsStore.getState().showTree).toBe(true);
  });

  it("keeps terminal, assistant, settings, and workspace menu visible while grouping secondary actions", () => {
    const fork = vi.fn();
    render(<ThemeProvider><WorkspaceDockControls onFork={fork} /></ThemeProvider>);
    fireEvent.click(screen.getByTestId("rail-terminal-toggle"));
    expect(useSettingsStore.getState().terminalOpen).toBe(true);
    fireEvent.click(screen.getByTestId("rail-assistant-toggle"));
    expect(useSettingsStore.getState().assistantOpen).toBe(true);
    expect(screen.getByTestId("open-settings")).toBeVisible();
    expect(screen.queryByTestId("theme-menu")).toBeNull();
    openWorkspaceMenu(screen.getByTestId("workspace-menu"));
    fireEvent.click(screen.getByRole("menuitem", { name: enShell.toolbar.forkProject }));
    expect(fork).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId("open-settings"));
    expect(useSettingsStore.getState().settingsOpen).toBe(true);
  });

  it("keeps terminal and AI visible at maximum overflow", () => {
    useSettingsStore.setState({ settingsOpen: false });
    render(<ThemeProvider><WorkspaceDockControls overflow={TOOLBAR_OVERFLOW.settings} /></ThemeProvider>);
    expect(screen.getByTestId("rail-assistant-toggle")).toBeVisible();
    expect(screen.getByRole("button", { name: enShell.regions.terminal })).toBeVisible();
    expect(screen.getByTestId("rail-terminal-toggle").closest("[inert]")).toBeNull();
    fireEvent.click(screen.getByTestId("rail-terminal-toggle"));
    expect(useSettingsStore.getState().terminalOpen).toBe(true);
    openWorkspaceMenu(screen.getByTestId("workspace-menu"));
    expect(screen.queryByRole("menuitem", { name: /terminal/ })).not.toBeInTheDocument();
  });

  it("opens More actions from a click without pointer events", () => {
    render(<ThemeProvider><WorkspaceDockControls overflow={TOOLBAR_OVERFLOW.settings} /></ThemeProvider>);
    fireEvent.click(screen.getByTestId("workspace-menu"));
    expect(screen.getByTestId("workspace-menu")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("open-settings")).toBeVisible();
  });

  it("omits the theme submenu from the workspace menu and moves settings into it on overflow", () => {
    useSettingsStore.setState({ settingsOpen: false });
    const { rerender } = render(<ThemeProvider><WorkspaceDockControls overflow={0} /></ThemeProvider>);
    expect(screen.getByRole("button", { name: enShell.dock.settings })).toBeVisible();
    expect(screen.getByRole("button", { name: enShell.toolbar.moreActions })).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Appearance:/ })).not.toBeInTheDocument();

    rerender(<ThemeProvider><WorkspaceDockControls overflow={TOOLBAR_OVERFLOW.settings} /></ThemeProvider>);
    expect(screen.queryByRole("button", { name: enShell.dock.settings })).not.toBeInTheDocument();
    openWorkspaceMenu(screen.getByTestId("workspace-menu"));
    expect(screen.queryByRole("menuitem", { name: /^Appearance:/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("theme-option-dark")).not.toBeInTheDocument();
    const settingsItem = screen.getByRole("menuitem", { name: enShell.dock.settings });
    expect(settingsItem).toHaveAttribute("aria-keyshortcuts", "Control+,");
    fireEvent.click(settingsItem);
    expect(useSettingsStore.getState().settingsOpen).toBe(true);
  });

  it("omits a trailing separator when workspace menu has only children", () => {
    render(
      <ThemeProvider>
        <WorkspaceDockControls overflow={0}>
          <DropdownMenuItem>{enShell.toolbar.versioning}</DropdownMenuItem>
        </WorkspaceDockControls>
      </ThemeProvider>,
    );
    openWorkspaceMenu(screen.getByTestId("workspace-menu"));
    expect(screen.getByRole("menuitem", { name: enShell.toolbar.versioning })).toBeVisible();
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  });

  it("names the terminal toggle plainly and exposes its live key", () => {
    render(<ThemeProvider><WorkspaceDockControls /></ThemeProvider>);
    const toggle = screen.getByTestId("rail-terminal-toggle");
    expect(toggle).toHaveAttribute("aria-label", enShell.regions.terminal);
    expect(toggle).toHaveAttribute("aria-keyshortcuts", "Control+`");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
  });

  it("opens settings from the toolbar itself", () => {
    useSettingsStore.setState({ settingsOpen: false });
    render(<ThemeProvider><WorkspaceDockControls overflow={0} /></ThemeProvider>);
    expect(screen.queryByTestId("rail-browser-toggle")).toBeNull();
    fireEvent.click(screen.getByTestId("open-settings"));

    expect(useSettingsStore.getState().settingsOpen).toBe(true);
  });

  it("leaves the MCP view once the server stops and reopens a hidden sidebar on a switch", () => {
    useSettingsStore.setState({ railTab: "mcp", showTree: false });
    render(
      <ThemeProvider>
        <SidebarViews />
      </ThemeProvider>,
    );
    expect(useSettingsStore.getState().railTab).toBe("files");

    fireEvent.click(screen.getByLabelText(enShell.rail.search));

    expect(useSettingsStore.getState().railTab).toBe("search");
    expect(useSettingsStore.getState().showTree).toBe(true);
  });

  it("keeps the workspace tour's Agent panel step on the toggle that opens the panel", () => {
    const step = tourRegistry.workspace.steps.find((candidate) => candidate.id === "workspace-assistant");
    expect(step?.requiresAi).toBe(true);
    const { rerender } = render(<ThemeProvider><WorkspaceDockControls /></ThemeProvider>);
    expect(document.querySelector(step?.target ?? "")).toBe(screen.getByTestId("rail-assistant-toggle"));

    useAiGateStore.setState({ disabled: true, loaded: true });
    rerender(<ThemeProvider><WorkspaceDockControls /></ThemeProvider>);
    expect(document.querySelector(step?.target ?? "")).toBeNull();
  });

  it("offers no agent panel button while AI is turned off", () => {
    useAiGateStore.setState({ disabled: true, loaded: true });

    render(
      <ThemeProvider>
        <WorkspaceDockControls />
      </ThemeProvider>,
    );

    expect(screen.queryByTestId("rail-assistant-toggle")).toBeNull();
    expect(screen.getByTestId("rail-terminal-toggle")).toBeVisible();
  });

  it("leaves the MCP view once AI is turned off", () => {
    useAiGateStore.setState({ disabled: true, loaded: true });
    useSettingsStore.setState({ railTab: "mcp" });

    render(
      <ThemeProvider>
        <SidebarViews />
      </ThemeProvider>,
    );

    expect(useSettingsStore.getState().railTab).toBe("files");
  });

  it("counts pending source control changes on its view switcher", () => {
    useGitStatusStore.setState({ count: 120 });
    const { rerender } = render(
      <ThemeProvider>
        <SidebarViews />
      </ThemeProvider>,
    );
    const badge = screen.getByLabelText(enShell.rail.sourceControl).querySelector("output");
    expect(badge?.textContent).toBe("99+");
    expect(badge?.getAttribute("aria-label")).toBe(i18n.t(($) => $.shell.rail.pendingBadge, { count: 120 }));

    useGitStatusStore.setState({ count: 3 });
    rerender(
      <ThemeProvider>
        <SidebarViews />
      </ThemeProvider>,
    );
    expect(screen.getByLabelText(enShell.rail.sourceControl).querySelector("output")?.textContent).toBe("3");
    useGitStatusStore.setState({ count: 0 });
  });
});

