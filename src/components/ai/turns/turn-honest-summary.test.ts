import { describe, expect, it } from "vitest";
import { COMPILE_CHECKPOINT_VERSION, type CompileSuccessCheckpoint } from "@/lib/compile-checkpoint";
import { deriveTurnHonestSummary, type TurnHonestSummaryInput } from "./turn-honest-summary";

function checkpoint(overrides: Partial<CompileSuccessCheckpoint> = {}): CompileSuccessCheckpoint {
  return {
    version: COMPILE_CHECKPOINT_VERSION,
    projectId: "paper",
    mainDocument: "main.tex",
    projectRevision: 5,
    requestGeneration: 2,
    outputKind: "standard",
    producerId: "latex",
    outputRevision: 1,
    outputId: "out-1",
    completedAt: 2000,
    ...overrides,
  };
}

function baseInput(overrides: Partial<TurnHonestSummaryInput> = {}): TurnHonestSummaryInput {
  return {
    projectId: "paper",
    turnCompletedAt: 1500,
    turnFinishedRevision: 5,
    keptSourcePaths: ["main.tex", "sections/method.tex"],
    scopeReconciliation: null,
    hasDeclaredScope: false,
    compileStatus: "success",
    compileCheckpoint: checkpoint(),
    currentProjectRevision: 5,
    compileAvailable: true,
    agentBusy: false,
    isCheckpointCurrent: () => true,
    ...overrides,
  };
}

describe("deriveTurnHonestSummary (#125)", () => {
  it("keeps missing change metadata distinct from a verified zero-change turn", () => {
    const model = deriveTurnHonestSummary(baseInput({ keptSourcePaths: [], changesKnown: false }));
    expect(model.keptFileCount).toBeNull();
    expect(model.compileVerification).toBe("unverified");
  });
  it("reports Compiled · verified only when all 4 strict conditions hold", () => {
    const model = deriveTurnHonestSummary(baseInput());
    expect(model.compileVerification).toBe("verified");
    expect(model.showCompileAction).toBe(false);
    expect(model.unverifiedPaths).toEqual([]);
    expect(model.keptFileCount).toBe(2);
  });

  it("marks uncompiled when compile checkpoint timestamp is earlier than turn completion", () => {
    const model = deriveTurnHonestSummary(
      baseInput({
        turnCompletedAt: 3000,
        compileCheckpoint: checkpoint({ completedAt: 2000 }),
      }),
    );
    expect(model.compileVerification).toBe("uncompiled");
    expect(model.showCompileAction).toBe(true);
    expect(model.unverifiedPaths).toEqual(["main.tex", "sections/method.tex"]);
  });

  it("marks uncompiled when source was edited after compile (revision advanced)", () => {
    const model = deriveTurnHonestSummary(
      baseInput({
        currentProjectRevision: 6,
        compileCheckpoint: checkpoint({ projectRevision: 5 }),
      }),
    );
    expect(model.compileVerification).toBe("uncompiled");
    expect(model.showCompileAction).toBe(true);
  });

  it("marks uncompiled when mainDoc switched or source snapshot no longer matches", () => {
    const model = deriveTurnHonestSummary(
      baseInput({
        isCheckpointCurrent: () => false,
      }),
    );
    expect(model.compileVerification).toBe("uncompiled");
    expect(model.showCompileAction).toBe(true);
  });

  it("marks uncompiled when compile checkpoint belongs to another project", () => {
    const model = deriveTurnHonestSummary(
      baseInput({
        compileCheckpoint: checkpoint({ projectId: "other-paper" }),
      }),
    );
    expect(model.compileVerification).toBe("uncompiled");
  });

  it("honestly degrades to unverified when reliable turnCompletedAt is missing (history reload)", () => {
    for (const missing of [null, undefined, 0, Number.NaN]) {
      const model = deriveTurnHonestSummary(baseInput({ turnCompletedAt: missing }));
      expect(model.compileVerification).toBe("unverified");
      expect(model.showCompileAction).toBe(true);
    }
  });

  it("reports compile failed with Compile action available", () => {
    const model = deriveTurnHonestSummary(baseInput({ compileStatus: "error" }));
    expect(model.compileVerification).toBe("failed");
    expect(model.showCompileAction).toBe(true);
  });

  it("reports compile unavailable without Compile action", () => {
    const viaFlag = deriveTurnHonestSummary(baseInput({ compileAvailable: false }));
    expect(viaFlag.compileVerification).toBe("unavailable");
    expect(viaFlag.showCompileAction).toBe(false);

    const viaStatus = deriveTurnHonestSummary(baseInput({ compileStatus: "unavailable" }));
    expect(viaStatus.compileVerification).toBe("unavailable");
    expect(viaStatus.showCompileAction).toBe(false);
  });

  it("reports compiling without Compile action while a compile is running", () => {
    const model = deriveTurnHonestSummary(baseInput({ compileStatus: "compiling" }));
    expect(model.compileVerification).toBe("compiling");
    expect(model.showCompileAction).toBe(false);
  });

  it("handles build-only turns without optimistic verified state", () => {
    const model = deriveTurnHonestSummary(
      baseInput({ keptSourcePaths: [], buildOnly: true }),
    );
    expect(model.keptFileCount).toBe(0);
    expect(model.buildOnly).toBe(true);
    expect(model.compileVerification).toBe("no_source_changes");
    expect(model.showCompileAction).toBe(false);
  });

  it("handles all out-of-scope reverted turns as 0 kept and no source changes to verify", () => {
    const model = deriveTurnHonestSummary(
      baseInput({
        keptSourcePaths: [],
        hasDeclaredScope: true,
        scopeReconciliation: {
          revertedFiles: 2,
          revertedUnits: 1,
          reverted: [],
          unresolved: ["appendix.tex"],
        },
      }),
    );
    expect(model.keptFileCount).toBe(0);
    expect(model.buildOnly).toBe(false);
    expect(model.compileVerification).toBe("no_source_changes");
    expect(model.scopeStatus).toEqual({ kind: "out_of_scope", revertedCount: 3, unresolvedCount: 1 });
  });

  it("never fabricates 0 out-of-scope for project scope, and distinguishes declared scope", () => {
    const projectScope = deriveTurnHonestSummary(baseInput({ hasDeclaredScope: false }));
    expect(projectScope.scopeStatus).toEqual({ kind: "project" });

    const declaredClean = deriveTurnHonestSummary(baseInput({ hasDeclaredScope: true }));
    expect(declaredClean.scopeStatus).toEqual({ kind: "in_scope" });
  });

  it("keeps Compile visible but disabled while a newer agent turn is running", () => {
    const model = deriveTurnHonestSummary(
      baseInput({
        compileStatus: "idle",
        compileCheckpoint: null,
        agentBusy: true,
      }),
    );
    expect(model.compileVerification).toBe("uncompiled");
    expect(model.showCompileAction).toBe(true);
    expect(model.compileActionDisabled).toBe(true);
  });
});
