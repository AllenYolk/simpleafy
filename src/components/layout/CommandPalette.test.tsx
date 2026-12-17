// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerCommand, registry } from "@simpleafy/registry";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { aiEnabled, useAiGateStore } from "@/store/ai-gate";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { useShortcutStore } from "@/store/shortcuts";
import { useTourStore } from "@/store/tours";
import { ThemeProvider } from "@/lib/theme";
import { CommandPalette } from "./CommandPalette";

const copy = enShell.commandPalette;
const runCompile = vi.fn();
const runGrouped = vi.fn();

function renderPalette() {
  return render(
    <ThemeProvider>
      <CommandPalette />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
  registry.commands.length = 0;
  runCompile.mockClear();
  runGrouped.mockClear();
  registerCommand({
    id: "test.compile",
    surfaces: ["palette"],
    group: () => enShell.commandGroups.compile,
    label: () => "Recompile now",
    keywords: () => "build latex",
    hint: "cmd enter",
    icon: () => null,
    order: 10,
    run: runCompile,
  });
  registerCommand({
    id: "test.ungrouped",
    surfaces: ["palette"],
    label: () => "Loose action",
    order: 20,
    run: runGrouped,
  });
  registerCommand({
    id: "test.hidden",
    surfaces: ["palette"],
    label: () => "Only with a project",
    when: (ctx) => ctx.projectId !== null,
    order: 30,
    run: vi.fn(),
  });
  useFilesStore.setState({
    projectId: null,
    projectKind: null,
    activePath: null,
  } as unknown as ReturnType<typeof useFilesStore.getState>);
  useSettingsStore.setState({ paletteOpen: true });
  useTourStore.setState({ activeTourId: null });
  useAiGateStore.setState({ disabled: false, loaded: false });
});

afterEach(() => {
  registry.commands.length = 0;
  useAiGateStore.setState({ disabled: false, loaded: false });
});

describe("CommandPalette", () => {
  it("groups the registered commands and shows their hints", () => {
    renderPalette();
    expect(screen.getByPlaceholderText(copy.placeholder)).toBeInTheDocument();
    expect(screen.getByText(enShell.commandGroups.compile)).toBeInTheDocument();
    expect(screen.getByText(enShell.commandGroups.commands)).toBeInTheDocument();
    expect(screen.getByText("Recompile now")).toBeInTheDocument();
    expect(screen.getByText("cmd enter")).toBeInTheDocument();
    expect(screen.queryByText("Only with a project")).not.toBeInTheDocument();
  });

  it("filters on the keywords of a command", async () => {
    renderPalette();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.placeholder), "build");
    await waitFor(() =>
      expect(screen.queryByText("Loose action")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Recompile now")).toBeInTheDocument();
  });

  it("drops an AI command when the switch turns off while the palette is open", () => {
    registerCommand({
      id: "test.ai",
      surfaces: ["palette"],
      label: () => "Ask AI",
      when: () => aiEnabled(),
      order: 40,
      run: vi.fn(),
    });
    renderPalette();
    expect(screen.getByText("Ask AI")).toBeInTheDocument();

    act(() => useAiGateStore.setState({ disabled: true, loaded: true }));

    expect(screen.queryByText("Ask AI")).not.toBeInTheDocument();
    expect(screen.getByText("Recompile now")).toBeInTheDocument();
  });

  it("says when nothing matches", async () => {
    renderPalette();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.placeholder), "zzzzqqq");
    expect(await screen.findByText(copy.empty)).toBeInTheDocument();
  });

  it("runs the command the reader picks and closes", async () => {
    renderPalette();
    const user = userEvent.setup();
    await user.click(screen.getByText("Recompile now"));
    await waitFor(() =>
      expect(useSettingsStore.getState().paletteOpen).toBe(false),
    );
    await waitFor(() => expect(runCompile).toHaveBeenCalledTimes(1));
  });

  it("renders disabled commands with both their reason and shortcut and blocks execution", async () => {
    const runDisabled = vi.fn();
    registerCommand({
      id: "test.disabled-rewrite",
      surfaces: ["palette"],
      group: () => "Writing AI",
      label: () => "AI: Rewrite Selection (Paragraph Track)",
      keys: () => "Mod-l",
      disabled: () => "Select source text first",
      order: 1,
      run: runDisabled,
    });
    renderPalette();
    const user = userEvent.setup();
    const option = screen.getByRole("option", { name: /AI: Rewrite Selection/i });
    expect(option).toHaveAttribute("aria-disabled", "true");
    expect(option).toHaveTextContent("Select source text first");
    expect(option.textContent).toMatch(/⌘L|Ctrl\+L/);
    await user.click(option);
    expect(runDisabled).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().paletteOpen).toBe(true);
  });

  it("keeps focus on the command target after closing, while Escape returns focus to the trigger", async () => {
    const targetInput = document.createElement("input");
    targetInput.setAttribute("aria-label", "Target input");
    document.body.appendChild(targetInput);
    const triggerButton = document.createElement("button");
    triggerButton.textContent = "Open palette";
    document.body.appendChild(triggerButton);

    registerCommand({
      id: "test.focus-target",
      surfaces: ["palette"],
      label: () => "Focus target input",
      order: 5,
      run: () => {
        targetInput.focus();
      },
    });

    try {
      useSettingsStore.setState({ paletteOpen: false });
      renderPalette();
      const user = userEvent.setup();

      // 1) Escape restores focus to triggerButton
      triggerButton.focus();
      expect(document.activeElement).toBe(triggerButton);
      useSettingsStore.setState({ paletteOpen: true });
      await screen.findByPlaceholderText(copy.placeholder);
      await user.keyboard("{Escape}");
      await waitFor(() => expect(useSettingsStore.getState().paletteOpen).toBe(false));
      await waitFor(() => expect(document.activeElement).toBe(triggerButton));

      // 2) Running a command prevents Radix from stealing focus back from targetInput
      triggerButton.focus();
      useSettingsStore.setState({ paletteOpen: true });
      await screen.findByPlaceholderText(copy.placeholder);
      await user.click(screen.getByText("Focus target input"));
      await waitFor(() => expect(useSettingsStore.getState().paletteOpen).toBe(false));
      await waitFor(() => expect(document.activeElement).toBe(targetInput));
    } finally {
      targetInput.remove();
      triggerButton.remove();
    }
  });

  it("toggles on the palette shortcut and stays shut during a tour", async () => {
    useSettingsStore.setState({ paletteOpen: false });
    renderPalette();
    const binding = useShortcutStore.getState().bindings.commandPalette;
    const apple = /Mac|iPhone|iPad/.test(navigator.platform);
    const press = () =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: binding.key,
          metaKey: apple && Boolean(binding.mod),
          ctrlKey: Boolean(binding.ctrl) || (!apple && Boolean(binding.mod)),
          shiftKey: Boolean(binding.shift),
          altKey: Boolean(binding.alt),
          cancelable: true,
        }),
      );
    press();
    await waitFor(() =>
      expect(useSettingsStore.getState().paletteOpen).toBe(true),
    );
    press();
    await waitFor(() =>
      expect(useSettingsStore.getState().paletteOpen).toBe(false),
    );

    useTourStore.setState({ activeTourId: "home" });
    press();
    expect(useSettingsStore.getState().paletteOpen).toBe(false);
  });

  it("shows a new search's results from the top of the list", () => {
    renderPalette();
    const list = screen.getByRole("listbox");
    list.scrollTop = 240;

    fireEvent.change(screen.getByPlaceholderText(copy.placeholder), { target: { value: "loose" } });

    expect(screen.getByText("Loose action")).toBeInTheDocument();
    expect(list.scrollTop).toBe(0);
  });

  it("lists the closest match first within a group", async () => {
    registerCommand({
      id: "test.weak-match",
      surfaces: ["palette"],
      label: () => "Tie up every loose thread",
      order: 5,
      run: vi.fn(),
    });
    const user = userEvent.setup();
    renderPalette();

    await user.type(screen.getByPlaceholderText(copy.placeholder), "loose");

    const options = screen.getAllByRole("option").map((option) => option.textContent ?? "");
    expect(options.findIndex((text) => text.includes("Loose action"))).toBeLessThan(
      options.findIndex((text) => text.includes("Tie up every loose thread")),
    );
    expect(options.some((text) => text.includes("Recompile now"))).toBe(false);
  });
});

