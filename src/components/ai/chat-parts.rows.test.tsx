// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import enAi from "@/i18n/locales/en/ai.json" with { type: "json" };
import { clearExpansionState } from "./activity/expansion-state";
import {
  ExplorationGroup,
  InfoHint,
  MessageItem,
  ReasoningBlock,
  SubagentCard,
  explorationSummary,
  formatError,
  formatToolOutput,
} from "./chat-parts";

beforeAll(async () => {
  await import("@/components/ui/markdown-renderer");
});

afterEach(() => {
  clearExpansionState();
});

describe("user message chips", () => {
  it("marks the skill command and the file mentions inside a sent message", () => {
    const { container } = render(
      <MessageItem
        msg={{
          role: "user",
          content: "/proofread check @main.tex and @refs.bib",
          skillId: "proofread",
          mentions: ["main.tex", "refs.bib"],
        }}
      />,
    );

    const tokens = [...container.querySelectorAll("[data-token]")].map((node) => [
      node.getAttribute("data-token"),
      node.textContent,
    ]);
    expect(tokens).toEqual([
      ["skill", "/proofread"],
      ["text", " check "],
      ["mention", "@main.tex"],
      ["text", " and "],
      ["mention", "@refs.bib"],
    ]);
    expect(container.querySelector('[data-token="text"]')?.className).toBe("");
  });

  it("falls back to the plain bubble when the recorded mentions no longer appear", () => {
    const { container } = render(
      <MessageItem msg={{ role: "user", content: "Please check the intro", mentions: ["intro.tex"] }} />,
    );

    expect(container.querySelector("[data-token]")).toBeNull();
    expect(screen.getByText("Please check the intro")).toBeInTheDocument();
  });
});

describe("small chat surfaces", () => {

  it("keeps an info hint behind a labelled trigger until it is opened", () => {
    render(<InfoHint message="This chat started on an older commit." />);

    const trigger = screen.getByRole("button", { name: "This chat started on an older commit." });
    expect(screen.queryByText("This chat started on an older commit.")).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByText("This chat started on an older commit.")).toBeInTheDocument();
  });
});

describe("ExplorationGroup without tool ids", () => {
  it("expands every badge even when the calls carry no ids", () => {
    const tools = [
      { name: "read_file", status: "done" as const },
      { name: "search_project", status: "done" as const },
    ];
    const { container } = render(<ExplorationGroup expansionKey="msg-1:exploration" tools={tools} />);

    const toggle = screen.getByRole("button", { name: explorationSummary(tools) });
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(container.querySelector('[data-tool-name="read_file"]')).not.toBeNull();
    expect(container.querySelector('[data-tool-name="search_project"]')).not.toBeNull();
  });
});

describe("formatToolOutput and formatError edge cases", () => {
  it("pretty-prints records without content and names values JSON cannot encode", () => {
    expect(formatToolOutput({ files: 2 })).toBe('{\n  "files": 2\n}');
    expect(formatToolOutput(undefined)).toBe("undefined");
    expect(formatToolOutput(null)).toBe("null");
  });

  it("keeps a plain-text response body and the status in the raw detail", () => {
    const error = Object.assign(new Error("Bad gateway"), {
      statusCode: 502,
      responseBody: "<html>upstream timed out</html>",
    });

    expect(formatError(error, "OpenAI")).toBe(
      "⚠ OpenAI: Error Bad gateway (HTTP 502) → <html>upstream timed out</html>",
    );
  });

  it("uses a JSON body that carries no error message as the detail", () => {
    const error = Object.assign(new Error("Request failed"), {
      status: 500,
      responseBody: JSON.stringify({ detail: "boom" }),
    });

    expect(formatError(error)).toBe('⚠ Error Request failed (HTTP 500) → {"detail":"boom"}');
  });

  it("adds the HTTP status to a friendly hint when there is no body", () => {
    const error = Object.assign(new Error("Too many requests"), { statusCode: 429 });

    expect(formatError(error)).toMatch(/ \(HTTP 429\)$/u);
  });

  it("falls back to the value itself when an object has no name or message", () => {
    expect(formatError({ code: 7 })).toBe("⚠ [object Object]");
  });
});

describe("ReasoningBlock states", () => {
  it("hides a finished block with no text and labels a timeless block", () => {
    const { container, rerender } = render(<ReasoningBlock text="   " />);
    expect(container).toBeEmptyDOMElement();

    rerender(<ReasoningBlock text="Checked the lemma." />);
    expect(screen.getByRole("button", { name: enAi.chat.reasoning.label })).toBeInTheDocument();
  });

  it("follows the newest text while an open block streams", () => {
    const { container, rerender } = render(<ReasoningBlock text="First thought." active />);
    fireEvent.click(screen.getByRole("button", { name: enAi.chat.reasoning.thinking }));
    const body = container.querySelector(".max-h-56") as HTMLElement;
    Object.defineProperty(body, "scrollHeight", { configurable: true, value: 640 });

    rerender(<ReasoningBlock text="First thought. Second thought." active />);

    expect(body.scrollTop).toBe(640);
  });
});

describe("SubagentCard states", () => {
  it("shows the provider logo and the failure body for a failed subagent with no answer", () => {
    const { container } = render(
      <SubagentCard entry={{ id: "s1", label: "Check citations", state: "error", providerId: "openai" }} />,
    );

    expect(screen.getByText(enAi.chat.subagent.failed)).toBeInTheDocument();
    expect(screen.getByText(enAi.chat.subagent.errorBody)).toBeInTheDocument();
    expect(container.querySelector('[data-subagent-state="error"] .lucide-bot')).toBeNull();
  });

  it("says it is working when a tool step has no name yet", () => {
    render(<SubagentCard entry={{ id: "s2", label: "Survey", state: "tool" }} />);

    expect(screen.getByText(enAi.chat.subagent.working)).toBeInTheDocument();
  });

  it("measures a finished answer once when ResizeObserver is unavailable", () => {
    const previous = globalThis.ResizeObserver;
    Reflect.deleteProperty(globalThis, "ResizeObserver");
    try {
      render(<SubagentCard entry={{ id: "s3", label: "Summarise", state: "done", detail: "Short answer." }} />);
    } finally {
      Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, writable: true, value: previous });
    }

    expect(screen.getByTestId("subagent-output")).toHaveAttribute("data-expanded", "false");
    expect(screen.getByText("Short answer.")).toBeInTheDocument();
  });
});

describe("MessageItem rows", () => {
  it("collapses consecutive read-only calls into one explored row inside the folded steps", () => {
    const { container } = render(
      <MessageItem
        msg={{
          role: "assistant",
          content: "Here is what I found.",
          toolCalls: [
            { name: "read_file", status: "done" },
            { name: "list_files", status: "done" },
            { name: "search_project", status: "done" },
            { name: "edit_file", status: "done" },
          ],
        }}
      />,
    );

    fireEvent.click(screen.getByTestId("worked-steps-toggle"));

    const group = screen.getByTestId("exploration-group");
    expect(group).toHaveTextContent(
      explorationSummary([
        { name: "read_file", status: "done" },
        { name: "list_files", status: "done" },
        { name: "search_project", status: "done" },
      ]),
    );
    expect(container.querySelector('[data-tool-name="edit_file"]')).not.toBeNull();
    expect(container.querySelector('[data-tool-name="read_file"]')).toBeNull();
  });

  it("keeps a read-only call alone when reasoning was recorded between it and the next one", () => {
    const { container } = render(
      <MessageItem
        msg={{
          role: "assistant",
          content: "Done.",
          reasoningBlocks: [{ id: "r1", text: "Now search.", ms: 900, beforeTool: 1 }],
          toolCalls: [
            { id: "t1", name: "read_file", status: "done" },
            { id: "t2", name: "search_project", status: "done" },
          ],
        }}
      />,
    );

    fireEvent.click(screen.getByTestId("worked-steps-toggle"));

    expect(screen.queryByTestId("exploration-group")).toBeNull();
    expect(container.querySelector('[data-tool-name="read_file"]')).not.toBeNull();
    expect(container.querySelector('[data-tool-name="search_project"]')).not.toBeNull();
  });

  it("shows the legacy single reasoning field before the first tool", () => {
    const { container } = render(
      <MessageItem
        live
        msg={{
          role: "assistant",
          content: "",
          reasoning: "Old-format thinking.",
          toolCalls: [{ name: "edit_file", status: "running" }],
        }}
      />,
    );

    const block = container.querySelector("[data-reasoning-block]");
    expect(block).toHaveAttribute("data-reasoning-status", "running");
    const toolCard = container.querySelector('[data-tool-name="edit_file"]') as HTMLElement;
    expect(block?.compareDocumentPosition(toolCard)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("lists every attachment, including two files with the same name", () => {
    render(
      <MessageItem
        msg={{
          role: "user",
          content: "See attached",
          attachments: [
            { name: "figure.png", mediaType: "image/png", data: "a" },
            { name: "figure.png", mediaType: "image/png", data: "b" },
            { name: "notes.txt", mediaType: "text/plain", data: "c" },
          ],
        } as never}
      />,
    );

    expect(screen.getAllByText("figure.png")).toHaveLength(2);
    expect(screen.getByText("notes.txt")).toBeInTheDocument();
  });

  it("drops a timestamp that is not a valid date", () => {
    const { container } = render(
      <MessageItem msg={{ role: "assistant", content: "Odd clock", createdAt: Number.NaN }} />,
    );

    expect(container.querySelector("time")).toBeNull();
    expect(screen.getByText("Odd clock")).toBeInTheDocument();
  });

  it("shows the delegated subagents after the steps without folding them", () => {
    render(
      <MessageItem
        msg={{
          role: "assistant",
          content: "Delegated.",
          toolCalls: [{ id: "t1", name: "edit_file", status: "done" }],
          subagents: [{ id: "s1", label: "Survey diffusion", state: "done", detail: "Found four papers." }],
        }}
      />,
    );

    expect(screen.queryByTestId("worked-steps-toggle")).toBeNull();
    expect(screen.getByTestId("subagent-card")).toHaveTextContent("Survey diffusion");
  });

  it("compresses a running tool-only assistant row into one expandable status bar and reveals diffs on demand", () => {
    const { container } = render(
      <MessageItem
        live
        expansionScope="chat-1:row-tools"
        msg={{
          role: "assistant",
          content: "",
          toolCalls: [
            { id: "t1", name: "Read main.tex", status: "error", output: "File not found" },
            {
              id: "t2",
              name: "Edit main.tex",
              status: "done",
              diffs: [{ path: "main.tex", oldText: "old", newText: "new" }],
            },
            { id: "t3", name: "Run latexmk", status: "running", output: "Pass 1" },
          ],
        }}
      />,
    );

    const group = screen.getByTestId("compact-tool-steps");
    const toggle = screen.getByTestId("worked-steps-toggle");
    expect(group).toHaveAttribute("data-tool-activity-state", "running");
    expect(group).toHaveAttribute("data-tool-count", "3");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(group).getByTestId("agent-progress-rule")).toHaveClass("h-px", "motion-reduce:hidden");
    expect(toggle).toHaveClass("py-[2px]", "font-mono");
    expect(toggle).toHaveTextContent("Run latexmk");
    expect(within(toggle).getByTestId("compact-tool-failure")).toHaveTextContent(/^1 failed$/);
    expect(toggle).not.toHaveTextContent(/Read main.tex|File not found/);
    expect(within(group).getByTestId("compact-tool-counter")).toHaveTextContent("3 steps");
    expect(toggle.querySelector(".motion-reduce\\:inline")).toHaveTextContent("Working…");
    expect(toggle.querySelector(".animate-spin")).toBeNull();
    expect(screen.queryByTestId("compact-tool-steps-list")).toBeNull();
    expect(container.querySelector('[data-tool-name="Read main.tex"]')).toBeNull();
    expect(screen.queryByTestId("tool-diffs")).toBeNull();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("compact-tool-steps-list")).toBeInTheDocument();
    expect(container.querySelector('[data-tool-name="Read main.tex"]')).not.toBeNull();
    expect(container.querySelector('[data-tool-name="Edit main.tex"]')).not.toBeNull();
    expect(container.querySelector('[data-tool-name="Run latexmk"]')).not.toBeNull();
    expect(screen.getByTestId("tool-diffs")).toHaveTextContent("main.tex");

    fireEvent.click(within(screen.getByTestId("compact-tool-steps-list")).getByRole("button", { name: /Run latexmk/ }));
    expect(screen.getByText("Pass 1")).toBeInTheDocument();
  });

  it("folds completed and failed tool-only rows into one line while keeping failures clearly visible", () => {
    const { container, rerender } = render(
      <MessageItem
        expansionScope="chat-1:row-done"
        msg={{
          role: "assistant",
          content: "",
          toolCalls: [
            { id: "t1", name: "Read main.tex", status: "done" },
            { id: "t2", name: "Run latexmk", status: "done" },
          ],
        }}
      />,
    );

    const toggle = screen.getByTestId("worked-steps-toggle");
    expect(screen.getByTestId("compact-tool-steps")).toHaveAttribute("data-tool-activity-state", "done");
    expect(screen.queryByTestId("agent-progress-rule")).toBeNull();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("2 steps");
    expect(toggle.querySelector(".animate-spin")).toBeNull();
    expect(screen.queryByTestId("compact-tool-failure")).toBeNull();

    rerender(
      <MessageItem
        expansionScope="chat-1:row-failed"
        msg={{
          role: "assistant",
          content: "",
          createdAt: 1_700_000_000_000,
          toolUpdatedAt: 1_700_000_014_000,
          toolCalls: [
            { id: "t1", name: "Read main.tex", status: "done" },
            { id: "t2", name: "Run latexmk", status: "error", output: "Undefined control sequence" },
            { id: "t3", name: "Run biber --input-directory=references paper", status: "error", output: "Missing database" },
          ],
        }}
      />,
    );

    const failedGroup = screen.getByTestId("compact-tool-steps");
    const failedToggle = screen.getByTestId("worked-steps-toggle");
    expect(failedGroup).toHaveAttribute("data-tool-activity-state", "error");
    expect(failedGroup).toHaveAttribute("data-failed-count", "2");
    expect(screen.queryByTestId("agent-progress-rule")).toBeNull();
    expect(failedToggle).toHaveAttribute("aria-expanded", "false");
    expect(failedToggle).toHaveTextContent("3 steps");
    expect(screen.getByTestId("compact-tool-failure")).toHaveTextContent(/^2 failed$/);
    expect(failedGroup).not.toHaveTextContent(/latexmk|biber|Undefined control sequence|Missing database/);
    expect(within(failedGroup).getByTestId("compact-tool-counter")).toHaveTextContent("14s");

    fireEvent.click(failedToggle);
    expect(container.querySelector('[data-tool-name="Run latexmk"]')).toHaveAttribute("data-tool-status", "error");
    fireEvent.click(within(screen.getByTestId("compact-tool-steps-list")).getByRole("button", { name: /Run latexmk/ }));
    expect(screen.getByText("Undefined control sequence")).toBeInTheDocument();
    fireEvent.click(failedToggle);
    expect(failedGroup).not.toHaveTextContent(/latexmk|biber|Undefined control sequence|Missing database/);
    expect(screen.getByTestId("compact-tool-failure")).toHaveTextContent(/^2 failed$/);
  });
});
