// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  notifyError: vi.fn(),
  pickOpenPath: vi.fn(),
  linux: false,
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (command: string, args?: unknown) =>
    command === "list_file_tree"
      ? { entries: await mocks.invoke("list_files", args), truncated: false }
      : mocks.invoke(command, args),
  isTauri: () => false,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ setFocus: vi.fn() }),
}));
vi.mock("@/lib/native-file-dialog", () => ({ pickOpenPath: mocks.pickOpenPath }));
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils")>()),
  get isLinux() {
    return mocks.linux;
  },
}));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  notifyError: mocks.notifyError,
  toast: {
    info: vi.fn(),
    infoUnique: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    errorUnique: vi.fn(),
    dismiss: vi.fn(),
  },
}));

import enWorkspace from "@/i18n/locales/en/workspace.json" with { type: "json" };
import { LATEX_ENGINE } from "@/lib/document-engine";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { FileTree } from "./FileTree";

const files = enWorkspace.files;

const TREE = [
  { path: "main.tex", is_dir: false },
  { path: "evicted.tex", is_dir: false, placeholder: true },
  { path: "chapters", is_dir: true },
  { path: "chapters/intro.tex", is_dir: false, placeholder: true },
];

beforeEach(() => {
  mocks.invoke.mockReset().mockImplementation(async (command: string) => {
    if (command === "list_files") return TREE;
    if (command === "read_file") return "content";
    if (command === "project_mutation_generation") return 0;
    if (command === "project_engine") return LATEX_ENGINE;
    return undefined;
  });
  mocks.linux = false;
  mocks.notifyError.mockReset();
  mocks.pickOpenPath.mockReset().mockResolvedValue(null);
  useSettingsStore.setState({ hiddenFilePatterns: [] });
  useFilesStore.setState({
    projectId: "project",
    tree: TREE,
    files: {},
    openTabs: [],
    activePath: null,
    mainDoc: "main.tex",
    engine: LATEX_ENGINE,
    engineLoaded: true,
  });
});

describe("cloud-only files", () => {
  it("marks a file that is not downloaded yet and leaves downloaded files alone", async () => {
    render(<FileTree />);

    const evicted = await screen.findByRole("treeitem", { name: /^evicted\.tex/ });
    expect(within(evicted).getByTestId("file-cloud-only")).toHaveTextContent(files.cloudOnly);
    expect(evicted).toHaveAttribute("title", files.cloudOnlyHint);

    const local = screen.getByRole("treeitem", { name: /^main\.tex/ });
    expect(within(local).queryByTestId("file-cloud-only")).toBeNull();
    expect(local).not.toHaveAttribute("title");
  });

  it("marks a cloud-only file inside a folder", async () => {
    render(<FileTree />);

    fireEvent.click(await screen.findByRole("treeitem", { name: /^chapters/ }));
    const intro = await screen.findByRole("treeitem", { name: /^intro\.tex/ });
    expect(within(intro).getByTestId("file-cloud-only")).toBeInTheDocument();
  });

  it("still opens a cloud-only file, which downloads it", async () => {
    render(<FileTree />);

    fireEvent.click(await screen.findByRole("treeitem", { name: /^evicted\.tex/ }));
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("read_file", expect.objectContaining({ path: "evicted.tex" })),
    );
  });
});
