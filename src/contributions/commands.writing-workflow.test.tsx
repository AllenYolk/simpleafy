// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import {
  commandDisabled,
  commandGroup,
  commandKeys,
  commandKeywords,
  commandLabel,
  commandsFor,
  registry,
  type AppContext,
} from "@simpleafy/registry";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { usePreflightStore } from "@/store/preflight";
import { useSettingsStore } from "@/store/settings";
import type { ProjectIndex } from "@/lib/index/types";

const mocks = vi.hoisted(() => ({
  editorView: null as { state: EditorState; focus: () => void; dispatch: () => void } | null,
  editorDocPath: null as string | null,
  toastInfo: vi.fn(),
  toastError: vi.fn(),
  navigateToProjectRange: vi.fn(async () => {}),
  readFileContent: vi.fn(async () => ""),
  toggleInlineEdit: vi.fn(),
  toggleSentenceSuggestions: vi.fn(),
  forwardFromCursor: vi.fn(),
}));

vi.mock("@simpleafy/editor", async (original) => ({
  ...(await original<typeof import("@simpleafy/editor")>()),
  getEditorView: () => mocks.editorView,
  getEditorDocumentPath: () => mocks.editorDocPath,
}));

vi.mock("@/components/editor/cm/controller", async (original) => ({
  ...(await original<typeof import("@/components/editor/cm/controller")>()),
  getEditorView: () => mocks.editorView,
}));

vi.mock("@/lib/toast", () => ({
  toast: {
    info: mocks.toastInfo,
    infoUnique: vi.fn(),
    error: mocks.toastError,
  },
}));

vi.mock("@/lib/project-intelligence/navigation", () => ({
  navigateToProjectRange: mocks.navigateToProjectRange,
}));

vi.mock("@/lib/tauri", async (original) => ({
  ...(await original<typeof import("@/lib/tauri")>()),
  readFileContent: mocks.readFileContent,
  clearBuildCache: vi.fn(async () => {}),
}));

vi.mock("@/components/editor/cm/inline-ai/openSession", async (original) => ({
  ...(await original<typeof import("@/components/editor/cm/inline-ai/openSession")>()),
  toggleInlineEdit: mocks.toggleInlineEdit,
  toggleSentenceSuggestions: mocks.toggleSentenceSuggestions,
}));

vi.mock("@/features/synctex", () => ({
  forwardFromCursor: mocks.forwardFromCursor,
}));

import { registerOmnibarCommands, registerPaletteCommands } from "./commands";

const SOURCE = "\\section{Introduction}\nFirst sentence here. Second sentence here.\n\\section{Methods}\nMethod details.\n";

const PROJECT_CTX: AppContext = {
  projectId: "proj-1",
  projectKind: "latex",
  theme: "light",
  documentEngineId: LATEX_ENGINE.id,
  documentEngineLoaded: true,
  activeDocumentPath: "main.tex",
};

const HOME_CTX: AppContext = {
  projectId: null,
  projectKind: null,
  theme: "light",
};

function setEditor(doc: string, selection: { anchor: number; head?: number } = { anchor: 0 }, readOnly = false) {
  const state = EditorState.create({
    doc,
    selection: { anchor: selection.anchor, head: selection.head ?? selection.anchor },
    extensions: readOnly ? [EditorState.readOnly.of(true)] : [],
  });
  mocks.editorView = { state, focus: vi.fn(), dispatch: vi.fn() };
  mocks.editorDocPath = "main.tex";
}

function mockIndexFor(source: string): ProjectIndex {
  const introFrom = source.indexOf("\\section{Introduction}");
  const methodsFrom = source.indexOf("\\section{Methods}");
  return {
    defs: [
      { kind: "section", name: "Introduction", file: "main.tex", from: introFrom, to: introFrom + 22, level: 2 },
      { kind: "section", name: "Methods", file: "main.tex", from: methodsFrom, to: methodsFrom + 17, level: 2 },
    ],
    uses: [],
  } as unknown as ProjectIndex;
}

function findCmd(id: string) {
  const cmd = registry.commands.find((entry) => entry.id === id);
  if (!cmd) throw new Error(`Missing command ${id}`);
  return cmd;
}

beforeEach(() => {
  registry.commands.length = 0;
  vi.clearAllMocks();
  mocks.editorView = null;
  mocks.editorDocPath = null;
  mocks.readFileContent.mockResolvedValue(SOURCE);
  useFilesStore.setState({
    projectId: "proj-1",
    projectKind: "latex",
    engine: LATEX_ENGINE,
    engineLoaded: true,
    activePath: "main.tex",
    mainDoc: "main.tex",
    files: { "main.tex": { content: SOURCE, dirty: false } } as never,
    tree: [{ path: "main.tex", is_dir: false }] as never,
  });
  useIndexStore.setState({
    building: false,
    index: mockIndexFor(SOURCE),
    texts: { "main.tex": SOURCE },
    intelligenceState: { stale: false } as never,
  });
  useAcpSessionsStore.setState({
    sessions: {},
    activeByProject: {},
    composers: {},
  });
  usePreflightStore.getState().reset();
  useSettingsStore.setState({
    railTab: "files",
    showTree: false,
    assistantOpen: false,
  });
  useCompileStore.setState({ autoCompile: false });
  registerOmnibarCommands();
  registerPaletteCommands();
});

afterEach(() => {
  registry.commands.length = 0;
});

describe("Command Palette writing workflow (#127)", () => {
  it("orders Scope, Compile, Checks, and Writing AI as the top 4 groups in an open project", () => {
    setEditor(SOURCE, { anchor: 23, head: 43 });
    const cmds = commandsFor("palette", PROJECT_CTX);
    const groupOrder: string[] = [];
    for (const cmd of cmds) {
      const g = commandGroup(cmd, PROJECT_CTX);
      if (g && !groupOrder.includes(g)) groupOrder.push(g);
    }
    expect(groupOrder.slice(0, 4)).toEqual(["Scope", "Compile", "Checks", "Writing AI"]);
  });

  it("hides project-level Scope, Compile, Checks, and Writing AI commands on the Home screen", () => {
    const ids = commandsFor("palette", HOME_CTX).map((c) => c.id);
    for (const id of [
      "palette.scope-selection",
      "palette.scope-section",
      "palette.scope-file",
      "palette.scope-project",
      "palette.scope-reveal",
      "palette.recompile",
      "palette.autocompile",
      "palette.synctex",
      "palette.clear-cache",
      "palette.checks-run-preflight",
      "palette.checks-open-preflight",
      "palette.checks-toggle-anonymous",
      "palette.checks-run-consistency",
      "palette.checks-cancel-consistency",
      "palette.ai-rewrite-selection",
      "palette.ai-sentence-suggestions",
      "palette.ai-annotate-sentence",
      "palette.ai-toggle-agent",
    ]) {
      expect(ids).not.toContain(id);
    }
  });

  it("writes all four Scope tiers into the project composer slot with disabled reasons when unavailable", async () => {
    // No editor open -> selection and section disabled, file still available
    expect(commandDisabled(findCmd("palette.scope-selection"), PROJECT_CTX)).toBe("Select source text first");
    expect(commandDisabled(findCmd("palette.scope-section"), PROJECT_CTX)).toBe("Place cursor inside a section");
    expect(commandDisabled(findCmd("palette.scope-file"), PROJECT_CTX)).toBe(false);
    expect(commandDisabled(findCmd("palette.scope-project"), PROJECT_CTX)).toBe(false);

    // Selection inside Introduction
    const from = SOURCE.indexOf("First sentence here.");
    const to = from + "First sentence here.".length;
    setEditor(SOURCE, { anchor: from, head: to });
    expect(commandDisabled(findCmd("palette.scope-selection"), PROJECT_CTX)).toBe(false);
    expect(commandDisabled(findCmd("palette.scope-section"), PROJECT_CTX)).toBe(false);

    findCmd("palette.scope-selection").run(PROJECT_CTX);
    expect(useAcpSessionsStore.getState().composers["proj-1"]?.scope?.kind).toBe("selection");
    expect(mocks.toastInfo).toHaveBeenCalledTimes(1);

    findCmd("palette.scope-section").run(PROJECT_CTX);
    expect(useAcpSessionsStore.getState().composers["proj-1"]?.scope?.kind).toBe("section");
    expect(useAcpSessionsStore.getState().composers["proj-1"]?.scope?.label).toContain("Introduction");

    findCmd("palette.scope-file").run(PROJECT_CTX);
    expect(useAcpSessionsStore.getState().composers["proj-1"]?.scope?.kind).toBe("file");

    // Reveal Active Scope is visible now and navigates to the active scope range
    expect(commandsFor("palette", PROJECT_CTX).map((c) => c.id)).toContain("palette.scope-reveal");
    findCmd("palette.scope-reveal").run(PROJECT_CTX);
    await vi.waitFor(() => expect(mocks.navigateToProjectRange).toHaveBeenCalledTimes(1));

    // Whole project clears composer scope and hides Reveal Active Scope
    findCmd("palette.scope-project").run(PROJECT_CTX);
    expect(useAcpSessionsStore.getState().composers["proj-1"]?.scope).toBeUndefined();
    expect(commandsFor("palette", PROJECT_CTX).map((c) => c.id)).not.toContain("palette.scope-reveal");
  });

  it("exposes natural search keywords for Compile commands", () => {
    expect(commandKeywords(findCmd("palette.recompile"), PROJECT_CTX)).toContain("compile");
    expect(commandKeywords(findCmd("palette.recompile"), PROJECT_CTX)).toContain("latex");
    expect(commandKeywords(findCmd("palette.synctex"), PROJECT_CTX)).toContain("synctex");
    expect(commandKeywords(findCmd("palette.clear-cache"), PROJECT_CTX)).toContain("pdf");
  });

  it("drives Preflight, Anonymous Review, and Consistency Check including missing key & cancel", async () => {
    const runSpy = vi.spyOn(usePreflightStore.getState(), "run").mockResolvedValue();
    const consistencySpy = vi.spyOn(usePreflightStore.getState(), "runConsistencyCheck").mockImplementation(async () => {
      usePreflightStore.setState({ consistencyMissingKey: true, consistencyError: "No API key" });
    });
    const cancelSpy = vi.spyOn(usePreflightStore.getState(), "cancelConsistencyCheck");

    findCmd("palette.checks-open-preflight").run(PROJECT_CTX);
    expect(useSettingsStore.getState().railTab).toBe("preflight");
    expect(useSettingsStore.getState().showTree).toBe(true);

    useSettingsStore.setState({ railTab: "files", showTree: false });
    findCmd("palette.checks-run-preflight").run(PROJECT_CTX);
    expect(useSettingsStore.getState().railTab).toBe("preflight");
    expect(useSettingsStore.getState().showTree).toBe(true);
    expect(runSpy).toHaveBeenCalledTimes(1);

    expect(usePreflightStore.getState().anonymousReview).toBe(false);
    findCmd("palette.checks-toggle-anonymous").run(PROJECT_CTX);
    expect(usePreflightStore.getState().anonymousReview).toBe(true);
    expect(mocks.toastInfo).toHaveBeenCalledWith("Anonymous review check enabled.");

    // Cancel Consistency Check is hidden while not running
    expect(commandsFor("palette", PROJECT_CTX).map((c) => c.id)).not.toContain("palette.checks-cancel-consistency");

    // Running Consistency Check opens Preflight and surfaces missing-key state
    useSettingsStore.setState({ railTab: "files", showTree: false });
    findCmd("palette.checks-run-consistency").run(PROJECT_CTX);
    expect(useSettingsStore.getState().railTab).toBe("preflight");
    expect(useSettingsStore.getState().showTree).toBe(true);
    expect(consistencySpy).toHaveBeenCalledTimes(1);
    expect(usePreflightStore.getState().consistencyMissingKey).toBe(true);

    // While running, Cancel is visible and Run is disabled
    usePreflightStore.setState({ consistencyRunning: true });
    expect(commandsFor("palette", PROJECT_CTX).map((c) => c.id)).toContain("palette.checks-cancel-consistency");
    expect(commandDisabled(findCmd("palette.checks-run-consistency"), PROJECT_CTX)).toBe("Consistency check is running");
    findCmd("palette.checks-cancel-consistency").run(PROJECT_CTX);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it("drives all three Writing AI tracks and enforces disabled reasons", () => {
    // No editor open -> inline tracks disabled with clear reason
    expect(commandDisabled(findCmd("palette.ai-rewrite-selection"), PROJECT_CTX)).toBe("Open a source editor first");
    expect(commandDisabled(findCmd("palette.ai-sentence-suggestions"), PROJECT_CTX)).toBe("Open a source editor first");
    expect(commandDisabled(findCmd("palette.ai-annotate-sentence"), PROJECT_CTX)).toBe("Open a source editor first");

    // Caret on a sentence without selection -> rewrite disabled, sentence tracks enabled
    const pos = SOURCE.indexOf("First sentence");
    setEditor(SOURCE, { anchor: pos + 3 });
    expect(commandDisabled(findCmd("palette.ai-rewrite-selection"), PROJECT_CTX)).toBe("Select source text first");
    expect(commandDisabled(findCmd("palette.ai-sentence-suggestions"), PROJECT_CTX)).toBe(false);
    expect(commandDisabled(findCmd("palette.ai-annotate-sentence"), PROJECT_CTX)).toBe(false);
    expect(commandKeys(findCmd("palette.ai-rewrite-selection"), PROJECT_CTX)).toBe("Mod-l");
    expect(commandLabel(findCmd("palette.ai-rewrite-selection"), PROJECT_CTX)).toContain("Paragraph Track");

    findCmd("palette.ai-sentence-suggestions").run(PROJECT_CTX);
    expect(mocks.toggleSentenceSuggestions).toHaveBeenCalledWith(mocks.editorView, "suggest");

    findCmd("palette.ai-annotate-sentence").run(PROJECT_CTX);
    expect(mocks.toggleSentenceSuggestions).toHaveBeenCalledWith(mocks.editorView, "annotate");

    // With selection -> rewrite enabled
    setEditor(SOURCE, { anchor: pos, head: pos + 14 });
    expect(commandDisabled(findCmd("palette.ai-rewrite-selection"), PROJECT_CTX)).toBe(false);
    findCmd("palette.ai-rewrite-selection").run(PROJECT_CTX);
    expect(mocks.toggleInlineEdit).toHaveBeenCalledWith(mocks.editorView);

    // Toggle Agent Panel
    expect(useSettingsStore.getState().assistantOpen).toBe(false);
    findCmd("palette.ai-toggle-agent").run(PROJECT_CTX);
    expect(useSettingsStore.getState().assistantOpen).toBe(true);
  });
});
