// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getConfig, initialState } from "@/lib/tauri";
import { appQueryClient } from "@/lib/query";
import { projectsKey } from "@/lib/queries/projects";
import { useFilesStore } from "@/store/files";
import { getConfigCached, invalidateConfigCache } from "@/lib/config-cache";
import { appRun } from "@/lib/window-events";
import { toast } from "@/lib/toast";
import { getSnapshotConfig, getSnapshotPendingOpen, hydrateFromSnapshot } from "./initial-state";

vi.mock("@/lib/tauri", () => ({
  initialState: vi.fn(),
  listProjects: vi.fn(),
  getConfig: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({
  notifyError: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

const mockInitial = vi.mocked(initialState);
const mockGetConfig = vi.mocked(getConfig);

const PROJECTS = [
  { id: "b", name: "B", updated_at: 5 },
  { id: "a", name: "A", updated_at: 9 },
] as never[];

describe("startup snapshot hydration", () => {
  beforeEach(() => {
    mockInitial.mockReset();
    mockGetConfig.mockReset();
    vi.mocked(toast.error).mockReset();
    invalidateConfigCache();
    appQueryClient().clear();
    useFilesStore.setState({ projects: [], projectsLoaded: false });
  });

  it("seeds the project listing store and query cache before first render", async () => {
    mockInitial.mockResolvedValue({
      config: {
        ai_provider: "openai",
        ai_personas: [],
        ai_starter_personas_seeded: true,
      } as never,
      projects: PROJECTS,
    });

    await hydrateFromSnapshot();

    const files = useFilesStore.getState();
    expect(files.projectsLoaded).toBe(true);
    expect(files.projects.map((p) => p.id)).toEqual(["a", "b"]);
    expect(appQueryClient().getQueryData(projectsKey)).toEqual(PROJECTS);
    expect(getSnapshotConfig()?.ai_provider).toBe("openai");
  });

  it("keeps the folders the OS asked to open so the splash can name them", async () => {
    mockInitial.mockResolvedValue({
      config: { ai_starter_personas_seeded: true } as never,
      projects: [],
      pending_open: [{ token: "t1", display_name: "thesis", source: "launch" }],
      run: "run-1",
    });

    await hydrateFromSnapshot();

    expect(getSnapshotPendingOpen()).toEqual([
      { token: "t1", display_name: "thesis", source: "launch" },
    ]);
    expect(appRun()).toBe("run-1");
  });

  it("treats a snapshot from an older backend as having nothing to open", async () => {
    mockInitial.mockResolvedValue({
      config: { ai_starter_personas_seeded: true } as never,
      projects: [],
    });

    await hydrateFromSnapshot();

    expect(getSnapshotPendingOpen()).toEqual([]);
  });




  it("preserves legacy config without seeding personas during startup", async () => {
    const config = { ai_personas: [{ id: "saved-persona" }], ai_starter_personas_seeded: false };
    mockInitial.mockResolvedValue({ config, projects: PROJECTS } as never);
    await hydrateFromSnapshot();
    expect(getSnapshotConfig()).toEqual(config);
    await expect(getConfigCached()).resolves.toEqual(config);
  });

  it("hands the startup config to later config reads without another IPC", async () => {
    mockInitial.mockResolvedValue({
      config: { ai_provider: "openai", ai_starter_personas_seeded: true } as never,
      projects: PROJECTS,
    });

    await hydrateFromSnapshot();

    await expect(getConfigCached()).resolves.toMatchObject({ ai_provider: "openai" });
    expect(mockGetConfig).not.toHaveBeenCalled();
  });


  it("leaves config reads to the backend when the snapshot had no config", async () => {
    mockInitial.mockResolvedValue({ config: null, projects: PROJECTS });
    mockGetConfig.mockResolvedValue({ ai_provider: "openai" } as never);

    await hydrateFromSnapshot();

    await expect(getConfigCached()).resolves.toMatchObject({ ai_provider: "openai" });
    expect(mockGetConfig).toHaveBeenCalledTimes(1);
  });

  it("never throws when the backend snapshot is unavailable", async () => {
    mockInitial.mockRejectedValue(new Error("no backend"));

    await expect(hydrateFromSnapshot()).resolves.toBeUndefined();
    expect(useFilesStore.getState().projectsLoaded).toBe(false);
  });

  it("tells the author when their settings file was damaged and set aside", async () => {
    mockInitial.mockResolvedValue({
      config: { ai_starter_personas_seeded: true } as never,
      projects: [],
      damaged_config: {
        path: "/home/me/.simpleafy/config.json.corrupt-1",
        reason: "config.json is corrupt: expected value",
        keptAt: 1,
      },
    });

    await hydrateFromSnapshot();

    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when no settings file was damaged", async () => {
    mockInitial.mockResolvedValue({
      config: { ai_starter_personas_seeded: true } as never,
      projects: [],
    });

    await hydrateFromSnapshot();

    expect(toast.error).not.toHaveBeenCalled();
  });
});
