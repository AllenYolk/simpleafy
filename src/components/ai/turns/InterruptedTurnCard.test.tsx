// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/agent-turns", async (original) => ({
  ...(await original<typeof import("@/lib/agent-turns")>()),
  agentTurnRecoverRestore: vi.fn(),
  agentTurnRecoverSettle: vi.fn(),
}));
vi.mock("./LazyTurnChangesCard", () => ({
  LazyTurnChangesCard: ({ changes }: { changes: { files: unknown[] } }) => (
    <div data-testid="review-card" data-files={changes.files.length} />
  ),
}));

import { agentTurnRecoverRestore, agentTurnRecoverSettle, type InterruptedTurn } from "@/lib/agent-turns";
import { initTestI18n } from "@/components/ai/acp/tests/ui-fixtures";
import { useFilesStore } from "@/store/files";
import { InterruptedTurnCard } from "./InterruptedTurnCard";

beforeAll(async () => {
  await initTestI18n();
});

const mutation = vi.fn();
const onResolved = vi.fn();

function turn(overrides: Partial<InterruptedTurn> = {}): InterruptedTurn {
  return {
    snapshotId: "snap-1",
    label: "pi",
    openedMs: 1,
    changes: {
      snapshotId: "snap-1",
      files: [],
      moreFiles: 0,
      skipped: [],
      overlapped: false,
      unavailable: null,
    },
    pending: [],
    review: false,
    syncPaused: true,
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(agentTurnRecoverRestore).mockReset();
  vi.mocked(agentTurnRecoverSettle).mockReset();
  mutation.mockReset();
  onResolved.mockReset();
  mutation.mockImplementation((_projectId: string, action: (generation: number) => Promise<unknown>) =>
    action(7),
  );
  useFilesStore.setState({ projectId: "paper", runExternalProjectMutation: mutation as never });
});

afterEach(cleanup);

describe("InterruptedTurnCard", () => {
  it("offers Restore and Keep for every file it could not attribute to the turn", async () => {
    vi.mocked(agentTurnRecoverRestore).mockResolvedValue({
      settled: true,
      restored: 2,
      skipped: 0,
      projectState: {} as never,
    });
    vi.mocked(agentTurnRecoverSettle).mockResolvedValue(true);
    render(
      <InterruptedTurnCard
        projectId="paper"
        turn={turn({
          pending: [
            { path: "main.tex", change: "modified", restorable: true },
            { path: "figure.png", change: "added", restorable: false },
          ],
        })}
        onResolved={onResolved}
      />,
    );

    expect(screen.getByText("main.tex")).toBeInTheDocument();
    expect(screen.getByText("figure.png")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Restore" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Keep" })).toHaveLength(2);
    expect(screen.getByText(/Restore is unavailable/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(onResolved).toHaveBeenCalled());
    expect(agentTurnRecoverRestore).toHaveBeenCalledWith("paper", "snap-1", "main.tex", 7);
    expect(await screen.findByText("Restored 2 changes.")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Keep" })[1]);
    await waitFor(() => expect(agentTurnRecoverSettle).toHaveBeenCalledWith("paper", "snap-1", "figure.png"));
  });

  it("reports the changes Restore had to leave alone", async () => {
    vi.mocked(agentTurnRecoverRestore).mockResolvedValue({
      settled: true,
      restored: 1,
      skipped: 1,
      projectState: {} as never,
    });
    render(
      <InterruptedTurnCard
        projectId="paper"
        turn={turn({ pending: [{ path: "main.tex", change: "modified", restorable: true }] })}
        onResolved={onResolved}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(
      await screen.findByText("Restored 1 change. 1 left alone because they were edited again."),
    ).toBeInTheDocument();
  });

  it("shows the review card for the changes it did reconcile", () => {
    render(
      <InterruptedTurnCard
        projectId="paper"
        turn={turn({
          changes: {
            snapshotId: "snap-1",
            files: [
              {
                index: 0,
                path: "main.tex",
                change: "modified",
                beforeSize: 1,
                afterSize: 2,
                added: 1,
                removed: 0,
                alsoEditedHere: false,
                build: false,
              },
            ],
            moreFiles: 0,
            skipped: [],
            overlapped: false,
            unavailable: null,
          },
        })}
        onResolved={onResolved}
      />,
    );
    expect(screen.getByTestId("review-card")).toHaveAttribute("data-files", "1");
  });

  it("shows the review card and Done for a turn that only waits for review", async () => {
    vi.mocked(agentTurnRecoverSettle).mockResolvedValue(true);
    render(
      <InterruptedTurnCard
        projectId="paper"
        turn={turn({
          review: true,
          syncPaused: false,
          changes: {
            snapshotId: "snap-1",
            files: [
              {
                index: 0,
                path: "main.tex",
                change: "modified",
                beforeSize: 1,
                afterSize: 2,
                added: 1,
                removed: 0,
                alsoEditedHere: false,
                build: false,
              },
            ],
            moreFiles: 0,
            skipped: [],
            overlapped: false,
            unavailable: null,
          },
        })}
        onResolved={onResolved}
      />,
    );
    expect(screen.getByTestId("review-card")).toHaveAttribute("data-files", "1");
    expect(screen.getByText(/Review them before starting the next turn/)).toBeInTheDocument();
    expect(screen.queryByText(/cloud sync stays paused/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(agentTurnRecoverSettle).toHaveBeenCalledWith("paper", "snap-1", null));
    expect(onResolved).toHaveBeenCalled();
  });

  it("dismisses a turn it could not reconcile at all", async () => {
    vi.mocked(agentTurnRecoverSettle).mockResolvedValue(true);
    render(
      <InterruptedTurnCard
        projectId="paper"
        turn={turn({ unrecoverable: "The interrupted turn could not be compared with the project." })}
        onResolved={onResolved}
      />,
    );
    expect(
      screen.getByText("The interrupted turn could not be compared with the project."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(agentTurnRecoverSettle).toHaveBeenCalledWith("paper", "snap-1", null));
    expect(onResolved).toHaveBeenCalled();
  });

  it("shows why resolving failed and keeps the turn on screen", async () => {
    vi.mocked(agentTurnRecoverSettle).mockRejectedValue(new Error("disk full"));
    render(
      <InterruptedTurnCard
        projectId="paper"
        turn={turn({ pending: [{ path: "main.tex", change: "modified", restorable: true }] })}
        onResolved={onResolved}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(await screen.findByText(/disk full/)).toBeInTheDocument();
    expect(onResolved).not.toHaveBeenCalled();
  });
});
