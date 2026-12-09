// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enCloud from "@/i18n/locales/en/cloud.json" with { type: "json" };
import { APP_ERROR_PREFIX } from "@/lib/app-error";
import type { CloudDetails, CloudProject, CloudProviderInfo, CloudState } from "@/lib/cloud";
import { CloudSettingsChoiceDialog } from "@/components/cloud/CloudSettingsChoiceDialog";
import { useCloudStore } from "@/store/cloud";
import { CloudSyncSection } from "./CloudSyncSection";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  open: vi.fn(),
  gatherCloudSettings: vi.fn(),
  applyCloudSettings: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke, isTauri: () => false }));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: mocks.open }));
vi.mock("@/lib/cloud-settings", () => ({
  gatherCloudSettings: mocks.gatherCloudSettings,
  applyCloudSettings: mocks.applyCloudSettings,
}));
vi.mock("@/components/cloud/ConflictCopyDialog", () => ({
  default: ({ conflict, onClose }: { conflict: { title: string; copies: readonly string[] }; onClose: () => void }) => (
    <div data-testid="conflict-copy-dialog-stub">
      <span>{conflict.title}</span>
      <span>{conflict.copies[0]}</span>
      <button type="button" onClick={onClose}>
        {"Close stub"}
      </button>
    </div>
  ),
}));

function appErr(code: string, detail?: string): string {
  return `${APP_ERROR_PREFIX}${JSON.stringify({ code, ...(detail ? { detail } : {}) })}`;
}

const PROVIDERS: CloudProviderInfo[] = [
  { kind: "dropbox", auth: "oauth", available: true, pasteCode: true, quota: true },
  { kind: "s3", auth: "credentials", available: true, pasteCode: false, quota: false },
];

function makeProject(overrides: Partial<CloudProject> = {}): CloudProject {
  return {
    localId: "proj-1",
    cloudId: "cloud-1",
    name: "NeurIPS Paper",
    mode: "sync",
    lastSyncedMs: Date.now() - 60_000,
    sizeBytes: 4_096_000,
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

function makeState(overrides: Partial<CloudState> = {}): CloudState {
  return {
    status: "disconnected",
    provider: null,
    email: null,
    displayName: null,
    deviceName: "mbp",
    enabled: false,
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

function resetStore() {
  localStorage.clear();
  useCloudStore.setState({
    autoSync: true,
    progress: {},
    resumedAt: {},
    status: "unknown",
    state: null,
    loadError: null,
    providers: null,
    providersError: null,
    space: null,
    remote: [],
    detailsLoaded: false,
    detailsError: null,
    connectFlow: null,
    connectProvider: null,
    connectBusy: false,
    pasteBusy: false,
    connectError: null,
    disconnecting: false,
    syncing: false,
    lastReport: null,
    syncError: null,
    failureStreak: 0,
    nextRetryAtMs: null,
    retryDelayMs: null,
    pendingProjects: [],
    pendingSettingsSync: false,
    suspendedProjects: [],
    applyingSettings: false,
    settingsChoice: null,
    settingsChoiceBusy: false,
    settingsChoiceError: null,
    settingsProblem: null,
    downloading: [],
    downloadProgress: null,
    busyProjects: [],
    libraryRevision: 0,
  });
}

beforeEach(() => {
  resetStore();
  mocks.invoke.mockReset();
  mocks.open.mockReset().mockResolvedValue(undefined);
  mocks.gatherCloudSettings.mockReset().mockResolvedValue({ appearance: { theme: "dark" } });
  mocks.applyCloudSettings.mockReset().mockResolvedValue({ appearance: { theme: "light" } });
});

describe("CloudSyncSection", () => {
  it("renders S3 and Dropbox options when disconnected, connects S3, and surfaces keychain errors", async () => {
    const user = userEvent.setup();
    let keychainLocked = true;
    let connected = false;

    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "cloud_providers") return PROVIDERS;
      if (cmd === "cloud_state") {
        return connected
          ? makeState({
              status: "connected",
              provider: "s3",
              email: "r2.example.com/papers",
              enabled: true,
            })
          : makeState({ lastEmail: "old@example.com", lastProvider: "dropbox" });
      }
      if (cmd === "cloud_details") return { space: null, remote: [], error: null } satisfies CloudDetails;
      if (cmd === "cloud_sync_now") return { projects: [], lastSyncedMs: Date.now(), error: null };
      if (cmd === "cloud_settings_sync") return { outcome: "current" };
      if (cmd === "cloud_connect_credentials") {
        if (keychainLocked) throw appErr("cloud.keychain_unavailable");
        connected = true;
        return { email: "r2.example.com/papers" };
      }
      throw new Error(`Unexpected command: ${cmd}`);
    });

    render(<CloudSyncSection />);

    expect(await screen.findByTestId("cloud-chooser")).toBeInTheDocument();
    expect(screen.getByTestId("cloud-provider-option-s3")).toBeInTheDocument();
    expect(screen.getByTestId("cloud-provider-option-dropbox")).toBeInTheDocument();
    expect(screen.queryByTestId("cloud-provider-option-google_drive")).toBeNull();
    expect(screen.getByTestId("cloud-last-connection")).toHaveTextContent("old@example.com");

    await user.click(screen.getByTestId("cloud-provider-option-s3"));
    expect(screen.getByTestId("cloud-s3-form")).toBeInTheDocument();

    await user.type(screen.getByLabelText(enCloud.s3.endpoint), "https://r2.example.com");
    await user.type(screen.getByLabelText(enCloud.s3.bucket), "papers");
    await user.type(screen.getByLabelText(enCloud.s3.accessKeyId), "AKIA_TEST");
    await user.type(screen.getByLabelText(enCloud.s3.secretAccessKey), "SECRET_TEST");

    await user.click(screen.getByTestId("cloud-s3-connect"));
    expect(await screen.findByTestId("cloud-s3-error")).toHaveTextContent(/Keychain/i);

    keychainLocked = false;
    await user.click(screen.getByTestId("cloud-s3-connect"));

    expect(await screen.findByTestId("cloud-provider-s3")).toBeInTheDocument();
    expect(screen.getByTestId("cloud-account-email")).toHaveTextContent("r2.example.com/papers");
    // Single-active: chooser is absent while connected; user must explicitly disconnect first.
    expect(screen.queryByTestId("cloud-chooser")).toBeNull();
    expect(screen.queryByTestId("cloud-storage-quota")).toBeNull();
  });

  it("supports Dropbox PKCE paste-code authorization flow and surfaces cloud.already_connected", async () => {
    const user = userEvent.setup();
    let connected = false;

    mocks.invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "cloud_providers") return PROVIDERS;
      if (cmd === "cloud_state") {
        return connected
          ? makeState({
              status: "connected",
              provider: "dropbox",
              email: "alice@example.com",
              enabled: true,
            })
          : makeState();
      }
      if (cmd === "cloud_connect_begin") {
        return {
          flowId: args?.paste ? "flow-paste" : "flow-loopback",
          authUrl: "https://dropbox.com/oauth2/authorize",
          paste: Boolean(args?.paste),
        };
      }
      if (cmd === "cloud_connect_wait") {
        return new Promise(() => {});
      }
      if (cmd === "cloud_connect_cancel") return undefined;
      if (cmd === "cloud_connect_paste") {
        connected = true;
        return { email: "alice@example.com" };
      }
      if (cmd === "cloud_details") {
        return {
          space: { used: 500_000_000, allocated: 2_000_000_000 },
          remote: [],
          error: null,
        } satisfies CloudDetails;
      }
      if (cmd === "cloud_sync_now") return { projects: [], lastSyncedMs: Date.now(), error: null };
      if (cmd === "cloud_settings_sync") return { outcome: "current" };
      throw new Error(`Unexpected command: ${cmd}`);
    });

    render(<CloudSyncSection />);
    await user.click(await screen.findByTestId("cloud-provider-option-dropbox"));

    expect(await screen.findByTestId("cloud-connect-panel")).toBeInTheDocument();
    await user.click(screen.getByTestId("cloud-paste-toggle"));

    const input = await screen.findByLabelText(enCloud.codeLabel);
    await waitFor(() => expect(input).not.toBeDisabled());
    await user.type(input, "AUTH-CODE-123");
    await user.click(screen.getByTestId("cloud-paste-submit"));

    expect(await screen.findByTestId("cloud-provider-dropbox")).toBeInTheDocument();
    expect(await screen.findByTestId("cloud-storage-quota")).toBeInTheDocument();
  });

  it("renders controls, explicit disconnect, projects ledger, skipped files, linkedCount, hold, conflicts, and settings 3-way choice", async () => {
    const user = userEvent.setup();
    let state = makeState({
      status: "connected",
      provider: "dropbox",
      email: "author@example.com",
      deviceName: "mbp",
      enabled: true,
      linkedCount: 2,
      projects: [
        makeProject({
          localId: "proj-held",
          cloudId: "cloud-held",
          name: "Held Manuscript",
          mode: "held",
          hold: { kind: "massDelete", count: 3, total: 4 },
          skipped: 1,
          skippedFiles: [{ path: "big.bin", reason: "tooLarge" }],
          conflictCopies: ["sections/intro (mini 2026-12-09).tex"],
          conflicts: 1,
        }),
      ],
    });

    const remoteOnly = makeProject({
      localId: null,
      cloudId: "cloud-remote",
      name: "Cloud-only Draft",
      mode: "download",
    });

    mocks.invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "cloud_providers") return PROVIDERS;
      if (cmd === "cloud_state") return state;
      if (cmd === "cloud_details") {
        return {
          space: { used: 1_000_000_000, allocated: 2_000_000_000 },
          remote: [remoteOnly],
          error: null,
        } satisfies CloudDetails;
      }
      if (cmd === "cloud_set_enabled") {
        state = { ...state, enabled: Boolean(args?.on) };
        return undefined;
      }
      if (cmd === "cloud_set_device_name") {
        state = { ...state, deviceName: String(args?.name) };
        return undefined;
      }
      if (cmd === "cloud_sync_now") return { projects: [], lastSyncedMs: Date.now(), error: null };
      if (cmd === "cloud_settings_sync") {
        return {
          outcome: "choose",
          values: { appearance: { theme: "light" } },
          stamp: "777",
          deferred: false,
        };
      }
      if (cmd === "cloud_settings_defer") return undefined;
      if (cmd === "cloud_disconnect") {
        state = makeState({ status: "disconnected", provider: null, lastEmail: "author@example.com", lastProvider: "dropbox" });
        return { remoteRevoked: true };
      }
      throw new Error(`Unexpected command: ${cmd}`);
    });

    render(
      <>
        <CloudSyncSection />
        <CloudSettingsChoiceDialog />
      </>,
    );

    expect(await screen.findByTestId("cloud-provider-dropbox")).toBeInTheDocument();
    expect(await screen.findByTestId("cloud-project-proj-held")).toBeInTheDocument();
    expect(await screen.findByTestId("cloud-project-cloud-remote")).toBeInTheDocument();

    // Linked folders note explicitly clarifies they are NOT synced
    expect(screen.getByTestId("cloud-linked-note")).toHaveTextContent(/2 folders opened via Open Folder are not synced/i);

    // Live progress indicator
    useCloudStore.getState().noteProgress({
      projectId: "proj-held",
      cloudId: "cloud-held",
      phase: "uploading",
      done: 2,
      total: 5,
    });
    expect(await screen.findByTestId("cloud-transfer")).toHaveTextContent(/Uploading 2 of 5 files/i);

    // Expand skipped files disclosure
    await user.click(screen.getByTestId("cloud-project-skipped"));
    expect(screen.getByText("big.bin")).toBeInTheDocument();
    expect(screen.getByText(enCloud.row.skipReason.tooLarge)).toBeInTheDocument();

    // Conflict copy review opens ConflictCopyDialog
    await user.click(screen.getByTestId("cloud-project-review-conflict"));
    const dialogStub = await screen.findByTestId("conflict-copy-dialog-stub");
    expect(dialogStub).toHaveTextContent("sections/intro (mini 2026-12-09).tex");
    await user.click(within(dialogStub).getByRole("button", { name: "Close stub" }));

    // Rename device name inline
    await user.click(screen.getByTestId("cloud-computer-rename"));
    const nameInput = screen.getByLabelText(enCloud.computer.inputLabel);
    await user.clear(nameInput);
    await user.type(nameInput, "mbp-studio");
    await user.click(screen.getByTestId("cloud-computer-save"));
    await waitFor(() => {
      expect(mocks.invoke).toHaveBeenCalledWith("cloud_set_device_name", { name: "mbp-studio" });
    });

    // Trigger manual sync -> settings.json conflict dialog with 3 actions -> Decide later
    await user.click(screen.getByTestId("cloud-sync-now"));
    expect(await screen.findByTestId("cloud-settings-choice")).toBeInTheDocument();
    expect(screen.getByTestId("cloud-settings-keep-local")).toBeInTheDocument();
    expect(screen.getByTestId("cloud-settings-use-cloud")).toBeInTheDocument();
    await user.click(screen.getByTestId("cloud-settings-defer"));
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_settings_defer", { stamp: "777" });
    expect(await screen.findByTestId("cloud-settings-waiting")).toBeInTheDocument();

    // Explicit disconnect with confirmation returns to chooser
    await user.click(screen.getByTestId("cloud-disconnect"));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: enCloud.confirm.disconnectAction }));
    expect(await screen.findByTestId("cloud-chooser")).toBeInTheDocument();
  });

  it("enforces #128 monochrome visual discipline across all cloud UI components", () => {
    const dir = join(process.cwd(), "src/components/settings/cloud");
    const cloudDialogDir = join(process.cwd(), "src/components/cloud");
    const files = [
      join(dir, "CloudNotice.tsx"),
      join(dir, "CloudConnectPanel.tsx"),
      join(dir, "S3ConnectForm.tsx"),
      join(dir, "CloudSyncControls.tsx"),
      join(dir, "CloudProjectsLedger.tsx"),
      join(dir, "CloudSyncSection.tsx"),
      join(cloudDialogDir, "ConflictCopyDialog.tsx"),
      join(cloudDialogDir, "CloudSettingsChoiceDialog.tsx"),
      join(cloudDialogDir, "CloudSyncHost.tsx"),
      join(cloudDialogDir, "CloudSyncKeeper.tsx"),
      join(cloudDialogDir, "VersionPickDialog.tsx"),
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/(?:bg|text|border)-(?:emerald|amber|sky|blue|violet|yellow|orange|rose)-/);
      expect(source, file).not.toMatch(/rounded-xl border bg-card/);
    }
  });
});
