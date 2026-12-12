import type { DiffRevision, DiffSide } from "@/store/diff";

// Old/new revision naming follows VS Code's diff semantics.
export type DiffSides = {
  oldRev: "HEAD" | "INDEX" | "DISK";
  newRev: "INDEX" | "WORKTREE";
  editable: boolean;
};

export function diffSides(side: Exclude<DiffSide, "compare"> | DiffSide): DiffSides {
  if (side === "disk") return { oldRev: "DISK", newRev: "WORKTREE", editable: true };
  return side === "staged"
    ? { oldRev: "HEAD", newRev: "INDEX", editable: false }
    : { oldRev: "INDEX", newRev: "WORKTREE", editable: true };
}

export function diffRevisionToGitRev(rev: DiffRevision): string | null {
  switch (rev.kind) {
    case "worktree":
      return "WORKTREE";
    case "index":
      return "INDEX";
    case "git":
      return rev.rev;
    case "checkpoint":
    case "disk":
      return null;
  }
}

export function presetDiffSide(
  left: DiffRevision,
  right: DiffRevision,
): "working" | "staged" | "disk" | null {
  if (left.kind === "index" && right.kind === "worktree") return "working";
  if (left.kind === "git" && left.rev === "HEAD" && right.kind === "index") return "staged";
  if (left.kind === "disk" && right.kind === "worktree") return "disk";
  return null;
}
