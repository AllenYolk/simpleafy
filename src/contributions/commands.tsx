import {
  AlignLeft,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Asterisk,
  Bold,
  BookPlus,
  CaseLower,
  CaseSensitive,
  CaseUpper,
  Command as CommandIcon,
  CopyPlus,
  Code,
  Crosshair,
  Divide,
  Download,
  Eraser,
  Focus,
  FileJson,
  AppWindow,
  FolderOpen,
  FolderPlus,
  Hash,
  Image as ImageIcon,
  Italic,
  LibraryBig,
  Link,
  List,
  MessageSquareCode,
  Monitor,
  NotebookPen,
  Moon,
  Package,
  Pencil,
  PenTool,
  Play,
  Plus,
  Quote,
  RefreshCw,
  RotateCcw,
  Rows3,
  Save,
  ScanSearch,
  SearchCode,
  Settings,
  Sigma,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquareTerminal,
  Strikethrough,
  Sun,
  Table,
  Tag,
  ToolCase,
  Trash2,
  Type,
  Underline,
  X,
  Zap,
  Braces,
  ClipboardPlus,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { ClockCheck } from "@/components/icons/ClockCheck";
import { registerCommand, type AppContext } from "@oleafly/registry";
import type { Editor, TiptapEditorHTMLElement } from "@tiptap/core";
import { getWysiwygEditor, isWysiwygActive } from "@/components/editor/wysiwyg/controller";
import type { MarkdownTarget } from "@/components/editor/markdown-model";
import { collabRichTextLock } from "@/lib/collab-live-bridge";
import { projectCovered } from "@/lib/project-covered";
import { activeFileReadOnly } from "@/lib/read-only-files";
import { linkLanguageFor } from "@/lib/file-links";
import { i18n } from "@/i18n";
import { useSettingsStore } from "@/store/settings";
import { useCompileStore } from "@/store/compile";
import { useTypstDocumentPanelStore } from "@/store/typst-document-panels";
import { useCitationStore } from "@/store/citation";
import { openMissingCitations, openZoteroUpdates } from "@/features/zotero-actions";
import { useZoteroLibraryStore } from "@/store/zotero-library";
import { clearBuildCache, quickCaptureOpen } from "@/lib/tauri";
import { isTauri } from "@tauri-apps/api/core";
import { getEditorView, insertAtCursor, wrapSelection } from "@/components/editor/cm/controller";
import { runMarkdownFormatting } from "@/components/editor/markdown-keymap";
import {
  closeEnvironmentAtCursor,
  deleteLineCommand,
  duplicateSelection,
  lowercaseSelection,
  surroundSelectionWithEnvironment,
  titleCaseSelection,
  uppercaseSelection,
} from "@oleafly/editor";
import { handoffToAssistant } from "@/features/assistant-handoff";
import { toggleFastMath } from "@/features/snippets/fast-math";
import { canSaveSelection, openSaveSnippet } from "@/features/snippets/save-dialog";
import { forwardFromCursor } from "@/features/synctex";
import { exportCurrentPdf } from "@/features/export";
import { useFilesStore } from "@/store/files";
import {
  closeAllEditorTabs,
  closeAssistantTabs,
  currentEditorTabs,
  openAssistantTabs,
} from "@/components/editor/editor-tabs";
import { useDocumentCitationUiStore } from "@/store/document-citation-ui";
import { openNewTerminal } from "@/lib/terminal-open";
import { runCiteOleaflyAction } from "@/features/cite-oleafly";
import { requestThemePreference } from "@/lib/theme";
import { showSourceControlGraph } from "@/lib/source-control-events";
import {
  engineSyncsPath,
  formattingForPath,
  formattingProfileForPath,
  pathUsesEngineSource,
  sourceLanguageForPath,
  supportsFigureTools,
  type EngineFormattingAction,
} from "@/lib/document-engine";
import { findReferences, goToDefinition, startRename } from "@/lib/index/nav";
import {
  addTypstLabel,
  insertTypstAlignedMath,
  insertTypstDisplayMath,
  insertTypstFigure,
  insertTypstFootnote,
  insertTypstFraction,
  insertTypstLink,
  insertTypstMath,
  insertTypstNumberedEquation,
  insertTypstQuote,
  insertTypstRawInline,
  insertTypstReference,
  insertTypstStrikethrough,
  insertTypstTable,
  insertTypstUnderline,
  toggleTypstComment,
  typstLanguageServiceOffers,
} from "@/components/editor/typst-commands";
import {
  TOOL_DEFINITIONS,
  toolDescription,
  toolName,
  toolTags,
  type ToolDefinition,
} from "@/lib/tool-catalog";
import {
  openDiagramComposerChooser,
  openHomePage,
  openNotes,
  openTool,
  openToolsGallery,
} from "@/features/open-tool";
import { openFolderInNewWindow, openFolderWithPicker, openNewWindow } from "@/features/open-folder";
import { logError } from "@/lib/log";
import { openTypstPackages } from "@/components/typst-packages/open";
import { openLatexPackages } from "@/components/packages/open";
import { useChapterImportStore } from "@/store/chapter-import";
import { shortcutKey } from "@/store/shortcuts";
import { useEditorKeymapStore } from "@/store/editor-keymap";
import { builtInKey } from "@/lib/built-in-keys";
import { toggleZenMode } from "@/lib/zen-mode";
import { togglePreviewPane } from "@/lib/compile-preview";
import {
  PANES,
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
const activeUsesEngineSource = () => {
  const files = useFilesStore.getState();
  return pathUsesEngineSource(files.engine, files.activePath);
};
const activeSourceLanguage = () =>
  engineLoaded() ? sourceLanguageForPath(useFilesStore.getState().activePath) : null;
const activeIsLatexSource = () => activeSourceLanguage() === "latex";
const activeIsTypstSource = () => activeSourceLanguage() === "typst";
const activeIsLatexOrTypstSource = () => activeIsLatexSource() || activeIsTypstSource();
const projectSupportsCitations = () => engineLoaded() && engine().capabilities.features.includes("citations");
const supportsCitations = () => projectSupportsCitations() && activeUsesEngineSource();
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
const noteWritable = (editor: Editor) => !editor.isDestroyed && editor.isEditable && shown(editor.view.dom);
const noteEditorInFocus = (): Editor | null => {
  const dom = focusedOutsidePalette()?.closest<TiptapEditorHTMLElement>(".ProseMirror");
  if (!dom?.editor) return null;
  return noteWritable(dom.editor) ? dom.editor : null;
};
const projectEditorShown = () => !projectCovered() && !dialogInFront() && (isWysiwygActive() || getEditorView() !== null);
const sourceEditorShown = () => projectEditorShown() && !isWysiwygActive();
const projectFormattingAvailable = () => projectEditorShown() && engineLoaded() && activeFormattingProfile() !== "none";
export const engineFormattingAvailable = () => noteEditorInFocus() !== null || projectFormattingAvailable();
const VISUAL_FORMATTING: Readonly<Record<EngineFormattingAction, (target: MarkdownTarget) => void>> = {
  bold: (target) => target.bold(),
  italic: (target) => target.italic(),
  section: (target) => target.heading(1),
  list: (target) => target.bullet(),
};
const visualWritable = (editor: Editor) =>
  !editor.isDestroyed &&
  editor.isEditable &&
  getWysiwygEditor() === editor &&
  projectEditorShown() &&
  !activeFileReadOnly() &&
  collabRichTextLock(useFilesStore.getState().projectId) === null;
const runRichTextFormatting = (editor: Editor, writable: (editor: Editor) => boolean, action: EngineFormattingAction) => {
  if (!writable(editor)) return;
  void import("@/components/editor/markdown-model").then(({ visualTarget }) => {
    if (writable(editor)) VISUAL_FORMATTING[action](visualTarget(editor));
  });
};
export const runEngineFormatting = (action: EngineFormattingAction) => {
  const note = noteEditorInFocus();
  if (note) {
    runRichTextFormatting(note, noteWritable, action);
    return;
  }
  if (!projectFormattingAvailable()) return;
  if (activeFormattingProfile() === "markdown") {
    const visual = getWysiwygEditor();
    if (isWysiwygActive() && visual) runRichTextFormatting(visual, visualWritable, action);
    else runMarkdownFormatting(getEditorView(), action);
    return;
  }
  const formatting = formattingForPath(engine(), engineLoaded(), useFilesStore.getState().activePath, action);
  if (!formatting) return;
  if (formatting.kind === "wrap") wrapSelection(formatting.before, formatting.after);
  else insertAtCursor(formatting.text);
};

const toggleTheme = () => window.dispatchEvent(new CustomEvent("oleafly:toggle-theme"));
const openNewProject = () => useSettingsStore.getState().setNewProjectOpen(true);
const ENGLISH_KEYWORDS = {
  createProject: "new project create template gallery",
  theme: "theme dark light appearance mode",
  generateFigure: "figure diagram draw tikz cetz fletcher typst plot chart illustration",
  diagramComposer: "diagram figure tikz composer draw canvas",
  notes: "notes notebook knowledge ideas research journal",
  tools: "tools latex pdf equation bibtex table lab search deadlines gallery",
  settings: "settings preferences options",
  clearCache: "clear build cache clean rebuild stale reset aux",
  newTerminal: "terminal shell console new",
  documentCitationScan: "citations literature scan document paragraph references find",
  citeOleafly: "citation bibtex bibliography acknowledge oleafly",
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
  formatDocument: "format tidy indent typstyle typst",
  formatSelection: "format selection tidy indent typstyle typst",
  typstPackages: "typst universe packages import library browse vendor",
  latexPackages: "latex ctan packages usepackage preamble install tlmgr browse",
  addChapterFromProject: "thesis chapter paper import merge copy project word docx",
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
const TOOL_COMMAND_ICON_COLOR: Record<ToolDefinition["tone"], string> = {
  rose: "text-rose-600 dark:text-rose-300",
  violet: "text-violet-600 dark:text-violet-300",
  emerald: "text-emerald-600 dark:text-emerald-300",
  cyan: "text-cyan-600 dark:text-cyan-300",
  blue: "text-blue-600 dark:text-blue-300",
  sky: "text-sky-600 dark:text-sky-300",
  amber: "text-amber-600 dark:text-amber-300",
};

type CommandFilesState = ReturnType<typeof useFilesStore.getState>;

function selectedEditorText(): string | undefined {
  const view = getEditorView();
  if (!view) return undefined;
  const sel = view.state.selection.main;
  if (sel.from === sel.to) return undefined;
  return view.state.sliceDoc(sel.from, sel.to).trim() || undefined;
}

function documentScanSource(files: CommandFilesState): string | undefined {
  const selected = selectedEditorText();
  if (selected) return selected;
  const active = files.activePath;
  if (active && /\.tex$/i.test(active)) {
    const content = files.files[active]?.content?.trim();
    if (content) return content;
  }
  if (files.mainDoc) {
    const content = files.files[files.mainDoc]?.content?.trim();
    if (content) return content;
  }
  return undefined;
}

function documentScanBibOverride(files: CommandFilesState): string | null {
  return (
    files.tree
      .filter((entry) => !entry.is_dir && entry.path.endsWith(".bib"))
      .map((entry) => files.files[entry.path]?.content ?? "")
      .filter(Boolean)
      .join("\n\n") || null
  );
}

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

const TYPST_NAVIGATION_KEYWORDS = {
  goToDefinition: "definition jump symbol navigate typst",
  findReferences: "references usages symbol typst",
  renameSymbol: "rename symbol refactor typst",
  toggleComment: "comment uncomment line block typst",
} as const;

const DOCUMENT_SETTINGS_KEYWORDS =
  "documentclass geometry babel polyglossia fontspec setspace secnumdepth numberwithin yaml frontmatter pandoc mainfont variants";

function runWithEditorView(action: (view: NonNullable<ReturnType<typeof getEditorView>>) => unknown) {
  const view = getEditorView();
  if (view) action(view);
}

function registerTypstPaletteCommands(palette: PaletteRegistrar, editing: PaletteRegistrar) {
  const insertGroup = () => i18n.t(($) => $.shell.commandGroups.insert);
  const editorGroup = () => i18n.t(($) => $.shell.commandGroups.editor);
  const insertions = [
    ["underline", () => i18n.t(($) => $.shell.commands.underline.label), Underline, 411, insertTypstUnderline],
    ["strikethrough", () => i18n.t(($) => $.shell.commands.strikethrough.label), Strikethrough, 412, insertTypstStrikethrough],
    ["inline-code", () => i18n.t(($) => $.shell.commands.inlineCode.label), Code, 413, insertTypstRawInline],
    ["link", () => i18n.t(($) => $.shell.commands.link.label), Link, 414, insertTypstLink],
    ["footnote", () => i18n.t(($) => $.shell.commands.footnote.label), Asterisk, 435, insertTypstFootnote],
    ["quote", () => i18n.t(($) => $.shell.commands.quote.label), Quote, 436, insertTypstQuote],
    ["inline-math", () => i18n.t(($) => $.shell.commands.inlineMath.label), Sigma, 461, insertTypstMath],
    [
      "numbered-equation",
      () => i18n.t(($) => $.shell.commands.numberedEquation.label),
      Hash,
      462,
      () => void insertTypstNumberedEquation(),
    ],
    ["aligned-equations", () => i18n.t(($) => $.shell.commands.alignedEquations.label), Rows3, 463, insertTypstAlignedMath],
    ["fraction", () => i18n.t(($) => $.shell.commands.fraction.label), Divide, 464, insertTypstFraction],
    ["cross-reference", () => i18n.t(($) => $.shell.commands.crossReference.label), Tag, 471, insertTypstReference],
  ] as const;
  for (const [id, label, Icon, order, run] of insertions) {
    editing({
      id: `palette.typst-${id}`,
      group: insertGroup,
      label,
      icon: () => <Icon className="size-4" />,
      order,
      when: activeIsTypstSource,
      run,
    });
  }
  const insightsProject = () => {
    if (!engineLoaded()) return false;
    const format = engine().source_format;
    if (format === "latex") {
      const kind = useFilesStore.getState().projectKind;
      return kind !== "diagram" && kind !== "image";
    }
    return format === "typst" || format === "markdown";
  };
  palette({
    id: "palette.document-insights",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.typstInsights.label),
    keywords: () => i18n.t(($) => $.shell.commands.typstInsights.keywords),
    icon: () => <ScanSearch className="size-4" />,
    order: 296,
    when: insightsProject,
    run: () => useTypstDocumentPanelStore.getState().openPanel("insights"),
  });
  palette({
    id: "palette.document-settings",
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.typstDocumentSettings.label),
    keywords: () => `${i18n.t(($) => $.shell.commands.typstDocumentSettings.keywords)} ${DOCUMENT_SETTINGS_KEYWORDS}`,
    icon: () => <SlidersHorizontal className="size-4" />,
    order: 297,
    when: insightsProject,
    run: () => useTypstDocumentPanelStore.getState().openPanel("settings"),
  });
  const navigation = [
    {
      id: "go-to-definition",
      feature: "definition",
      label: () => i18n.t(($) => $.shell.commands.goToDefinition.label),
      keywords: () =>
        `${i18n.t(($) => $.shell.commands.goToDefinition.keywords)} ${TYPST_NAVIGATION_KEYWORDS.goToDefinition}`,
      icon: ArrowRightToLine,
      keyId: "goToDefinition",
      order: 482,
      run: goToDefinition,
    },
    {
      id: "find-references",
      feature: "references",
      label: () => i18n.t(($) => $.shell.commands.findReferences.label),
      keywords: () =>
        `${i18n.t(($) => $.shell.commands.findReferences.keywords)} ${TYPST_NAVIGATION_KEYWORDS.findReferences}`,
      icon: SearchCode,
      keyId: "findReferences",
      order: 483,
      run: findReferences,
    },
    {
      id: "rename-symbol",
      feature: "rename",
      label: () => i18n.t(($) => $.shell.commands.renameSymbol.label),
      keywords: () =>
        `${i18n.t(($) => $.shell.commands.renameSymbol.keywords)} ${TYPST_NAVIGATION_KEYWORDS.renameSymbol}`,
      icon: Pencil,
      keyId: "renameSymbol",
      order: 484,
      run: startRename,
    },
  ] as const;
  for (const entry of navigation) {
    editing({
      id: `palette.typst-${entry.id}`,
      group: editorGroup,
      label: entry.label,
      keywords: entry.keywords,
      icon: () => <entry.icon className="size-4" />,
      keys: () => builtInKey(entry.keyId),
      order: entry.order,
      when: () => activeIsTypstSource() && typstLanguageServiceOffers(entry.feature),
      run: () => runWithEditorView(entry.run),
    });
  }
  editing({
    id: "palette.typst-toggle-comment",
    group: editorGroup,
    label: () => i18n.t(($) => $.shell.commands.toggleComment.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.toggleComment.keywords)} ${TYPST_NAVIGATION_KEYWORDS.toggleComment}`,
    icon: () => <MessageSquareCode className="size-4" />,
    keys: () => useEditorKeymapStore.getState().keys.toggleComment,
    order: 485,
    when: activeIsTypstSource,
    run: toggleTypstComment,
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
    when: (ctx) => !!ctx.projectId && supportsFigureTools(engine(), engineLoaded()),
    run: () => {
      useSettingsStore.getState().setAssistantOpen(true);
      handoffToAssistant("Draw a figure of ");
    },
  });
  registerCommand({
    id: "omnibar.diagram-composer",
    surfaces: ["omnibar", "palette"],
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.diagramComposer.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.diagramComposer.keywords)} ${ENGLISH_KEYWORDS.diagramComposer}`,
    slash: ["diagram-composer", "diagram"],
    hint: "/diagram-composer",
    icon: () => <PenTool className="size-4" />,
    order: 20,
    run: () => openDiagramComposerChooser(),
  });
  registerCommand({
    id: "omnibar.notes",
    surfaces: ["omnibar", "palette"],
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.notes.label),
    keywords: () => `${i18n.t(($) => $.shell.commands.notes.keywords)} ${ENGLISH_KEYWORDS.notes}`,
    icon: () => <NotebookPen className="size-4" />,
    order: 21,
    when: () => false === true,
    run: () => void openNotes(),
  });
  registerCommand({
    id: "omnibar.notes-quick-capture",
    surfaces: ["omnibar", "palette"],
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.notesQuickCapture.label),
    keywords: () => `${i18n.t(($) => $.shell.commands.notesQuickCapture.keywords)} quick capture jot inbox`,
    icon: () => <NotebookPen className="size-4" />,
    keys: () => shortcutKey("notesQuickCapture"),
    order: 22,
    when: () => isTauri() && false === true,
    run: () => void quickCaptureOpen().catch((error: unknown) => logError("open quick capture", error)),
  });
  registerCommand({
    id: "omnibar.tools",
    surfaces: ["omnibar", "palette"],
    group: () => i18n.t(($) => $.shell.commandGroups.tools),
    label: () => i18n.t(($) => $.shell.commands.tools.label),
    keywords: () =>
      `${i18n.t(($) => $.shell.commands.tools.keywords)} ${ENGLISH_KEYWORDS.tools}`,
    slash: ["tools"],
    hint: "/tools",
    icon: () => <ToolCase className="size-4" />,
    order: 290,
    when: (ctx) => ctx.latexToolsEnabled === true,
    run: () => void openToolsGallery(),
  });
  TOOL_DEFINITIONS.forEach((tool, index) => {
    registerCommand({
      id: `tool.${tool.id}`,
      surfaces: ["omnibar", "palette"],
      group: () => i18n.t(($) => $.shell.commandGroups.tools),
      label: () => i18n.t(($) => $.shell.commands.openTool, { name: toolName(tool.id) }),
      keywords: () =>
        `${toolName(tool.id)} ${toolDescription(tool.id)} ${toolTags(tool.id).join(" ")} ${tool.slash.join(" ")}`,
      slash: tool.slash,
      hint: `/${tool.slash[0]}`,
      icon: () => (
        <tool.icon
          className={`size-4 ${TOOL_COMMAND_ICON_COLOR[tool.tone]}`}
        />
      ),
      order: 330 + index,
      when: (ctx) => ctx.latexToolsEnabled === true,
      run: () => void openTool(tool),
    });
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
  const editing = onEditor(palette, projectEditorShown);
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
  const projectNotesShown = (ctx: AppContext) =>
    !!ctx.projectId && ctx.projectKind !== "note" && false;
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
