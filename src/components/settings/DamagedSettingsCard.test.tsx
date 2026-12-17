// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  notifyError: vi.fn(),
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: unknown) => mocks.invoke(command, args),
  isTauri: () => true,
}));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/toast", () => ({ notifyError: mocks.notifyError, toast: mocks.toast }));

import "@/i18n";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { DamagedSettingsCard } from "./DamagedSettingsCard";

const copy = {
  path: "/home/me/.simpleafy/config.json.corrupt-1",
  reason: "config.json is corrupt: expected value at line 1 column 1",
  keptAt: 1,
};

beforeEach(() => {
  mocks.invoke.mockReset();
  mocks.notifyError.mockReset();
  mocks.toast.success.mockReset();
});

describe("DamagedSettingsCard", () => {
  it("renders nothing when no damaged settings copy is kept", async () => {
    mocks.invoke.mockResolvedValue([]);
    const { container } = render(<DamagedSettingsCard />);

    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("damaged_config_copies_command", undefined),
    );
    expect(container.firstChild).toBeNull();
  });

  it("offers reveal, restore and delete for a kept copy", async () => {
    mocks.invoke.mockImplementation(async (command: string) =>
      command === "damaged_config_copies_command" ? [copy] : undefined,
    );
    render(<DamagedSettingsCard />);

    expect(await screen.findByTestId("damaged-settings-card")).toBeInTheDocument();
    expect(screen.getByText(copy.path)).toBeInTheDocument();
    expect(screen.getByText(copy.reason)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: enShell.settings.data.damagedConfig.restore }));
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("restore_damaged_config", { path: copy.path }),
    );
    expect(mocks.toast.success).toHaveBeenCalledWith(enShell.settings.data.damagedConfig.restored);

    fireEvent.click(screen.getByRole("button", { name: enShell.settings.data.damagedConfig.delete }));
    fireEvent.click(
      await screen.findByRole("button", {
        name: enShell.settings.data.damagedConfig.confirmDeleteAction,
      }),
    );
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("delete_damaged_config", { path: copy.path }),
    );
  });
});
