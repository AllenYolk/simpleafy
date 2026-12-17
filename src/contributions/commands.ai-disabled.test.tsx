// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commandsFor, registry, type AppContext } from "@simpleafy/registry";
import { LATEX_ENGINE } from "@/lib/document-engine";

const mocks = vi.hoisted(() => ({
  files: {
    engine: null as unknown,
    engineLoaded: false,
    activePath: null as string | null,
    projectId: null as string | null,
    files: {} as Record<string, { content?: string }>,
    tree: [] as { path: string; is_dir: boolean }[],
    mainDoc: null as string | null,
    openTabs: [] as string[],
    tabOrder: {} as Record<string, number>,
    assistantTabs: [] as string[],
    closeTabs: vi.fn(),
    closeProject: vi.fn(async () => {}),
  },
  settings: {
    vim: false,
    spellcheck: false,
    offline: false,
    setNewProjectOpen: vi.fn(),
    setAssistantOpen: vi.fn(),
    setSettingsOpen: vi.fn(),
    setRailTab: vi.fn(),
    setShowTree: vi.fn(),
    setWordCountOpen: vi.fn(),
    setTerminalOpen: vi.fn(),
    openVersioning: vi.fn(),
    toggleVim: vi.fn(),
    toggleSpellcheck: vi.fn(),
    setOffline: vi.fn(),
  },
  compile: {
    autoCompile: false,
    setAutoCompile: vi.fn(),
    recompile: vi.fn(async () => {}),
  },
  home: {
    goTo: vi.fn(),
    openTools: vi.fn(),
    closeTools: vi.fn(),
    queuePageAfterProjectClose: vi.fn(),
    clearQueuedPageAfterProjectClose: vi.fn(),
  },
  homeSetState: vi.fn(),
  terminals: {
    projectId: null as string | null,
    tabs: [] as unknown[],
    addTerminal: vi.fn(),
  },
  toastInfo: vi.fn(),
  toastInfoUnique: vi.fn(),
  toastError: vi.fn(),
  handoffToAssistant: vi.fn(),
  exportCurrentPdf: vi.fn(),
  exportProjectZip: vi.fn(),
  forwardFromCursor: vi.fn(),
  clearBuildCache: vi.fn(async () => {}),
  getEditorView: vi.fn(() => null as unknown),
  insertAtCursor: vi.fn(),
  wrapSelection: vi.fn(),
  terminalLimitMessage: vi.fn(() => "limit"),
  closeEnvironmentAtCursor: vi.fn(() => null as unknown),
  surroundSelectionWithEnvironment: vi.fn(() => false),
}));

vi.mock("@simpleafy/editor", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  closeEnvironmentAtCursor: mocks.closeEnvironmentAtCursor,
  surroundSelectionWithEnvironment: mocks.surroundSelectionWithEnvironment,
}));

vi.mock("@/store/files", () => ({ useFilesStore: { getState: () => mocks.files } }));
vi.mock("@/store/settings", () => ({ useSettingsStore: { getState: () => mocks.settings } }));
vi.mock("@/store/compile", () => ({ useCompileStore: { getState: () => mocks.compile } }));
vi.mock("@/store/home-view", () => ({
  useHomeViewStore: { getState: () => mocks.home, setState: mocks.homeSetState },
}));
vi.mock("@/store/terminals", () => ({
  TERMINAL_LIMIT: 10,
  terminalLimitMessage: mocks.terminalLimitMessage,
  useTerminalsStore: { getState: () => mocks.terminals },
}));
vi.mock("@/lib/toast", () => ({
  toast: {
    info: mocks.toastInfo,
    infoUnique: mocks.toastInfoUnique,
    error: mocks.toastError,
  },
}));
vi.mock("@/features/assistant-handoff", () => ({
  handoffToAssistant: mocks.handoffToAssistant,
}));
vi.mock("@/features/export", () => ({
  exportCurrentPdf: mocks.exportCurrentPdf,
  exportProjectZip: mocks.exportProjectZip,
}));
vi.mock("@/features/synctex", () => ({ forwardFromCursor: mocks.forwardFromCursor }));
vi.mock("@/lib/tauri", () => ({ clearBuildCache: mocks.clearBuildCache }));
vi.mock("@/components/editor/cm/controller", () => ({
  getEditorView: mocks.getEditorView,
  insertAtCursor: mocks.insertAtCursor,
  wrapSelection: mocks.wrapSelection,
}));

import { registerOmnibarCommands, registerPaletteCommands } from "./commands";
import { useAiGateStore } from "@/store/ai-gate";

const baseContext: AppContext = {
  projectId: "p1",
  projectKind: "latex",
  theme: "dark",
};

const AI_COMMANDS = [
  "palette.ai-rewrite-selection",
  "palette.ai-sentence-suggestions",
  "palette.ai-annotate-sentence",
  "palette.ai-toggle-agent",
  "palette.checks-run-consistency",
  "palette.checks-cancel-consistency",
  "palette.scope-selection",
  "palette.scope-section",
  "palette.scope-file",
  "palette.scope-project",
  "palette.scope-reveal",
  "omnibar.figure",
];

function listed(): string[] {
  return [...commandsFor("palette", baseContext), ...commandsFor("omnibar", baseContext)].map((command) => command.id);
}

beforeEach(() => {
  registry.commands.length = 0;
  mocks.files.engine = LATEX_ENGINE;
  mocks.files.engineLoaded = true;
  mocks.files.activePath = "main.tex";
  mocks.files.projectId = "p1";
  mocks.files.files = {};
  mocks.files.tree = [];
  mocks.files.mainDoc = null;
  mocks.files.openTabs = [];
  mocks.files.tabOrder = {};
  mocks.files.assistantTabs = [];
  mocks.getEditorView.mockReturnValue({ state: { selection: { main: { from: 0, to: 0 } }, sliceDoc: () => "" }, dispatch: vi.fn(), focus: vi.fn() });
  registerOmnibarCommands();
  registerPaletteCommands();
  useAiGateStore.setState({ disabled: false, loaded: true });
});

afterEach(() => {
  registry.commands.length = 0;
  useAiGateStore.setState({ disabled: false, loaded: false });
  vi.clearAllMocks();
});

describe("the command palette with AI turned off", () => {
  it("offers every AI command while AI is on", () => {
    // Two of them only appear when there is something to act on: a running
    // consistency check, and a captured scope.
    const conditional = ["palette.checks-cancel-consistency", "palette.scope-reveal"];
    for (const id of AI_COMMANDS.filter((id) => !conditional.includes(id))) {
      expect(listed()).toContain(id);
    }
  });

  it("offers none of them once the switch is off", () => {
    useAiGateStore.setState({ disabled: true, loaded: true });

    const ids = listed();
    for (const id of AI_COMMANDS) expect(ids).not.toContain(id);
    // The editor's own commands stay.
    expect(ids).toContain("palette.recompile");
    expect(ids).toContain("palette.checks-run-preflight");
  });
});
