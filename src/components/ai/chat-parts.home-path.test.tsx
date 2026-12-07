// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDisplayHomes, setDisplayHomes } from "@/lib/display-path";
import { MessageItem, ReasoningBlock } from "./chat-parts";

const REPLY = [
  'I updated /Users/ada/.simpleafy/projects/p/main.tex; the old copy is at "/Users/ada/.simpleafy/projects/p/old.tex".',
  "",
  "```bash",
  'cp "/Users/ada/My Docs/a.tex" .',
  "```",
].join("\n");

beforeAll(async () => {
  await import("@/components/ui/markdown-renderer");
});

describe("home paths in chat messages", () => {
  const writeText = vi.fn(async () => {});

  beforeEach(() => {
    setDisplayHomes(["/Users/ada"]);
    writeText.mockClear();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  });

  afterEach(() => resetDisplayHomes());

  it("shows an assistant reply with ~ but copies the real text", async () => {
    const { container } = render(<MessageItem msg={{ role: "assistant", content: REPLY }} />);
    const prose = await waitFor(() => {
      const paragraph = container.querySelector(".chat-markdown p");
      expect(paragraph).not.toBeNull();
      return paragraph as HTMLElement;
    });

    expect(prose.textContent).toBe(
      'I updated ~/.simpleafy/projects/p/main.tex; the old copy is at "~/.simpleafy/projects/p/old.tex".',
    );
    expect(container.querySelector("del")).toBeNull();
    expect(container.querySelector("pre")?.textContent).toContain('cp "/Users/ada/My Docs/a.tex" .');

    fireEvent.click(screen.getByRole("button", { name: "Copy message" }));
    expect(writeText).toHaveBeenCalledWith(REPLY);
  });

  it("leaves what the user typed as written", async () => {
    const { container } = render(
      <MessageItem msg={{ role: "user", content: "Open /Users/ada/notes" }} />,
    );
    await waitFor(() => expect(container.textContent).toContain("Open /Users/ada/notes"));
  });

  it("shows home paths in the agent's reasoning as ~", () => {
    render(<ReasoningBlock text="Reading /Users/ada/.simpleafy/projects/p/main.tex" />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText("Reading ~/.simpleafy/projects/p/main.tex")).toBeInTheDocument();
  });
});
