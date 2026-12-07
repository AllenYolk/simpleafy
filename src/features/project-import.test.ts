import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  files: { projectId: null as string | null },
  gitCloneProject: vi.fn(),
  importArxivEprint: vi.fn(),
  importProject: vi.fn(),
  openProject: vi.fn(),
  refreshProjects: vi.fn(),
}));

vi.mock("@/lib/tauri", () => ({
  gitCloneProject: mocks.gitCloneProject,
  importArxivEprint: mocks.importArxivEprint,
}));

vi.mock("@/store/files", () => ({
  useFilesStore: {
    getState: () => ({
      projectId: mocks.files.projectId,
      importProject: mocks.importProject,
      openProject: mocks.openProject,
      refreshProjects: mocks.refreshProjects,
    }),
  },
}));

import {
  cloneRepository,
  importArxivPaper,
  importFileKind,
  importSelectedFile,
  normalizeArxivImportId,
} from "./project-import";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.files.projectId = null;
  mocks.gitCloneProject.mockResolvedValue("cloned-project");
  mocks.importProject.mockResolvedValue("archive-project");
  mocks.openProject.mockImplementation(async (id: string) => {
    mocks.files.projectId = id;
  });
  mocks.refreshProjects.mockResolvedValue(undefined);
});

describe("project import file detection", () => {
  it("takes a project archive and refuses every other document type", () => {
    expect(importFileKind("Paper.ZIP")).toBe("project");
    expect(importFileKind("Draft.docx")).toBeNull();
    expect(importFileKind("notes.md")).toBeNull();
    expect(importFileKind("notes.markdown")).toBeNull();
    expect(importFileKind("page.html")).toBeNull();
    expect(importFileKind("page.htm")).toBeNull();
    expect(importFileKind("paper.typ")).toBeNull();
    expect(importFileKind("notes.txt")).toBeNull();
  });
});

describe("project file import", () => {
  it("keeps ZIP archives on the existing project importer", async () => {
    await expect(importSelectedFile("/tmp/paper.zip")).resolves.toBe(true);

    expect(mocks.importProject).toHaveBeenCalledWith("/tmp/paper.zip");
  });

  it("refuses a file that is not a project archive", async () => {
    await expect(importSelectedFile("/tmp/paper.docx")).rejects.toThrow();
    expect(mocks.importProject).not.toHaveBeenCalled();
  });

  it("imports an arXiv e-print by id and lets the opened project confirm it", async () => {
    mocks.importArxivEprint.mockResolvedValue("arxiv-project");

    await expect(importArxivPaper("arXiv:2301.01234")).resolves.toBe(true);

    expect(mocks.importArxivEprint).toHaveBeenCalledWith("2301.01234");
    expect(mocks.openProject).toHaveBeenCalledWith("arxiv-project");
  });
});

describe("Git repository import", () => {
  it("clones a repository and opens it", async () => {
    await cloneRepository("  git@codeberg.org:me/paper.git  ");

    expect(mocks.gitCloneProject).toHaveBeenCalledWith("git@codeberg.org:me/paper.git");
    expect(mocks.refreshProjects).toHaveBeenCalledOnce();
    expect(mocks.openProject).toHaveBeenCalledWith("cloned-project");
  });
});

describe("import identifier validation", () => {
  it.each([
    ["https://arxiv.org/abs/2301.01234v2?context=cs", "2301.01234v2"],
    ["https://arxiv.org/pdf/math.GT/0309136v1.pdf", "math.GT/0309136v1"],
    [" arXiv: 2301.01234 ", "2301.01234"],
  ])("accepts paper link or id %s", (input, expected) => {
    expect(normalizeArxivImportId(input)).toBe(expected);
  });
  it.each(["https://arxiv.org.evil.test/abs/2301.01234", "https://example.com/2301.01234", "", "../2301.01234", "2301.01234v0"])("rejects invalid id %s", (input) => {
    expect(() => normalizeArxivImportId(input)).toThrow("arXiv");
  });
});
