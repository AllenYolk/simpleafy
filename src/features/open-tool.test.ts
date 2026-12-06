// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDiagramComposerStore } from "@/store/diagram-composer";
import { useFilesStore } from "@/store/files";
import { useHomeViewStore } from "@/store/home-view";
import { useNotesViewStore } from "@/store/notes-view";

import {
  openDiagramComposer,
  openDiagramComposerChooser,
  openHomePage,
  openNotes,
} from "./open-tool";

beforeEach(() => {
  vi.clearAllMocks();
  useHomeViewStore.setState({
    page: "library",
    queuedPageAfterProjectClose: null,
  });
  useFilesStore.setState({
    projectId: null,
    closeProject: vi.fn().mockResolvedValue(undefined),
  });
  useDiagramComposerStore.setState({ language: "tikz", requestId: 0, chooserOpen: false });
  useNotesViewStore.setState({ requestedNoteId: null });
});

describe("home navigation", () => {
  it("opens an ordinary home page directly when no project is active", async () => {
    await openHomePage("deadlines");
    expect(useHomeViewStore.getState().page).toBe("deadlines");
    expect(useFilesStore.getState().closeProject).not.toHaveBeenCalled();
  });

  it("opens the diagram composer over the active project", async () => {
    useFilesStore.setState({ projectId: "paper" });
    await openHomePage("diagram-composer");
    expect(useHomeViewStore.getState().page).toBe("diagram-composer");
    expect(useHomeViewStore.getState().queuedPageAfterProjectClose).toBeNull();
    expect(useFilesStore.getState().closeProject).not.toHaveBeenCalled();
  });

  it("queues a standalone page until the active project closes", async () => {
    const closeProject = vi.fn().mockImplementation(async () => {
      useFilesStore.setState({ projectId: null });
    });
    useFilesStore.setState({ projectId: "paper", closeProject });
    await openHomePage("deadlines");
    expect(closeProject).toHaveBeenCalledOnce();
    expect(useHomeViewStore.getState().queuedPageAfterProjectClose).toBe("deadlines");
  });

  it("clears a queued page when project closing is declined", async () => {
    useFilesStore.setState({
      projectId: "paper",
      closeProject: vi.fn().mockResolvedValue(undefined),
    });
    await openHomePage("deadlines");
    expect(useHomeViewStore.getState().queuedPageAfterProjectClose).toBeNull();
  });
});

describe("diagram composer entry", () => {
  it("opens the chooser without leaving the current page", () => {
    useFilesStore.setState({ projectId: "paper" });
    openDiagramComposerChooser();
    expect(useDiagramComposerStore.getState().chooserOpen).toBe(true);
    expect(useHomeViewStore.getState().page).toBe("library");
    expect(useFilesStore.getState().closeProject).not.toHaveBeenCalled();
  });

  it.each(["tikz", "typst", "mermaid"] as const)(
    "opens the composer in %s and closes the chooser",
    async (language) => {
      useDiagramComposerStore.setState({ chooserOpen: true });
      await openDiagramComposer(language);
      expect(useDiagramComposerStore.getState()).toMatchObject({
        language,
        requestId: 1,
        chooserOpen: false,
      });
      expect(useHomeViewStore.getState().page).toBe("diagram-composer");
    },
  );

  it("opens the composer over the active project in the requested language", async () => {
    useFilesStore.setState({ projectId: "paper" });
    await openDiagramComposer("typst");
    expect(useDiagramComposerStore.getState().language).toBe("typst");
    expect(useHomeViewStore.getState().page).toBe("diagram-composer");
    expect(useHomeViewStore.getState().queuedPageAfterProjectClose).toBeNull();
    expect(useFilesStore.getState().closeProject).not.toHaveBeenCalled();
  });
});

describe("notes entry", () => {
  it("opens Notes on its home when no note is named", async () => {
    useNotesViewStore.setState({ requestedNoteId: "stale" });
    await openNotes();
    expect(useHomeViewStore.getState().page).toBe("notes");
    expect(useNotesViewStore.getState().requestedNoteId).toBeNull();
  });

  it("asks Notes to open the named note", async () => {
    await openNotes("note-7");
    expect(useHomeViewStore.getState().page).toBe("notes");
    expect(useNotesViewStore.getState().take()).toBe("note-7");
  });

  it("opens Notes over the active project without closing it", async () => {
    useFilesStore.setState({ projectId: "paper" });
    await openNotes("note-7");
    expect(useHomeViewStore.getState().page).toBe("notes");
    expect(useHomeViewStore.getState().queuedPageAfterProjectClose).toBeNull();
    expect(useFilesStore.getState().closeProject).not.toHaveBeenCalled();
  });
});
