// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { EditorState, type Extension } from "@codemirror/state";
import { setEditorDocumentPath } from "@simpleafy/editor";
import { emacsModeExtension } from "@simpleafy/editor/emacs-mode";
import { stickyScrollFor } from "@simpleafy/editor/sticky-scroll";
import { EditorView, type KeyBinding } from "@codemirror/view";
import type { EditorHost } from "@simpleafy/editor/CodeMirrorEditor";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface SpellHostShape {
  getProjectId: () => string | null;
  getActivePath: () => string | null;
  getProofreadingContextKey: (projectId: string | null) => string;
  getLintPrefs: () => { showRegionalism: boolean; showWordChoice: boolean; dialect: string };
  proofread: (input: Record<string, unknown>) => unknown;
  getRetainedProofreading: (input: Record<string, unknown>) => unknown;
  suggest: (word: string) => unknown;
}

interface CoreProps {
  host: EditorHost;
  extraExtensions: Extension[];
  extraExtensionsForPath: (path: string | null) => unknown[];
  extraKeymap: KeyBinding[];
}

const captured = vi.hoisted(() => ({
  spellHost: null as SpellHostShape | null,
  bibKeys: null as (() => string[]) | null,
  props: null as CoreProps | null,
}));

const mocks = vi.hoisted(() => ({
  closeEnvironmentOnEnter: vi.fn((_view: unknown) => true),
  proofreadDocument: vi.fn((_input: unknown) => "proofread"),
  getRetainedProofreadingResult: vi.fn((_input: unknown) => "retained"),
  suggestSpelling: vi.fn((_word: string, _locale: string) => "suggestions"),
  cancelProofreading: vi.fn(),
}));

vi.mock("@simpleafy/latex-intelligence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@simpleafy/latex-intelligence")>()),
  loadCore: async () => null,
  loadPackageNames: async () => null,
  loadClassNames: async () => null,
}));
vi.mock("@simpleafy/editor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@simpleafy/editor")>();
  return {
    ...actual,
    setSpellHost: (host: SpellHostShape) => {
      captured.spellHost = host;
    },
    setBibKeysProvider: (provider: () => string[]) => {
      captured.bibKeys = provider;
    },
    closeEnvironmentOnEnter: mocks.closeEnvironmentOnEnter,
  };
});
vi.mock("@simpleafy/editor/CodeMirrorEditor", () => ({
  CodeMirrorEditor: (props: CoreProps) => {
    captured.props = props;
    return null;
  },
}));
vi.mock("@/lib/proofreading/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/proofreading/client")>()),
  proofreadDocument: mocks.proofreadDocument,
  getRetainedProofreadingResult: mocks.getRetainedProofreadingResult,
  suggestSpelling: mocks.suggestSpelling,
  cancelProofreading: mocks.cancelProofreading,
}));

import { useDictionary } from "@/lib/dictionary";
import { builtInKey } from "@/lib/built-in-keys";
import { currentDictionaryLocale } from "@/lib/proofreading/effective-locale";
import { session } from "@/components/ai/acp/tests/ui-fixtures";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useAiGateStore } from "@/store/ai-gate";
import { useFilesStore } from "@/store/files";
import { useInlineEditStore } from "@/store/inlineEdit";
import { useIndexStore } from "@/store/project-index";
import { useSettingsStore } from "@/store/settings";
import { CodeMirrorEditor } from "./CodeMirrorEditor";
import { setEditorView } from "./cm/controller";
import { frozenScopeField } from "./cm/frozen-scope";

function spellHost(): SpellHostShape {
  if (!captured.spellHost) throw new Error("spell host was not installed");
  return captured.spellHost;
}

function mountProps(): CoreProps {
  render(<CodeMirrorEditor />);
  if (!captured.props) throw new Error("the core editor did not render");
  return captured.props;
}

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`missing ${name}`);
  return value;
}

function binding(keymap: KeyBinding[], key: string): NonNullable<KeyBinding["run"]> {
  const found = keymap.find((entry) => entry.key === key)?.run;
  if (!found) throw new Error(`no binding for ${key}`);
  return found;
}

beforeEach(() => {
  vi.clearAllMocks();
  useFilesStore.setState({ projectId: "p1", activePath: "main.tex", files: {}, tree: [] });
  useDictionary.setState({ global: [], ignored: {} });
});

afterEach(() => {
  cleanup();
  useInlineEditStore.getState().reset();
  useAiGateStore.setState({ disabled: false, loaded: false });
});

describe("features only the desktop host supplies", () => {
  it("updates the frozen range on turn boundaries without extra editor transactions for unrelated updates", () => {
    const previous = useAcpSessionsStore.getState();
    let updates = 0;
    const view = new EditorView({
      doc: "hello world",
      extensions: [frozenScopeField, EditorView.updateListener.of(() => { updates++; })],
    });
    setEditorView(view);
    try {
      mountProps();
      updates = 0;
      for (let i = 0; i < 20; i++) useFilesStore.setState({ docVersion: i });
      expect(updates).toBe(0);

      const scope = { kind: "selection", path: "main.tex", from: 0, to: 5, text: "hello", label: "main.tex:1" } as const;
      useAcpSessionsStore.setState({
        sessions: { s: session("s", { projectId: "p1", status: "running" }) },
        activeByProject: { p1: "s" },
        activeTurnScopes: { s: { projectId: "p1", sessionId: "s", turnId: null, scope } },
      });
      expect(view.state.field(frozenScopeField)).toMatchObject({ mode: "range", editableFrom: 0, editableTo: 5 });
      useAcpSessionsStore.setState({ events: {} });
      expect(updates).toBe(1);

      view.dispatch({ changes: { from: 2, insert: "!" } });
      useFilesStore.setState({ files: { "main.tex": { content: "he!llo world", dirty: true, edits: 1 } } });
      expect(view.state.field(frozenScopeField).editableTo).toBe(6);
      expect(updates).toBe(2);

      const switchFile = (path: string, content: string) => {
        useFilesStore.setState({ activePath: path, files: { [path]: { content, dirty: false } } });
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } });
        setEditorDocumentPath(path);
      };
      switchFile("other.tex", "other");
      expect(view.state.field(frozenScopeField).mode).toBe("whole-file");
      switchFile("main.tex", "he!llo world");
      expect(view.state.field(frozenScopeField).editableTo).toBe(6);
      expect(scope.to).toBe(5);

      switchFile("other.tex", "other");
      switchFile("main.tex", "changed in background");
      expect(view.state.field(frozenScopeField).editableTo).toBe(5);
      switchFile("other.tex", "other");
      useAcpSessionsStore.setState({ activeTurnScopes: {} });
      switchFile("main.tex", "changed in background");
      expect(view.state.field(frozenScopeField).mode).toBe("none");
    } finally {
      setEditorView(null);
      view.destroy();
      useAcpSessionsStore.setState(previous, true);
    }
  });

  it("gives LaTeX files their sticky section headers", () => {
    const { host } = mountProps();
    expect(host.stickyScroll).toBe(stickyScrollFor);
    expect([host.stickyScroll?.("latex")].flat(4).length).toBeGreaterThan(0);
  });

  it("supplies Emacs mode", () => {
    expect(mountProps().host.emacs).toBe(emacsModeExtension);
  });
});

describe("the AI keybindings", () => {
  it("fall through to the editor while AI is turned off", () => {
    useAiGateStore.setState({ disabled: true, loaded: true });
    const view = {
      state: EditorState.create({ doc: "hello", selection: { anchor: 0, head: 5 } }),
    } as unknown as EditorView;
    const { extraKeymap } = mountProps();

    expect(binding(extraKeymap, builtInKey("askAiEditSelection"))(view)).toBe(false);
    expect(binding(extraKeymap, builtInKey("sentenceSuggestions"))(view)).toBe(false);
    expect(useInlineEditStore.getState().session).toBeNull();
  });
});

describe("the proofreading host", () => {
  it("reads the active project and file and the lint preferences", () => {
    useSettingsStore.setState({ showRegionalism: true, showWordChoice: false, grammarDialect: "british" });
    expect(spellHost().getProjectId()).toBe("p1");
    expect(spellHost().getActivePath()).toBe("main.tex");
    expect(spellHost().getLintPrefs()).toEqual({
      showRegionalism: true,
      showWordChoice: false,
      dialect: "british",
    });
  });

  it("keys the proofreading context on sorted rules and dictionary words", () => {
    useSettingsStore.setState({
      harperDisabledRules: ["b", "a"],
      harperEnabledRules: ["z", "y"],
    });
    useDictionary.setState({ global: ["zeta", "alpha"], ignored: { p1: ["teh", "abc"] } });
    const key = JSON.parse(spellHost().getProofreadingContextKey("p1")) as unknown[];
    expect(key.slice(6)).toEqual([
      ["a", "b"],
      ["y", "z"],
      useDictionary.getState().revision,
      ["alpha", "zeta"],
      ["abc", "teh"],
    ]);
    const anonymous = JSON.parse(spellHost().getProofreadingContextKey(null)) as unknown[];
    expect(anonymous.at(-1)).toEqual([]);
    const unknownProject = JSON.parse(spellHost().getProofreadingContextKey("p2")) as unknown[];
    expect(unknownProject.at(-1)).toEqual([]);
  });

  it("sends documents to the proofreader with the ignored words of the project", () => {
    useDictionary.setState({ global: ["simpleafy"], ignored: { p1: ["teh"] } });
    expect(
      spellHost().proofread({
        projectId: "p1",
        path: "main.tex",
        revision: 4,
        surface: "source",
        text: "Hello",
        format: "latex",
        mode: "full",
        preferences: { showRegionalism: false },
      }),
    ).toBe("proofread");
    expect(mocks.proofreadDocument).toHaveBeenCalledWith({
      cacheKey: spellHost().getProofreadingContextKey("p1"),
      identity: { projectId: "p1", path: "main.tex", revision: 4, surface: "source" },
      text: "Hello",
      format: "latex",
      mode: "full",
      preferences: { showRegionalism: false, dictionaryLocale: currentDictionaryLocale() },
      ignoredWords: ["simpleafy", "teh"],
    });

    spellHost().proofread({ projectId: null, path: "x.tex", revision: 1, surface: "source", text: "", format: "latex", mode: "full", preferences: {} });
    expect(mocks.proofreadDocument.mock.calls[1][0]).toMatchObject({ ignoredWords: ["simpleafy"] });
  });

  it("reads retained results and spelling suggestions through the client", () => {
    expect(
      spellHost().getRetainedProofreading({
        contextKey: "ctx",
        projectId: "p1",
        path: "main.tex",
        text: "Hello",
        mode: "full",
      }),
    ).toBe("retained");
    expect(mocks.getRetainedProofreadingResult).toHaveBeenCalledWith({
      cacheKey: "ctx",
      projectId: "p1",
      path: "main.tex",
      text: "Hello",
      mode: "full",
      surface: "source",
    });
    expect(spellHost().suggest("teh")).toBe("suggestions");
    expect(mocks.suggestSpelling).toHaveBeenCalledWith("teh", currentDictionaryLocale());
  });
});

describe("project-wide providers", () => {
  it("offers citation keys from open bib files and the project index", () => {
    useFilesStore.setState({
      files: {
        "refs.bib": { content: "@article{knuth, title={T}}", dirty: false },
        "main.tex": { content: "\\cite{x}", dirty: false },
      },
    });
    useIndexStore.setState({
      intelligenceState: {
        identity: { projectId: "p1" },
        data: {
          detectedPackages: [],
          documentClasses: [],
          bibliography: { entries: [{ key: "lamport" }, { key: "knuth" }] },
        },
      } as never,
    });
    expect(captured.bibKeys?.()).toEqual(["knuth", "lamport"]);

    useIndexStore.setState({
      intelligenceState: { identity: { projectId: "other" }, data: null } as never,
    });
    expect(captured.bibKeys?.()).toEqual(["knuth"]);

    useIndexStore.setState({
      intelligenceState: { identity: { projectId: "p1" }, data: null } as never,
    });
    expect(captured.bibKeys?.()).toEqual(["knuth"]);
  });

});

describe("the editor host", () => {
  it("reads and writes buffers and the math preview setting", () => {
    const { host } = mountProps();
    useFilesStore.setState({ files: { "main.tex": { content: "x", dirty: false } } });
    expect(host.getContent("main.tex")).toBe("x");
    expect(host.getContent("missing.tex")).toBe("");
    const setMathPreview = required(host.setMathPreview, "setMathPreview");
    setMathPreview(false);
    expect(useSettingsStore.getState().editorMathPreview).toBe(false);
    setMathPreview(true);
    expect(useSettingsStore.getState().editorMathPreview).toBe(true);
  });

  it("adds language extensions only to source files", () => {
    const { extraExtensionsForPath } = mountProps();
    expect(extraExtensionsForPath(null)).toHaveLength(1);
    expect(extraExtensionsForPath("image.png")).toHaveLength(1);
    const latex = extraExtensionsForPath("main.tex");
    const bibliography = extraExtensionsForPath("refs.bib");
    expect(latex.length).toBeGreaterThan(bibliography.length);
  });
});

describe("extra key bindings", () => {
  it("closes environments on Enter only when both auto-close settings are on", () => {
    const enter = binding(mountProps().extraKeymap, "Enter");
    const view = new EditorView({ state: EditorState.create({ doc: "x" }) });
    useSettingsStore.setState({ editorAutoCloseBrackets: true, editorAutoCloseEnvironments: true });
    expect(enter(view)).toBe(true);
    expect(mocks.closeEnvironmentOnEnter).toHaveBeenCalledWith(view);
    useSettingsStore.setState({ editorAutoCloseEnvironments: false });
    expect(enter(view)).toBe(false);
    useSettingsStore.setState({ editorAutoCloseBrackets: false, editorAutoCloseEnvironments: true });
    expect(enter(view)).toBe(false);
    expect(mocks.closeEnvironmentOnEnter).toHaveBeenCalledOnce();
    view.destroy();
  });

  it("toggles an inline AI edit with Mod-L", () => {
    const toggle = binding(mountProps().extraKeymap, "Mod-l");
    const view = new EditorView({
      state: EditorState.create({ doc: "hello world", selection: { anchor: 0, head: 5 } }),
    });
    expect(toggle(view)).toBe(true);
    expect(useInlineEditStore.getState().session).toMatchObject({ original: "hello" });
    toggle(view);
    expect(useInlineEditStore.getState().session).toBeNull();
    view.destroy();
  });
});

describe("turning proofreading off", () => {
  it("cancels both surfaces when the last provider is switched off", () => {
    useSettingsStore.setState({ spellcheck: true, harper: true });
    mountProps();
    useSettingsStore.setState({ spellcheck: false });
    expect(mocks.cancelProofreading).not.toHaveBeenCalled();
    useSettingsStore.setState({ harper: false });
    expect(mocks.cancelProofreading.mock.calls).toEqual([["source"]]);
    useSettingsStore.setState({ showWordChoice: !useSettingsStore.getState().showWordChoice });
    expect(mocks.cancelProofreading).toHaveBeenCalledTimes(1);
  });

  it("stops listening after unmount", () => {
    useSettingsStore.setState({ spellcheck: true, harper: false });
    const { unmount } = render(<CodeMirrorEditor />);
    unmount();
    useSettingsStore.setState({ spellcheck: false });
    expect(mocks.cancelProofreading).not.toHaveBeenCalled();
  });
});
