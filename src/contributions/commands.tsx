import { useSharedBibliographyStore } from "@/features/shared-bibliography";
import { aiEnabled } from "@/store/ai-gate";
import { useReferencesStore } from "@/store/references";
import {
  AlignLeft,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Bold,
  CaseLower,
  CaseSensitive,
  CaseUpper,
  ClipboardCheck,
  Cloud,
  Command as CommandIcon,
  CopyPlus,
  Crosshair,
  Download,
  Eraser,
  EyeOff,
  FileArchive,
  FileText,
  Focus,
  FileJson,
  AppWindow,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Italic,
  LibraryBig,
  Link,
  List,
  MessageSquareQuote,
  MessageSquareText,
  Monitor,
  Moon,
  Package,
  PanelRight,
  PenLine,
  PenTool,
  Pilcrow,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ScanSearch,
  Settings,
  ShieldCheck,
  Sigma,
  Sparkles,
  Square,
  SquareTerminal,
  Sun,
  Table,
  Tag,
  TextSelect,
  Trash2,
  Type,
  X,
  Zap,
  Braces,
  ClipboardPlus,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { ClockCheck } from "@/components/icons/ClockCheck";
import { registerCommand, type AppContext } from "@simpleafy/registry";
import { projectCovered } from "@/lib/project-covered";
import { linkLanguageFor } from "@/lib/file-links";
import { i18n } from "@/i18n";
import { useSettingsStore } from "@/store/settings";
import { useCompileStore } from "@/store/compile";
import { openCloudSyncSettings } from "@/components/cloud/cloud-status";
import { useCloudStore } from "@/store/cloud";
import { usePreflightStore } from "@/store/preflight";
import { useAcpSessionsStore } from "@/store/acp-sessions";
import {
  activeProjectEditScope,
  captureEditScope,
  currentEditScope,
  EditScopeUnavailableError,
  revealEditScope,
} from "@/lib/capture-edit-scope";
import {
  resolveSentenceRange,
  resolveTargetRange,
  toggleInlineEdit,
  toggleSentenceSuggestions,
} from "@/components/editor/cm/inline-ai/openSession";
import { toggleBibliographyFreeze, verifyProjectBibliography } from "@/lib/citation/verification";
import { toast } from "@/lib/toast";
import type { EditScopeKind } from "@/lib/edit-scope";
import { openMissingCitations, openZoteroUpdates } from "@/features/zotero-actions";
import { useZoteroLibraryStore } from "@/store/zotero-library";
import { clearBuildCache } from "@/lib/tauri";
import { isTauri } from "@tauri-apps/api/core";
import { getEditorView, insertAtCursor, wrapSelection } from "@/components/editor/cm/controller";
import {
  closeEnvironmentAtCursor,
  deleteLineCommand,
  duplicateSelection,
  lowercaseSelection,
  surroundSelectionWithEnvironment,
  titleCaseSelection,
  uppercaseSelection,
} from "@simpleafy/editor";
import { handoffToAssistant } from "@/features/assistant-handoff";
import { toggleFastMath } from "@/features/snippets/fast-math";
import { canSaveSelection, openSaveSnippet } from "@/features/snippets/save-dialog";
import { forwardFromCursor } from "@/features/synctex";
import { exportCurrentPdf, exportProjectZip } from "@/features/export";
import { useFilesStore } from "@/store/files";
import {
  closeAllEditorTabs,
  closeAssistantTabs,
  currentEditorTabs,
  openAssistantTabs,
} from "@/components/editor/editor-tabs";
import { openNewTerminal } from "@/lib/terminal-open";
import { requestThemePreference } from "@/lib/theme";
import { showSourceControlGraph } from "@/lib/source-control-events";
import {
  engineSyncsPath,
  formattingForPath,
  formattingProfileForPath,
  sourceLanguageForPath,
  supportsFigureTools,
  type EngineFormattingAction,
} from "@/lib/document-engine";
import { openFolderInNewWindow, openFolderWithPicker, openNewWindow } from "@/features/open-folder";
import { logError } from "@/lib/log";
import { openLatexPackages } from "@/components/packages/open";
import { shortcutKey } from "@/store/shortcuts";
import { useEditorKeymapStore } from "@/store/editor-keymap";
import { builtInKey } from "@/lib/built-in-keys";
import { toggleZenMode } from "@/lib/zen-mode";
import { togglePreviewPane } from "@/lib/compile-preview";
import {
  MOVABLE_PANES,
  moveChanges,
  movePaneToEdge,
  paneLayoutIsDefault,
  resetPaneLayout,
  swapEditorAndPreview,
  usePaneLayoutStore,
  type PaneId,
  type Side,
} from "@/store/pane-layout";
import { SAVED_LAYOUT_LIMIT, useSavedLayoutsStore } from "@/store/saved-layouts";
import { zoomApp } from "@/lib/app-zoom";
import { LAYOUT_PRESET_ICONS, SavedLayoutIcon } from "@/components/icons/LayoutPresetIcons";
import {
  formatWithLanguageService,
  languageServiceFormattingAvailable,
  type FormatScope,
} from "@/components/editor/cm/language-service-format";

const engine = () => useFilesStore.getState().engine;
const engineLoaded = () => useFilesStore.getState().engineLoaded;
const activeSourceLanguage = () =>
  engineLoaded() ? sourceLanguageForPath(useFilesStore.getState().activePath) : null;
const activeIsLatexSource = () => activeSourceLanguage() === "latex";
const projectSupportsCitations = () => engineLoaded() && engine().capabilities.features.includes("citations");
const supportsSyncTeX = () => engineLoaded() && engineSyncsPath(engine(), useFilesStore.getState().activePath);
const activeFormattingProfile = () =>
  formattingProfileForPath(engine(), engineLoaded(), useFilesStore.getState().activePath);
let focusOutsidePalette: WeakRef<Element> | null = null;
const rememberFocus = (event: FocusEvent) => {
  if (event.target instanceof Element && !event.target.closest("[cmdk-dialog]")) {
    focusOutsidePalette = new WeakRef(event.target);
  }
};
const shown = (element: Element) => element.isConnected && !element.closest("[hidden], [inert]");
const focusedOutsidePalette = (): Element | null => {
  const element = focusOutsidePalette?.deref() ?? null;
  return element && shown(element) ? element : null;
};
const dialogInFront = () =>
  Boolean(focusedOutsidePalette()?.closest('[role="dialog"], [role="alertdialog"]'));
const projectEditorShown = () => !projectCovered() && !dialogInFront() && getEditorView() !== null;
const sourceEditorShown = () => projectEditorShown();
const projectFormattingAvailable = () => projectEditorShown() && engineLoaded() && activeFormattingProfile() !== "none";
export const engineFormattingAvailable = () => projectFormattingAvailable();
export const runEngineFormatting = (action: EngineFormattingAction) => {
  if (!projectFormattingAvailable()) return;
  const formatting = formattingForPath(engine(), engineLoaded(), useFilesStore.getState().activePath, action);
  if (!formatting) return;
  if (formatting.kind === "wrap") wrapSelection(formatting.before, formatting.after);
  else insertAtCursor(formatting.text);
};

const toggleTheme = () => window.dispatchEvent(new CustomEvent("simpleafy:toggle-theme"));
const openNewProject = () => useSettingsStore.getState().setNewProjectOpen(true);
const ENGLISH_KEYWORDS = {
  createProject: "new project create template gallery",
  theme: "theme dark light appearance mode",
  generateFigure: "figure diagram draw tikz cetz fletcher typst plot chart illustration",
  settings: "settings preferences options",
  clearCache: "clear build cache clean rebuild stale reset aux",
  newTerminal: "terminal shell console new",
  zoteroAddMissing: "zotero missing citations undefined keys bib bibliography repair add better bibtex",
  zoteroUpdate: "zotero update refresh bib entries bibliography changed",
  zoteroSync: "zotero sync refresh library reload",
  closeEnvironment: "close end environment begin latex",
  surroundEnvironment: "surround wrap environment begin end latex",
  appearance: "theme appearance mode",
  saveSettingsToFolder: "save project settings folder project.json share main document engine",
  openFolder: "open folder directory existing local files disk",
  newWindow: "new window another second project side by side",
  openFolderNewWindow: "open folder new window another second project side by side",
  insertFileLink: "link file path note reference href markdown typst latex",
  formatSelection: "format selection tidy indent typstyle typst",
  latexPackages: "latex ctan packages usepackage preamble install tlmgr browse",
  closeAllEditorTabs: "close all editor tabs files",
  closeAssistantTabs: "close editor tabs files assistant ai agent opened",
  zenMode: "zen distraction free focus full screen hide interface minimal writing",
  fastMath: "fast math snippets expand as you type fraction subscript greek latex typst",
  insertSnippet: "snippets templates triggers browse insert",
  saveSnippet: "snippet template save selection reuse",
  visualSettings: "visual mode font typeface text size line height paragraph spacing indent justify heading color zen writing",
  togglePreview: "pdf preview show hide split editor only layout view",
  resetPaneLayout: "reset pane layout order move panels sidebar assistant editor preview terminal default",
  movePaneToEdge: "move pane edge dock side split stack layout",
  swapEditorPreview: "swap editor preview pdf sides pane order layout",
  saveLayout: "save layout custom arrangement panes sizes name",
  applySavedLayout: "layout saved custom arrangement panes switch apply",
  zoomIn: "zoom in bigger larger magnify scale interface window",
  zoomOut: "zoom out smaller shrink scale interface window",
  resetZoom: "reset zoom actual size 100 percent scale interface window",
  notationTable: "insert notation symbols definitions glossary math",
  cloudSyncNow: "cloud sync now upload download backup s3 r2 dropbox",
  cloudSyncSettings: "cloud sync settings integrations s3 r2 dropbox storage backup",
} as const;

const PANE_EDGE_ICONS = [
  ["left", ArrowLeftToLine],
  ["right", ArrowRightToLine],
  ["top", ArrowUpToLine],
  ["bottom", ArrowDownToLine],
] as const satisfies readonly (readonly [Side, unknown])[];

function paneMovesToEdge(pane: PaneId, side: Side): boolean {
  return moveChanges(usePaneLayoutStore.getState().layout, pane, { kind: "edge", side });
}

const runLanguageServiceFormat = (scope: FormatScope) => {
  const view = getEditorView();
  if (!view) return;
  void formatWithLanguageService(view, scope);
  view.focus();
};

const EDITOR_COMMAND_KEYWORDS = {
  uppercase: "uppercase upper case capitals selection",
  lowercase: "lowercase lower case selection",
  titleCase: "title case capitalize selection",
  duplicate: "duplicate copy line selection",
  deleteLine: "delete remove line",
} as const;

const EDITOR_COMMAND_PALETTE = [
  { id: "uppercase", run: uppercaseSelection, icon: CaseUpper, order: 491 },
  { id: "lowercase", run: lowercaseSelection, icon: CaseLower, order: 492 },
  { id: "titleCase", run: titleCaseSelection, icon: CaseSensitive, order: 493 },
  { id: "duplicate", run: duplicateSelection, icon: CopyPlus, order: 494 },
  { id: "deleteLine", run: deleteLineCommand, icon: Eraser, order: 495 },
] as const;

const APPEARANCE_LABEL = {
  system: () => i18n.t(($) => $.shell.commands.appearance.useSystem),
  light: () => i18n.t(($) => $.shell.commands.appearance.useLight),
  dark: () => i18n.t(($) => $.shell.commands.appearance.useDark),
} as const;

const themeLabel = (ctx: AppContext) =>
  ctx.theme === "dark"
    ? i18n.t(($) => $.shell.commands.theme.toLight)
    : i18n.t(($) => $.shell.commands.theme.toDark);
const themeIcon = (ctx: AppContext) =>
  ctx.theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />;
type PaletteRegistrar = (cmd: Omit<Parameters<typeof registerCommand>[0], "surfaces">) => void;

function onEditor(palette: PaletteRegistrar, editorShown: () => boolean): PaletteRegistrar {
  return ({ when, run, ...cmd }) =>
    palette({
      ...cmd,
      when: (ctx) => editorShown() && (when?.(ctx) ?? true),
      run: (ctx) => {
        if (editorShown()) run(ctx);
      },
    });
}

export function registerOmnibarCommands() {
  registerCommand({
    id: "omnibar.create",
    surfaces: ["omnibar"],
    label: () => i18n.t(($) => $.shell.commands.createProject.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.createProject.keywords)} ${ENGLISH_KEYWORDS.createProject}`,
    icon: () => <Plus className="size-4" />,
    order: 10,
    run: openNewProject,
  });
  registerCommand({
    id: "omnibar.theme",
    surfaces: ["omnibar"],
    label: themeLabel,
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.theme.keywords)} ${ENGLISH_KEYWORDS.theme}`,
    icon: themeIcon,
    order: 40,
    run: toggleTheme,
  });
  registerCommand({
    id: "omnibar.figure",
    surfaces: ["omnibar"],
    label: () => i18n.t(($) => $.shell.commands.generateFigure.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.generateFigure.keywords)} ${ENGLISH_KEYWORDS.generateFigure}`,
    icon: () => <Sparkles className="size-4" />,
    order: 30,
    when: (ctx) => !!ctx.projectId && supportsFigureTools(engine(), engineLoaded()) && aiEnabled(),
    run: () => {
      useSettingsStore.getState().setAssistantOpen(true);
      handoffToAssistant("Draw a figure of ");
    },
  });
  registerCommand({
    id: "omnibar.settings",
    surfaces: ["omnibar", "palette"],
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () => i18n.t(($) => $.shell.commands.settings.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.settings.keywords)} ${ENGLISH_KEYWORDS.settings}`,
    icon: () => <Settings className="size-4" />,
    keys: () => shortcutKey("openSettings"),
    order: 50,
    run: () => useSettingsStore.getState().setSettingsOpen(true),
  });
}

export function registerPaletteCommands() {
  const ins = (text: string) => () => insertAtCursor(text);
  const latexFigure = ins(
    "\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\textwidth]{}\n  \\caption{}\n\\end{figure}\n",
  );
  const latexTable = ins(
    "\\begin{table}[htbp]\n  \\centering\n  \\caption{}\n  \\begin{tabular}{ll}\n    & \\\\\n  \\end{tabular}\n\\end{table}\n",
  );
  const latexEquation = ins("\\begin{equation}\n  \n\\end{equation}\n");
  const latexLabel = ins(String.raw`\label{}`);
  const palette: PaletteRegistrar = (cmd) => registerCommand({ ...cmd, surfaces: ["palette"] });
  palette({
    id: "palette.shared-bibliography",
    group: () => i18n.t(($) => $.shell.commandGroups.project),
    label: () => i18n.t(($) => $.references.shared.add),
    icon: () => <LibraryBig className="size-4" />,
    order: 123,
    when: ctx => !!ctx.projectId,
    run: () => useSharedBibliographyStore.setState({ open: true }),
  });
  palette({
    id: "palette.freeze-bibliography",
    group: () => i18n.t(($) => $.shell.commandGroups.project),
    label: ctx => {
      const state = useReferencesStore.getState();
      if (state.frozenProjectId !== ctx.projectId) return i18n.t(($) => $.references.verification.toggleFreeze);
      return i18n.t(state.bibliographyFrozen ? ($) => $.references.verification.unfreeze : ($) => $.references.verification.freeze);
    },
    order: 122,
    icon: () => <ShieldCheck className="size-4" />,
    when: ctx => !!ctx.projectId,
    run: ctx => { if (ctx.projectId) void toggleBibliographyFreeze(ctx.projectId); },
  });
  palette({
    id: "palette.verify-bibliography",
    order: 121,
    group: () => i18n.t(($) => $.shell.commandGroups.project),
    label: () => i18n.t(($) => $.references.verification.action),
    icon: () => <ClipboardCheck className="size-4" />,
    when: (ctx) => !!ctx.projectId,
    run: (ctx) => { if (ctx.projectId) void verifyProjectBibliography(ctx.projectId); },
  });
  const sourceEditing = onEditor(palette, sourceEditorShown);
  globalThis.document?.addEventListener("focusin", rememberFocus, true);

  palette({
    id: "palette.new-project",
    group: () => i18n.t(($) => $.shell.commandGroups.project),
    label: () => i18n.t(($) => $.shell.commands.newProject.label),
    icon: () => <FolderPlus className="size-4" />,
    order: 100,
    run: openNewProject,
  });
  registerCommand({
    id: "palette.open-folder",
    surfaces: ["omnibar", "palette"],
    group: () => i18n.t(($) => $.shell.commandGroups.project),
    label: () => i18n.t(($) => $.shell.commands.openFolder.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.openFolder.keywords)} ${ENGLISH_KEYWORDS.openFolder}`,
    icon: () => <FolderOpen className="size-4" />,
    keys: () => shortcutKey("openFolder"),
    order: 110,
    run: () => void openFolderWithPicker(),
  });
  registerCommand({
    id: "palette.open-folder-new-window",
    surfaces: ["omnibar", "palette"],
    group: () => i18n.t(($) => $.shell.commandGroups.project),
    label: () => i18n.t(($) => $.shell.commands.openFolderNewWindow.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.openFolderNewWindow.keywords)} ${ENGLISH_KEYWORDS.openFolderNewWindow}`,
    icon: () => <FolderOpen className="size-4" />,
    order: 111,
    when: () => isTauri(),
    run: () => void openFolderInNewWindow(),
  });
  registerCommand({
    id: "palette.new-window",
    surfaces: ["omnibar", "palette"],
    group: () => i18n.t(($) => $.shell.commandGroups.project),
    label: () => i18n.t(($) => $.shell.commands.newWindow.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.newWindow.keywords)} ${ENGLISH_KEYWORDS.newWindow}`,
    icon: () => <AppWindow className="size-4" />,
    keys: () => shortcutKey("newWindow"),
    order: 112,
    when: () => isTauri(),
    run: () => void openNewWindow(),
  });
  palette({
    id: "palette.save-settings-to-folder",
    group: () => i18n.t(($) => $.shell.commandGroups.project),
    label: () => i18n.t(($) => $.shell.commands.saveSettingsToFolder.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.saveSettingsToFolder.keywords)} ${ENGLISH_KEYWORDS.saveSettingsToFolder}`,
    icon: () => <FileJson className="size-4" />,
    order: 120,
    when: (ctx) => !!ctx.projectId && useFilesStore.getState().manifestHome === "device",
    run: () => void useFilesStore.getState().saveSettingsToFolder(),
  });
  const scopeUnavailableReason = (ctx: AppContext, kind: Exclude<EditScopeKind, "project">): string | false =>
    ctx.projectId && !currentEditScope(ctx.projectId, kind)
      ? i18n.t(($) => $.shell.commands.scope.unavailable[kind])
      : false;
  const applyProjectScope = (ctx: AppContext, kind: EditScopeKind) => {
    const pid = ctx.projectId;
    if (!pid) return;
    if (kind === "project") {
      useAcpSessionsStore.getState().setComposer(pid, { scope: undefined });
      toast.info(i18n.t(($) => $.shell.commands.scope.toastProject));
      return;
    }
    try {
      const scope = captureEditScope(pid, kind);
      useAcpSessionsStore.getState().setComposer(pid, { scope });
      if (scope) toast.info(i18n.t(($) => $.shell.commands.scope.toastSet, { label: scope.label }));
    } catch (error) {
      if (!(error instanceof EditScopeUnavailableError)) throw error;
      toast.info(error.message);
    }
  };
  const rewriteSelectionDisabled = (): string | false => {
    if (!projectEditorShown()) return i18n.t(($) => $.shell.commands.writingAi.unavailable.noEditor);
    const view = getEditorView();
    if (!view) return i18n.t(($) => $.shell.commands.writingAi.unavailable.noEditor);
    if (view.state.readOnly) return i18n.t(($) => $.shell.commands.writingAi.unavailable.readOnly);
    const range = resolveTargetRange(view.state);
    if (!range?.original.trim()) return i18n.t(($) => $.shell.commands.writingAi.unavailable.noSelection);
    return false;
  };
  const sentenceTrackDisabled = (): string | false => {
    if (!projectEditorShown()) return i18n.t(($) => $.shell.commands.writingAi.unavailable.noEditor);
    const view = getEditorView();
    if (!view) return i18n.t(($) => $.shell.commands.writingAi.unavailable.noEditor);
    if (view.state.readOnly) return i18n.t(($) => $.shell.commands.writingAi.unavailable.readOnly);
    if (!resolveSentenceRange(view.state).original.trim()) {
      return i18n.t(($) => $.shell.commands.writingAi.unavailable.noSentence);
    }
    return false;
  };

  // Priority Group 1: Scope (order 10..19)
  palette({
    id: "palette.scope-selection",
    group: () => i18n.t(($) => $.shell.commandGroups.scope),
    label: () => i18n.t(($) => $.shell.commands.scope.setSelection.label),
    keywords: () => i18n.t(($) => $.shell.commands.scope.setSelection.keywords),
    icon: () => <TextSelect className="size-4" strokeWidth={1.75} />,
    order: 10,
    when: (ctx) => !!ctx.projectId && aiEnabled(),
    disabled: (ctx) => scopeUnavailableReason(ctx, "selection"),
    run: (ctx) => applyProjectScope(ctx, "selection"),
  });
  palette({
    id: "palette.scope-section",
    group: () => i18n.t(($) => $.shell.commandGroups.scope),
    label: () => i18n.t(($) => $.shell.commands.scope.setSection.label),
    keywords: () => i18n.t(($) => $.shell.commands.scope.setSection.keywords),
    icon: () => <Pilcrow className="size-4" strokeWidth={1.75} />,
    order: 11,
    when: (ctx) => !!ctx.projectId && aiEnabled(),
    disabled: (ctx) => scopeUnavailableReason(ctx, "section"),
    run: (ctx) => applyProjectScope(ctx, "section"),
  });
  palette({
    id: "palette.scope-file",
    group: () => i18n.t(($) => $.shell.commandGroups.scope),
    label: () => i18n.t(($) => $.shell.commands.scope.setFile.label),
    keywords: () => i18n.t(($) => $.shell.commands.scope.setFile.keywords),
    icon: () => <FileText className="size-4" strokeWidth={1.75} />,
    order: 12,
    when: (ctx) => !!ctx.projectId && aiEnabled(),
    disabled: (ctx) => scopeUnavailableReason(ctx, "file"),
    run: (ctx) => applyProjectScope(ctx, "file"),
  });
  palette({
    id: "palette.scope-project",
    group: () => i18n.t(($) => $.shell.commandGroups.scope),
    label: () => i18n.t(($) => $.shell.commands.scope.setProject.label),
    keywords: () => i18n.t(($) => $.shell.commands.scope.setProject.keywords),
    icon: () => <Folder className="size-4" strokeWidth={1.75} />,
    order: 13,
    when: (ctx) => !!ctx.projectId && aiEnabled(),
    run: (ctx) => applyProjectScope(ctx, "project"),
  });
  palette({
    id: "palette.scope-reveal",
    group: () => i18n.t(($) => $.shell.commandGroups.scope),
    label: () => i18n.t(($) => $.shell.commands.scope.revealActive.label),
    keywords: () => i18n.t(($) => $.shell.commands.scope.revealActive.keywords),
    icon: () => <Crosshair className="size-4" strokeWidth={1.75} />,
    order: 14,
    when: (ctx) => !!ctx.projectId && activeProjectEditScope(ctx.projectId) !== undefined && aiEnabled(),
    run: (ctx) => {
      if (!ctx.projectId) return;
      const scope = activeProjectEditScope(ctx.projectId);
      if (scope) void revealEditScope(ctx.projectId, scope);
    },
  });

  // Priority Group 2: Compile (order 20..29)
  palette({
    id: "palette.recompile",
    group: () => i18n.t(($) => $.shell.commandGroups.compile),
    label: () => i18n.t(($) => $.shell.commands.recompile.label),
    keywords: () => i18n.t(($) => $.shell.commands.recompile.keywords),
    icon: () => <Play className="size-4" strokeWidth={1.75} />,
    keys: () => shortcutKey("recompile"),
    order: 20,
    when: (ctx) => !!ctx.projectId,
    run: () => void useCompileStore.getState().recompile(),
  });
  palette({
    id: "palette.autocompile",
    group: () => i18n.t(($) => $.shell.commandGroups.compile),
    label: () =>
      useCompileStore.getState().autoCompile
        ? i18n.t(($) => $.shell.commands.autoCompile.disable)
        : i18n.t(($) => $.shell.commands.autoCompile.enable),
    keywords: () => i18n.t(($) => $.shell.commands.autoCompile.keywords),
    icon: () => <Zap className="size-4" strokeWidth={1.75} />,
    order: 21,
    when: (ctx) => !!ctx.projectId,
    run: () => {
      const c = useCompileStore.getState();
      c.setAutoCompile(!c.autoCompile);
    },
  });
  palette({
    id: "palette.synctex",
    group: () => i18n.t(($) => $.shell.commandGroups.compile),
    label: () => i18n.t(($) => $.shell.commands.synctex.label),
    keywords: () => i18n.t(($) => $.shell.commands.synctex.keywords),
    icon: () => <Crosshair className="size-4" strokeWidth={1.75} />,
    keys: () => shortcutKey("forwardSync"),
    order: 22,
    when: (ctx) => !!ctx.projectId && supportsSyncTeX(),
    disabled: () => (projectEditorShown() ? false : i18n.t(($) => $.shell.commands.writingAi.unavailable.noEditor)),
    run: () => {
      if (projectEditorShown()) void forwardFromCursor();
    },
  });
  palette({
    id: "palette.clear-cache",
    group: () => i18n.t(($) => $.shell.commandGroups.compile),
    label: () => i18n.t(($) => $.shell.commands.clearCache.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.clearCache.keywords)} ${ENGLISH_KEYWORDS.clearCache} compile build latex pdf`,
    icon: () => <Trash2 className="size-4" strokeWidth={1.75} />,
    order: 23,
    when: (ctx) => !!ctx.projectId,
    run: (ctx) => {
      const pid = ctx.projectId;
      if (!pid) return;
      void (async () => {
        try {
          await clearBuildCache(pid);
        } catch {
          /* best effort: fall through to a normal recompile */
        }
        await useCompileStore.getState().recompile();
      })();
    },
  });
  palette({
    id: "palette.export-pdf",
    group: () => i18n.t(($) => $.shell.commandGroups.compile),
    label: () => i18n.t(($) => $.shell.commands.exportPdf.label),
    icon: () => <Download className="size-4" strokeWidth={1.75} />,
    order: 24,
    when: (ctx) => !!ctx.projectId && engineLoaded() && engine().capabilities.produces_pdf,
    run: () => void exportCurrentPdf(),
  });
  palette({
    id: "palette.export-zip",
    group: () => i18n.t(($) => $.shell.commandGroups.compile),
    label: () => i18n.t(($) => $.shell.commands.exportZip.label),
    keywords: () => i18n.t(($) => $.shell.commands.exportZip.keywords),
    icon: () => <FileArchive className="size-4" strokeWidth={1.75} />,
    order: 25,
    when: (ctx) => !!ctx.projectId,
    run: () => void exportProjectZip(),
  });

  // Priority Group 3: Checks (order 30..39)
  palette({
    id: "palette.checks-run-preflight",
    group: () => i18n.t(($) => $.shell.commandGroups.checks),
    label: () => i18n.t(($) => $.shell.commands.checks.runPreflight.label),
    keywords: () => i18n.t(($) => $.shell.commands.checks.runPreflight.keywords),
    icon: () => <ShieldCheck className="size-4" strokeWidth={1.75} />,
    order: 30,
    when: (ctx) => !!ctx.projectId,
    disabled: () =>
      usePreflightStore.getState().running
        ? i18n.t(($) => $.shell.commands.checks.unavailable.preflightRunning)
        : false,
    run: () => {
      const settings = useSettingsStore.getState();
      settings.setRailTab("preflight");
      settings.setShowTree(true);
      void usePreflightStore.getState().run();
    },
  });
  palette({
    id: "palette.checks-open-preflight",
    group: () => i18n.t(($) => $.shell.commandGroups.checks),
    label: () => i18n.t(($) => $.shell.commands.checks.openPreflight.label),
    keywords: () => i18n.t(($) => $.shell.commands.checks.openPreflight.keywords),
    icon: () => <ClipboardCheck className="size-4" strokeWidth={1.75} />,
    order: 31,
    when: (ctx) => !!ctx.projectId,
    run: () => {
      const settings = useSettingsStore.getState();
      settings.setRailTab("preflight");
      settings.setShowTree(true);
    },
  });
  palette({
    id: "palette.checks-toggle-anonymous",
    group: () => i18n.t(($) => $.shell.commandGroups.checks),
    label: () => i18n.t(($) => $.shell.commands.checks.toggleAnonymous.label),
    keywords: () => i18n.t(($) => $.shell.commands.checks.toggleAnonymous.keywords),
    hint: () =>
      usePreflightStore.getState().anonymousReview
        ? i18n.t(($) => $.shell.commands.checks.toggleAnonymous.on)
        : i18n.t(($) => $.shell.commands.checks.toggleAnonymous.off),
    icon: () => <EyeOff className="size-4" strokeWidth={1.75} />,
    order: 32,
    when: (ctx) => !!ctx.projectId,
    run: () => {
      const preflight = usePreflightStore.getState();
      const next = !preflight.anonymousReview;
      preflight.setAnonymousReview(next);
      toast.info(
        next
          ? i18n.t(($) => $.shell.commands.checks.toggleAnonymous.toastEnabled)
          : i18n.t(($) => $.shell.commands.checks.toggleAnonymous.toastDisabled),
      );
    },
  });
  palette({
    id: "palette.checks-run-consistency",
    group: () => i18n.t(($) => $.shell.commandGroups.checks),
    label: () => i18n.t(($) => $.shell.commands.checks.runConsistency.label),
    keywords: () => i18n.t(($) => $.shell.commands.checks.runConsistency.keywords),
    icon: () => <ScanSearch className="size-4" strokeWidth={1.75} />,
    order: 33,
    when: (ctx) => !!ctx.projectId && aiEnabled(),
    disabled: () =>
      usePreflightStore.getState().consistencyRunning
        ? i18n.t(($) => $.shell.commands.checks.unavailable.consistencyRunning)
        : false,
    run: () => {
      const settings = useSettingsStore.getState();
      settings.setRailTab("preflight");
      settings.setShowTree(true);
      void usePreflightStore.getState().runConsistencyCheck();
    },
  });
  palette({
    id: "palette.checks-cancel-consistency",
    group: () => i18n.t(($) => $.shell.commandGroups.checks),
    label: () => i18n.t(($) => $.shell.commands.checks.cancelConsistency.label),
    keywords: () => i18n.t(($) => $.shell.commands.checks.cancelConsistency.keywords),
    icon: () => <Square className="size-4" strokeWidth={1.75} />,
    order: 34,
    when: (ctx) => !!ctx.projectId && usePreflightStore.getState().consistencyRunning && aiEnabled(),
    run: () => usePreflightStore.getState().cancelConsistencyCheck(),
  });

  // Priority Group 4: Writing AI (order 40..49)
  palette({
    id: "palette.ai-rewrite-selection",
    group: () => i18n.t(($) => $.shell.commandGroups.writingAi),
    label: () => i18n.t(($) => $.shell.commands.writingAi.rewriteSelection.label),
    keywords: () => i18n.t(($) => $.shell.commands.writingAi.rewriteSelection.keywords),
    icon: () => <PenLine className="size-4" strokeWidth={1.75} />,
    keys: () => builtInKey("askAiEditSelection"),
    order: 40,
    when: (ctx) => !!ctx.projectId && aiEnabled(),
    disabled: rewriteSelectionDisabled,
    run: () => {
      const view = getEditorView();
      if (!view) return;
      toggleInlineEdit(view);
    },
  });
  palette({
    id: "palette.ai-sentence-suggestions",
    group: () => i18n.t(($) => $.shell.commandGroups.writingAi),
    label: () => i18n.t(($) => $.shell.commands.writingAi.sentenceSuggestions.label),
    keywords: () => i18n.t(($) => $.shell.commands.writingAi.sentenceSuggestions.keywords),
    icon: () => <MessageSquareText className="size-4" strokeWidth={1.75} />,
    keys: () => builtInKey("sentenceSuggestions"),
    order: 41,
    when: (ctx) => !!ctx.projectId && aiEnabled(),
    disabled: sentenceTrackDisabled,
    run: () => {
      const view = getEditorView();
      if (!view) return;
      toggleSentenceSuggestions(view, "suggest");
    },
  });
  palette({
    id: "palette.ai-annotate-sentence",
    group: () => i18n.t(($) => $.shell.commandGroups.writingAi),
    label: () => i18n.t(($) => $.shell.commands.writingAi.annotateSentence.label),
    keywords: () => i18n.t(($) => $.shell.commands.writingAi.annotateSentence.keywords),
    icon: () => <MessageSquareQuote className="size-4" strokeWidth={1.75} />,
    order: 42,
    when: (ctx) => !!ctx.projectId && aiEnabled(),
    disabled: sentenceTrackDisabled,
    run: () => {
      const view = getEditorView();
      if (!view) return;
      toggleSentenceSuggestions(view, "annotate");
    },
  });
  palette({
    id: "palette.ai-toggle-agent",
    group: () => i18n.t(($) => $.shell.commandGroups.writingAi),
    label: () => i18n.t(($) => $.shell.commands.writingAi.toggleAgent.label),
    keywords: () => i18n.t(($) => $.shell.commands.writingAi.toggleAgent.keywords),
    icon: () => <PanelRight className="size-4" strokeWidth={1.75} />,
    order: 43,
    when: (ctx) => !!ctx.projectId && aiEnabled(),
    run: () => {
      const settings = useSettingsStore.getState();
      settings.setAssistantOpen(!settings.assistantOpen);
    },
  });

  palette({
    id: "palette.word-count",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.wordCount.label),
    icon: () => <Sigma className="size-4" />,
    order: 300,
    run: () => useSettingsStore.getState().setWordCountOpen(true),
  });
  palette({
    id: "palette.history",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.gitHistory.label),
    icon: () => <List className="size-4" />,
    order: 310,
    when: (ctx) => !!ctx.projectId,
    run: () => {
      const settings = useSettingsStore.getState();
      settings.setRailTab("source");
      settings.setShowTree(true);
      showSourceControlGraph();
    },
  });
  palette({
    id: "palette.checkpoints",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.checkpoints.label),
    icon: () => <ClockCheck className="size-4" />,
    order: 315,
    run: () => useSettingsStore.getState().openVersioning(),
  });
  palette({
    id: "palette.new-terminal",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.newTerminal.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.newTerminal.keywords)} ${ENGLISH_KEYWORDS.newTerminal}`,
    icon: () => <SquareTerminal className="size-4" />,
    keys: () => shortcutKey("newTerminal"),
    order: 318,
    when: (ctx) => !!ctx.projectId,
    run: () => openNewTerminal(),
  });
  palette({
    id: "palette.zotero-add-missing",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.zoteroAddMissing.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.zoteroAddMissing.keywords)} ${ENGLISH_KEYWORDS.zoteroAddMissing}`,
    icon: () => <LibraryBig className="size-4" />,
    order: 320,
    when: (ctx) => !!ctx.projectId && projectSupportsCitations(),
    run: openMissingCitations,
  });
  palette({
    id: "palette.zotero-update",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.zoteroUpdate.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.zoteroUpdate.keywords)} ${ENGLISH_KEYWORDS.zoteroUpdate}`,
    icon: () => <RefreshCw className="size-4" />,
    order: 320,
    when: (ctx) => !!ctx.projectId && projectSupportsCitations(),
    run: openZoteroUpdates,
  });
  palette({
    id: "palette.zotero-sync",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.zoteroSync.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.zoteroSync.keywords)} ${ENGLISH_KEYWORDS.zoteroSync}`,
    icon: () => <RefreshCw className="size-4" />,
    order: 320,
    run: () => {
      void useZoteroLibraryStore.getState().sync({ force: true });
    },
  });
  const cloudSyncNowDisabled = (): string | false => {
    const cloud = useCloudStore.getState();
    if (cloud.status === "revoked") {
      return i18n.t(($) => $.shell.commands.cloudSyncNow.unavailable.revoked);
    }
    if (cloud.status !== "connected" || !cloud.state) {
      return i18n.t(($) => $.shell.commands.cloudSyncNow.unavailable.notConnected);
    }
    if (!cloud.state.enabled) {
      return i18n.t(($) => $.shell.commands.cloudSyncNow.unavailable.paused);
    }
    if (cloud.syncing) {
      return i18n.t(($) => $.shell.commands.cloudSyncNow.unavailable.syncing);
    }
    return false;
  };
  palette({
    id: "palette.cloud-sync-now",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.cloudSyncNow.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.cloudSyncNow.keywords)} ${ENGLISH_KEYWORDS.cloudSyncNow}`,
    icon: () => <RefreshCw className="size-4" strokeWidth={1.75} />,
    order: 325,
    disabled: cloudSyncNowDisabled,
    run: () => {
      if (cloudSyncNowDisabled()) return;
      void useCloudStore.getState().syncNow(true);
    },
  });
  palette({
    id: "palette.latex-packages",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.latexPackages.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.latexPackages.keywords)} ${ENGLISH_KEYWORDS.latexPackages}`,
    icon: () => <Package className="size-4" />,
    order: 321,
    when: (ctx) => !!ctx.projectId && engineLoaded() && engine().source_format === "latex",
    run: openLatexPackages,
  });
  palette({
    id: "palette.bold",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.bold.label),
    icon: () => <Bold className="size-4" />,
    keys: () => builtInKey("bold"),
    order: 400,
    when: engineFormattingAvailable,
    run: () => runEngineFormatting("bold"),
  });
  palette({
    id: "palette.italic",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.italic.label),
    icon: () => <Italic className="size-4" />,
    keys: () => builtInKey("italic"),
    order: 410,
    when: engineFormattingAvailable,
    run: () => runEngineFormatting("italic"),
  });
  palette({
    id: "palette.section",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.section.label),
    icon: () => <Square className="size-4" />,
    order: 420,
    when: engineFormattingAvailable,
    run: () => runEngineFormatting("section"),
  });
  sourceEditing({
    id: "palette.insert-file-link",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.insertFileLink.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.insertFileLink.keywords)} ${ENGLISH_KEYWORDS.insertFileLink}`,
    icon: () => <Link className="size-4" />,
    order: 425,
    when: (ctx) => linkLanguageFor(ctx.activeDocumentPath) !== null,
    run: () => void import("@/features/file-links").then((links) => links.startFileLinkInsertion()),
  });
  palette({
    id: "palette.list",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.list.label),
    icon: () => <List className="size-4" />,
    order: 430,
    when: engineFormattingAvailable,
    run: () => runEngineFormatting("list"),
  });
  sourceEditing({
    id: "palette.figure",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.figure.label),
    icon: () => <ImageIcon className="size-4" />,
    order: 440,
    when: activeIsLatexSource,
    run: () => latexFigure(),
  });
  sourceEditing({
    id: "palette.table",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.table.label),
    icon: () => <Table className="size-4" />,
    order: 450,
    when: activeIsLatexSource,
    run: () => latexTable(),
  });
  sourceEditing({
    id: "palette.notation-table",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.notationTable.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.notationTable.keywords)} ${ENGLISH_KEYWORDS.notationTable}`,
    icon: () => <Sigma className="size-4" />,
    order: 455,
    when: activeIsLatexSource,
    run: () =>
      void import("@/features/notation-table").then(
        (module) => module.insertNotationTable(),
        (error: unknown) => logError("load notation table", error),
      ),
  });
  sourceEditing({
    id: "palette.equation",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.equation.label),
    icon: () => <Sigma className="size-4" />,
    order: 460,
    when: activeIsLatexSource,
    run: () => latexEquation(),
  });
  sourceEditing({
    id: "palette.label",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.label.label),
    icon: () => <Tag className="size-4" />,
    order: 470,
    when: activeIsLatexSource,
    run: () => latexLabel(),
  });

  sourceEditing({
    id: "palette.close-environment",
    group: () => i18n.t(($) => $.shell.commandGroups.editor),
    label: () => i18n.t(($) => $.shell.commands.closeEnvironment.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.closeEnvironment.keywords)} ${ENGLISH_KEYWORDS.closeEnvironment}`,
    icon: () => <Square className="size-4" />,
    order: 480,
    when: activeIsLatexSource,
    run: () => {
      const view = getEditorView();
      if (!view) return;
      const spec = closeEnvironmentAtCursor(view.state);
      if (!spec) return;
      view.dispatch(spec);
      view.focus();
    },
  });
  sourceEditing({
    id: "palette.surround-environment",
    group: () => i18n.t(($) => $.shell.commandGroups.editor),
    label: () => i18n.t(($) => $.shell.commands.surroundEnvironment.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.surroundEnvironment.keywords)} ${ENGLISH_KEYWORDS.surroundEnvironment}`,
    icon: () => <PenTool className="size-4" />,
    order: 490,
    when: activeIsLatexSource,
    run: () => {
      const view = getEditorView();
      if (!view) return;
      if (surroundSelectionWithEnvironment(view)) view.focus();
    },
  });
  sourceEditing({
    id: "palette.format-selection",
    group: () => i18n.t(($) => $.shell.commandGroups.editor),
    label: () => i18n.t(($) => $.shell.commands.formatSelection.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.formatSelection.keywords)} ${ENGLISH_KEYWORDS.formatSelection}`,
    icon: () => <AlignLeft className="size-4" />,
    order: 489,
    when: languageServiceFormattingAvailable,
    run: () => runLanguageServiceFormat("selection"),
  });
  for (const entry of EDITOR_COMMAND_PALETTE) {
    sourceEditing({
      id: `palette.editor-${entry.id}`,
      group: () => i18n.t(($) => $.shell.commandGroups.editor),
      label: () => i18n.t(($) => $.settings.shortcuts.editorKeys.labels[entry.id]),
      keywords: () =>
        `${i18n.t(($) => $.shell.commands.editorCommands.keywords[entry.id])} ${EDITOR_COMMAND_KEYWORDS[entry.id]}`,
      icon: () => <entry.icon className="size-4" />,
      keys: () => useEditorKeymapStore.getState().keys[entry.id],
      order: entry.order,
      run: () => {
        const view = getEditorView();
        if (!view) return;
        entry.run(view);
        view.focus();
      },
    });
  }
  palette({
    id: "palette.close-all-editor-tabs",
    group: () => i18n.t(($) => $.shell.commandGroups.editor),
    label: () => i18n.t(($) => $.shell.commands.closeAllEditorTabs.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.closeAllEditorTabs.keywords)} ${ENGLISH_KEYWORDS.closeAllEditorTabs}`,
    icon: () => <X className="size-4" />,
    order: 496,
    when: () => currentEditorTabs().length > 0,
    run: () => closeAllEditorTabs(),
  });
  palette({
    id: "palette.close-assistant-tabs",
    group: () => i18n.t(($) => $.shell.commandGroups.editor),
    label: () => i18n.t(($) => $.shell.commands.closeAssistantTabs.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.closeAssistantTabs.keywords)} ${ENGLISH_KEYWORDS.closeAssistantTabs}`,
    icon: () => <Sparkles className="size-4" />,
    order: 497,
    when: () => openAssistantTabs().length > 0,
    run: () => closeAssistantTabs(),
  });

  palette({
    id: "palette.theme",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: themeLabel,
    icon: themeIcon,
    order: 500,
    run: toggleTheme,
  });
  for (const [preference, Icon, order] of [
    ["system", Monitor, 501],
    ["light", Sun, 502],
    ["dark", Moon, 503],
  ] as const) {
    palette({
      id: `palette.theme-${preference}`,
      group: () => i18n.t(($) => $.shell.commandGroups.settings),
      label: APPEARANCE_LABEL[preference],
      keywords: () =>
        `${i18n.t(($) => $.shell.commands.appearance.keywords)} ${ENGLISH_KEYWORDS.appearance} ${preference}`,
      icon: () => <Icon className="size-4" />,
      order,
      run: () => requestThemePreference(preference),
    });
  }
  palette({
    id: "palette.vim",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () =>
      useSettingsStore.getState().vim
        ? i18n.t(($) => $.shell.commands.vim.disable)
        : i18n.t(($) => $.shell.commands.vim.enable),
    icon: () => <CommandIcon className="size-4" />,
    order: 510,
    run: () => useSettingsStore.getState().toggleVim(),
  });
  sourceEditing({
    id: "palette.fast-math",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () => i18n.t(($) => $.shell.commands.fastMath.label),
    keywords: () => `${i18n.t(($) => $.shell.commands.fastMath.keywords)} ${ENGLISH_KEYWORDS.fastMath}`,
    icon: () => <Zap className="size-4" />,
    order: 512,
    when: activeIsLatexSource,
    run: () => void toggleFastMath("latex"),
  });
  sourceEditing({
    id: "snippets.insert",
    group: () => i18n.t(($) => $.shell.commandGroups.insert),
    label: () => i18n.t(($) => $.shell.commands.insertSnippet.label),
    keywords: () => `${i18n.t(($) => $.shell.commands.insertSnippet.keywords)} ${ENGLISH_KEYWORDS.insertSnippet}`,
    icon: () => <Braces className="size-4" />,
    order: 405,
    run: () => useSettingsStore.getState().setSearchOpen(true, "/snippets "),
  });
  sourceEditing({
    id: "snippets.saveSelection",
    group: () => i18n.t(($) => $.shell.commandGroups.editor),
    label: () => i18n.t(($) => $.shell.commands.saveSnippet.label),
    keywords: () => `${i18n.t(($) => $.shell.commands.saveSnippet.keywords)} ${ENGLISH_KEYWORDS.saveSnippet}`,
    icon: () => <ClipboardPlus className="size-4" />,
    order: 496,
    when: canSaveSelection,
    run: () => {
      openSaveSnippet();
    },
  });
  palette({
    id: "palette.zen-mode",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () => i18n.t(($) => $.shell.commands.zenMode.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.zenMode.keywords)} ${ENGLISH_KEYWORDS.zenMode}`,
    icon: () => <Focus className="size-4" />,
    keys: () => shortcutKey("toggleZenMode"),
    order: 515,
    when: (ctx) => !!ctx.projectId,
    run: () => {
      toggleZenMode();
    },
  });
  palette({
    id: "palette.visual-settings",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () => i18n.t(($) => $.shell.commands.visualSettings.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.visualSettings.keywords)} ${ENGLISH_KEYWORDS.visualSettings}`,
    icon: () => <Type className="size-4" />,
    order: 516,
    run: () => useSettingsStore.getState().openSettingsAt("appearance", "visual"),
  });
  palette({
    id: "palette.toggle-preview",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () => i18n.t(($) => $.shell.commands.togglePreview.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.togglePreview.keywords)} ${ENGLISH_KEYWORDS.togglePreview}`,
    icon: () => {
      const Icon = LAYOUT_PRESET_ICONS["editor-preview"];
      return <Icon className="size-4" />;
    },
    keys: () => shortcutKey("togglePreview"),
    order: 516,
    when: (ctx) => !!ctx.projectId,
    run: () => {
      togglePreviewPane();
    },
  });
  for (const pane of MOVABLE_PANES) {
    for (const [side, Icon] of PANE_EDGE_ICONS) {
      palette({
        id: `palette.move-${pane}-to-${side}`,
        group: () => i18n.t(($) => $.shell.commandGroups.settings),
        label: () =>
          i18n.t(($) => $.shell.commands.movePaneToEdge[side], {
            pane: i18n.t(($) => $.shell.commands.paneNames[pane]),
          }),
        keywords: () =>
          `${i18n.t(($) => $.shell.commands.movePaneToEdge.keywords)} ${ENGLISH_KEYWORDS.movePaneToEdge} ${pane}`,
        icon: () => <Icon className="size-4" />,
        order: 516,
        when: (ctx) => !!ctx.projectId && paneMovesToEdge(pane, side),
        run: () => movePaneToEdge(pane, side),
      });
    }
  }
  palette({
    id: "palette.swap-editor-preview",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () => i18n.t(($) => $.shell.commands.swapEditorPreview.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.swapEditorPreview.keywords)} ${ENGLISH_KEYWORDS.swapEditorPreview}`,
    icon: () => <ArrowLeftRight className="size-4" />,
    order: 516,
    when: (ctx) => !!ctx.projectId,
    run: () => swapEditorAndPreview(),
  });
  palette({
    id: "palette.reset-pane-layout",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () => i18n.t(($) => $.shell.commands.resetPaneLayout.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.resetPaneLayout.keywords)} ${ENGLISH_KEYWORDS.resetPaneLayout}`,
    icon: () => <RotateCcw className="size-4" />,
    order: 516,
    when: (ctx) => !!ctx.projectId && !paneLayoutIsDefault(),
    run: () => resetPaneLayout(),
  });
  palette({
    id: "palette.save-layout",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () => i18n.t(($) => $.shell.commands.saveLayout.label),
    keywords: () => `${i18n.t(($) => $.shell.commands.saveLayout.keywords)} ${ENGLISH_KEYWORDS.saveLayout}`,
    icon: () => <Save className="size-4" />,
    order: 516,
    when: (ctx) => !!ctx.projectId,
    run: () => useSavedLayoutsStore.getState().startNaming(null),
  });
  for (let slot = 0; slot < SAVED_LAYOUT_LIMIT; slot += 1) {
    const saved = () => useSavedLayoutsStore.getState().layouts[slot];
    palette({
      id: `palette.saved-layout-${slot}`,
      group: () => i18n.t(($) => $.shell.commandGroups.settings),
      label: () => i18n.t(($) => $.shell.commands.applySavedLayout.label, { name: saved()?.name ?? "" }),
      keywords: () =>
        `${i18n.t(($) => $.shell.commands.applySavedLayout.keywords)} ${ENGLISH_KEYWORDS.applySavedLayout}`,
      icon: () => {
        const layout = saved();
        const Fallback = LAYOUT_PRESET_ICONS["editor-preview"];
        return layout ? (
          <SavedLayoutIcon tree={layout.tree} flags={layout.flags} className="size-4" />
        ) : (
          <Fallback className="size-4" />
        );
      },
      order: 516,
      when: (ctx) => !!ctx.projectId && saved() !== undefined,
      run: () => {
        const layout = saved();
        if (layout) useSavedLayoutsStore.getState().apply(layout.id);
      },
    });
  }
  for (const [id, direction, Icon, order] of [
    ["zoomIn", 1, ZoomIn, 517],
    ["zoomOut", -1, ZoomOut, 518],
    ["resetZoom", 0, RotateCcw, 519],
  ] as const) {
    palette({
      id: `palette.${id}`,
      group: () => i18n.t(($) => $.shell.commandGroups.settings),
      label: () => i18n.t(($) => $.shell.commands[id].label),
      keywords: () => `${i18n.t(($) => $.shell.commands[id].keywords)} ${ENGLISH_KEYWORDS[id]}`,
      icon: () => <Icon className="size-4" />,
      keys: () => shortcutKey(id),
      order,
      run: () => zoomApp(direction),
    });
  }
  palette({
    id: "palette.spellcheck",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () =>
      useSettingsStore.getState().spellcheck
        ? i18n.t(($) => $.shell.commands.spellcheck.disable)
        : i18n.t(($) => $.shell.commands.spellcheck.enable),
    icon: () => <Sigma className="size-4" />,
    order: 520,
    run: () => useSettingsStore.getState().toggleSpellcheck(),
  });
  palette({
    id: "palette.cloud-sync-settings",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () => i18n.t(($) => $.shell.commands.cloudSyncSettings.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.cloudSyncSettings.keywords)} ${ENGLISH_KEYWORDS.cloudSyncSettings}`,
    icon: () => <Cloud className="size-4" strokeWidth={1.75} />,
    order: 525,
    run: () => openCloudSyncSettings(),
  });
  palette({
    id: "palette.offline",
    group: () => i18n.t(($) => $.shell.commandGroups.settings),
    label: () =>
      useSettingsStore.getState().offline
        ? i18n.t(($) => $.shell.commands.offline.online)
        : i18n.t(($) => $.shell.commands.offline.offline),
    icon: () => <Zap className="size-4" />,
    order: 530,
    run: () => {
      const s = useSettingsStore.getState();
      s.setOffline(!s.offline);
    },
  });
}
