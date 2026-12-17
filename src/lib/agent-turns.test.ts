import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { invoke } from "@tauri-apps/api/core";
import { agentTurnRedoUnits, agentTurnRevertUnits, interruptedTurnsFrom, turnChangesFrom } from "./agent-turns";

describe("changes inside a file", () => {
  it("asks the backend to undo or redo the named changes of one file", async () => {
    vi.mocked(invoke).mockResolvedValue({ done: ["a1"], skipped: [], projectState: {} });
    await agentTurnRevertUnits("paper", "snap", 2, ["a1"], 9);
    await agentTurnRedoUnits("paper", "snap", 2, ["b2"], 10);
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ["agent_turn_revert_units", { projectId: "paper", snapshotId: "snap", index: 2, ids: ["a1"], expectedGeneration: 9 }],
      ["agent_turn_redo_units", { projectId: "paper", snapshotId: "snap", index: 2, ids: ["b2"], expectedGeneration: 10 }],
    ]);
  });
});

describe("turnChangesFrom", () => {
  it("preserves frozen-region reconciliation in stored conversation events", () => {
    const legacy = { revertedFiles: 2, revertedUnits: 3, unresolved: ["author.tex"] };
    expect(turnChangesFrom({ scopeReconciliation: legacy })?.scopeReconciliation).toEqual({
      ...legacy,
      reverted: [],
    });
    const full = {
      revertedFiles: 1,
      revertedUnits: 1,
      scopeLabel: "main.tex:3",
      reverted: [
        { index: 0, path: "main.tex", change: "modified", unitId: "u1", kind: "text", line: 1, before: "Frozen", after: "Changed" },
        { index: 1, path: "notes.tex", change: "added" },
      ],
      unresolved: [],
    };
    expect(turnChangesFrom({ scopeReconciliation: full })?.scopeReconciliation).toEqual(full);
  });
  it("reads the turn_changes event payload the runtime emits", () => {
    const parsed = turnChangesFrom({
      turnId: "turn-1",
      snapshotId: "snap-1",
      files: [
        {
          index: 0, path: "main.tex", change: "modified", beforeSize: 10, afterSize: 12,
          added: 2, removed: 1, alsoEditedHere: false, build: false,
        },
      ],
      moreFiles: 3,
      skipped: [{ path: "data.bin", reason: "too_large" }],
      overlapped: true,
      unavailable: null,
    });
    expect(parsed).toEqual({
      snapshotId: "snap-1",
      files: [
        {
          index: 0, path: "main.tex", change: "modified", beforeSize: 10, afterSize: 12,
          added: 2, removed: 1, alsoEditedHere: false, build: false,
        },
      ],
      moreFiles: 3,
      skipped: [{ path: "data.bin", reason: "too_large" }],
      overlapped: true,
      unavailable: null,
    });
  });

  it("drops malformed file rows and fills safe defaults", () => {
    const parsed = turnChangesFrom({
      files: [
        { index: 4, path: "refs.bib", change: "added" },
        { index: "x", path: "bad.tex", change: "modified" },
        { index: 5, path: "", change: "modified" },
        { index: 6, path: "odd.tex", change: "renamed" },
      ],
      unavailable: "too_large",
    });
    expect(parsed).toEqual({
      snapshotId: null,
      files: [
        {
          index: 4, path: "refs.bib", change: "added", beforeSize: null, afterSize: null,
          added: null, removed: null, alsoEditedHere: false, build: false,
        },
      ],
      moreFiles: 0,
      skipped: [],
      overlapped: false,
      unavailable: "too_large",
    });
  });

  it("returns null for anything that is not an object", () => {
    expect(turnChangesFrom(null)).toBeNull();
    expect(turnChangesFrom("changes")).toBeNull();
    expect(turnChangesFrom([])).toBeNull();
  });

  it("ignores an unknown unavailable code", () => {
    expect(turnChangesFrom({ files: [], unavailable: "melted" })?.unavailable).toBe("error");
  });
});

describe("interruptedTurnsFrom", () => {
  it("reads the turns an earlier process left open", () => {
    const parsed = interruptedTurnsFrom([
      {
        snapshotId: "snap-1",
        label: "pi",
        openedMs: 12,
        changes: {
          snapshotId: "snap-1",
          files: [{ index: 0, path: "main.tex", change: "modified" }],
          moreFiles: 0,
          skipped: [],
          overlapped: false,
          unavailable: null,
        },
        scopeReconciliation: { revertedFiles: 1, revertedUnits: 0, reverted: [], unresolved: ["main.tex"] },
        pending: [{ path: "main.tex", change: "modified", restorable: true }],
        unrecoverable: null,
        review: true,
        syncPaused: true,
      },
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].snapshotId).toBe("snap-1");
    expect(parsed[0].pending).toEqual([{ path: "main.tex", change: "modified", restorable: true }]);
    expect(parsed[0].changes.scopeReconciliation?.unresolved).toEqual(["main.tex"]);
    expect(parsed[0].unrecoverable).toBeUndefined();
    expect(parsed[0].review).toBe(true);
    expect(parsed[0].syncPaused).toBe(true);
  });

  it("drops malformed rows and keeps the safe defaults", () => {
    expect(interruptedTurnsFrom(null)).toEqual([]);
    expect(interruptedTurnsFrom([{ label: "no id" }, "nope"])).toEqual([]);
    const parsed = interruptedTurnsFrom([
      {
        snapshotId: "snap-2",
        changes: { files: "none" },
        pending: [
          { path: "", change: "modified" },
          { path: "a.tex", change: "renamed" },
          { path: "b.tex", change: "added" },
          { path: "huge.tex", restorable: false },
        ],
        unrecoverable: "The interrupted turn could not be compared with the project.",
      },
    ]);
    expect(parsed[0].changes.files).toEqual([]);
    expect(parsed[0].pending).toEqual([
      { path: "b.tex", change: "added", restorable: false },
      { path: "huge.tex", change: null, restorable: false },
    ]);
    expect(parsed[0].unrecoverable).toBe("The interrupted turn could not be compared with the project.");
    expect(parsed[0].review).toBe(false);
    expect(parsed[0].syncPaused).toBe(false);
  });
});
