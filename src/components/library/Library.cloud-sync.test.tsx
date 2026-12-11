// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudProject, CloudState } from "@/lib/cloud";
import type { ProjectInfo } from "@/lib/tauri";

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => false,
}));
vi.mock("@/components/library/HomeDock", () => ({ HomeDock: () => null }));
vi.mock("@/components/layout/WindowControls", () => ({ WindowControls: () => null }));
vi.mock("@/components/layout/AppLogo", () => ({ AppLogo: () => null }));
vi.mock("@/components/pdf/PdfViewer", () => ({ PdfViewer: () => null }));
vi.mock("@/components/library/ProjectImportMenu", () => ({
  ProjectImportMenu: ({ trigger }: { trigger: (busy: boolean) => ReactNode }) => trigger(false),
}));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  isMissingCompiledPdf: (await importOriginal<typeof import("@/lib/tauri")>()).isMissingCompiledPdf,
  appendAppLog: vi.fn(async () => {}),
  probeProjectAvailability: vi.fn(async () => []),
  revealProject: vi.fn(async () => {}),
  removeLinkedProject: vi.fn(async () => {}),
  recycleProject: vi.fn(async () => {}),
  duplicateProject: vi.fn(async () => "copy-1"),
  readCompiledPdf: vi.fn(async () => new Uint8Array([1])),
  setProjectColor: vi.fn(async () => {}),
  locateProjectFolder: vi.fn(async () => "cancelled"),
  adoptReplacedFolder: vi.fn(async () => "cancelled"),
}));

import { Library } from "@/components/library/Library";
import { useCloudStore } from "@/store/cloud";
import { useFavoritesStore } from "@/store/favorites";
import { useFilesStore } from "@/store/files";
import { useHomeViewStore } from "@/store/home-view";
import { useLibraryAvailabilityStore } from "@/store/library-availability";
import { useSettingsStore } from "@/store/settings";

const NOW = Date.now();

function makeProject(
  id: string,
  name: string,
  location: ProjectInfo["location"] = { kind: "library" },
): ProjectInfo {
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
    location,
  };
}

function makeCloudProject(overrides: Partial<CloudProject>): CloudProject {
  return {
    localId: null,
    cloudId: "cloud-x",
    name: "Cloud Paper",
    mode: "sync",
    lastSyncedMs: NOW - 5 * 60_000,
    sizeBytes: 2048,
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

function makeCloudState(projects: CloudProject[], overrides: Partial<CloudState> = {}): CloudState {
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
    linkedCount: 1,
    projects,
    ...overrides,
  };
}

const watchDetailsCleanup = vi.fn();
const watchDetailsMock = vi.fn(() => watchDetailsCleanup);
const downloadProjectMock = vi.fn(async () => {});

beforeEach(() => {
  watchDetailsCleanup.mockClear();
  watchDetailsMock.mockClear();
  downloadProjectMock.mockClear();
  useHomeViewStore.setState({ page: "library" });
  useFavoritesStore.setState({ favs: [] });
  useLibraryAvailabilityStore.setState({ checked: {}, modified: {} });
  useSettingsStore.setState({ dockPlacement: "left" });
  useFilesStore.setState({
    projects: [
      makeProject("p-synced", "Synced Paper"),
      makeProject("p-uploading", "Uploading Paper"),
      makeProject("p-conflict", "Conflict Paper"),
      makeProject("p-held", "Held Paper"),
      makeProject("p-paused", "Paused Paper"),
      makeProject("p-linked", "External Folder", {
        kind: "linked",
        display_path: "/tmp/external",
        availability: "ok",
      }),
    ],
    projectsLoaded: true,
    refreshProjects: vi.fn(async () => {}),
    openProject: vi.fn(async () => {}),
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useCloudStore.setState({
    status: "disconnected",
    state: null,
    remote: [],
    progress: {},
    syncing: false,
    syncError: null,
    pendingProjects: [],
    suspendedProjects: [],
    resumedAt: {},
    nextRetryAtMs: null,
    retryDelayMs: null,
    autoSync: true,
    downloading: [],
    downloadProgress: null,
    busyProjects: [],
    watchDetails: watchDetailsMock,
    downloadProject: downloadProjectMock,
  });
});

afterEach(() => {
  cleanup();
});

describe("Library cloud sync presentation", () => {
  it("adds zero visual noise when cloud sync is disconnected or revoked", () => {
    const { rerender } = render(<Library />);
    expect(screen.queryByRole("columnheader", { name: "Sync" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("manuscript-sync-p-synced")).not.toBeInTheDocument();
    expect(screen.queryByTestId("library-cloud-only-section")).not.toBeInTheDocument();
    expect(watchDetailsMock).not.toHaveBeenCalled();

    useCloudStore.setState({
      status: "revoked",
      state: makeCloudState(
        [makeCloudProject({ localId: "p-synced", cloudId: "c-synced", name: "Synced Paper" })],
        { status: "revoked" },
      ),
    });
    rerender(<Library />);
    expect(screen.queryByRole("columnheader", { name: "Sync" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("manuscript-sync-p-synced")).not.toBeInTheDocument();
    expect(screen.queryByTestId("library-cloud-only-section")).not.toBeInTheDocument();
    expect(watchDetailsMock).not.toHaveBeenCalled();
  });

  it("shows honest per-project sync states, distinguishes linked folders, and downloads cloud-only projects", async () => {
    const cloudProjects = [
      makeCloudProject({ localId: "p-synced", cloudId: "c-synced", name: "Synced Paper" }),
      makeCloudProject({ localId: "p-uploading", cloudId: "c-uploading", name: "Uploading Paper" }),
      makeCloudProject({
        localId: "p-conflict",
        cloudId: "c-conflict",
        name: "Conflict Paper",
        conflictCopies: ["main (mini 2026-12-09).tex"],
      }),
      makeCloudProject({
        localId: "p-held",
        cloudId: "c-held",
        name: "Held Paper",
        mode: "held",
        hold: { kind: "massDelete", count: 5, total: 6 },
      }),
      makeCloudProject({
        localId: "p-paused",
        cloudId: "c-paused",
        name: "Paused Paper",
        mode: "pause",
      }),
    ];
    useCloudStore.setState({
      status: "connected",
      state: makeCloudState(cloudProjects),
      progress: {
        "p-uploading": {
          projectId: "p-uploading",
          cloudId: "c-uploading",
          phase: "uploading",
          done: 2,
          total: 6,
        },
      },
      remote: [
        makeCloudProject({
          localId: null,
          cloudId: "c-remote-1",
          name: "Mini Draft",
          mode: "download",
          sizeBytes: 3 * 1024 * 1024,
        }),
        makeCloudProject({
          localId: null,
          cloudId: "c-synced",
          name: "Synced Paper",
          mode: "download",
        }),
      ],
    });

    const user = userEvent.setup();
    render(<Library />);

    expect(watchDetailsMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("columnheader", { name: "Sync" })).toBeInTheDocument();

    expect(screen.getByTestId("manuscript-sync-p-synced")).toHaveTextContent(/Synced · 5m ago/);
    expect(screen.getByTestId("manuscript-sync-p-uploading")).toHaveTextContent("Uploading 2/6");
    expect(screen.getByTestId("manuscript-sync-p-conflict")).toHaveTextContent("Conflict");
    expect(
      within(screen.getByTestId("manuscript-sync-p-conflict")).getByText("Conflict").parentElement,
    ).toHaveClass("text-[var(--signal)]");
    expect(screen.getByTestId("manuscript-sync-p-held")).toHaveTextContent("Held");
    expect(
      within(screen.getByTestId("manuscript-sync-p-held")).getByText("Held").parentElement,
    ).toHaveClass("text-[var(--signal)]");
    expect(screen.getByTestId("manuscript-sync-p-paused")).toHaveTextContent("Paused");
    expect(screen.getByTestId("manuscript-sync-p-linked")).toHaveTextContent("Local only");

    // Cloud-only section excludes already-local c-synced and lets user download c-remote-1 directly
    const cloudOnlySection = screen.getByTestId("library-cloud-only-section");
    expect(cloudOnlySection).toHaveClass(
      "rounded-[11px]",
      "bg-[var(--surface-card)]",
      "border-[var(--surface-card-border)]",
      "shadow-[var(--surface-card-shadow)]",
    );
    expect(within(cloudOnlySection).getByText("Mini Draft")).toBeInTheDocument();
    expect(within(cloudOnlySection).queryByTestId("library-cloud-only-c-synced")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("library-cloud-download-c-remote-1"));
    expect(downloadProjectMock).toHaveBeenCalledWith("c-remote-1");
  });

  it("shows Pending · retry when network sync fails with retryable error", () => {
    useFilesStore.setState({
      projects: [makeProject("p-retry", "Retry Paper")],
      projectsLoaded: true,
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    useCloudStore.setState({
      status: "connected",
      state: makeCloudState([
        makeCloudProject({ localId: "p-retry", cloudId: "c-retry", name: "Retry Paper" }),
      ]),
      syncError: '@simpleafy/error:{"code":"cloud.network","params":{}}',
      nextRetryAtMs: NOW + 60_000,
      retryDelayMs: 60_000,
    });

    render(<Library />);
    expect(screen.getByTestId("manuscript-sync-p-retry")).toHaveTextContent("Pending · retry");
  });

  it("shows Sync error instead of Pending · retry when autoSync is off and no retry is scheduled", () => {
    useFilesStore.setState({
      projects: [makeProject("p-retry", "Retry Paper")],
      projectsLoaded: true,
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    useCloudStore.setState({
      status: "connected",
      autoSync: false,
      state: makeCloudState([
        makeCloudProject({ localId: "p-retry", cloudId: "c-retry", name: "Retry Paper" }),
      ]),
      syncError: '@simpleafy/error:{"code":"cloud.network","params":{}}',
      nextRetryAtMs: null,
      retryDelayMs: null,
    });

    render(<Library />);
    const cell = screen.getByTestId("manuscript-sync-p-retry");
    expect(cell).toHaveTextContent("Sync error");
    expect(cell).not.toHaveTextContent("Pending · retry");
  });

  it("still shows cloud-only projects when local library is empty on a new machine", () => {
    useFilesStore.setState({
      projects: [],
      projectsLoaded: true,
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    useCloudStore.setState({
      status: "connected",
      state: makeCloudState([]),
      remote: [
        makeCloudProject({
          localId: null,
          cloudId: "c-remote-fresh",
          name: "Thesis on Other Mac",
          mode: "download",
        }),
      ],
    });

    render(<Library />);
    expect(screen.getByTestId("library-cloud-only-section")).toHaveTextContent("Thesis on Other Mac");
    expect(screen.getByTestId("library-cloud-download-c-remote-fresh")).toBeEnabled();
  });
});
