// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudProject, CloudState, CloudSyncSuspension } from "@/lib/cloud";
import type { ProjectInfo } from "@/lib/tauri";
import { useCloudStore } from "@/store/cloud";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { ToolbarCloudSyncButton } from "./ToolbarCloudSyncButton";

const { suspensionMock, setModeMock } = vi.hoisted(() => ({
  suspensionMock: vi.fn<(localId: string) => Promise<CloudSyncSuspension | null>>(),
  setModeMock: vi.fn<(localId: string, mode: string) => Promise<void>>(),
}));

vi.mock("@/lib/cloud", async (original) => ({
  ...await original<typeof import("@/lib/cloud")>(),
  cloudSyncSuspension: (localId: string) => suspensionMock(localId),
  cloudProjectSetMode: (localId: string, mode: string) => setModeMock(localId, mode),
}));

vi.mock("@/components/cloud/ConflictCopyDialog", () => ({
  default: ({
    conflict,
    onClose,
  }: {
    conflict: { projectId: string; title: string; copies: readonly string[] };
    onClose: () => void;
  }) => (
    <div data-testid="conflict-copy-dialog-stub">
      <span>{conflict.title}</span>
      <span>{conflict.copies.join(",")}</span>
      <button type="button" onClick={onClose}>
        {"Close conflicts"}
      </button>
    </div>
  ),
}));

const NOW = Date.now();

function makeLibraryProject(id = "proj-1", name = "NeurIPS Paper"): ProjectInfo {
  return {
    id,
    name,
    created_at: 1000,
    updated_at: 2000,
    main_doc: "main.tex",
    color: "#475569",
    has_preview: false,
    exports: [],
    kind: "document",
    forked_from: null,
    recovery_pending: false,
    location: { kind: "library" },
  };
}

function makeCloudProject(overrides: Partial<CloudProject> = {}): CloudProject {
  return {
    localId: "proj-1",
    cloudId: "cloud-1",
    name: "NeurIPS Paper",
    mode: "sync",
    lastSyncedMs: NOW - 5 * 60_000,
    sizeBytes: 4096,
    error: null,
    conflicts: 0,
    skipped: 0,
    skippedFiles: [],
    conflictCopies: [],
    hold: null,
    recycled: false,
    removedBy: null,
    pendingFiles: null,
    uploadingFrom: null,
    ...overrides,
  };
}

function makeCloudState(overrides: Partial<CloudState> = {}): CloudState {
  return {
    status: "connected",
    provider: "s3",
    email: "r2://papers-bucket/simpleafy",
    displayName: null,
    deviceName: "mbp",
    enabled: true,
    lastEmail: null,
    lastProvider: null,
    lastSyncedMs: NOW - 5 * 60_000,
    lastError: null,
    quotaFull: false,
    linkedCount: 0,
    projects: [makeCloudProject()],
    ...overrides,
  };
}

const syncNowMock = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  syncNowMock.mockClear();
  suspensionMock.mockReset();
  suspensionMock.mockResolvedValue(null);
  setModeMock.mockReset();
  setModeMock.mockResolvedValue(undefined);
  useFilesStore.setState({
    projectId: "proj-1",
    projectName: "NeurIPS Paper",
    manifestHome: "library",
    projects: [makeLibraryProject()],
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useSettingsStore.setState({
    settingsOpen: false,
    settingsInitialSection: null,
    settingsScrollTarget: null,
  });
  useCloudStore.setState({
    status: "connected",
    state: makeCloudState(),
    progress: {},
    syncing: false,
    syncError: null,
    failureStreak: 0,
    nextRetryAtMs: null,
    retryDelayMs: null,
    pendingProjects: [],
    suspendedProjects: [],
    resumedAt: {},
    autoSync: true,
    syncNow: syncNowMock,
  });
});

afterEach(() => {
  cleanup();
});

describe("ToolbarCloudSyncButton", () => {
  it("renders nothing when cloud sync is disconnected or revoked", () => {
    useCloudStore.setState({ status: "disconnected", state: null });
    const { rerender } = render(<ToolbarCloudSyncButton />);
    expect(screen.queryByTestId("toolbar-cloud-sync-button")).not.toBeInTheDocument();

    useCloudStore.setState({
      status: "revoked",
      state: makeCloudState({ status: "revoked" }),
    });
    rerender(<ToolbarCloudSyncButton />);
    expect(screen.queryByTestId("toolbar-cloud-sync-button")).not.toBeInTheDocument();
  });

  it("renders nothing for linked external folders", () => {
    useFilesStore.setState({
      projectId: "linked-1",
      projectName: "External Folder",
      manifestHome: "device",
      projects: [
        {
          ...makeLibraryProject("linked-1", "External Folder"),
          location: {
            kind: "linked",
            display_path: "/tmp/external",
            availability: "ok",
          },
        },
      ],
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    render(<ToolbarCloudSyncButton />);
    expect(screen.queryByTestId("toolbar-cloud-sync-button")).not.toBeInTheDocument();
  });

  it("opens popover showing provider, target, last synced time, pending debounce, Sync now, and settings link", async () => {
    useCloudStore.setState({ pendingProjects: ["proj-1"] });
    const user = userEvent.setup();
    render(<ToolbarCloudSyncButton />);

    await user.click(screen.getByTestId("toolbar-cloud-sync-button"));

    expect(screen.getByTestId("toolbar-cloud-sync-popover")).toBeInTheDocument();
    expect(screen.getByTestId("toolbar-cloud-provider")).toHaveTextContent("S3-compatible storage");
    expect(screen.getByTestId("toolbar-cloud-target")).toHaveTextContent("r2://papers-bucket/simpleafy");
    expect(screen.getByTestId("toolbar-cloud-last-synced")).toHaveTextContent(/Last synced/i);
    expect(screen.getByTestId("toolbar-cloud-pending")).toHaveTextContent(/about 1 min/i);

    await user.click(screen.getByTestId("toolbar-cloud-sync-now"));
    expect(syncNowMock).toHaveBeenCalledWith(true);

    await user.click(screen.getByTestId("toolbar-cloud-open-settings"));
    expect(useSettingsStore.getState().settingsOpen).toBe(true);
    expect(useSettingsStore.getState().settingsInitialSection).toBe("integrations");
    expect(useSettingsStore.getState().settingsScrollTarget).toBe("cloud");
  });

  it("shows live file upload and byte download transfer progress", async () => {
    useCloudStore.setState({
      syncing: true,
      progress: {
        "proj-1": { projectId: "proj-1", cloudId: "cloud-1", phase: "uploading", done: 2, total: 6 },
      },
    });
    const user = userEvent.setup();
    const { rerender } = render(<ToolbarCloudSyncButton />);

    const triggerSvg = screen.getByTestId("toolbar-cloud-sync-button").querySelector("svg");
    expect(triggerSvg).toHaveAttribute("stroke-width", "1.75");

    await user.click(screen.getByTestId("toolbar-cloud-sync-button"));
    expect(screen.getByTestId("toolbar-cloud-transfer")).toHaveTextContent("Uploading 2 of 6 files");
    expect(screen.getByTestId("toolbar-cloud-sync-now")).toBeDisabled();

    useCloudStore.setState({
      progress: {
        "proj-1": {
          projectId: "proj-1",
          cloudId: "cloud-1",
          phase: "fetching",
          done: 3 * 1024 * 1024,
          total: 12 * 1024 * 1024,
        },
      },
    });
    rerender(<ToolbarCloudSyncButton />);
    expect(screen.getByTestId("toolbar-cloud-transfer")).toHaveTextContent(/Downloading/i);
  });

  it("shows retryable network error reason, retry backoff hint, and AI turn suspension", async () => {
    useCloudStore.setState({
      syncError: '@simpleafy/error:{"code":"cloud.network","params":{}}',
      nextRetryAtMs: Date.now() + 120_000,
      retryDelayMs: 120_000,
      suspendedProjects: ["proj-1"],
    });
    const user = userEvent.setup();
    render(<ToolbarCloudSyncButton />);

    await user.click(screen.getByTestId("toolbar-cloud-sync-button"));
    expect(screen.getByTestId("toolbar-cloud-agent-suspended")).toHaveTextContent(/Paused during AI turn/i);
    expect(screen.getByTestId("toolbar-cloud-error")).toHaveTextContent(/Couldn't reach/i);
    expect(screen.getByTestId("toolbar-cloud-retry-hint")).toHaveTextContent(/Will retry automatically in ~2m/i);
  });

  it("omits automatic retry copy when autoSync is off and no retry is scheduled", async () => {
    useCloudStore.setState({
      autoSync: false,
      syncError: '@simpleafy/error:{"code":"cloud.network","params":{}}',
      nextRetryAtMs: null,
      retryDelayMs: null,
    });
    const user = userEvent.setup();
    render(<ToolbarCloudSyncButton />);

    await user.click(screen.getByTestId("toolbar-cloud-sync-button"));
    const errorBox = screen.getByTestId("toolbar-cloud-error");
    expect(errorBox).toHaveTextContent(/Check your network connection/i);
    expect(errorBox).not.toHaveTextContent(/retry automatically/i);
    expect(screen.queryByTestId("toolbar-cloud-retry-hint")).not.toBeInTheDocument();
  });

  it("shows why sync is held after an AI turn and resumes it", async () => {
    // Nothing is running: only the backend knows the reconciliation is unsettled.
    suspensionMock.mockImplementation(async () =>
      setModeMock.mock.calls.length > 0
        ? null
        : { reason: "unsettledReconciliation", resumable: true },
    );
    const user = userEvent.setup();
    render(<ToolbarCloudSyncButton />);

    await user.click(screen.getByTestId("toolbar-cloud-sync-button"));
    const block = await screen.findByTestId("toolbar-cloud-agent-suspended");
    expect(block).toHaveTextContent("Paused after an AI turn");
    expect(block).toHaveTextContent(/could not be reverted safely/);
    expect(block).not.toHaveTextContent("Paused during AI turn");
    expect(suspensionMock).toHaveBeenCalledWith("proj-1");

    await user.click(screen.getByTestId("toolbar-cloud-resume-sync"));
    await waitFor(() => expect(setModeMock).toHaveBeenCalledWith("proj-1", "sync"));
    await waitFor(() =>
      expect(screen.queryByTestId("toolbar-cloud-agent-suspended")).not.toBeInTheDocument(),
    );
  });

  it("asks again why sync is held when the turn that held it ends", async () => {
    // Auto sync is off, so no sync round follows the turn to refresh the reason.
    useCloudStore.setState({ autoSync: false, suspendedProjects: ["proj-1"] });
    let ended = false;
    suspensionMock.mockImplementation(async () =>
      ended
        ? { reason: "unsettledReconciliation", resumable: true }
        : { reason: "turn", resumable: false },
    );
    const user = userEvent.setup();
    render(<ToolbarCloudSyncButton />);

    await user.click(screen.getByTestId("toolbar-cloud-sync-button"));
    const block = await screen.findByTestId("toolbar-cloud-agent-suspended");
    expect(block).toHaveTextContent("Paused during AI turn");

    // The turn ends and the backend now reports an unsettled reconciliation.
    ended = true;
    act(() => useCloudStore.setState({ suspendedProjects: [] }));

    await waitFor(() => expect(block).toHaveTextContent("Paused after an AI turn"));
    expect(screen.getByTestId("toolbar-cloud-resume-sync")).toBeInTheDocument();
  });

  it("does not offer to resume while an interrupted turn is waiting", async () => {
    suspensionMock.mockResolvedValue({ reason: "interruptedTurn", resumable: false });
    const user = userEvent.setup();
    render(<ToolbarCloudSyncButton />);

    await user.click(screen.getByTestId("toolbar-cloud-sync-button"));
    const block = await screen.findByTestId("toolbar-cloud-agent-suspended");
    expect(block).toHaveTextContent("Paused after an interrupted AI turn");
    expect(block).toHaveTextContent(/waiting to be resolved/);
    expect(screen.queryByTestId("toolbar-cloud-resume-sync")).not.toBeInTheDocument();
    expect(setModeMock).not.toHaveBeenCalled();
  });

  it("keeps the turn copy while the backend reports a turn in flight", async () => {
    suspensionMock.mockResolvedValue({ reason: "turn", resumable: false });
    const user = userEvent.setup();
    render(<ToolbarCloudSyncButton />);

    await user.click(screen.getByTestId("toolbar-cloud-sync-button"));
    const block = await screen.findByTestId("toolbar-cloud-agent-suspended");
    expect(block).toHaveTextContent("Paused during AI turn");
    expect(screen.queryByTestId("toolbar-cloud-resume-sync")).not.toBeInTheDocument();
  });

  it("opens ConflictCopyDialog directly when conflict copies exist and keeps popover free of write toggles", async () => {
    useCloudStore.setState({
      state: makeCloudState({
        projects: [
          makeCloudProject({
            conflictCopies: ["sections/intro (mini 2026-12-09).tex"],
          }),
        ],
      }),
    });
    const user = userEvent.setup();
    render(<ToolbarCloudSyncButton />);

    await user.click(screen.getByTestId("toolbar-cloud-sync-button"));
    expect(screen.getByTestId("toolbar-cloud-conflicts")).toHaveTextContent(/1 conflict copy needs review/i);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("toolbar-cloud-review-conflicts"));
    await waitFor(() => {
      expect(screen.getByTestId("conflict-copy-dialog-stub")).toBeInTheDocument();
    });
    expect(screen.getByTestId("conflict-copy-dialog-stub")).toHaveTextContent(
      "sections/intro (mini 2026-12-09).tex",
    );
  });
});
