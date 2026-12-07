// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const importSelectedFile = vi.fn(async (_path: string) => true);
const pickOpenPath = vi.fn(async () => null as unknown);
const notifyError = vi.fn();

vi.mock("@/features/project-import", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/project-import")>(),
  importSelectedFile: (...args: unknown[]) =>
    importSelectedFile(...(args as [string])),
}));

vi.mock("@/lib/native-file-dialog", () => ({
  pickOpenPath: (...args: unknown[]) => pickOpenPath(...(args as [])),
}));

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

import enLibrary from "@/i18n/locales/en/library.json" with { type: "json" };
import { ProjectImportMenu } from "@/components/library/ProjectImportMenu";
import { useSettingsStore } from "@/store/settings";

const onImportSelected = vi.fn();
const triggerLabel = "open-import";

function renderMenu() {
  return render(
    <ProjectImportMenu
      onImportSelected={onImportSelected}
      trigger={(busy) => (
        <button type="button" aria-label={triggerLabel} data-busy={busy}>
          <span>{triggerLabel}</span>
        </button>
      )}
    />,
  );
}

function openMenu() {
  fireEvent.pointerDown(screen.getByRole("button", { name: triggerLabel }), {
    button: 0,
    ctrlKey: false,
  });
}

beforeEach(() => {
  importSelectedFile.mockReset();
  importSelectedFile.mockResolvedValue(true);
  pickOpenPath.mockReset();
  pickOpenPath.mockResolvedValue(null);
  notifyError.mockReset();
  onImportSelected.mockReset();
  useSettingsStore.setState({ settingsOpen: false, settingsScrollTarget: null });
});

describe("ProjectImportMenu local imports", () => {
  it("imports a chosen project archive", async () => {
    pickOpenPath.mockResolvedValue("/tmp/project.zip");
    renderMenu();
    openMenu();
    fireEvent.click(screen.getByText(enLibrary.import.menu.project));
    await waitFor(() =>
      expect(importSelectedFile).toHaveBeenCalledWith("/tmp/project.zip"),
    );
    expect(onImportSelected).toHaveBeenCalledTimes(1);
    expect(pickOpenPath).toHaveBeenCalledWith(
      expect.objectContaining({
        title: enLibrary.import.picker.projectTitle,
        filters: [expect.objectContaining({
          name: enLibrary.import.picker.projectFilter,
          extensions: ["zip"],
        })],
      }),
    );
  });

  it("does nothing when the picker is dismissed", async () => {
    renderMenu();
    openMenu();
    fireEvent.click(screen.getByText(enLibrary.import.menu.project));
    await waitFor(() => expect(pickOpenPath).toHaveBeenCalledTimes(1));
    expect(importSelectedFile).not.toHaveBeenCalled();
    expect(onImportSelected).not.toHaveBeenCalled();
  });

  it("reports a failed import", async () => {
    pickOpenPath.mockResolvedValue("/tmp/project.zip");
    importSelectedFile.mockRejectedValue(new Error("bad archive"));
    renderMenu();
    openMenu();
    fireEvent.click(screen.getByText(enLibrary.import.menu.project));
    await waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
  });
});

describe("ProjectImportMenu Git entry", () => {
  it("names the entry after Git, not a single host", () => {
    renderMenu();
    openMenu();
    expect(screen.getByTestId("import-git")).toHaveTextContent(enLibrary.import.menu.git);
  });

  it("opens the clone view from the menu", async () => {
    renderMenu();
    openMenu();

    fireEvent.click(screen.getByTestId("import-git"));

    expect(await screen.findByTestId("project-import-clone-url")).toBeInTheDocument();
    expect(screen.getByTestId("project-import-dialog")).toHaveTextContent(enLibrary.import.gitTitle);
  });
});
