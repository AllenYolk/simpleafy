import { describe, it, expect } from "vitest";
import { computeScores, POINTS } from "./score";
import type { Finding } from "./types";

const f = (lens: Finding["lens"], severity: Finding["severity"]): Finding => ({
  id: "x",
  lens,
  severity,
  title: { key: "rules.compile-failed.title" },
  detail: { key: "rules.compile-failed.detail" },
});

describe("computeScores", () => {
  it("is a perfect 100 across lenses with no findings", () => {
    expect(computeScores([])).toEqual({
      compile: 100,
      a11y: 100,
      refs: 100,
      submission: 100,
      writing: 100,
      privacy: 100,
    });
  });

  it("keeps the new publication checks isolated from each other", () => {
    const scores = computeScores([
      f("compile", "error"),
      f("submission", "warning"),
      f("privacy", "info"),
    ]);
    expect(scores.compile).toBe(100 - POINTS.error);
    expect(scores.submission).toBe(100 - POINTS.warning);
    expect(scores.privacy).toBe(100 - POINTS.info);
    expect(scores.refs).toBe(100);
  });

  it("a refs-lens finding only affects the refs score", () => {
    const { a11y, refs } = computeScores([f("refs", "error")]);
    expect(a11y).toBe(100);
    expect(refs).toBe(100 - POINTS.error);
  });

  it("subtracts an error from the a11y score when the finding is 'both'", () => {
    const { a11y } = computeScores([f("both", "error")]);
    expect(a11y).toBe(100 - POINTS.error);
  });

  it("an a11y-only finding only affects the a11y score", () => {
    const { a11y } = computeScores([f("a11y", "error")]);
    expect(a11y).toBe(100 - POINTS.error);
  });

  it("weights severities error > warning > info", () => {
    expect(POINTS.error).toBeGreaterThan(POINTS.warning);
    expect(POINTS.warning).toBeGreaterThan(POINTS.info);
  });

  it("never drops below zero", () => {
    const many = Array.from({ length: 50 }, () => f("both", "error"));
    const { a11y } = computeScores(many);
    expect(a11y).toBe(0);
  });
});
