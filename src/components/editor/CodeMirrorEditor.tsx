import { isEditorMutationLocked, registerEditorMutationOwner } from "@/lib/editor-mutation-lease";
import { aiCompletionExtension } from "@/lib/ai-completion";
import { aiEnabled } from "@/store/ai-gate";
import { functionKeyTextInput } from "@/lib/function-key-text";
import { activeFileReadOnly, useActiveFileReadOnly } from "@/lib/read-only-files";
import { useEffect } from "react";
import type { Extension, Text } from "@codemirror/state";
import type { KeyBinding } from "@codemirror/view";
import {
  CodeMirrorEditor as CodeMirrorEditorCore,
  type EditorHost,
} from "@simpleafy/editor/CodeMirrorEditor";
import { stickyScrollFor } from "@simpleafy/editor/sticky-scroll";
import { emacsModeExtension } from "@simpleafy/editor/emacs-mode";
import {
  setSpellHost,
  setBibKeysProvider,
  setEditorErrorReporter,
  setEditorTranslator,
  closeEnvironmentOnEnter,
  latexListKeymap,
  latexStructureKeymap,
  type EditorTranslator,
} from "@simpleafy/editor";
import { i18n } from "@/i18n";
import { createLinkedTableLinter } from "./cm/linked-table-linter";
import { createPreflightLinter } from "./cm/preflight-linter";
import { createCompileErrorLinter } from "./cm/compile-error-linter";
import { imagePasteExtension } from "./cm/image-paste";
import { projectFileLinksExtension } from "./cm/file-links";
import { cursorSignalExtension } from "./cm/cursor-signal";
import {
  type FrozenRangeState,
  frozenScopeExtension,
  frozenScopeField,
  resolveFrozenRange,
  sameFrozenRange,
  setFrozenScopeEffect,
  setFrozenScopeHint,
  setFrozenScopeMode,
} from "./cm/frozen-scope";
import { FrozenScopeHint } from "./cm/FrozenScopeHint";
import { getEditorDocumentPath, getEditorView, subscribeEditorDocument } from "@simpleafy/editor";
import { selectActiveProjectTurnScope, useAcpSessionsStore } from "@/store/acp-sessions";
import { historySignalExtension } from "./history-signal";
import { recompileShortcutBinding } from "./cm/recompile-shortcut";
import { codeIntel } from "./cm/code-intel";
import { hoverIntel } from "./cm/hover-intel";
import { inlineDiffPlugin } from "./cm/inline-ai/plugin";
import { toggleInlineEdit, toggleSentenceSuggestions } from "./cm/inline-ai/openSession";
import {
  editorCompletionSourcesForPath,
  projectCompletionSourcesForPath,
  projectIntelligenceExtensions,
} from "./cm/project-intelligence";
import {
  languageServiceCompletion,
  languageServiceEditorExtensions,
} from "./cm/language-service";
import { createSnippetPort } from "@/features/snippets/port";
import type { SnippetPort } from "@simpleafy/editor";
import { completionSyntaxForPath, formattingForPath } from "@/lib/document-engine";
import { reportFileSaveFailure, useFilesStore } from "@/store/files";
import { projectBibKeys } from "@/lib/project-intelligence/retained";
import { useSettingsStore } from "@/store/settings";
import { useEditorKeymapStore } from "@/store/editor-keymap";
import { useCompileStore } from "@/store/compile";
import { useDictionary, isWordIgnored, ignoreWordForProject, ignoreWordGlobally } from "@/lib/dictionary";
import { installAuxNumbers } from "@/lib/aux-numbers";
import { installLatexCorpus } from "@/lib/latex-corpus";
import { isSessionIgnoredWord } from "@/lib/proofreading/ignored";
import {
  cancelProofreading,
  getRetainedProofreadingResult,
  proofreadDocument,
  suggestSpelling,
} from "@/lib/proofreading/client";
import { currentDictionaryLocale } from "@/lib/proofreading/effective-locale";
import { proofreadingPresentationDiagnostics } from "@/store/proofreading";
import { logError } from "@/lib/log";
import { useEditorThemeId } from "@/hooks/use-editor-theme";
import { builtInKey } from "@/lib/built-in-keys";
import { editorAccessibility, editorAccessibleName } from "@/components/editor/cm/editor-a11y";
import { vscodeKeymap } from "@/components/editor/cm/vscode-keymap";

function sourceProofreadingContextKey(
  projectId: string | null,
): string {
  const settings = useSettingsStore.getState();
  const dictionary = useDictionary.getState();
  return JSON.stringify([
    settings.spellcheck,
    settings.harper,
    settings.grammarDialect,
    currentDictionaryLocale(),
    settings.showRegionalism,
    settings.showWordChoice,
    [...settings.harperDisabledRules].sort((a, b) => Number(a > b) - Number(a < b)),
    [...settings.harperEnabledRules].sort((a, b) => Number(a > b) - Number(a < b)),
    dictionary.revision,
    [...dictionary.global].sort((a, b) => Number(a > b) - Number(a < b)),
    projectId
      ? [...(dictionary.ignored[projectId] ?? [])].sort((a, b) => Number(a > b) - Number(a < b))
      : [],
  ]);
}

function translate(
  key: string,
  params?: Record<string, string | number>,
): string {
  return (
    i18n.t as unknown as (
      key: string,
      params?: Record<string, string | number>,
    ) => string
  )(key, params);
}

const packageMessage: EditorTranslator = (key, params) =>
  translate(`editor:package.${key}`, params);

setEditorTranslator(packageMessage);
setEditorErrorReporter((scope, error) => void logError(scope, error));

setSpellHost({
  t: packageMessage,
  getProjectId: () => useFilesStore.getState().projectId,
  getActivePath: () => useFilesStore.getState().activePath,
  getProofreadingContextKey: sourceProofreadingContextKey,
  getLintPrefs: () => {
    const s = useSettingsStore.getState();
    return {
      showRegionalism: s.showRegionalism,
      showWordChoice: s.showWordChoice,
      dialect: s.grammarDialect,
    };
  },
  proofread: (input) => {
    const contextKey = sourceProofreadingContextKey(
      input.projectId,
    );
    const dictionary = useDictionary.getState();
    const ignoredWords = [
      ...dictionary.global,
      ...(input.projectId
        ? (dictionary.ignored[input.projectId] ?? [])
        : []),
    ];
    return proofreadDocument({
      cacheKey: contextKey,
      identity: {
        projectId: input.projectId,
        path: input.path,
        revision: input.revision,
        surface: input.surface,
      },
      text: input.text,
      format: input.format,
      mode: input.mode,
      preferences: {
        ...input.preferences,
        dictionaryLocale: currentDictionaryLocale(),
      },
      ignoredWords,
    });
  },
  getRetainedProofreading: (input) =>
    getRetainedProofreadingResult({
      cacheKey: input.contextKey,
      projectId: input.projectId,
      path: input.path,
      text: input.text,
      mode: input.mode,
      surface: "source",
    }),
  presentDiagnostics: proofreadingPresentationDiagnostics,
  getDictionaryLocale: currentDictionaryLocale,
  suggest: (word) => suggestSpelling(word, currentDictionaryLocale()),
  cancelProofreading,
  isSessionIgnored: isSessionIgnoredWord,
  isWordIgnored,
  ignoreWordForProject,
  ignoreWordGlobally,
});

setBibKeysProvider(projectBibKeys);

installLatexCorpus();
installAuxNumbers();

export function saveActiveFromKeymap(): void {
  const { projectId, activePath } = useFilesStore.getState();
  void useFilesStore
    .getState()
    .saveActive({ overwrite: true })
    .catch((error) => {
      if (projectId && activePath) {
        reportFileSaveFailure("editor save", projectId, activePath, error, true);
      } else {
        void logError("editor save", error);
      }
    });
}

const HOST: EditorHost = {
  t: packageMessage,
  stickyScroll: stickyScrollFor,
  emacs: emacsModeExtension,
  useActivePath: () => useFilesStore((s) => s.activePath),
  getActivePath: () => useFilesStore.getState().activePath,
  useDocVersion: () => useFilesStore((s) => s.docVersion),
  useCompletionSyntax: (path) => {
    const sourceFormat = useFilesStore((s) => s.engine.source_format);
    return completionSyntaxForPath(path, sourceFormat);
  },
  getContent: (path) => useFilesStore.getState().files[path]?.content ?? "",
  setContent: (path, content) => useFilesStore.getState().setContent(path, content),
  saveActive: saveActiveFromKeymap,
  isEditLocked: () =>
    isEditorMutationLocked(useFilesStore.getState().projectId) || activeFileReadOnly(),
  useEditLocked: useActiveFileReadOnly,
  registerMutationOwner: (owner) => registerEditorMutationOwner({
    ...owner,
    projectId: () => useFilesStore.getState().projectId,
  }),
  useSettings: () => ({
    keymap: useSettingsStore((s) => s.editorKeymap),
    spellcheck: useSettingsStore((s) => s.spellcheck),
    harper: useSettingsStore((s) => s.harper),
    editorTheme: useEditorThemeId(),
    tabSize: useSettingsStore((s) => s.editorTabSize),
    lineWrap: useSettingsStore((s) => s.editorLineWrap),
    autocomplete: useSettingsStore((s) => s.editorAutocomplete),
    autoCloseBrackets: useSettingsStore((s) => s.editorAutoCloseBrackets),
    autoCloseMath: useSettingsStore((s) => s.editorAutoCloseMath),
    groupScripts: useSettingsStore((s) => s.editorGroupScripts),
    scriptOperators: useSettingsStore((s) => s.editorScriptOperators),
    cursorBlinking: useSettingsStore((s) => s.editorCursorBlinking),
    highlightCurrentLine: useSettingsStore((s) => s.editorHighlightCurrentLine),
    cursorHeight: useSettingsStore((s) => s.editorCursorHeight),
    ghostCompletion: useSettingsStore((s) => s.editorGhostCompletion),
    stickyScroll: useSettingsStore((s) => s.editorStickyScroll),
    mathPreview: useSettingsStore((s) => s.editorMathPreview),
  }),
  setMathPreview: (enabled) => useSettingsStore.getState().setEditorMathPreview(enabled),
  useEditorKeymap: () => useEditorKeymapStore((s) => s.keys),
  useLintRefreshDeps: () => [
    useSettingsStore((s) => s.showRegionalism),
    useSettingsStore((s) => s.showWordChoice),
    useDictionary((s) => s.global),
    useDictionary((s) => s.ignored),
    useCompileStore((s) => s.errors),
    useFilesStore((s) => s.projectWritingSettings),
  ],
};

const SHELL_EXTENSIONS: Extension[] = [
  inlineDiffPlugin,
  frozenScopeExtension(),
  cursorSignalExtension(),
  historySignalExtension(),
  functionKeyTextInput,
  editorAccessibility,
  vscodeKeymap,
];

const LATEX_EXTENSIONS: Extension[] = [
  createPreflightLinter(),
  createLinkedTableLinter(),
  createCompileErrorLinter(),
  imagePasteExtension(),
];

const PROJECT_INTELLIGENCE_EXTENSIONS: Extension[] = [
  projectFileLinksExtension(),
  codeIntel(),
  hoverIntel(),
  ...projectIntelligenceExtensions(),
  ...languageServiceEditorExtensions(),
];

function engineWrapsItalic(): boolean {
  const { activePath, engine, engineLoaded } = useFilesStore.getState();
  return formattingForPath(engine, engineLoaded, activePath, "italic")?.kind === "wrap";
}

const EXTRA_KEYMAP: KeyBinding[] = [
  recompileShortcutBinding,
  {
    key: "Enter",
    run: (view) => {
      const settings = useSettingsStore.getState();
      return settings.editorAutoCloseBrackets &&
        settings.editorAutoCloseEnvironments
        ? closeEnvironmentOnEnter(view)
        : false;
    },
  },
  ...latexListKeymap,
  ...latexStructureKeymap,
  { key: builtInKey("italic"), run: (_view) => engineWrapsItalic() },
  // With AI off the shortcut falls through, so it cannot swallow the key.
  { key: builtInKey("askAiEditSelection"), run: (v): boolean => { if (!aiEnabled()) return false; toggleInlineEdit(v); return true; } },
  { key: builtInKey("sentenceSuggestions"), run: (v): boolean => { if (!aiEnabled()) return false; toggleSentenceSuggestions(v); return true; } },
  { key: builtInKey("addComment"), run: () => false },
];

let snippetPort: SnippetPort | null = null;

function editorSnippetPort(): SnippetPort {
  snippetPort ??= createSnippetPort(() => useFilesStore.getState().activePath);
  return snippetPort;
}

export function CodeMirrorEditor({ active = true }: Readonly<{ active?: boolean }>) {
  useEffect(
    () =>
      useSettingsStore.subscribe((settings, previous) => {
        const disabled =
          !settings.spellcheck && !settings.harper;
        const wasEnabled =
          previous.spellcheck || previous.harper;
        if (!disabled || !wasEnabled) return;
        cancelProofreading("source");
      }),
    [],
  );

  useEffect(() => {
    // Only the displayed range follows local edits. The turn's authorization snapshot stays immutable.
    let suspended: { doc: Text; range: FrozenRangeState } | undefined;
    const syncFrozenScope = () => {
      const view = getEditorView();
      if (!view) {
        setFrozenScopeMode("none", null);
        setFrozenScopeHint({ visible: false, scopeLabel: null });
        return;
      }
      const files = useFilesStore.getState();
      const docPath = getEditorDocumentPath() ?? files.activePath;
      const activeScope = selectActiveProjectTurnScope(
        useAcpSessionsStore.getState(),
        files.projectId,
      );
      const source = docPath ? files.files[docPath]?.content : undefined;
      const returning = activeScope?.scope.path === docPath ? suspended : undefined;
      if (returning) suspended = undefined;
      const next = returning?.doc.eq(view.state.doc)
        ? returning.range
        : resolveFrozenRange(activeScope?.scope ?? null, docPath, source, view.state.doc);
      const current = view.state.field(frozenScopeField, false);
      if (!current || !sameFrozenRange(current, next)) {
        view.dispatch({ effects: setFrozenScopeEffect.of(next) });
      }
    };
    const unsubAcp = useAcpSessionsStore.subscribe((next, previous) => {
      const id = useFilesStore.getState().projectId;
      if (selectActiveProjectTurnScope(next, id) !== selectActiveProjectTurnScope(previous, id)) {
        suspended = undefined;
        syncFrozenScope();
      }
    });
    const unsubFiles = useFilesStore.subscribe((files, previous) => {
      if (files.projectId !== previous.projectId) {
        suspended = undefined;
        syncFrozenScope();
      } else if (files.activePath !== previous.activePath || files.docVersion !== previous.docVersion) {
        const state = getEditorView()?.state;
        const range = state?.field(frozenScopeField, false);
        if (state && range?.mode === "range") suspended = { doc: state.doc, range };
      }
    });
    const unsubDoc = subscribeEditorDocument(syncFrozenScope);
    return () => {
      unsubAcp();
      unsubFiles();
      unsubDoc();
      setFrozenScopeMode("none", null);
      setFrozenScopeHint({ visible: false, scopeLabel: null });
    };
  }, []);

  return (
    <>
      <CodeMirrorEditorCore
        active={active}
        host={HOST}
        extraExtensions={[...SHELL_EXTENSIONS]}
        extraExtensionsForPath={(path) => [editorAccessibleName(path), ...pathExtensions(path)]}
        extraCompletionSourcesForPath={(path) =>
          editorCompletionSourcesForPath(path, languageServiceCompletion)
        }
        extraGhostCompletionSourcesForPath={projectCompletionSourcesForPath}
        extraKeymap={EXTRA_KEYMAP}
        snippets={editorSnippetPort()}
      />
      <FrozenScopeHint />
    </>
  );
}

function pathExtensions(path: string | null): Extension[] {
  if (!path || !/\.(?:tex|latex|ltx|sty|cls|bib)$/i.test(path)) {
    return [];
  }
  const pathTools = /\.(?:tex|latex|ltx)$/i.test(path) ? [aiCompletionExtension] : [];
  if (/\.(?:tex|latex|ltx|sty|cls)$/i.test(path)) {
    return [...LATEX_EXTENSIONS, ...PROJECT_INTELLIGENCE_EXTENSIONS, ...pathTools];
  }
  return [...PROJECT_INTELLIGENCE_EXTENSIONS, ...pathTools];
}
