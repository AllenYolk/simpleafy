import { describe, expect, it } from "vitest";
import type { AcpEvent, AcpPermission } from "@/lib/acp";
import { event } from "./tests/ui-fixtures";
import { countTurnTouchedFiles, toolCallPaths, touchedFileKey } from "./turn-touched-files";

function tool(sequence: number, data: Record<string, unknown>, turnId = "turn"): AcpEvent {
  return { ...event(sequence, "tool_call", data), turnId };
}

function permission(overrides: Partial<AcpPermission> = {}): AcpPermission {
  return {
    id: "p1",
    sessionId: "saved",
    turnId: "turn",
    title: "Edit main.tex",
    toolCallId: "t1",
    options: [],
    expiresAt: 1,
    ...overrides,
  };
}

describe("paths a tool call names", () => {
  it("reads locations and diff entries", () => {
    expect(toolCallPaths({
      locations: [{ path: "main.tex", line: 3 }, { path: "/paper/refs.bib" }],
      content: [
        { type: "diff", path: "chapters/intro.tex", oldText: "a", newText: "b" },
        { type: "text", text: "done" },
        { type: "diff", path: 7 },
      ],
    })).toEqual(["main.tex", "/paper/refs.bib", "chapters/intro.tex"]);
  });

  it("survives a tool call without locations or content", () => {
    expect(toolCallPaths({})).toEqual([]);
    expect(toolCallPaths({ locations: "main.tex", content: { type: "diff" } })).toEqual([]);
    expect(toolCallPaths({ locations: [null, "main.tex"], content: [null] })).toEqual([]);
  });
});

describe("one key per file", () => {
  it("keys a file by its place in the project whatever spelling the agent used", () => {
    expect(touchedFileKey("/paper/main.tex", "/paper")).toBe("main.tex");
    expect(touchedFileKey("/paper/chapters/intro.tex", "/paper/")).toBe("chapters/intro.tex");
    expect(touchedFileKey("main.tex", "/paper")).toBe("main.tex");
    expect(touchedFileKey("./main.tex", "/paper")).toBe("main.tex");
    expect(touchedFileKey("C:\\paper\\main.tex", "C:\\paper")).toBe("main.tex");
  });

  it("keeps a path outside the project as it is", () => {
    expect(touchedFileKey("/etc/hosts", "/paper")).toBe("/etc/hosts");
    expect(touchedFileKey("~/.zshrc", null)).toBe("~/.zshrc");
  });

  it("does not count the project folder itself", () => {
    expect(touchedFileKey("/paper", "/paper")).toBeNull();
    expect(touchedFileKey("/paper/", "/paper")).toBeNull();
    expect(touchedFileKey(".", "/paper")).toBeNull();
    expect(touchedFileKey("  ", "/paper")).toBeNull();
  });
});

describe("files the newest turn touched", () => {
  it("counts each file once across locations and diffs", () => {
    const events = [
      tool(1, { locations: [{ path: "main.tex" }] }),
      tool(2, { content: [{ type: "diff", path: "/paper/main.tex" }] }),
      tool(3, { locations: [{ path: "/paper/refs.bib" }], content: [{ type: "diff", path: "/paper/refs.bib" }] }),
    ];
    expect(countTurnTouchedFiles(events, [], "/paper")).toBe(2);
  });

  it("counts only the newest turn", () => {
    const events = [
      tool(1, { locations: [{ path: "old.tex" }] }, "earlier"),
      tool(2, { locations: [{ path: "main.tex" }] }, "now"),
      tool(3, { locations: [{ path: "later.tex" }] }, "now"),
    ];
    expect(countTurnTouchedFiles(events, [], "/paper")).toBe(2);
    expect(countTurnTouchedFiles([...events, { ...event(4, "usage", {}), turnId: null }], [], "/paper")).toBe(2);
  });

  it("counts a permission card of the same turn and skips one from another turn", () => {
    const events = [tool(1, { locations: [{ path: "main.tex" }] })];
    const permissions = [
      permission({ locations: ["refs.bib"], diffs: [{ path: "chapters/intro.tex", oldText: null, newText: "x", truncated: false }] }),
      permission({ id: "p2", turnId: "earlier", locations: ["old.tex"] }),
    ];
    expect(countTurnTouchedFiles(events, permissions, "/paper")).toBe(3);
  });

  it("keeps counting a permission's files once the card is answered", () => {
    const events: AcpEvent[] = [
      { ...event(1, "permission", { id: "p1", turnId: "turn", locations: ["refs.bib"], diffs: [{ path: "main.tex" }] }) },
      { ...event(2, "permission_resolved", { id: "p1" }) },
      { ...event(3, "turn_complete", { stopReason: "end_turn" }) },
    ];
    expect(countTurnTouchedFiles(events, [], "/paper")).toBe(2);
  });

  it("ignores events that are not tool calls", () => {
    const events = [
      tool(1, { locations: [{ path: "main.tex" }] }),
      { ...event(2, "turn_commit", { paths: ["refs.bib"] }) },
      { ...event(3, "agent_message_chunk", { content: { type: "text", text: "refs.bib" } }) },
    ];
    expect(countTurnTouchedFiles(events, [], "/paper")).toBe(1);
  });

  it("counts zero for a turn whose tool calls named no file", () => {
    const events = [
      { ...event(1, "user_message", { text: "Tighten the proof" }) },
      tool(2, { title: "Think" }),
    ];
    expect(countTurnTouchedFiles(events, [], "/paper")).toBe(0);
  });

  it("has no count before the first turn", () => {
    expect(countTurnTouchedFiles(undefined, undefined, "/paper")).toBeNull();
    expect(countTurnTouchedFiles([], [], "/paper")).toBeNull();
    expect(countTurnTouchedFiles([{ ...event(1, "status", { status: "ready" }), turnId: null }], [], "/paper")).toBeNull();
  });
});
