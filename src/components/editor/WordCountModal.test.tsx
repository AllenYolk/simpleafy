// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_DOCUMENT_STATS } from "@/lib/document-stats";
import { useFilesStore } from "@/store/files";
import { useProofreadingStore } from "@/store/proofreading";
import { useSettingsStore } from "@/store/settings";

const collectProjectInfoMock = vi.hoisted(() => vi.fn());

vi.mock("@/components/editor/project-info-data", () => ({
  collectProjectInfo: collectProjectInfoMock,
}));


import { WordCountModal } from "./WordCountModal";

const SNAPSHOT = {
  root: "main.tex",
  fileCount: 3,
  unreadable: [],
  stats: {
    ...EMPTY_DOCUMENT_STATS,
    words: 421,
    wordsInText: 400,
    wordsInHeaders: 14,
    wordsOutsideText: 7,
    headers: 5,
    characters: 900,
    lines: 30,
  },
  files: [],
  selectionWords: null,
};

describe("WordCountModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useFilesStore.setState({ activePath: "main.tex" });
    useSettingsStore.setState({ wordCountOpen: false, spellcheck: false, harper: false });
    useProofreadingStore.setState({
      source: {
        phase: "idle",
        identity: null,
        message: null,
        diagnosticCount: 0,
        diagnostics: [],
        truncated: false,
        activeDictionaryLocale: null,
        retryable: true,
      },
    });
  });

  it("renders nothing and collects nothing while closed", () => {
    const { container } = render(<WordCountModal />);

    expect(container).toBeEmptyDOMElement();
    expect(collectProjectInfoMock).not.toHaveBeenCalled();
  });

  it("collects the document counts once when opened and shows them", async () => {
    collectProjectInfoMock.mockResolvedValue(SNAPSHOT);
    useSettingsStore.setState({ wordCountOpen: true });

    render(<WordCountModal />);

    expect(collectProjectInfoMock).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByText("421")).toBeInTheDocument());
    for (const label of ["Words", "In text", "In headers", "Outside text", "Figures", "Math displayed"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.queryByText("Selection")).toBeNull();
  });

  it("keeps language tools available on failure and retries without showing zero", async () => {
    collectProjectInfoMock.mockRejectedValueOnce(new Error("read failed"))
      .mockResolvedValueOnce({ ...SNAPSHOT, selectionWords: 12 });
    useSettingsStore.setState({ wordCountOpen: true });
    render(<WordCountModal />);
    expect(screen.getByRole("status")).toHaveTextContent("Counting the document");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not read");
    expect(screen.queryByText("Words")).toBeNull();
    expect(screen.getByText(/Proofreading.*main.tex/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("421")).toBeInTheDocument();
    expect(screen.getByText("Selection")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores late results after switching projects", async () => {
    let finish!: (value: typeof SNAPSHOT) => void;
    const first = new Promise<typeof SNAPSHOT>((resolve) => { finish = resolve; });
    collectProjectInfoMock.mockReturnValueOnce(first)
      .mockResolvedValueOnce({ ...SNAPSHOT, root: "new.tex" });
    useFilesStore.setState({ projectId: "first" });
    useSettingsStore.setState({ wordCountOpen: true });
    render(<WordCountModal />);
    act(() => useFilesStore.setState({ projectId: "second" }));
    expect(await screen.findByText("new.tex · 3 files")).toBeInTheDocument();
    await act(async () => finish(SNAPSHOT));
    expect(screen.getByText("new.tex · 3 files")).toBeInTheDocument();
    expect(collectProjectInfoMock.mock.calls[0][0].shouldCommit()).toBe(false);
  });

  it("closes from the Close button", async () => {
    collectProjectInfoMock.mockResolvedValue(SNAPSHOT);
    useSettingsStore.setState({ wordCountOpen: true });

    render(<WordCountModal />);
    await waitFor(() => expect(screen.getByText("421")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(useSettingsStore.getState().wordCountOpen).toBe(false);
  });
});
