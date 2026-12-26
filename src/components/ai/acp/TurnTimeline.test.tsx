import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore } from "zustand/vanilla";

const { restore } = await vi.hoisted(async () => {
  vi.resetModules();
  const { initTestI18n, installUiDom } = await import("./tests/ui-fixtures");
  await initTestI18n();
  return installUiDom();
});
vi.mock("@/components/ai/turns/LazyTurnChangesCard", () => ({
  LazyTurnChangesCard: ({ className }: { className: string }) => <fieldset className={className} data-testid="turn-honest-summary" />,
}));
vi.mock("@/components/editor/cm/controller", () => ({
  revealEditorRange: vi.fn(), waitForEditorDocument: vi.fn(),
}));
import { revealEditorRange, waitForEditorDocument } from "@/components/editor/cm/controller";
import type { AcpEvent, AcpSession } from "@/lib/acp";
import { createTimelineAnchor } from "@/lib/turn-timeline";
import { useFilesStore } from "@/store/files";
import { useTurnTimelineStore } from "@/store/turn-timeline";
import { createAcpConversation } from "./conversation";
import { TurnTimeline } from "./TurnTimeline";
import { event, session } from "./tests/ui-fixtures";

const anchor = createTimelineAnchor({ path: "main.tex", source: "before\nTarget sentence.\nafter", from: 7, to: 23 });
const refs = { scrollRef: { current: null }, nearBottomRef: { current: false } };
function writing(track: "paragraph" | "sentence", id: string, createdAt = 100) {
  return useTurnTimelineStore.getState().recordWritingEntry({ projectId: "paper", id, track, createdAt, summary: "Tighten the argument", status: track === "paragraph" ? "pending" : "reviewed_kept", anchor });
}
function timeline(events: AcpEvent[] = []) {
  const source = createStore<{ events: Record<string, AcpEvent[]>; sessions: Record<string, AcpSession> }>(() => ({ events: { saved: events }, sessions: { saved: session() } }));
  const conversation = createAcpConversation("saved", source);
  const disconnect = conversation.connect();
  const ui = render(<TurnTimeline conversation={conversation} activeId="saved" projectId="paper" sessionStatus="ready" running={false} commitDefaultMessage="" {...refs} />);
  return { ...ui, source, conversation, disconnect };
}
beforeEach(() => {
  vi.clearAllMocks();
  useTurnTimelineStore.setState({ byProject: { paper: [] }, loadedProjects: { paper: true } });
  useFilesStore.setState({ projectId: "paper", activePath: "main.tex", files: { "main.tex": { content: "before\nTarget sentence.\nafter", dirty: false } } });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
afterAll(restore);

describe("the turn ledger", () => {
  it("expands only the latest turn and keeps historical rows compact and keyboard focus stable", async () => {
    const events = [event(1, "user_message", { text: "First instruction" }), event(2, "agent_message_chunk", { content: { type: "text", text: "First answer" } }), event(3, "turn_complete", { stopReason: "end_turn" })];
    writing("paragraph", "paragraph");
    writing("sentence", "sentence", 200);
    const ui = timeline(events);
    const rows = screen.getAllByTestId("timeline-entry");
    const buttons = rows.map((row) => within(row).getByRole("button", { expanded: row === rows[2] }));
    expect(buttons.map((button) => button.getAttribute("aria-expanded"))).toEqual(["false", "false", "true"]);
    for (const button of buttons) expect(button).toHaveClass("rounded-[7px]", "px-[8px]", "py-[4px]");
    const user = userEvent.setup({ document });
    act(() => buttons[0].focus());
    await user.keyboard("{Enter}");
    expect(buttons[0]).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(buttons[0]);
    expect(screen.getAllByTestId("timeline-expanded")).toHaveLength(1);
    expect(screen.getAllByTestId("turn-honest-summary")).toHaveLength(1);
    expect(screen.getByTestId("turn-honest-summary")).toBeInTheDocument();
    await user.keyboard(" ");
    expect(buttons[0]).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(buttons[0]);
    ui.disconnect();
  });

  it("updates outcomes without expanding a second turn", () => {
    writing("paragraph", "paragraph");
    const ui = timeline();
    act(() => useTurnTimelineStore.getState().updateWritingStatus("paper", "paragraph", { status: "accepted" }));
    expect(screen.getByRole("button", { expanded: true })).toHaveTextContent("Accepted");
    act(() => writing("sentence", "sentence", 200));
    expect(screen.getAllByTestId("timeline-expanded")).toHaveLength(1);
    expect(screen.getByRole("button", { expanded: true })).toHaveTextContent("Sentence");
    ui.disconnect();
  });

  it("refuses stale locations and provides an open-file-only fallback", async () => {
    writing("paragraph", "paragraph");
    useFilesStore.setState({ files: { "main.tex": { content: "Entirely different source", dirty: true } } });
    const openFile = vi.spyOn(useFilesStore.getState(), "openFile").mockResolvedValue();
    const ui = timeline();
    fireEvent.click(screen.getByRole("button", { name: "main.tex:2" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Source changed · reveal unavailable");
    expect(revealEditorRange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open file only" }));
    await waitFor(() => expect(openFile).toHaveBeenCalledTimes(2));
    expect(waitForEditorDocument).not.toHaveBeenCalled();
    ui.disconnect();
  });

  it("resolves against the live editor again and never clamps to a stale range", async () => {
    writing("sentence", "sentence");
    vi.spyOn(useFilesStore.getState(), "openFile").mockResolvedValue();
    const view = { state: { doc: { toString: () => "prefix\nbefore\nTarget sentence.\nafter" } } };
    vi.mocked(waitForEditorDocument).mockResolvedValue(view as never);
    const ui = timeline();
    fireEvent.click(screen.getByRole("button", { name: "main.tex:2" }));
    await waitFor(() => expect(revealEditorRange).toHaveBeenCalledWith(view, 14, 30));
    vi.mocked(waitForEditorDocument).mockResolvedValue({ state: { doc: { toString: () => "changed while opening" } } } as never);
    fireEvent.click(screen.getByRole("button", { name: "main.tex:2" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Source changed");
    expect(revealEditorRange).toHaveBeenCalledTimes(1);
    ui.disconnect();
  });

  it("announces an empty timeline until legacy events appear", () => {
    const ui = timeline();
    expect(screen.getByRole("status")).toHaveTextContent("Your writing turns will appear here.");
    act(() => ui.source.setState({ events: { saved: [{ ...event(1, "agent_message_chunk", { content: { type: "text", text: "Imported answer" } }), turnId: null }] } }));
    expect(screen.queryByText("Your writing turns will appear here.")).toBeNull();
    expect(screen.getByText("Imported answer")).toBeInTheDocument();
    expect(screen.queryByTestId("turn-honest-summary")).toBeNull();
    ui.disconnect();
  });

  it("degrades to open-file-only when a long selection keeps its 160-char prefix but its tail changed", async () => {
    const prefix = "Unique theorem proof segment exceeding one hundred sixty characters so the stored anchor excerpt only captures this exact prefix before the tail diverges cleanly. ";
    const original = `before\n${prefix}Original theorem conclusion.\nafter`;
    const longFrom = original.indexOf(prefix);
    const longTo = original.indexOf("\nafter");
    const longAnchor = createTimelineAnchor({ path: "main.tex", source: original, from: longFrom, to: longTo });
    useTurnTimelineStore.getState().recordWritingEntry({
      projectId: "paper",
      id: "long-para",
      track: "paragraph",
      createdAt: 100,
      status: "pending",
      summary: "Tighten long proof",
      anchor: longAnchor,
    });
    const edited = `inserted\nbefore\n${prefix}Rewritten theorem conclusion.\nafter`;
    useFilesStore.setState({ files: { "main.tex": { content: edited, dirty: true } } });
    vi.spyOn(useFilesStore.getState(), "openFile").mockResolvedValue();
    const ui = timeline();

    fireEvent.click(screen.getByRole("button", { name: "main.tex:2" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Source changed · reveal unavailable");
    expect(screen.getByRole("button", { name: "Open file only" })).toBeInTheDocument();
    expect(revealEditorRange).not.toHaveBeenCalled();
    expect(waitForEditorDocument).not.toHaveBeenCalled();
    ui.disconnect();
  });

  it("renders spec status labels including Pending approval, Applied option, and Annotated (N)", () => {
    const store = useTurnTimelineStore.getState();
    store.recordWritingEntry({
      projectId: "paper",
      id: "p-pending",
      track: "paragraph",
      createdAt: 100,
      status: "pending",
      summary: "Pending edit",
    });
    store.recordWritingEntry({
      projectId: "paper",
      id: "s-applied",
      track: "sentence",
      sentenceMode: "suggest",
      createdAt: 200,
      status: "applied",
      summary: "Applied rewrite",
    });
    store.recordWritingEntry({
      projectId: "paper",
      id: "s-annotated-counted",
      track: "sentence",
      sentenceMode: "annotate",
      annotationCount: 3,
      createdAt: 300,
      status: "annotated",
      summary: "Flagged 3 issues",
    });
    store.recordWritingEntry({
      projectId: "paper",
      id: "s-annotated-legacy",
      track: "sentence",
      sentenceMode: "annotate",
      createdAt: 400,
      status: "annotated",
      summary: "Legacy annotation",
    });
    const ui = timeline();
    const rows = screen.getAllByTestId("timeline-entry");
    expect(rows[0]).toHaveTextContent("Pending approval");
    expect(rows[1]).toHaveTextContent("Applied option");
    expect(rows[2]).toHaveTextContent("Annotated (3)");
    expect(rows[3]).toHaveTextContent("Annotated");
    expect(rows[3]).not.toHaveTextContent("Annotated (");
    ui.disconnect();
  });
});
