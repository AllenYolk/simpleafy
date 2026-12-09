// @vitest-environment jsdom

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ConflictCopyDialog from "./ConflictCopyDialog";

const mocks = vi.hoisted(() => ({
  existingProjectFiles: vi.fn(),
  readFileContent: vi.fn(),
  deleteFile: vi.fn(),
  writeProjectFile: vi.fn(),
  dismissConflicts: vi.fn(),
}));

vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  existingProjectFiles: mocks.existingProjectFiles,
  readFileContent: mocks.readFileContent,
  deleteFile: mocks.deleteFile,
}));

vi.mock("@/store/files", () => ({
  useFilesStore: {
    getState: () => ({
      writeProjectFile: mocks.writeProjectFile,
    }),
  },
}));

vi.mock("@/store/cloud", () => ({
  useCloudStore: {
    getState: () => ({
      dismissConflicts: mocks.dismissConflicts,
    }),
  },
}));

vi.mock("@/components/editor/diff/InlineDiffPreview", () => ({
  InlineDiffPreview: ({
    path,
    oldText,
    newText,
  }: {
    path: string;
    oldText: string;
    newText: string;
  }) => (
    <div data-testid="inline-diff-stub">
      <span>{path}</span>
      <span>{oldText}</span>
      <span>{newText}</span>
    </div>
  ),
}));

beforeEach(() => {
  mocks.existingProjectFiles.mockReset();
  mocks.readFileContent.mockReset();
  mocks.deleteFile.mockReset().mockResolvedValue({ path: "", generation: 1 });
  mocks.writeProjectFile.mockReset().mockResolvedValue(undefined);
  mocks.dismissConflicts.mockReset().mockResolvedValue(undefined);
});

describe("ConflictCopyDialog", () => {
  it("compares a LaTeX conflict copy, applies the other device's version, and dismisses when resolved", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const copyPath = "sections/intro (mini 2026-12-09).tex";

    mocks.existingProjectFiles.mockResolvedValue([copyPath]);
    mocks.readFileContent.mockImplementation(async (_pid: string, path: string) => {
      if (path === "sections/intro.tex") return "local draft";
      if (path === copyPath) return "remote draft";
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <ConflictCopyDialog
        conflict={{ projectId: "proj-1", title: "NeurIPS Paper", copies: [copyPath] }}
        onClose={onClose}
      />,
    );

    expect(await screen.findByTestId("inline-diff-stub")).toBeInTheDocument();
    expect(screen.getByText("local draft")).toBeInTheDocument();
    expect(screen.getByText("remote draft")).toBeInTheDocument();

    await user.click(screen.getByTestId("cloud-conflict-use-copy"));

    await waitFor(() => {
      expect(mocks.writeProjectFile).toHaveBeenCalledWith(
        "proj-1",
        "sections/intro.tex",
        "remote draft",
        expect.objectContaining({ closedProject: true }),
      );
      expect(mocks.deleteFile).toHaveBeenCalledWith("proj-1", copyPath, undefined, false);
      expect(mocks.dismissConflicts).toHaveBeenCalledWith("proj-1");
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("keeps the local version without overwriting the original file", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const copyPath = "main (mini 2026-12-09).tex";

    mocks.existingProjectFiles.mockResolvedValue([copyPath]);
    mocks.readFileContent.mockResolvedValue("content");

    render(
      <ConflictCopyDialog
        conflict={{ projectId: "proj-1", title: "Paper", copies: [copyPath] }}
        onClose={onClose}
      />,
    );

    expect(await screen.findByTestId("inline-diff-stub")).toBeInTheDocument();
    await user.click(screen.getByTestId("cloud-conflict-keep-mine"));

    await waitFor(() => {
      expect(mocks.writeProjectFile).not.toHaveBeenCalled();
      expect(mocks.deleteFile).toHaveBeenCalledWith("proj-1", copyPath, undefined, false);
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("handles binary conflict copies gracefully without attempting a text diff", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const copyPath = "figures/plot (mini 2026-12-09).png";

    mocks.existingProjectFiles.mockResolvedValue([copyPath]);

    render(
      <ConflictCopyDialog
        conflict={{ projectId: "proj-1", title: "Paper", copies: [copyPath] }}
        onClose={onClose}
      />,
    );

    expect(await screen.findByTestId("cloud-conflict-delete-copy")).toBeInTheDocument();
    expect(mocks.readFileContent).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("cloud-conflict-delete-copy"));

    await waitFor(() => {
      expect(mocks.deleteFile).toHaveBeenCalledWith("proj-1", copyPath, undefined, false);
      expect(onClose).toHaveBeenCalled();
    });
  });
});
