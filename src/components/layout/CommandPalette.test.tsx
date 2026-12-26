// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerCommand, registry } from "@simpleafy/registry";
import { registerPaletteCommands } from "@/contributions/commands";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { aiEnabled, useAiGateStore } from "@/store/ai-gate";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { analyzeProjectFile } from "@/lib/project-intelligence/analyze-file";
import { assembleProjectIntelligence } from "@/lib/project-intelligence/assemble";
import { lazyLegacyIndex } from "@/lib/project-intelligence/legacy-index";
import { navigateToProjectRange } from "@/lib/project-intelligence/navigation";
import { useSettingsStore } from "@/store/settings";
import { useShortcutStore } from "@/store/shortcuts";
import { useTourStore } from "@/store/tours";
import { ThemeProvider } from "@/lib/theme";
import { CommandPalette } from "./CommandPalette";

vi.mock("@/lib/project-intelligence/navigation", () => ({
  navigateToProjectRange: vi.fn(),
}));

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
  useFilesStore.setState(useFilesStore.getInitialState());
  useIndexStore.setState(useIndexStore.getInitialState());
  vi.clearAllMocks();
  useAiGateStore.setState({ disabled: false, loaded: false });
});

describe("CommandPalette", () => {
  it("finds available commands as the AI switch changes", async () => {
    registerPaletteCommands();
    useFilesStore.setState({ projectId: "paper", activePath: "main.tex" });
    useAiGateStore.setState({ disabled: false, loaded: true });
    renderPalette();
    const input = screen.getByRole("combobox");
    const user = userEvent.setup();
    await user.type(input, "chat");
    const label = enShell.commands.writingAi.toggleAgent.label;
    expect(screen.getByRole("option", { name: label, selected: true })).toBeVisible();
    act(() => useAiGateStore.setState({ disabled: true }));
    expect(screen.queryByText(label)).toBeNull();
    await user.clear(input);
    await user.type(input, "visual mode");
    expect(screen.queryByText("Visual mode settings")).toBeNull();
    await user.clear(input);
    await user.type(input, "word count");
    expect(screen.getByRole("option", { name: /Word count/, selected: true })).toBeVisible();
  });

  it("opens the selected read-only file by path before indexing finishes", async () => {
    const openFile = vi.fn();
    useFilesStore.setState({
      projectId: "paper",
      tree: [
        { path: "notes", is_dir: true },
        { path: "a/notes.tex", is_dir: false },
        { path: "b/notes.tex", is_dir: false, read_only: true },
        { path: "c/notes.tex", is_dir: false, unreadable: true },
      ],
      openFile,
    });
    useIndexStore.setState({ building: true });
    renderPalette();
    const user = userEvent.setup();
    expect(screen.queryByRole("group", { name: "Files" })).toBeNull();
    await user.type(screen.getByRole("combobox"), "NOTes");
    expect(screen.getAllByRole("option", { name: /^Files,/ })).toHaveLength(2);
    expect(screen.getByRole("option", { name: /a\/notes.tex/, selected: true })).toBeVisible();
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(openFile).toHaveBeenCalledWith("b/notes.tex"));
  });

  it("jumps to a repeated heading in a sibling file as the document index arrives", async () => {
    const texts = {
      "main.tex": "\\input{one}\n\\input{two}",
      "one.tex": "\\section{Methods}",
      "two.tex": "Intro\n\\section{Methods}",
      "other.tex": "\\section{Methods}",
    };
    useFilesStore.setState({
      projectId: "paper", activePath: "one.tex", mainDoc: "main.tex",
      tree: Object.keys(texts).map((path) => ({ path, is_dir: false })),
    });
    renderPalette();
    const user = userEvent.setup();
    await user.type(screen.getByRole("combobox"), "ethod");
    expect(screen.queryByRole("group", { name: "Sections" })).toBeNull();
    const data = assembleProjectIntelligence({
      identity: { projectId: "paper", projectRevision: 1, requestGeneration: 1 },
      files: Object.fromEntries(Object.entries(texts).map(([path, text]) => [path, analyzeProjectFile(path, text, 1)])),
      knownFiles: Object.keys(texts),
      mainDocument: "main.tex",
      stats: { fileCount: 4, characterCount: Object.values(texts).join("").length, parsedFileCount: 4, reusedFileCount: 0, durationMs: 0 },
    });
    act(() => useIndexStore.setState({
      index: lazyLegacyIndex(data), texts,
      intelligenceState: { identity: data.identity, status: data.status, data, stale: false },
    }));
    expect(screen.getAllByRole("option", { name: /^Sections,/ })).toHaveLength(2);
    act(() => useFilesStore.setState({ projectId: "another" }));
    expect(screen.queryByRole("group", { name: "Sections" })).toBeNull();
    act(() => useFilesStore.setState({ projectId: "paper" }));
    expect(screen.getByRole("option", { name: /Methods, one.tex:1/, selected: true })).toBeVisible();
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(navigateToProjectRange).toHaveBeenCalledWith({
      path: "two.tex", range: { from: 6, to: texts["two.tex"].length }, source: "outline",
    }));
  });

  it("removes vanished files and never opens a selection in a different project", async () => {
    const openFile = vi.fn();
    const tree = [{ path: "appendix.tex", is_dir: false }];
    useFilesStore.setState({ projectId: "first", tree, openFile });
    renderPalette();
    const user = userEvent.setup();
    await user.type(screen.getByRole("combobox"), "appendix");
    act(() => useFilesStore.setState({ tree: [] }));
    expect(screen.queryByText("appendix.tex")).toBeNull();
    act(() => useFilesStore.setState({ tree }));
    fireEvent.click(screen.getByText("appendix.tex"));
    act(() => useFilesStore.setState({ projectId: "second" }));
    await new Promise(requestAnimationFrame);
    expect(openFile).not.toHaveBeenCalled();
  });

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
    useFilesStore.setState({ projectId: "paper" });
    useIndexStore.setState({ building: true });
    renderPalette();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.placeholder), "build");
    await waitFor(() =>
      expect(screen.queryByText("Loose action")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Recompile now")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(runCompile).toHaveBeenCalledOnce());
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

