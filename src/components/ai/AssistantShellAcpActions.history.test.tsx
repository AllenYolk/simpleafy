import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";


const { restore } = await vi.hoisted(async () => {
  vi.resetModules();
  const { initTestI18n, installUiDom } = await import("./acp/tests/ui-fixtures");
  await initTestI18n();
  return installUiDom();
});

const mocks = vi.hoisted(() => ({ exportConversation: vi.fn(), toastSuccess: vi.fn() }));

vi.mock("@/lib/acp", async (original) => ({
  ...await original<typeof import("@/lib/acp")>(),
  acpSessionPage: vi.fn(),
  acpDisconnect: vi.fn(),
  acpSnapshot: vi.fn(),
  acpEvents: vi.fn(),
}));

vi.mock("@/components/ai/acp/export-conversation", () => ({ exportConversation: mocks.exportConversation }));
vi.mock("@/lib/toast", async (original) => {
  const actual = await original<typeof import("@/lib/toast")>();
  return { ...actual, toast: { ...actual.toast, success: mocks.toastSuccess } };
});

import { acpDisconnect, acpEvents, acpSessionPage, acpSnapshot, type AcpSession } from "@/lib/acp";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { agent, session } from "./acp/tests/ui-fixtures";
import { AssistantShellAcpActions } from "./AssistantShellAcpActions";

async function openHistory(): Promise<HTMLElement> {
  fireEvent.pointerDown(screen.getByTestId("acp-session-menu"), { button: 0, ctrlKey: false, pointerType: "mouse" });
  return await waitFor(() => {
    const menu = document.querySelector<HTMLElement>('[role="menu"]');
    if (!menu) throw new Error("The history menu did not open.");
    return menu;
  });
}

function conversations(count: number): Record<string, AcpSession> {
  const entries: [string, AcpSession][] = [];
  for (let index = 1; index <= count; index++) {
    entries.push([`c${index}`, session(`c${index}`, { title: `Conversation ${index}`, updatedAt: index })]);
  }
  entries.push(["task", session("task", { title: "Task run", taskId: "t1", updatedAt: 999 })]);
  entries.push(["elsewhere", session("elsewhere", { projectId: "other", title: "Other project", updatedAt: 998 })]);
  return Object.fromEntries(entries);
}

beforeEach(() => {
  vi.resetAllMocks();
  useAcpSessionsStore.setState({
    catalog: [agent()], sessions: conversations(25), activeByProject: { paper: "c25" }, events: {}, permissions: {},
    elicitations: {}, composers: { paper: { agentId: "fixture" } }, errors: {},
  });
  vi.mocked(acpSessionPage).mockResolvedValue({ sessions: Object.values(conversations(25)).filter((item) => item.projectId === "paper").sort((a, b) => b.updatedAt - a.updatedAt), hasMore: false });
  vi.mocked(acpDisconnect).mockResolvedValue();
  vi.mocked(acpSnapshot).mockImplementation(async (_project, id) => ({ session: session(id, { title: `Conversation ${id}` }), permissions: [] }));
  vi.mocked(acpEvents).mockResolvedValue({ events: [], hasMore: false });
});
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
afterAll(restore);

describe("the CLI history menu", () => {
  it("keeps the menu compact and moves conversation rows to the archive", async () => {
    render(<AssistantShellAcpActions projectId="paper" />);
    const menu = await openHistory();
    expect(within(menu).queryAllByRole("menuitem").filter((item) => item.hasAttribute("data-value"))).toHaveLength(0);
    fireEvent.click(within(menu).getByTestId("acp-history-all"));
    const dialog = await screen.findByTestId("acp-history-dialog");
    await waitFor(() => expect(within(dialog).getAllByTestId("acp-history-row")).toHaveLength(25));
    expect(within(dialog).queryByText("Task run")).toBeNull();
    expect(within(dialog).queryByText("Other project")).toBeNull();
  });

  it("opens all conversations from the history menu", async () => {
    render(<AssistantShellAcpActions projectId="paper" />);
    const menu = await openHistory();
    fireEvent.click(within(menu).getByTestId("acp-history-all"));
    const dialog = await screen.findByTestId("acp-history-dialog");
    expect(within(dialog).getByRole("textbox", { name: "Search conversations" })).toBeInTheDocument();
    await waitFor(() => expect(acpSessionPage).toHaveBeenCalledWith("paper", { query: undefined, before: undefined, limit: 50 }));
    fireEvent.mouseDown(screen.getByLabelText("Close", { selector: "button[aria-hidden]" }));
    await waitFor(() => expect(screen.queryByTestId("acp-history-dialog")).toBeNull());
  });

  it("opens a saved conversation after closing the idle one", async () => {
    render(<AssistantShellAcpActions projectId="paper" />);
    const menu = await openHistory();
    fireEvent.click(within(menu).getByTestId("acp-history-all"));
    const dialog = await screen.findByTestId("acp-history-dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Conversation 7" }));
    await waitFor(() => expect(useAcpSessionsStore.getState().activeByProject.paper).toBe("c7"));
    expect(acpDisconnect).toHaveBeenCalledWith("paper", "c25");
    expect(acpSnapshot).toHaveBeenCalledWith("paper", "c7");
  });

  it("does nothing when the open conversation is chosen again", async () => {
    render(<AssistantShellAcpActions projectId="paper" />);
    const menu = await openHistory();
    fireEvent.click(within(menu).getByTestId("acp-history-all"));
    const dialog = await screen.findByTestId("acp-history-dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Conversation 25" }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(acpDisconnect).not.toHaveBeenCalled();
    expect(acpSnapshot).not.toHaveBeenCalled();
  });

  it("exports the open conversation from the all-conversations dialog instead of the dropdown", async () => {
    mocks.exportConversation.mockResolvedValue(true);
    render(<AssistantShellAcpActions projectId="paper" />);
    const menu = await openHistory();
    expect(within(menu).queryByTestId("acp-export-conversation")).toBeNull();
    fireEvent.click(within(menu).getByTestId("acp-history-all"));
    const dialog = await screen.findByTestId("acp-history-dialog");
    fireEvent.click(within(dialog).getByTestId("acp-export-conversation"));
    await waitFor(() => expect(mocks.exportConversation).toHaveBeenCalledWith(expect.objectContaining({
      projectId: "paper", agentName: "Research CLI", session: expect.objectContaining({ id: "c25" }),
    })));
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalled());
  });

  it("keeps the history closed while a turn runs", async () => {
    useAcpSessionsStore.setState((state) => ({ sessions: { ...state.sessions, c25: { ...state.sessions.c25, status: "running" } } }));
    render(<AssistantShellAcpActions projectId="paper" />);
    const menu = await openHistory();
    expect(within(menu).getByTestId("acp-history-all")).toHaveAttribute("aria-disabled", "true");
    expect(within(menu).getByTestId("acp-new-conversation")).toHaveAttribute("aria-disabled", "true");
  });
});
