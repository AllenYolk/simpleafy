// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
vi.mock("@/lib/agent-turns", async (original) => ({
  ...(await original<typeof import("@/lib/agent-turns")>()),
  agentTurnStatus: vi.fn(),
  agentTurnPreview: vi.fn(),
  agentTurnRevert: vi.fn(),
  agentTurnRedo: vi.fn(),
  agentTurnRevertUnits: vi.fn(),
  agentTurnRedoUnits: vi.fn(),
}));
vi.mock("@/components/editor/cm/theme", () => ({ editorTheme: () => [] }));
vi.mock("@/components/editor/diff/InlineDiffPreview", async (original) => {
  const actual = await original<typeof import("@/components/editor/diff/InlineDiffPreview")>();
  return {
    InlineDiffPreview: (props: ComponentProps<typeof actual.InlineDiffPreview>) =>
      props.setup ? (
        <actual.InlineDiffPreview {...props} />
      ) : (
        <section data-testid="inline-diff" data-path={props.path} aria-label={props.ariaLabel}>
          {`${props.oldText} -> ${props.newText}`}
        </section>
      ),
  };
});

import {
  agentTurnPreview,
  agentTurnRedo,
  agentTurnRedoUnits,
  agentTurnRevert,
  agentTurnRevertUnits,
  agentTurnStatus,
  type TurnChange,
  type TurnChanges,
  type TurnFilePreview,
  type TurnRevertResult,
  type TurnUnit,
  type TurnUnitsResult,
} from "@/lib/agent-turns";
import type { ProjectStateChanged } from "@/lib/tauri";
import { COMPILE_CHECKPOINT_VERSION } from "@/lib/compile-checkpoint";
import { useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { useProjectAnalysisStore } from "@/store/project-analysis";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { deferred, initTestI18n, session } from "@/components/ai/acp/tests/ui-fixtures";
import { useTurnReviewStore } from "./turn-review-store";
import { findScopeReversionForUnit } from "./scope-reversion";
import { TurnChangesCard } from "./TurnChangesCard";

beforeAll(async () => {
  await initTestI18n();
});

const PROJECT_STATE = { projectId: "paper" } as unknown as ProjectStateChanged;
const mutation = vi.fn();

function file(index: number, path: string, overrides: Partial<TurnChange> = {}): TurnChange {
  return {
    index, path, change: "modified", beforeSize: 10, afterSize: 12, added: 2, removed: 1,
    alsoEditedHere: false, build: false, ...overrides,
  };
}

function changes(overrides: Partial<TurnChanges> = {}): TurnChanges {
  return {
    snapshotId: "snap-1",
    files: [file(0, "main.tex", { added: 3, removed: 1 }), file(1, "refs.bib", { change: "added", added: 2, removed: 0 })],
    moreFiles: 0,
    skipped: [],
    overlapped: false,
    unavailable: null,
    ...overrides,
  };
}

function preview(index: number, path: string, overrides: Partial<TurnFilePreview> = {}): TurnFilePreview {
  return {
    index,
    path,
    change: "modified",
    before: "old text",
    after: "new text",
    binary: false,
    tooLarge: false,
    state: "applied",
    units: [],
    ...overrides,
  };
}

function result(reverted: number[], skipped: TurnRevertResult["skipped"] = []): TurnRevertResult {
  return { reverted, skipped, projectState: PROJECT_STATE };
}

beforeEach(() => {
  vi.resetAllMocks();
  useTurnReviewStore.getState().reset();
  useCompileStore.getState().reset();
  useProjectAnalysisStore.getState().reset();
  useAcpSessionsStore.setState({ sessions: {} });
  vi.mocked(agentTurnStatus).mockResolvedValue({ expired: false, files: [] });
  mutation.mockImplementation(async (_projectId: string, action: (generation: number) => Promise<unknown>) => action(7));
  useFilesStore.setState({ projectId: null, mainDoc: "main.tex", engineLoaded: true, engineError: null, runExternalProjectMutation: mutation as never });
});
afterEach(() => cleanup());

function card() {
  return screen.getByTestId("turn-changes");
}

async function expand() {
  const review = within(card()).getByRole("button", { name: "Review" });
  fireEvent.click(review);
  await waitFor(() => expect(review).toHaveAttribute("aria-expanded", "true"));
}

describe("TurnChangesCard", () => {
  it("reports zero kept changes when the turn changed no files", () => {
    const { container } = render(<TurnChangesCard projectId="paper" changes={changes({ files: [] })} />);
    expect(within(container).getByTestId("turn-honest-summary")).toBeInTheDocument();
    expect(agentTurnStatus).not.toHaveBeenCalled();
  });

  it("shows one line with the count, line totals, Review and Undo all", async () => {
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    expect(card()).toHaveAttribute("data-tour", "ai-turn-changes");
    expect(card()).toHaveTextContent("2 files changed");
    expect(card()).toHaveTextContent("+5");
    expect(card()).toHaveTextContent("-1");
    const review = within(card()).getByRole("button", { name: "Review" });
    expect(review).toHaveAttribute("aria-expanded", "false");
    expect(review).toHaveAttribute("aria-controls");
    expect(within(card()).getByRole("button", { name: "Reject all" })).toBeEnabled();
    expect(within(card()).queryByRole("list")).toBeNull();
    await waitFor(() => expect(agentTurnStatus).toHaveBeenCalledWith("paper", "snap-1"));
  });

  it("re-reads file states from disk each time Review opens", async () => {
    vi.mocked(agentTurnStatus)
      .mockResolvedValueOnce({ expired: false, files: [] })
      .mockResolvedValue({ expired: false, files: [{ index: 0, state: "edited" }] });
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await waitFor(() => expect(agentTurnStatus).toHaveBeenCalledTimes(1));
    await expand();
    await waitFor(() => expect(within(card()).getAllByRole("listitem")[0]).toHaveTextContent("Changed after this turn"));
    expect(agentTurnStatus).toHaveBeenCalledTimes(2);
  });

  it("lists the files, loads one diff at a time, and shows loading and errors", async () => {
    const first = deferred<TurnFilePreview>();
    vi.mocked(agentTurnPreview).mockImplementation(async (_project, _snapshot, index) =>
      index === 0 ? first.promise : Promise.reject(new Error("blob missing")),
    );
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await expand();
    const rows = within(card()).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("main.tex");
    expect(rows[0]).toHaveTextContent("Modified");
    expect(rows[1]).toHaveTextContent("Added");

    const mainToggle = within(rows[0]).getByRole("button", { name: "main.tex" });
    fireEvent.click(mainToggle);
    expect(mainToggle).toHaveAttribute("aria-expanded", "true");
    expect(await within(card()).findByText("Loading the change…")).toBeInTheDocument();
    await act(async () => first.resolve(preview(0, "main.tex")));
    const diff = await within(card()).findByTestId("inline-diff");
    expect(diff).toHaveTextContent("old text -> new text");
    expect(diff).toHaveAttribute("aria-label", "Change to main.tex");
    expect(agentTurnPreview).toHaveBeenCalledWith("paper", "snap-1", 0);

    fireEvent.click(within(rows[1]).getByRole("button", { name: "refs.bib" }));
    expect(mainToggle).toHaveAttribute("aria-expanded", "false");
    expect(await within(card()).findByRole("alert")).toHaveTextContent("Couldn't load this change.");
    expect(within(card()).queryByTestId("inline-diff")).toBeNull();
  });

  it("undoes one file through the project transaction and offers Redo in place", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([0]));
    vi.mocked(agentTurnRedo).mockResolvedValue(result([0]));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await expand();
    const undo = within(card()).getByRole("button", { name: "Reject main.tex" });
    undo.focus();
    fireEvent.click(undo);
    await waitFor(() => expect(agentTurnRevert).toHaveBeenCalledWith("paper", "snap-1", [0], 7));
    expect(mutation).toHaveBeenCalledWith("paper", expect.any(Function));
    const redo = await within(card()).findByRole("button", { name: "Accept main.tex" });
    expect(redo).toBe(undo);
    expect(document.activeElement).toBe(redo);
    expect(within(card()).getAllByRole("listitem")[0]).toHaveTextContent("Rejected");
    expect(within(card()).getByRole("status")).toHaveTextContent("Rejected 1 file.");

    fireEvent.click(redo);
    await waitFor(() => expect(agentTurnRedo).toHaveBeenCalledWith("paper", "snap-1", [0], 7));
    await waitFor(() => expect(within(card()).getByRole("status")).toHaveTextContent("Accepted 1 file."));
    expect(within(card()).getByRole("button", { name: "Reject main.tex" })).toBe(undo);
  });

  it("marks the pending action busy without moving focus", async () => {
    const pending = deferred<TurnRevertResult>();
    vi.mocked(agentTurnRevert).mockReturnValue(pending.promise);
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await expand();
    const undo = within(card()).getByRole("button", { name: "Reject main.tex" });
    undo.focus();
    fireEvent.click(undo);
    await waitFor(() => expect(undo).toHaveAttribute("aria-busy", "true"));
    expect(document.activeElement).toBe(undo);
    expect(within(card()).getByRole("button", { name: "Reject all" })).toBeDisabled();
    fireEvent.click(undo);
    await act(async () => pending.resolve(result([0])));
    expect(agentTurnRevert).toHaveBeenCalledTimes(1);
  });

  it("undoes everything with one call, then reports a partly undone turn", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([0], [{ index: 1, reason: "edited" }]));
    vi.mocked(agentTurnStatus)
      .mockResolvedValueOnce({ expired: false, files: [] })
      .mockResolvedValue({ expired: false, files: [{ index: 0, state: "undone" }, { index: 1, state: "edited" }] });
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));
    await waitFor(() => expect(agentTurnRevert).toHaveBeenCalledWith("paper", "snap-1", null, 7));
    await waitFor(() =>
      expect(within(card()).getByRole("status")).toHaveTextContent(
        "Rejected 1 file. Some files changed after this turn, so Simpleafy left them alone.",
      ),
    );
    await expand();
    const rows = within(card()).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Rejected");
    expect(rows[1]).toHaveTextContent("Changed after this turn");
    expect(within(rows[1]).queryByRole("button", { name: /Reject|Accept/ })).toBeNull();
    expect(within(card()).getByRole("button", { name: "Accept all" })).toBeInTheDocument();
  });

  it("shows the card error copy when the undo fails", async () => {
    mutation.mockRejectedValue(new Error("The task could not be applied."));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));
    expect(await within(card()).findByRole("alert")).toHaveTextContent(
      "Couldn't reject the changes. Save your work and try again.",
    );
    expect(card()).not.toHaveTextContent("task");
  });

  it("says Undo is gone once the copy expired", async () => {
    vi.mocked(agentTurnStatus).mockResolvedValue({ expired: true, files: [] });
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    expect(await within(card()).findByText("Review actions are no longer available for this turn.")).toBeInTheDocument();
    expect(within(card()).queryByRole("button", { name: "Reject all" })).toBeNull();
    await expand();
    expect(within(card()).queryByRole("button", { name: /^Reject / })).toBeNull();
    expect(within(card()).getAllByRole("listitem")[0]).toHaveTextContent("main.tex");
  });

  it("hides Undo all when another turn overlapped", async () => {
    render(<TurnChangesCard projectId="paper" changes={changes({ overlapped: true })} />);
    expect(within(card()).queryByRole("button", { name: "Reject all" })).toBeNull();
    expect(card()).toHaveTextContent("Another agent changed files at the same time. Review files one by one.");
    await expand();
    expect(within(card()).getByRole("button", { name: "Reject main.tex" })).toBeEnabled();
  });

  it("shows the automatic frozen-region reversions and supports Keep anyway per reverted unit and file", async () => {
    vi.mocked(agentTurnRedoUnits).mockResolvedValue({ done: ["u-frozen"], skipped: [], projectState: PROJECT_STATE });
    vi.mocked(agentTurnRedo).mockResolvedValue(result([1]));
    render(<TurnChangesCard projectId="paper" changes={changes({
      scopeReconciliation: {
        revertedFiles: 1,
        revertedUnits: 1,
        scopeLabel: "main.tex:3",
        reverted: [
          { index: 0, path: "main.tex", change: "modified", unitId: "u-frozen", kind: "text", line: 1, before: "Frozen", after: "Changed" },
          { index: 1, path: "refs.bib", change: "added" },
        ],
        unresolved: [],
      },
    })} />);
    const report = within(card()).getByTestId("scope-reconciliation");
    expect(report).toHaveTextContent("Out-of-scope reverted (2)");
    expect(within(report).getAllByTestId("scope-reverted-item")).toHaveLength(2);
    expect(report).toHaveTextContent("main.tex:1");
    expect(report).toHaveTextContent("Frozen → Changed");
    expect(report).toHaveTextContent("refs.bib");

    fireEvent.click(within(report).getByRole("button", { name: "Restore: main.tex line 1" }));
    await waitFor(() => expect(agentTurnRedoUnits).toHaveBeenCalledWith("paper", "snap-1", 0, ["u-frozen"], 7));
    await waitFor(() => expect(within(report).getAllByText("Restored")).toHaveLength(1));

    fireEvent.click(within(report).getByRole("button", { name: "Restore: refs.bib" }));
    await waitFor(() => expect(agentTurnRedo).toHaveBeenCalledWith("paper", "snap-1", [1], 7));
    await waitFor(() => expect(within(report).getAllByText("Restored")).toHaveLength(2));
  });

  it("flags files the user also edited and leaves them out of Undo all", async () => {
    const turn = changes({ files: [file(0, "main.tex", { alsoEditedHere: true })] });
    render(<TurnChangesCard projectId="paper" changes={turn} />);
    expect(within(card()).queryByRole("button", { name: "Reject all" })).toBeNull();
    await expand();
    expect(card()).toHaveTextContent("You also edited this file during the turn");
    expect(within(card()).getByRole("button", { name: "Reject main.tex" })).toBeEnabled();
  });

  it("groups build files without Undo and does not count them", async () => {
    const turn = changes({
      files: [file(0, "main.tex"), file(1, "main.aux", { build: true }), file(2, "main.pdf", { build: true, added: null, removed: null })],
    });
    render(<TurnChangesCard projectId="paper" changes={turn} />);
    expect(card()).toHaveTextContent("1 file changed");
    await expand();
    expect(within(card()).getAllByRole("listitem")).toHaveLength(1);
    const group = within(card()).getByRole("button", { name: "Build files updated" });
    expect(group).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(group);
    expect(card()).toHaveTextContent("main.aux");
    expect(within(card()).queryByRole("button", { name: "Reject main.aux" })).toBeNull();
  });

  it("names a turn that only rebuilt output files", () => {
    render(<TurnChangesCard projectId="paper" changes={changes({ files: [file(0, "main.log", { build: true })] })} />);
    expect(card()).toHaveTextContent("Build files updated");
    expect(within(card()).queryByRole("button", { name: "Reject all" })).toBeNull();
  });

  it("keeps Undo disabled while any turn in the project is running", async () => {
    useAcpSessionsStore.setState({ sessions: { live: session("live", { projectId: "paper", status: "running" }) } });
    const { rerender } = render(<TurnChangesCard projectId="paper" changes={changes()} />);
    const undoAll = within(card()).getByRole("button", { name: "Reject all" });
    expect(undoAll).toBeDisabled();
    fireEvent.mouseOver(undoAll);
    expect(await within(document.body).findByRole("tooltip")).toHaveTextContent("Accept and reject are available when the agent finishes.");
    act(() => useAcpSessionsStore.setState({ sessions: { task: session("task", { projectId: "paper", status: "running", taskId: "task-1" }) } }));
    rerender(<TurnChangesCard projectId="paper" changes={changes()} />);
    expect(undoAll).toBeEnabled();
    await waitFor(() => expect(within(document.body).queryByRole("tooltip")).toBeNull());
  });

  it("shows committed files without Undo and leaves them out of Undo all", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([1]));
    render(<TurnChangesCard projectId="paper" changes={{ ...changes(), committed: { "main.tex": "abc1234def" } }} />);
    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));
    await waitFor(() => expect(agentTurnRevert).toHaveBeenCalledWith("paper", "snap-1", [1], 7));
    await expand();
    const rows = within(card()).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Committed in abc1234");
    expect(within(rows[0]).queryByRole("button", { name: /Reject|Accept/ })).toBeNull();
  });

  it("shows the unavailable line only where the host asks for it", () => {
    const turn = changes({ files: [], snapshotId: null, unavailable: "too_large" });
    const { rerender, container } = render(<TurnChangesCard projectId="paper" changes={turn} />);
    expect(within(container).getByTestId("turn-honest-summary")).toBeInTheDocument();
    expect(container).not.toHaveTextContent("Undo isn't available");
    rerender(<TurnChangesCard projectId="paper" changes={turn} showUnavailable />);
    expect(container).toHaveTextContent("Undo isn't available for this turn: the project is too large to copy.");
  });

  it("keeps its state when the row scrolls away and comes back", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([0]));
    const first = render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await expand();
    fireEvent.click(within(card()).getByRole("button", { name: "Reject main.tex" }));
    await within(card()).findByRole("button", { name: "Accept main.tex" });
    first.unmount();
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    expect(within(card()).getByRole("button", { name: "Review" })).toHaveAttribute("aria-expanded", "true");
    expect(within(card()).getByRole("button", { name: "Accept main.tex" })).toBeInTheDocument();
  });

  it("reaches the files beyond the list with Undo all and then Redo all", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([0, 1, 2, 3]));
    vi.mocked(agentTurnRedo).mockResolvedValue(result([0, 1, 2, 3]));
    vi.mocked(agentTurnStatus)
      .mockResolvedValueOnce({ expired: false, files: [] })
      .mockResolvedValueOnce({ expired: false, files: [{ index: 0, state: "undone" }, { index: 1, state: "undone" }] })
      .mockResolvedValue({ expired: false, files: [{ index: 0, state: "applied" }, { index: 1, state: "applied" }] });
    render(<TurnChangesCard projectId="paper" changes={changes({ moreFiles: 2 })} />);
    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));
    await waitFor(() => expect(agentTurnRevert).toHaveBeenCalledWith("paper", "snap-1", null, 7));
    const redoAll = await within(card()).findByRole("button", { name: "Accept all" });
    fireEvent.click(redoAll);
    await waitFor(() => expect(agentTurnRedo).toHaveBeenCalledWith("paper", "snap-1", null, 7));
    expect(await within(card()).findByRole("button", { name: "Reject all" })).toBeInTheDocument();
  });

  it("keeps Redo all while only unlisted files are undone", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([2, 3], [{ index: 0, reason: "edited" }, { index: 1, reason: "edited" }]));
    vi.mocked(agentTurnStatus)
      .mockResolvedValueOnce({ expired: false, files: [] })
      .mockResolvedValue({ expired: false, files: [{ index: 0, state: "edited" }, { index: 1, state: "edited" }] });
    render(<TurnChangesCard projectId="paper" changes={changes({ moreFiles: 2 })} />);
    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));
    await waitFor(() => expect(agentTurnRevert).toHaveBeenCalledWith("paper", "snap-1", null, 7));
    expect(await within(card()).findByRole("button", { name: "Accept all" })).toBeInTheDocument();
  });

  it("still undoes the unlisted files after one listed file was undone", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValueOnce(result([0])).mockResolvedValue(result([0, 1, 2]));
    render(<TurnChangesCard projectId="paper" changes={changes({ moreFiles: 1 })} />);
    await expand();
    fireEvent.click(within(card()).getByRole("button", { name: "Reject main.tex" }));
    await within(card()).findByRole("button", { name: "Accept main.tex" });
    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));
    await waitFor(() => expect(agentTurnRevert).toHaveBeenCalledTimes(2));
    expect(agentTurnRevert).toHaveBeenLastCalledWith("paper", "snap-1", null, 7);
  });

  it("lists only the uncommitted files for Undo all when unlisted files exist", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([1]));
    render(
      <TurnChangesCard
        projectId="paper"
        changes={{ ...changes({ moreFiles: 3 }), committed: { "main.tex": "abc1234def" } }}
      />,
    );
    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));
    await waitFor(() => expect(agentTurnRevert).toHaveBeenCalledWith("paper", "snap-1", [1], 7));
  });

  it("never sends null while a committed file exists, even an unlisted one", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([0, 1]));
    render(
      <TurnChangesCard
        projectId="paper"
        changes={{ ...changes({ moreFiles: 3 }), committed: { "chapters/late.tex": "abc1234def" } }}
      />,
    );
    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));
    await waitFor(() => expect(agentTurnRevert).toHaveBeenCalledWith("paper", "snap-1", [0, 1], 7));
  });

  it("mentions files beyond the list and files that could not be copied", async () => {
    render(
      <TurnChangesCard
        projectId="paper"
        changes={changes({ moreFiles: 4, skipped: [{ path: "data/huge.csv", reason: "too_large" }] })}
      />,
    );
    expect(card()).toHaveTextContent("6 files changed");
    await expand();
    expect(card()).toHaveTextContent("4 more files aren't listed");
    expect(card()).toHaveTextContent("1 file couldn't be copied before the turn, so it can't be rejected.");
  });
});

describe("TurnChangesCard edge states", () => {
  it.each([
    ["too_many_files", "Undo isn't available for this turn: the project has too many files."],
    ["timeout", "Undo isn't available for this turn: copying the project took too long."],
    ["error", "Undo isn't available for this turn: the project couldn't be copied."],
  ] as const)("explains a turn that could not be copied because of %s", (unavailable, text) => {
    const { container } = render(
      <TurnChangesCard projectId="paper" showUnavailable changes={changes({ files: [], snapshotId: null, unavailable })} />,
    );

    expect(container).toHaveTextContent(text);
  });

  it("labels a deleted file and leaves out line counts nobody measured", async () => {
    render(
      <TurnChangesCard
        projectId="paper"
        changes={changes({ files: [file(0, "old.tex", { change: "deleted", added: null, removed: null })] })}
      />,
    );

    expect(card()).toHaveTextContent("1 file changed");
    expect(card()).not.toHaveTextContent("+0");
    await expand();
    const row = within(card()).getByRole("listitem");
    expect(row).toHaveTextContent("Deleted");
    expect(row).not.toHaveTextContent("+");
  });

  it("counts a file with only removed lines measured", () => {
    render(
      <TurnChangesCard projectId="paper" changes={changes({ files: [file(0, "a.tex", { added: null, removed: 4 })] })} />,
    );

    expect(card()).toHaveTextContent("+0 -4");
  });

  it.each([
    ["a binary file", { binary: true }, "This file isn't text, so the change can't be shown."],
    ["a change too large to show", { tooLarge: true }, "This change is too large to show here."],
  ])("explains why %s has no diff", async (_label, overrides, text) => {
    vi.mocked(agentTurnPreview).mockResolvedValue(preview(0, "main.tex", overrides));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await expand();

    fireEvent.click(within(card()).getByRole("button", { name: "main.tex" }));

    expect(await within(card()).findByText(text)).toBeInTheDocument();
    expect(within(card()).queryByTestId("inline-diff")).toBeNull();
  });

  it("diffs an added file against empty text", async () => {
    vi.mocked(agentTurnPreview).mockResolvedValue(preview(1, "refs.bib", { change: "added", before: null, after: "@book{x}" }));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await expand();

    fireEvent.click(within(card()).getByRole("button", { name: "refs.bib" }));

    expect((await within(card()).findByTestId("inline-diff")).textContent).toBe(" -> @book{x}");
  });

  it("shows the redo error copy when putting a file back fails", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([0]));
    vi.mocked(agentTurnRedo).mockRejectedValue(new Error("disk"));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await expand();
    fireEvent.click(within(card()).getByRole("button", { name: "Reject main.tex" }));
    const redo = await within(card()).findByRole("button", { name: "Accept main.tex" });

    fireEvent.click(redo);

    expect(await within(card()).findByRole("alert")).toHaveTextContent(
      "Couldn't accept the changes. Save your work and try again.",
    );
  });

  it("reports files that could not be written back", async () => {
    vi.mocked(agentTurnRevert).mockResolvedValue(result([], [{ index: 0, reason: "write_failed" }]));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);

    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));

    await waitFor(() => expect(within(card()).getByRole("status")).toHaveTextContent("Some files couldn't be written."));
    expect(within(card()).getByRole("status")).not.toHaveTextContent("Rejected");
  });

  it("asks the user to wait on each file while the agent is still running", async () => {
    useAcpSessionsStore.setState({ sessions: { live: session("live", { projectId: "paper", status: "running" }) } });
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await expand();

    const undo = within(card()).getByRole("button", { name: "Reject main.tex" });
    expect(undo).toBeDisabled();
    fireEvent.mouseOver(undo);
    expect(await within(document.body).findByRole("tooltip")).toHaveTextContent("Accept and reject are available when the agent finishes.");
  });
});

describe("Changes inside a file", () => {
  const BEFORE = "alpha beta gamma delta\n";
  const AFTER = "ALPHA beta GAMMA DELTA\n";
  const UNITS: TurnUnit[] = [
    { id: "u1", kind: "text", fromA: 0, toA: 5, fromB: 0, toB: 5, line: 1, state: "applied" },
    { id: "u2", kind: "text", fromA: 11, toA: 16, fromB: 11, toB: 16, line: 1, state: "undone" },
    { id: "u3", kind: "text", fromA: 17, toA: 22, fromB: 17, toB: 22, line: 1, state: "edited" },
  ];
  const withUnits = (overrides: Partial<TurnFilePreview> = {}) =>
    preview(0, "main.tex", { before: BEFORE, after: AFTER, units: UNITS, ...overrides });
  const unitResult = (done: string[], skipped: TurnUnitsResult["skipped"] = []): TurnUnitsResult => ({
    done,
    skipped,
    projectState: PROJECT_STATE,
  });
  const ACCEPT_FIRST = "Accept change 1, on line 1 of main.tex";
  const REJECT_FIRST = "Reject change 1, on line 1 of main.tex";
  const ACCEPT_SECOND = "Accept change 2, on line 1 of main.tex";

  async function openMain() {
    await expand();
    fireEvent.click(within(card()).getByRole("button", { name: "main.tex" }));
  }

  it("gives each change its own Accept and Reject controls and tracks per-unit acceptance", async () => {
    vi.mocked(agentTurnPreview).mockResolvedValue(withUnits());
    vi.mocked(agentTurnRevertUnits).mockResolvedValue(unitResult(["u1"]));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await openMain();

    const accept = await within(card()).findByRole("button", { name: ACCEPT_FIRST });
    const reject = within(card()).getByRole("button", { name: REJECT_FIRST });
    expect(accept).toHaveTextContent("Accept");
    expect(reject).toHaveTextContent("Reject");
    const contract = "Structure track: AI edits within scope. Review or undo per change unit.";
    expect(within(card()).getAllByRole("note", { name: contract })).toHaveLength(3);
    const editor = card().querySelector(".cm-editor");
    expect(editor).not.toBeNull();
    expect(editor?.querySelector('[role="note"]')).toBeNull();
    expect(within(card()).getByRole("button", { name: ACCEPT_SECOND })).toHaveTextContent("Accept");
    expect(within(card()).getByTestId("turn-units-summary")).toHaveTextContent("3 change units (0 accepted, 1 rejected)");
    expect(card().querySelector(".cm-change-undone")?.textContent).toBe("GAMMA");
    const edited = within(card()).getByText("Change 3, on line 1 of main.tex, was edited after this turn").parentElement;
    expect(edited).toHaveTextContent("Edited");
    expect(edited).not.toHaveAttribute("title");
    const editedDescId = edited?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(editedDescId)).toHaveTextContent("Changed after this turn");

    // Accepting an already-applied unit marks it Accepted without rewriting disk and keeps Reject available.
    fireEvent.click(accept);
    await waitFor(() => expect(within(card()).getByTestId("turn-units-summary")).toHaveTextContent("3 change units (1 accepted, 1 rejected)"));
    expect(agentTurnRedoUnits).not.toHaveBeenCalled();
    expect(within(card()).queryByRole("button", { name: ACCEPT_FIRST })).toBeNull();
    expect(within(card()).getByText("Change 1, on line 1 of main.tex, accepted")).toBeInTheDocument();

    // Rejecting that unit reverts it on disk via agentTurnRevertUnits.
    fireEvent.click(within(card()).getByRole("button", { name: REJECT_FIRST }));
    await waitFor(() => expect(agentTurnRevertUnits).toHaveBeenCalledWith("paper", "snap-1", 0, ["u1"], 7));
    expect(mutation).toHaveBeenCalledWith("paper", expect.any(Function));
    await waitFor(() => expect(within(card()).getByRole("status")).toHaveTextContent("Rejected 1 change."));
    expect(agentTurnPreview).toHaveBeenCalledTimes(2);
  });

  it("marks the right text in a file with Windows line endings", async () => {
    vi.mocked(agentTurnPreview).mockResolvedValue(
      withUnits({
        before: "alpha\r\nbeta gamma\r\n",
        after: "alpha\r\nbeta GAMMA\r\n",
        units: [{ id: "u1", kind: "text", fromA: 12, toA: 17, fromB: 12, toB: 17, line: 2, state: "undone" }],
      }),
    );
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await openMain();

    await within(card()).findByRole("button", { name: "Accept change 1, on line 2 of main.tex" });
    expect(card().querySelector(".cm-change-undone")?.textContent).toBe("GAMMA");
  });

  it("redoes a change and says when it was edited in the meantime", async () => {
    vi.mocked(agentTurnPreview).mockResolvedValue(withUnits());
    vi.mocked(agentTurnRedoUnits)
      .mockResolvedValueOnce(unitResult(["u2"]))
      .mockResolvedValueOnce(unitResult([], [{ id: "u2", reason: "edited" }]));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await openMain();

    fireEvent.click(await within(card()).findByRole("button", { name: ACCEPT_SECOND }));
    await waitFor(() => expect(agentTurnRedoUnits).toHaveBeenCalledWith("paper", "snap-1", 0, ["u2"], 7));
    await waitFor(() => expect(within(card()).getByRole("status")).toHaveTextContent("Accepted 1 change."));
    await waitFor(() => expect(within(card()).getByRole("button", { name: ACCEPT_SECOND })).toBeEnabled());
    fireEvent.click(within(card()).getByRole("button", { name: ACCEPT_SECOND }));
    await waitFor(() =>
      expect(within(card()).getByRole("status")).toHaveTextContent(
        "That change was edited after this turn, so Simpleafy left it alone.",
      ),
    );
  });

  it("marks the change being undone busy and holds every other action", async () => {
    const pending = deferred<TurnUnitsResult>();
    vi.mocked(agentTurnPreview).mockResolvedValue(withUnits());
    vi.mocked(agentTurnRevertUnits).mockReturnValue(pending.promise);
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await openMain();
    const undo = await within(card()).findByRole("button", { name: REJECT_FIRST });

    fireEvent.click(undo);
    await waitFor(() => expect(within(card()).getByRole("button", { name: REJECT_FIRST })).toHaveAttribute("aria-busy", "true"));
    expect(within(card()).getByRole("button", { name: REJECT_FIRST })).toBeEnabled();
    expect(within(card()).getByRole("button", { name: ACCEPT_SECOND })).toBeDisabled();
    expect(within(card()).getByRole("button", { name: "Reject all" })).toBeDisabled();
    expect(within(card()).getByRole("button", { name: "Reject main.tex" })).toBeDisabled();
    fireEvent.click(within(card()).getByRole("button", { name: REJECT_FIRST }));
    pending.resolve(unitResult(["u1"]));
    await waitFor(() => expect(within(card()).getByRole("button", { name: REJECT_FIRST })).not.toHaveAttribute("aria-busy"));
    expect(agentTurnRevertUnits).toHaveBeenCalledTimes(1);
  });

  it("keeps the plain diff for committed files and for files without changes listed", async () => {
    vi.mocked(agentTurnPreview).mockResolvedValue(withUnits());
    const committed = render(
      <TurnChangesCard projectId="paper" changes={{ ...changes(), committed: { "main.tex": "abc1234def" } }} />,
    );
    await openMain();
    expect(await within(card()).findByTestId("inline-diff")).toHaveTextContent(`${BEFORE.trim()} -> ${AFTER.trim()}`);
    committed.unmount();
    useTurnReviewStore.getState().reset();

    vi.mocked(agentTurnPreview).mockResolvedValue(withUnits({ units: [] }));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await openMain();
    expect(await within(card()).findByTestId("inline-diff")).toBeInTheDocument();
  });

  it("asks the user to wait on each change while the agent is still running", async () => {
    useAcpSessionsStore.setState({ sessions: { live: session("live", { projectId: "paper", status: "running" }) } });
    vi.mocked(agentTurnPreview).mockResolvedValue(withUnits());
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await openMain();

    const undo = await within(card()).findByRole("button", { name: REJECT_FIRST });
    expect(undo).toBeDisabled();
    expect(undo).not.toHaveAttribute("title");
    const waitDescId = undo.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(waitDescId)).toHaveTextContent("Accept and reject are available when the agent finishes.");
  });

  it("shows a partly undone file with Undo, and Undo all takes the rest", async () => {
    vi.mocked(agentTurnStatus).mockResolvedValue({
      expired: false,
      files: [
        { index: 0, state: "partial" },
        { index: 1, state: "applied" },
      ],
    });
    vi.mocked(agentTurnRevert).mockResolvedValue(result([0, 1]));
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    await expand();
    const row = within(card()).getAllByRole("listitem")[0];
    await waitFor(() => expect(row).toHaveTextContent("Partly rejected"));
    expect(within(row).getByRole("button", { name: "Reject main.tex" })).toBeEnabled();

    fireEvent.click(within(card()).getByRole("button", { name: "Reject all" }));
    await waitFor(() => expect(agentTurnRevert).toHaveBeenCalledWith("paper", "snap-1", null, 7));
  });
});

describe("Commit this turn", () => {
  it("commits the chosen files of a turn with an edited message", async () => {
    const onCommit = vi.fn(async () => {});
    render(<TurnChangesCard projectId="paper" changes={changes()} onCommit={onCommit} commitDefaultMessage="Changes from Codex" />);
    fireEvent.click(within(card()).getByTestId("turn-changes-commit"));
    const form = within(card()).getByTestId("turn-changes-commit-form");
    expect(form).toHaveAttribute("aria-label", "Commit this turn");
    const message = within(form).getByRole("textbox");
    expect(message).toHaveValue("Changes from Codex");
    fireEvent.change(message, { target: { value: "  Fix intro  " } });
    fireEvent.click(within(form).getByRole("checkbox", { name: "refs.bib" }));
    fireEvent.click(within(form).getByRole("button", { name: "Commit files" }));
    await waitFor(() => expect(onCommit).toHaveBeenCalledWith(["main.tex"], "Fix intro"));
    await waitFor(() => expect(within(card()).queryByTestId("turn-changes-commit-form")).toBeNull());
  });

  it("keeps the form open and shows why a commit failed", async () => {
    const onCommit = vi.fn(async () => { throw new Error("Nothing to commit."); });
    render(<TurnChangesCard projectId="paper" changes={changes()} onCommit={onCommit} commitDefaultMessage="Changes" />);
    fireEvent.click(within(card()).getByTestId("turn-changes-commit"));
    const form = within(card()).getByTestId("turn-changes-commit-form");
    fireEvent.click(within(form).getByRole("button", { name: "Commit files" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("Nothing to commit.");
    const plain = vi.fn(async () => { throw "plain failure"; });
    cleanup();
    render(<TurnChangesCard projectId="paper" changes={changes()} onCommit={plain} commitDefaultMessage="Changes" />);
    fireEvent.click(within(card()).getByTestId("turn-changes-commit"));
    fireEvent.submit(within(card()).getByTestId("turn-changes-commit-form"));
    expect(await within(card()).findByRole("alert")).toHaveTextContent("plain failure");
  });

  it("needs a message and at least one file, and cancels", () => {
    const onCommit = vi.fn(async () => {});
    render(<TurnChangesCard projectId="paper" changes={changes()} onCommit={onCommit} />);
    fireEvent.click(within(card()).getByTestId("turn-changes-commit"));
    const form = within(card()).getByTestId("turn-changes-commit-form");
    const submit = within(form).getByRole("button", { name: "Commit files" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(form).getByRole("textbox"), { target: { value: "Fix" } });
    expect(submit).toBeEnabled();
    fireEvent.click(within(form).getByRole("checkbox", { name: "main.tex" }));
    fireEvent.click(within(form).getByRole("checkbox", { name: "refs.bib" }));
    expect(submit).toBeDisabled();
    fireEvent.submit(form);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(within(card()).queryByTestId("turn-changes-commit-form")).toBeNull();
    expect(within(card()).getByTestId("turn-changes-commit")).toBeInTheDocument();
  });

  it("hides Commit when every file is committed or undone", async () => {
    vi.mocked(agentTurnStatus).mockResolvedValue({ expired: false, files: [{ index: 1, state: "undone" }] });
    const value = { ...changes(), committed: { "main.tex": "abc1234" } };
    render(<TurnChangesCard projectId="paper" changes={value} onCommit={vi.fn(async () => {})} />);
    await waitFor(() => expect(agentTurnStatus).toHaveBeenCalled());
    await waitFor(() => expect(within(card()).queryByTestId("turn-changes-commit")).toBeNull());
  });

  it("does not offer Commit without onCommit", () => {
    render(<TurnChangesCard projectId="paper" changes={changes()} />);
    expect(within(card()).queryByTestId("turn-changes-commit")).toBeNull();
  });
});

describe("TurnHonestSummary integration (#125)", () => {
  it("renders a single in-flow fixed header summary with no duplicate stats and locates out-of-scope reversions", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <TurnChangesCard
        projectId="paper"
        turnCompletedAt={1000}
        changes={changes({
          scopeReconciliation: {
            revertedFiles: 1,
            revertedUnits: 1,
            reverted: [{ index: 0, path: "main.tex", change: "modified", unitId: "u-frozen", line: 4 }],
            unresolved: [],
          },
        })}
      />,
    );
    expect(within(card()).getAllByTestId("turn-honest-summary")).toHaveLength(1);
    expect(within(card()).getByTestId("honest-summary-kept")).toHaveTextContent("2 files changed");
    const oosButton = within(card()).getByTestId("honest-summary-out-of-scope");
    expect(oosButton).toHaveTextContent("2 out-of-scope reverted");
    fireEvent.click(oosButton);
    const oosSection = within(card()).getByTestId("scope-reconciliation");
    expect(scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(oosSection);
  });

  it("keeps Compile visible but disabled with Tooltip guidance while a new turn is running", () => {
    useAcpSessionsStore.setState({ sessions: { live: session("live", { projectId: "paper", status: "running" }) } });
    render(<TurnChangesCard projectId="paper" turnCompletedAt={1000} changes={changes()} />);
    const compileButton = within(card()).getByTestId("honest-summary-compile");
    expect(compileButton).toBeVisible();
    expect(compileButton).toBeDisabled();
    expect(compileButton).not.toHaveAttribute("title");
  });

  it("expands extra uncompiled files via keyboard-accessible +N more button", () => {
    render(
      <TurnChangesCard
        projectId="paper"
        turnCompletedAt={1000}
        changes={changes({
          files: [
            file(0, "main.tex"),
            file(1, "sections/method.tex"),
            file(2, "sections/results.tex"),
            file(3, "refs.bib"),
          ],
        })}
      />,
    );
    const moreBtn = within(card()).getByTestId("honest-summary-more-files");
    expect(moreBtn).toHaveTextContent("+2 more");
    expect(moreBtn).toHaveAttribute("aria-expanded", "false");
    expect(within(card()).queryByTestId("honest-summary-unverified-list")).toBeNull();

    fireEvent.click(moreBtn);
    expect(moreBtn).toHaveAttribute("aria-expanded", "true");
    const list = within(card()).getByTestId("honest-summary-unverified-list");
    expect(list).toHaveTextContent("sections/results.tex");
    expect(list).toHaveTextContent("refs.bib");
  });

  it("renders 0 kept and No source changes to verify when all edits were reverted out-of-scope", () => {
    render(
      <TurnChangesCard
        projectId="paper"
        turnCompletedAt={1000}
        changes={changes({
          files: [],
          scopeReconciliation: {
            revertedFiles: 2,
            revertedUnits: 0,
            reverted: [],
            unresolved: [],
          },
        })}
      />,
    );
    expect(within(card()).getByTestId("honest-summary-kept")).toHaveTextContent("0 kept");
    expect(within(card()).getByTestId("honest-summary-compile-row")).toHaveTextContent("No source changes to verify");
    expect(within(card()).queryByTestId("honest-summary-compile")).toBeNull();
  });

  it("shows Compiled · verified when all 4 strict compile conditions pass and degrades on edit", () => {
    useFilesStore.setState({ projectId: "paper", mainDoc: "main.tex", engineLoaded: true, engineError: null });
    useProjectAnalysisStore.getState().activateProject({
      projectId: "paper",
      projectRevision: 4,
      languageServiceGeneration: 0,
    });
    useCompileStore.setState({
      status: "success",
      lastCompileCheckpoint: {
        version: COMPILE_CHECKPOINT_VERSION,
        projectId: "paper",
        mainDocument: "main.tex",
        projectRevision: 4,
        requestGeneration: 1,
        outputKind: "standard",
        producerId: "latex",
        outputRevision: 1,
        outputId: "out-1",
        completedAt: 2000,
      },
    });

    render(<TurnChangesCard projectId="paper" turnCompletedAt={1500} turnFinishedRevision={4} changes={changes()} />);
    expect(within(card()).getByTestId("honest-summary-compile-row")).toHaveTextContent("Compiled · verified");
    expect(within(card()).queryByTestId("honest-summary-compile")).toBeNull();

    act(() => {
      useProjectAnalysisStore.getState().setProjectRevision(5);
    });
    expect(within(card()).getByTestId("honest-summary-compile-row")).toHaveTextContent("Uncompiled:");
    expect(within(card()).getByTestId("honest-summary-compile")).toBeEnabled();
  });
});

describe("Out-of-scope pinned section & dedicated marker (#121)", () => {
  it("places OutOfScopeReport first before TurnHonestSummary and preserves no native title attributes", () => {
    render(
      <TurnChangesCard
        projectId="paper"
        turnCompletedAt={1000}
        changes={{
          ...changes({
          scopeReconciliation: {
            revertedFiles: 1,
            revertedUnits: 1,
            reverted: [
              { index: 0, path: "main.tex", change: "modified", unitId: "u1", line: 2, before: "a", after: "b" },
              { index: 1, path: "refs.bib", change: "modified" },
            ],
            unresolved: ["locked.tex"],
          },
        }),
          committed: { "refs.bib": "abc1234" },
        }}
      />,
    );
    const report = within(card()).getByTestId("scope-reconciliation");
    const summary = within(card()).getByTestId("turn-honest-summary");
    expect(report.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(report.querySelector("[title]")).toBeNull();

    const items = within(report).getAllByTestId("scope-reverted-item");
    expect(items[0]).toHaveTextContent("Reverted");
    expect(within(items[0]).getByRole("button", { name: "Restore: main.tex line 2" })).toBeEnabled();

    // Committed file shows Unavailable micro-tag and disabled Restore with aria-describedby reason
    expect(items[1]).toHaveTextContent("Unavailable");
    const committedBtn = within(items[1]).getByRole("button", { name: "Restore: refs.bib" });
    expect(committedBtn).toBeDisabled();
    const committedReasonId = committedBtn.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(committedReasonId)).toHaveTextContent("already committed");

    // Unresolved files shown at bottom
    expect(within(report).getByTestId("scope-unresolved")).toHaveTextContent("locked.tex");
  });

  it("shows Unavailable with expired reason and Edited manually state on reverted items", async () => {
    vi.mocked(agentTurnStatus).mockResolvedValue({ expired: true, files: [{ index: 1, state: "edited" }] });
    render(
      <TurnChangesCard
        projectId="paper"
        turnCompletedAt={1000}
        changes={changes({
          scopeReconciliation: {
            revertedFiles: 2,
            revertedUnits: 0,
            reverted: [
              { index: 0, path: "main.tex", change: "modified" },
              { index: 1, path: "refs.bib", change: "modified" },
            ],
            unresolved: [],
          },
        })}
      />,
    );
    const report = within(card()).getByTestId("scope-reconciliation");
    await waitFor(() => expect(within(report).getAllByTestId("scope-reverted-item")[1]).toHaveTextContent("Edited manually"));
    const firstItem = within(report).getAllByTestId("scope-reverted-item")[0];
    expect(firstItem).toHaveTextContent("Unavailable");
    const expiredBtn = within(firstItem).getByRole("button", { name: "Restore: main.tex" });
    expect(expiredBtn).toBeDisabled();
    const expiredDescId = expiredBtn.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(expiredDescId)).toHaveTextContent("expired");
  });

  it("collapses more than 5 out-of-scope items behind a Show N more toggle", () => {
    const reverted = Array.from({ length: 7 }, (_, i) => ({
      index: 0,
      path: "main.tex",
      change: "modified" as const,
      unitId: `u-${i}`,
      line: i + 1,
    }));
    render(
      <TurnChangesCard
        projectId="paper"
        turnCompletedAt={1000}
        changes={changes({
          scopeReconciliation: { revertedFiles: 0, revertedUnits: 7, reverted, unresolved: [] },
        })}
      />,
    );
    const report = within(card()).getByTestId("scope-reconciliation");
    expect(within(report).getAllByTestId("scope-reverted-item")).toHaveLength(5);
    const toggle = within(report).getByTestId("scope-reverted-toggle");
    expect(toggle).toHaveTextContent("Show 2 more");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(report).getAllByTestId("scope-reverted-item")).toHaveLength(7);
  });

  it("matches explicit unit-level reversions ahead of file-level fallback and marks diff units distinctly", async () => {
    const reconciliation = {
      revertedFiles: 1,
      revertedUnits: 1,
      reverted: [
        { index: 0, path: "main.tex", change: "modified" as const },
        { index: 0, path: "main.tex", change: "modified" as const, unitId: "u-oos", line: 1 },
      ],
      unresolved: [],
    };
    expect(findScopeReversionForUnit(reconciliation, 0, "u-oos")?.unitId).toBe("u-oos");
    expect(findScopeReversionForUnit(reconciliation, 0, "u-other")?.unitId).toBeUndefined();
    expect(findScopeReversionForUnit(reconciliation, 2, "u-other")).toBeNull();

    // Diff preview distinguishes out-of-scope unit (u-oos) from manually undone unit (u-manual)
    vi.mocked(agentTurnPreview).mockResolvedValue(
      preview(0, "main.tex", {
        before: "alpha beta gamma\n",
        after: "ALPHA beta GAMMA\n",
        units: [
          { id: "u-oos", kind: "text", fromA: 0, toA: 5, fromB: 0, toB: 5, line: 1, state: "undone" },
          { id: "u-manual", kind: "text", fromA: 11, toA: 16, fromB: 11, toB: 16, line: 1, state: "undone" },
        ],
      }),
    );
    render(
      <TurnChangesCard
        projectId="paper"
        turnCompletedAt={1000}
        changes={changes({
          scopeReconciliation: {
            revertedFiles: 0,
            revertedUnits: 1,
            reverted: [{ index: 0, path: "main.tex", change: "modified", unitId: "u-oos", line: 1 }],
            unresolved: [],
          },
        })}
      />,
    );
    await expand();
    fireEvent.click(within(card()).getByRole("button", { name: "main.tex" }));

    await waitFor(() => expect(card().querySelector('span[data-reversion-reason="out-of-scope"]')).not.toBeNull());
    const oosBadge = card().querySelector('span[data-reversion-reason="out-of-scope"]');
    const manualBadge = card().querySelector('span[data-reversion-reason="manual"] > span[data-reversion-reason="manual"]');
    expect(oosBadge).toHaveTextContent("Out-of-scope reverted");
    expect(oosBadge?.querySelector("svg")).not.toBeNull();
    expect(manualBadge).toHaveTextContent("Rejected");
    expect(manualBadge?.querySelector("svg")).toBeNull();
    expect(within(card()).getAllByRole("button", { name: "Restore: main.tex line 1" }).length).toBeGreaterThanOrEqual(2);
    expect(within(card()).getByRole("button", { name: "Accept change 2, on line 1 of main.tex" })).toBeInTheDocument();
  });

  it("expands inline Diff for a reverted out-of-scope item, disables Diff when unavailable, blocks Restore while busy, and retries after failure (#225)", async () => {
    vi.mocked(agentTurnPreview).mockResolvedValue({
      index: 0,
      path: "main.tex",
      change: "modified",
      before: "Original",
      after: "OutOfScopeEdit",
      binary: false,
      truncated: false,
      units: [],
    } as never);
    vi.mocked(agentTurnRedoUnits)
      .mockRejectedValueOnce(new Error("transient io"))
      .mockResolvedValueOnce({ done: ["u-oos"], skipped: [], projectState: PROJECT_STATE });

    const oosChanges = changes({
      scopeReconciliation: {
        revertedFiles: 0,
        revertedUnits: 1,
        reverted: [
          { index: 0, path: "main.tex", change: "modified", unitId: "u-oos", line: 4, before: "Original", after: "OutOfScopeEdit" },
        ],
        unresolved: [],
      },
    });

    const { rerender } = render(
      <TurnChangesCard projectId="paper" turnCompletedAt={1000} changes={oosChanges} />,
    );

    const report = within(card()).getByTestId("scope-reconciliation");
    const diffBtn = within(report).getByTestId("scope-reverted-diff-btn");
    expect(diffBtn).toHaveTextContent("Diff");
    expect(diffBtn).toBeEnabled();
    fireEvent.click(diffBtn);
    expect(within(report).getByTestId("scope-reverted-diff-panel")).toBeInTheDocument();

    // First Restore fails -> stays restorable and retries cleanly
    const restoreBtn = within(report).getByRole("button", { name: "Restore: main.tex line 4" });
    expect(restoreBtn).toHaveTextContent("Restore");
    fireEvent.click(restoreBtn);
    await waitFor(() => expect(agentTurnRedoUnits).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(report).getByRole("button", { name: "Restore: main.tex line 4" })).toBeEnabled());

    // While running turn is busy, Restore is disabled
    useAcpSessionsStore.setState({ sessions: { live: session("live", { projectId: "paper", status: "running" }) } });
    rerender(<TurnChangesCard projectId="paper" turnCompletedAt={1000} changes={oosChanges} />);
    expect(within(report).getByRole("button", { name: "Restore: main.tex line 4" })).toBeDisabled();

    // Clear busy and retry -> succeeds and transitions to Restored
    useAcpSessionsStore.setState({ sessions: {} });
    rerender(<TurnChangesCard projectId="paper" turnCompletedAt={1000} changes={oosChanges} />);
    fireEvent.click(within(report).getByRole("button", { name: "Restore: main.tex line 4" }));
    await waitFor(() => expect(agentTurnRedoUnits).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(report).getByText("Restored")).toBeInTheDocument());

    // When snapshot is missing and item has no inline snippet, Diff is disabled with tooltip reason
    rerender(
      <TurnChangesCard
        projectId="paper"
        turnCompletedAt={1000}
        changes={changes({
          snapshotId: null,
          scopeReconciliation: {
            revertedFiles: 1,
            revertedUnits: 0,
            reverted: [{ index: 1, path: "refs.bib", change: "modified" }],
            unresolved: [],
          },
        })}
      />,
    );
    const disabledDiff = within(within(card()).getByTestId("scope-reconciliation")).getByTestId("scope-reverted-diff-btn");
    expect(disabledDiff).toBeDisabled();
    const descId = disabledDiff.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(descId)).not.toBeNull();
  });
});
