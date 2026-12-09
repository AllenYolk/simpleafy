// @vitest-environment jsdom

import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudState } from "@/lib/cloud";

const stateMock = vi.hoisted(() => ({
  crash: false,
  cloudState: vi.fn(),
}));

vi.mock("@/lib/cloud", () => ({
  cloudState: stateMock.cloudState,
}));

vi.mock("@/lib/tauri", () => ({
  appendAppLog: vi.fn(async () => undefined),
}));

vi.mock("@/components/cloud/CloudSyncKeeper", () => ({
  default: function MockKeeper() {
    if (stateMock.crash) throw new Error("keeper crashed");
    return <p data-testid="keeper" />;
  },
}));

import { CloudSyncHost } from "@/components/cloud/CloudSyncHost";
import { useCloudStore } from "@/store/cloud";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";

function makeCloudState(overrides: Partial<CloudState> = {}): CloudState {
  return {
    status: "connected",
    provider: "s3",
    email: "r2.example.com/papers",
    displayName: "papers",
    deviceName: "mbp",
    enabled: true,
    lastEmail: null,
    lastProvider: null,
    lastSyncedMs: 0,
    lastError: null,
    quotaFull: false,
    linkedCount: 0,
    projects: [],
    ...overrides,
  };
}

beforeEach(() => {
  stateMock.crash = false;
  stateMock.cloudState.mockReset().mockResolvedValue(makeCloudState());
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  useCloudStore.setState({ status: "unknown", state: null });
  useFilesStore.setState({ projectId: "thesis" });
  useSettingsStore.setState({ settingsOpen: false });
});

afterEach(() => {
  vi.restoreAllMocks();
  useCloudStore.setState({ status: "unknown", state: null });
  useFilesStore.setState({ projectId: null });
  useSettingsStore.setState({ settingsOpen: false });
});

describe("CloudSyncHost", () => {
  it("mounts the keeper at startup when an account is connected", async () => {
    render(<CloudSyncHost />);
    expect(await screen.findByTestId("keeper")).toBeInTheDocument();
  });

  it("defers loading the keeper when disconnected until Settings opens", async () => {
    stateMock.cloudState.mockResolvedValue(makeCloudState({ status: "disconnected", enabled: false }));
    render(<CloudSyncHost />);
    await waitFor(() => expect(stateMock.cloudState).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByTestId("keeper")).toBeNull();

    act(() => useSettingsStore.setState({ settingsOpen: true }));
    expect(await screen.findByTestId("keeper")).toBeInTheDocument();
  });

  it("mounts the keeper if the initial cloudState check rejects", async () => {
    stateMock.cloudState.mockRejectedValueOnce(new Error("backend unavailable"));
    render(<CloudSyncHost />);
    expect(await screen.findByTestId("keeper")).toBeInTheDocument();
  });

  it("recovers the keeper after a crash once another project opens", async () => {
    stateMock.crash = true;
    useSettingsStore.setState({ settingsOpen: true });
    render(<CloudSyncHost />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByTestId("keeper")).toBeNull();

    stateMock.crash = false;
    act(() => useFilesStore.setState({ projectId: "paper" }));
    expect(await screen.findByTestId("keeper")).toBeInTheDocument();
  });
});
