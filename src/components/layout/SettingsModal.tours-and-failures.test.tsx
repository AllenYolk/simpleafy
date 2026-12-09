// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  libraryRoot: vi.fn(),
  libraryStorageSummary: vi.fn(),
  listRecycledProjects: vi.fn(),
  restoreRecycledProject: vi.fn(),
  permanentlyDeleteRecycledProject: vi.fn(),
  recycleProject: vi.fn(),
  refreshProjects: vi.fn(),
  closeProject: vi.fn(),
  getConfig: vi.fn(),
  setConfig: vi.fn(),
  notifyError: vi.fn(),
  success: vi.fn(),
  logError: vi.fn(),
  reportCrashToGithub: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn() }));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  appVersion: () => Promise.resolve("0.4.3"),
  libraryRoot: mocks.libraryRoot,
  libraryStorageSummary: mocks.libraryStorageSummary,
  listRecycledProjects: mocks.listRecycledProjects,
  restoreRecycledProject: mocks.restoreRecycledProject,
  permanentlyDeleteRecycledProject: mocks.permanentlyDeleteRecycledProject,
  recycleProject: mocks.recycleProject,
  getConfig: mocks.getConfig,
  setConfig: mocks.setConfig,
}));
vi.mock("@/lib/crash-report", () => ({ reportCrashToGithub: mocks.reportCrashToGithub }));
vi.mock("@tauri-apps/plugin-os", () => ({
  platform: () => "macos",
  arch: () => "aarch64",
  version: () => "15.1",
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({
    preference: "dark",
    theme: "dark",
    setPreference: vi.fn(),
    toggleTheme: vi.fn(),
  }),
}));
vi.mock("@/lib/toast", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  notifyError: mocks.notifyError,
  toast: { success: mocks.success, error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));

import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { i18n } from "@/i18n";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { useTourStore } from "@/store/tours";
import { SettingsModal } from "./SettingsModal";

const data = enShell.settings.data;

const storageSummary = {
  total_bytes: 23,
  projects_bytes: 10,
  source_bytes: 4,
  image_bytes: 1,
  pdf_bytes: 1,
  git_bytes: 2,
  build_bytes: 2,
  recycle_bin_bytes: 8,
  app_data_bytes: 5,
  project_count: 1,
  recycled_project_count: 1,
  file_count: 8,
  directory_count: 4,
  image_count: 1,
  pdf_count: 1,
  unreadable_entries: 0,
  linked_folders_bytes: 0,
  linked_folder_count: 0,
  document_bytes: 2,
  media_bytes: 0,
  data_bytes: 1,
  other_project_bytes: 1,
  tex_distribution_bytes: 0,
  agents_bytes: 0,
  tools_bytes: 0,
  checkpoints_bytes: 0,
  compile_cache_bytes: 0,
};

const recycled = {
  id: "123-0-paper",
  project_id: "paper",
  name: "Research paper",
  deleted_at: 1_700_000_000,
  size_bytes: 8,
};

const project = {
  id: "active-paper",
  name: "Active paper",
  main_doc: "main.tex",
  engine: "tectonic",
  kind: "document",
  created_at: 1,
  updated_at: 1,
  color: "",
  has_preview: false,
  exports: [],
  forked_from: null,
  recovery_pending: false,
};

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function openSettings(section: string) {
  useSettingsStore.setState({
    settingsOpen: true,
    settingsInitialSection: section,
  } as unknown as ReturnType<typeof useSettingsStore.getState>);
}

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  mocks.libraryRoot.mockResolvedValue("/tmp/.simpleafy/projects");
  mocks.libraryStorageSummary.mockResolvedValue(storageSummary);
  mocks.listRecycledProjects.mockResolvedValue([recycled]);
  mocks.restoreRecycledProject.mockResolvedValue("paper");
  mocks.permanentlyDeleteRecycledProject.mockResolvedValue(undefined);
  mocks.recycleProject.mockResolvedValue(undefined);
  mocks.refreshProjects.mockResolvedValue(undefined);
  mocks.closeProject.mockResolvedValue(undefined);
  mocks.getConfig.mockResolvedValue({
    checkpoints_enabled: true,
    checkpoint_notifications: true,
  });
  mocks.setConfig.mockResolvedValue(undefined);
  useFilesStore.setState({
    projectId: null,
    projects: [project],
    refreshProjects: mocks.refreshProjects,
    closeProject: mocks.closeProject,
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useTourStore.getState().resetAll();
  useTourStore.setState({ activeTourId: null });
});

describe("Settings recycle bin failures", () => {
  it("reports a restore that failed", async () => {
    mocks.restoreRecycledProject.mockRejectedValue(new Error("locked"));
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByText(recycled.name);
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "restore recycled project",
        expect.anything(),
        data.recycleBin.restoreFailed.replace("{{name}}", recycled.name),
      ),
    );
  });

  it("reports a permanent deletion that failed", async () => {
    mocks.permanentlyDeleteRecycledProject.mockRejectedValue(new Error("busy"));
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByText(recycled.name);
    fireEvent.click(
      screen.getByRole("button", {
        name: data.recycleBin.deleteOne.replace("{{name}}", recycled.name),
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: data.recycleBin.confirmDeleteAction }),
    );
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "permanently delete recycled project",
        expect.anything(),
        data.recycleBin.deleteFailed.replace("{{name}}", recycled.name),
      ),
    );
  });

  it("reports a clear that failed before the first deletion", async () => {
    mocks.permanentlyDeleteRecycledProject.mockRejectedValue(new Error("busy"));
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByText(recycled.name);
    fireEvent.click(screen.getByRole("button", { name: data.recycleBin.clearAll }));
    fireEvent.click(
      screen.getByRole("button", { name: data.recycleBin.confirmClearAction }),
    );
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "clear recycle bin",
        expect.anything(),
        data.recycleBin.clearFailed,
      ),
    );
  });

  it("reports a clear that stopped part way", async () => {
    mocks.listRecycledProjects.mockResolvedValue([
      recycled,
      { ...recycled, id: "124-0-notes", name: "Research notes" },
    ]);
    mocks.permanentlyDeleteRecycledProject
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("busy"));
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByText(recycled.name);
    fireEvent.click(screen.getByRole("button", { name: data.recycleBin.clearAll }));
    fireEvent.click(
      screen.getByRole("button", { name: data.recycleBin.confirmClearAction }),
    );
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "clear recycle bin",
        expect.anything(),
        i18n.t(($) => $.shell.settings.data.recycleBin.clearPartial, { count: 1 }),
      ),
    );
  });

  it("restores the project even when the library list fails to refresh", async () => {
    const failure = new Error("list unavailable");
    mocks.refreshProjects.mockRejectedValue(failure);
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByText(recycled.name);
    fireEvent.click(screen.getByRole("button", { name: data.recycleBin.restore }));
    await waitFor(() =>
      expect(mocks.success).toHaveBeenCalledWith(
        data.recycleBin.restored.replace("{{name}}", recycled.name),
      ),
    );
    expect(mocks.logError).toHaveBeenCalledWith("refresh projects after restore", failure);
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });

  it("keeps Clear all busy after a remount until the first run ends", async () => {
    const pending = deferred();
    mocks.permanentlyDeleteRecycledProject.mockReturnValue(pending.promise);
    openSettings("data");
    const first = render(<SettingsModal />);
    await screen.findByText(recycled.name);
    fireEvent.click(screen.getByRole("button", { name: data.recycleBin.clearAll }));
    fireEvent.click(
      screen.getByRole("button", { name: data.recycleBin.confirmClearAction }),
    );
    await waitFor(() =>
      expect(mocks.permanentlyDeleteRecycledProject).toHaveBeenCalledOnce(),
    );
    first.unmount();

    render(<SettingsModal />);
    await screen.findByText(recycled.name);
    expect(screen.getByRole("button", { name: data.recycleBin.clearing })).toBeDisabled();

    pending.resolve();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: data.recycleBin.clearAll })).toBeEnabled(),
    );
    expect(mocks.permanentlyDeleteRecycledProject).toHaveBeenCalledOnce();
    expect(mocks.success).toHaveBeenCalledOnce();
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });

  it("reports a bulk recycle that failed", async () => {
    mocks.recycleProject.mockRejectedValue(new Error("busy"));
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByRole("heading", { name: data.danger.title });
    fireEvent.click(screen.getByRole("button", { name: data.danger.deleteAllAction }));
    fireEvent.click(
      screen.getByRole("button", { name: data.danger.confirmDeleteAllAction }),
    );
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "move all projects to recycle bin",
        expect.anything(),
        data.danger.moveFailed,
      ),
    );
  });

  it("reports a bulk recycle that stopped part way", async () => {
    useFilesStore.setState({
      projects: [project, { ...project, id: "notes", name: "Notes" }],
    } as unknown as ReturnType<typeof useFilesStore.getState>);
    mocks.recycleProject
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("busy"));
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByRole("heading", { name: data.danger.title });
    fireEvent.click(screen.getByRole("button", { name: data.danger.deleteAllAction }));
    fireEvent.click(
      screen.getByRole("button", { name: data.danger.confirmDeleteAllAction }),
    );
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "move all projects to recycle bin",
        expect.anything(),
        i18n.t(($) => $.shell.settings.data.danger.movePartial, { count: 1 }),
      ),
    );
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it("reports the move once even when the library list fails to refresh", async () => {
    const failure = new Error("list unavailable");
    mocks.refreshProjects.mockRejectedValue(failure);
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByRole("heading", { name: data.danger.title });
    fireEvent.click(screen.getByRole("button", { name: data.danger.deleteAllAction }));
    fireEvent.click(
      screen.getByRole("button", { name: data.danger.confirmDeleteAllAction }),
    );
    await waitFor(() =>
      expect(mocks.success).toHaveBeenCalledWith(
        i18n.t(($) => $.shell.settings.data.danger.movedCount, { count: 1 }),
      ),
    );
    expect(mocks.logError).toHaveBeenCalledWith(
      "refresh projects after moving them to the recycle bin",
      failure,
    );
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });

  it("adds no error of its own when the open project could not close", async () => {
    useFilesStore.setState({ projectId: "active-paper" });
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByRole("heading", { name: data.danger.title });
    fireEvent.click(screen.getByRole("button", { name: data.danger.deleteAllAction }));
    fireEvent.click(
      screen.getByRole("button", { name: data.danger.confirmDeleteAllAction }),
    );
    await waitFor(() =>
      expect(mocks.logError).toHaveBeenCalledWith(
        "move all projects to recycle bin",
        expect.any(String),
      ),
    );
    expect(mocks.closeProject).toHaveBeenCalledOnce();
    expect(mocks.recycleProject).not.toHaveBeenCalled();
    expect(mocks.notifyError).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: data.danger.deleteAllAction }),
      ).toBeEnabled(),
    );
  });

  it("keeps Delete all busy after a remount until the first run ends", async () => {
    const pending = deferred();
    mocks.recycleProject.mockReturnValue(pending.promise);
    openSettings("data");
    const first = render(<SettingsModal />);
    await screen.findByRole("heading", { name: data.danger.title });
    fireEvent.click(screen.getByRole("button", { name: data.danger.deleteAllAction }));
    fireEvent.click(
      screen.getByRole("button", { name: data.danger.confirmDeleteAllAction }),
    );
    await waitFor(() => expect(mocks.recycleProject).toHaveBeenCalledOnce());
    first.unmount();

    render(<SettingsModal />);
    await screen.findByRole("heading", { name: data.danger.title });
    expect(screen.getByRole("button", { name: data.danger.deleting })).toBeDisabled();

    pending.resolve();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: data.danger.deleteAllAction }),
      ).toBeEnabled(),
    );
    expect(mocks.recycleProject).toHaveBeenCalledOnce();
    expect(mocks.success).toHaveBeenCalledOnce();
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });
});

describe("Settings tour guides", () => {
  it("removes guide controls without changing saved tour progress", () => {
    useTourStore.getState().complete("home");
    const progress = useTourStore.getState().tours;
    openSettings("general");
    render(<SettingsModal />);

    expect(screen.queryByText("Guided tours")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /tour/i })).not.toBeInTheDocument();
    expect(useTourStore.getState().tours).toEqual(progress);
  });
});

describe("Settings confirmations that are cancelled", () => {
  async function cancelDialog() {
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getAllByRole("button", { name: /Cancel/ })[0]);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  }

  it("keeps a recycled project when its permanent deletion is cancelled", async () => {
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByText(recycled.name);

    fireEvent.click(screen.getByRole("button", { name: data.recycleBin.deleteOne.replace("{{name}}", recycled.name) }));
    await cancelDialog();

    expect(mocks.permanentlyDeleteRecycledProject).not.toHaveBeenCalled();
  });

  it("keeps the Recycle Bin when clearing it is cancelled", async () => {
    openSettings("data");
    render(<SettingsModal />);
    await screen.findByText(recycled.name);

    fireEvent.click(screen.getByRole("button", { name: data.recycleBin.clearAll }));
    await cancelDialog();

    expect(mocks.permanentlyDeleteRecycledProject).not.toHaveBeenCalled();
  });

  it("keeps every project when moving them all is cancelled", async () => {
    openSettings("data");
    render(<SettingsModal />);

    fireEvent.click(await screen.findByRole("button", { name: data.danger.deleteAllAction }));
    await cancelDialog();

    expect(mocks.recycleProject).not.toHaveBeenCalled();
  });

});

describe("Settings storage and help", () => {
  it("explains storage details that could not be calculated and calculates them again", async () => {
    mocks.libraryStorageSummary.mockRejectedValueOnce(new Error("permission denied"));
    openSettings("data");
    render(<SettingsModal />);

    expect(await screen.findByText(data.storage.error)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: data.storage.refresh }));

    await waitFor(() => expect(mocks.libraryStorageSummary).toHaveBeenCalledTimes(2));
  });

  it("copies version and system details for a bug report", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    openSettings("help");
    render(<SettingsModal />);
    await screen.findByText("v0.4.3");

    fireEvent.click(screen.getByRole("button", { name: enShell.settings.help.copyInfo }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("Simpleafy v0.4.3 · macos aarch64 · OS 15.1"));
  });

  it("reports a crash without offering to restart a tour", async () => {
    openSettings("help");
    render(<SettingsModal />);

    fireEvent.click(await screen.findByRole("button", { name: enShell.settings.help.resources.reportCrash }));
    expect(mocks.reportCrashToGithub).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Start tour" })).not.toBeInTheDocument();
  });
});
