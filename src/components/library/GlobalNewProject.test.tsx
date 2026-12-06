// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";

const notifyError = vi.fn();
const logError = vi.fn();
const finishHomeTourAfterProjectCreation = vi.fn();
let crashOnOpen = false;

vi.mock("@/lib/toast", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    update: vi.fn(),
    dismiss: vi.fn(),
  },
  notifyError: (...args: unknown[]) => notifyError(...args),
}));

vi.mock("@/lib/log", () => ({
  logError: (...args: unknown[]) => logError(...args),
}));

vi.mock("@/lib/tours/coordinator", () => ({
  finishHomeTourAfterProjectCreation: (...args: unknown[]) =>
    finishHomeTourAfterProjectCreation(...args),
}));

vi.mock("@/components/library/NewProjectDialog", () => ({
  NewProjectDialog: ({
    open,
    busy,
    allowClose,
    allowEnterSubmit,
    onClose,
    onCreate,
    onProjectOpened,
  }: {
    open: boolean;
    busy?: boolean;
    allowClose?: boolean;
    allowEnterSubmit?: boolean;
    onClose: () => void;
    onCreate: (name: string, color: string) => void;
    onProjectOpened?: () => void;
  }) => {
    if (open && crashOnOpen) throw new Error("dialog broke");
    return open ? (
      <div
        data-testid="new-project-dialog"
        data-busy={String(Boolean(busy))}
        data-allow-close={String(allowClose)}
        data-allow-enter={String(allowEnterSubmit)}
      >
        <button
          type="button"
          data-testid="dialog-create"
          onClick={() => onCreate("  My Paper  ", "indigo")}
        >
          <span>{"create"}</span>
        </button>
        <button
          type="button"
          data-testid="dialog-create-unnamed"
          onClick={() => onCreate("   ", "indigo")}
        >
          <span>{"create-unnamed"}</span>
        </button>
        <button type="button" data-testid="dialog-project-opened" onClick={() => onProjectOpened?.()}>
          <span>{"project opened"}</span>
        </button>
        <button type="button" data-testid="dialog-close" onClick={onClose}>
          <span>{"close"}</span>
        </button>
      </div>
    ) : null;
  },
}));

import enLibrary from "@/i18n/locales/en/library.json" with { type: "json" };
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { GlobalNewProject } from "@/components/library/GlobalNewProject";
import { toast } from "@/lib/toast";
import { useFilesStore } from "@/store/files";
import { useProjectColorsStore } from "@/store/project-colors";
import { useSettingsStore } from "@/store/settings";
import { useTourStore } from "@/store/tours";

const createProject = vi.fn(async () => "proj-1");

beforeEach(() => {
  notifyError.mockReset();
  logError.mockReset();
  finishHomeTourAfterProjectCreation.mockReset();
  vi.mocked(toast.error).mockClear();
  crashOnOpen = false;
  createProject.mockReset();
  createProject.mockResolvedValue("proj-1");
  useFilesStore.setState({ createProject, projectId: null });
  useProjectColorsStore.setState({ colors: {} });
  useSettingsStore.setState({ newProjectOpen: true });
  useTourStore.setState({ activeTourId: null });
});

describe("GlobalNewProject", () => {
  it("closes only the dialog when it crashes, and opens again", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    crashOnOpen = true;
    render(
      <>
        <p data-testid="rest-of-app">{"library"}</p>
        <GlobalNewProject />
      </>,
    );

    await waitFor(() => expect(useSettingsStore.getState().newProjectOpen).toBe(false));
    expect(screen.getByTestId("rest-of-app")).toBeInTheDocument();
    expect(screen.queryByTestId("new-project-dialog")).not.toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(enShell.errorBoundary.surfaceClosed);
    expect(logError).toHaveBeenCalledWith("UI crash", expect.stringContaining("Error: dialog broke"));

    crashOnOpen = false;
    act(() => useSettingsStore.setState({ newProjectOpen: true }));
    expect(screen.getByTestId("new-project-dialog")).toBeInTheDocument();
    errors.mockRestore();
  });

  it("renders nothing while the dialog is closed", () => {
    useSettingsStore.setState({ newProjectOpen: false });
    render(<GlobalNewProject />);
    expect(
      screen.queryByTestId("new-project-dialog"),
    ).not.toBeInTheDocument();
  });

  it("creates a blank project from the dialog and closes", async () => {
    render(<GlobalNewProject />);
    await act(async () => {
      screen.getByTestId("dialog-create").click();
    });
    expect(createProject).toHaveBeenCalledWith("My Paper");
    expect(useProjectColorsStore.getState().get("proj-1")).toBe("indigo");
    await waitFor(() =>
      expect(useSettingsStore.getState().newProjectOpen).toBe(false),
    );
    expect(finishHomeTourAfterProjectCreation).toHaveBeenCalledTimes(1);
  });

  it("names an unnamed project", async () => {
    render(<GlobalNewProject />);
    await act(async () => {
      screen.getByTestId("dialog-create-unnamed").click();
    });
    expect(createProject).toHaveBeenCalledWith(enLibrary.newProject.untitled);
  });

  it("reports a creation failure and closes", async () => {
    createProject.mockRejectedValue(new Error("disk full"));
    render(<GlobalNewProject />);
    await act(async () => {
      screen.getByTestId("dialog-create").click();
    });
    await waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
    expect(useSettingsStore.getState().newProjectOpen).toBe(false);
  });

  it("closes from the dialog", () => {
    render(<GlobalNewProject />);
    screen.getByTestId("dialog-close").click();
    expect(useSettingsStore.getState().newProjectOpen).toBe(false);
  });

  it("holds the dialog open while the home tour runs", () => {
    useTourStore.setState({ activeTourId: "home" });
    render(<GlobalNewProject />);
    const dialog = screen.getByTestId("new-project-dialog");
    expect(dialog).toHaveAttribute("data-allow-close", "false");
    expect(dialog).toHaveAttribute("data-allow-enter", "false");
    dialog.querySelector<HTMLButtonElement>('[data-testid="dialog-close"]')?.click();
    expect(useSettingsStore.getState().newProjectOpen).toBe(true);
  });

  it("closes once an imported project has opened, even mid home tour, so New project opens again", () => {
    useTourStore.setState({ activeTourId: "home" });
    render(<GlobalNewProject />);
    act(() => {
      screen.getByTestId("dialog-project-opened").click();
    });
    expect(useSettingsStore.getState().newProjectOpen).toBe(false);
    expect(finishHomeTourAfterProjectCreation).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("new-project-dialog")).not.toBeInTheDocument();

    act(() => useSettingsStore.getState().setNewProjectOpen(true));
    expect(screen.getByTestId("new-project-dialog")).toBeInTheDocument();
  });

  it("chains the workspace tour once the project toolbar appears", async () => {
    const start = vi.fn(() => true);
    useTourStore.setState({ activeTourId: null, start });
    render(<GlobalNewProject />);
    createProject.mockImplementation(async () => {
      useFilesStore.setState({ projectId: "proj-1" });
      const toolbar = document.createElement("div");
      toolbar.dataset.tour = "project-toolbar";
      toolbar.getClientRects = () => [{}] as unknown as DOMRectList;
      document.body.append(toolbar);
      return "proj-1";
    });
    await act(async () => {
      screen.getByTestId("dialog-create").click();
    });
    await waitFor(() => expect(start).toHaveBeenCalledWith("workspace"));
  });

  it("does not start the workspace tour twice when it is already running", async () => {
    const start = vi.fn(() => true);
    render(<GlobalNewProject />);
    createProject.mockImplementation(async () => {
      useTourStore.setState({ activeTourId: "workspace", start });
      return "proj-1";
    });

    await act(async () => {
      screen.getByTestId("dialog-create").click();
    });

    expect(start).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().newProjectOpen).toBe(false);
  });
});
