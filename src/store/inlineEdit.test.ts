import { describe, it, expect, beforeEach } from "vitest";
import { useInlineEditStore } from "./inlineEdit";

const s = () => useInlineEditStore.getState();
beforeEach(() => s().reset());

describe("inline edit store", () => {
  it("opens a prompting session for a range", () => {
    s().open({ from: 5, to: 12, original: "old txt" });
    expect(s().session).toMatchObject({
      phase: "prompting",
      from: 5,
      to: 12,
      original: "old txt",
      proposed: "",
    });
  });

  it("walks prompting -> streaming -> reviewing", () => {
    s().open({ from: 0, to: 3, original: "abc" });
    s().setInstruction("improve");
    expect(s().session?.instruction).toBe("improve");
    s().startStreaming();
    expect(s().session?.phase).toBe("streaming");
    s().appendProposed("AB");
    s().appendProposed("ABC!");
    expect(s().session?.proposed).toBe("ABC!");
    s().finishReviewing();
    expect(s().session?.phase).toBe("reviewing");
  });

  it("fail() moves to error with a message; reset() clears", () => {
    s().open({ from: 0, to: 1, original: "x" });
    s().fail("network");
    expect(s().session).toMatchObject({ phase: "error", error: "network" });
    s().reset();
    expect(s().session).toBeNull();
  });

  it("mutations are no-ops when there is no open session", () => {
    s().appendProposed("nope");
    s().finishReviewing();
    s().relocate(1, 2);
    s().withdraw();
    expect(s().session).toBeNull();
  });

  it("relocates the target range without touching the rest of the session", () => {
    s().open({ from: 5, to: 12, original: "old txt", instruction: "improve" });
    s().startStreaming();
    s().relocate(9, 16);
    expect(s().session).toMatchObject({
      phase: "streaming",
      from: 9,
      to: 16,
      original: "old txt",
      instruction: "improve",
    });
  });

  it("withdraws a session so streaming, review and errors can no longer move it", () => {
    s().open({ from: 0, to: 3, original: "abc" });
    s().startStreaming();
    s().appendProposed("AB");
    s().withdraw();
    expect(s().session?.phase).toBe("withdrawn");
    s().setInstruction("again");
    s().startStreaming();
    s().appendProposed("ABC!");
    s().finishReviewing();
    s().fail("late failure");
    expect(s().session).toMatchObject({ phase: "withdrawn", proposed: "AB", instruction: "" });
    expect(s().session?.error).toBeUndefined();
    s().relocate(4, 7);
    expect(s().session).toMatchObject({ phase: "withdrawn", from: 4, to: 7 });
  });

  it("keeps picked saved instructions across sessions and toggles them one at a time", () => {
    useInlineEditStore.setState({ picked: [] });
    s().togglePicked("keep");
    s().togglePicked("quotes");
    s().open({ from: 0, to: 3, original: "abc" });
    s().reset();
    expect(s().picked).toEqual(["keep", "quotes"]);
    s().togglePicked("keep");
    expect(s().picked).toEqual(["quotes"]);
  });
});

describe("writing timeline lifecycle", () => {
  async function tracked(mode: "rewrite" | "sentence") {
    const { useTurnTimelineStore } = await import("./turn-timeline");
    useTurnTimelineStore.setState({ byProject: { paper: [] }, loadedProjects: { paper: true } });
    const timeline = { projectId: "paper", id: "writing" };
    useTurnTimelineStore.getState().recordWritingEntry({ ...timeline, track: mode === "rewrite" ? "paragraph" : "sentence", createdAt: 1, status: mode === "rewrite" ? "pending" : "loading", summary: "" });
    const input = { from: 0, to: 3, original: "abc", timeline };
    if (mode === "rewrite") s().open(input); else s().openSentence(input);
    return () => useTurnTimelineStore.getState().byProject.paper[0];
  }

  it("records the submitted instruction and rejection without persisting streamed text", async () => {
    const entry = await tracked("rewrite");
    s().setInstruction("Make this precise"); s().startStreaming();
    const pending = entry();
    s().appendProposed("Proposal one"); s().appendProposed("Proposal two");
    expect(entry()).toBe(pending);
    s().finishReviewing(); s().reset();
    expect(entry()).toMatchObject({ status: "rejected", summary: "Make this precise" });
    expect(JSON.stringify(entry())).not.toContain("Proposal");
  });

  it("records withdrawal and cancellation and ignores late completions", async () => {
    let entry = await tracked("rewrite");
    s().withdraw(); s().finishReviewing(); s().reset();
    expect(entry().status).toBe("withdrawn");
    entry = await tracked("sentence"); s().startStreaming(); s().fail("Offline"); s().reset();
    expect(entry().status).toBe("cancelled");
  });

  it("records kept suggestions, annotations and mode changes in the same entry", async () => {
    const entry = await tracked("sentence");
    s().finishSentenceResult({ mode: "suggest", restatement: "States the result", candidates: [] });
    expect(entry()).toMatchObject({ status: "reviewed_kept", summary: "States the result" });
    s().setSentenceMode("annotate"); s().startStreaming();
    expect(entry()).toMatchObject({ status: "loading", sentenceMode: "annotate" });
    s().finishSentenceResult({
      mode: "annotate",
      restatement: "Clarifies the evidence",
      annotations: [
        { category: "clarity", issue: "Specify the dataset", excerpt: "evidence" },
        { category: "wordiness", issue: "Trim filler", excerpt: "Clarifies" },
      ],
    });
    expect(entry()).toMatchObject({ status: "annotated", sentenceMode: "annotate", annotationCount: 2, summary: "Clarifies the evidence" });
    s().reset();
    expect(entry()).toMatchObject({ status: "annotated", sentenceMode: "annotate", annotationCount: 2, summary: "Clarifies the evidence" });
  });
});
