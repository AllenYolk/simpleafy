// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registry } from "@simpleafy/registry";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { registerPaletteCommands } from "@/contributions/commands";
import type { CloudState } from "@/lib/cloud";
import { ThemeProvider } from "@/lib/theme";
import { useCloudStore } from "@/store/cloud";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { useTourStore } from "@/store/tours";

function makeCloudState(overrides: Partial<CloudState> = {}): CloudState {
  return {
    status: "connected",
    provider: "dropbox",
    email: "author@example.com",
    displayName: "Author",
    deviceName: "mbp",
    enabled: true,
    lastEmail: null,
    lastProvider: null,
    lastSyncedMs: Date.now() - 60_000,
    lastError: null,
    quotaFull: false,
    linkedCount: 0,
    projects: [],
    ...overrides,
  };
}

function renderPalette() {
  return render(
    <ThemeProvider>
      <CommandPalette />
    </ThemeProvider>,
  );
}

const syncNowMock = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
  registry.commands.length = 0;
  registerPaletteCommands();
  syncNowMock.mockClear();
  useFilesStore.setState({
    projectId: "proj-1",
    projectKind: "document",
    activePath: "main.tex",
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useSettingsStore.setState({
    paletteOpen: true,
    settingsOpen: false,
    settingsInitialSection: null,
    settingsScrollTarget: null,
  });
  useTourStore.setState({ activeTourId: null });
  useCloudStore.setState({
    status: "disconnected",
    state: null,
    syncing: false,
    syncNow: syncNowMock,
  });
});

afterEach(() => {
  cleanup();
  registry.commands.length = 0;
});

describe("CommandPalette Cloud Sync commands", () => {
  it("disables Cloud Sync: Sync Now with clear reasons when disconnected, revoked, paused, or syncing", async () => {
    renderPalette();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(/Type a command/i), "Cloud Sync");

    const syncOption = () => screen.getByRole("option", { name: /Cloud Sync: Sync Now/i });
    expect(syncOption()).toHaveAttribute("aria-disabled", "true");
    expect(syncOption()).toHaveTextContent("Cloud sync is not connected");
    await user.click(syncOption());
    expect(syncNowMock).not.toHaveBeenCalled();

    useCloudStore.setState({ status: "revoked", state: makeCloudState({ status: "revoked" }) });
    await waitFor(() => {
      expect(syncOption()).toHaveTextContent("Cloud sync access ended");
    });

    useCloudStore.setState({ status: "connected", state: makeCloudState({ enabled: false }) });
    await waitFor(() => {
      expect(syncOption()).toHaveTextContent("Cloud sync is paused on this computer");
    });

    useCloudStore.setState({
      status: "connected",
      state: makeCloudState({ enabled: true }),
      syncing: true,
    });
    await waitFor(() => {
      expect(syncOption()).toHaveTextContent("Cloud sync is already running");
    });
  });

  it("triggers manual syncNow when connected and idle", async () => {
    useCloudStore.setState({
      status: "connected",
      state: makeCloudState({ enabled: true }),
      syncing: false,
    });
    renderPalette();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(/Type a command/i), "Cloud Sync: Sync Now");

    const option = screen.getByRole("option", { name: /Cloud Sync: Sync Now/i });
    expect(option).not.toHaveAttribute("aria-disabled", "true");
    await user.click(option);

    await waitFor(() => expect(useSettingsStore.getState().paletteOpen).toBe(false));
    await waitFor(() => expect(syncNowMock).toHaveBeenCalledWith(true));
  });

  it("opens Settings -> Integrations -> Cloud Sync and follows #127 Escape focus restoration", async () => {
    const triggerButton = document.createElement("button");
    triggerButton.textContent = "Editor focus anchor";
    document.body.appendChild(triggerButton);

    try {
      useSettingsStore.setState({ paletteOpen: false });
      renderPalette();
      const user = userEvent.setup();

      // Escape returns focus to prior element
      triggerButton.focus();
      useSettingsStore.setState({ paletteOpen: true });
      await screen.findByPlaceholderText(/Type a command/i);
      await user.keyboard("{Escape}");
      await waitFor(() => expect(useSettingsStore.getState().paletteOpen).toBe(false));
      await waitFor(() => expect(document.activeElement).toBe(triggerButton));

      // Selecting Cloud Sync: Open Cloud Sync Settings closes palette and navigates to Cloud Sync tab
      triggerButton.focus();
      useSettingsStore.setState({ paletteOpen: true });
      const input = await screen.findByPlaceholderText(/Type a command/i);
      await user.type(input, "Open Cloud Sync Settings");
      await user.click(
        screen.getByRole("option", { name: /Cloud Sync: Open Cloud Sync Settings/i }),
      );

      await waitFor(() => expect(useSettingsStore.getState().paletteOpen).toBe(false));
      await waitFor(() => {
        const settings = useSettingsStore.getState();
        expect(settings.settingsOpen).toBe(true);
        expect(settings.settingsInitialSection).toBe("integrations");
        expect(settings.settingsScrollTarget).toBe("cloud");
      });
    } finally {
      triggerButton.remove();
    }
  });
});
