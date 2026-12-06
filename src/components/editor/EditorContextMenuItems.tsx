import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { EditorView } from "@codemirror/view";
import {
  ArrowDownUp,
  ArrowRight,
  ArrowRightToLine,
  Asterisk,
  Bold,
  Braces,
  ClipboardPaste,
  Code,
  Copy,
  Divide,
  FileDown,
  FilePen,
  Heading,
  Image,
  Italic,
  List,
  type LucideIcon,
  MessageSquarePlus,
  Pencil,
  Plus,
  Quote,
  Rows3,
  Scissors,
  SearchCode,
  Sigma,
  Sparkles,
  SpellCheck,
  Table,
  Tag,
  TextSelect,
  Type,
  Underline,
} from "lucide-react";
import { builtInKey } from "@/lib/built-in-keys";
import { useShortcutKey } from "@/store/shortcuts";
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import { getEditorView } from "./cm/controller";
import { openInlineEdit } from "./cm/inline-ai/openSession";
import { copySelection, cutSelection, hasSelectedText, pasteClipboard, selectAllText } from "./clipboard-commands";
import {
  explainMissingAnalysis,
  findReferences,
  goToDefinition,
  showLookupResult,
  startRename,
} from "@/lib/index/nav";
import { useFileRename } from "@/lib/file-references/rename-trigger";
import { goToSyncTex } from "@/features/synctex";
import { engineSyncsPath, sourceLanguageForPath } from "@/lib/document-engine";
import { saveEquationAsPng, saveEquationAsSvg } from "@/features/equation-export";
import { openSaveSnippet } from "@/features/snippets/save-dialog";
import { useTableImportStore } from "@/store/table-import";
import { useStyleRuleDialogStore } from "@/store/style-rule-dialog";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import {
  HEADING_LEVELS,
  insertAlign,
  insertBlockquote,
  insertBold,
  insertCode,
  insertEnumerate,
  insertEquation,
  insertFigure,
  insertFootnote,
  insertFraction,
  insertHeading,
  insertItalic,
  insertItemize,
  insertLabel,
  insertRef,
  insertTable,
  insertUnderline,
} from "@/components/editor/latex-commands";

function withView(action: (view: EditorView) => unknown) {
  const view = getEditorView();
  if (view) void action(view);
}

function RenameFileMenuItem({ separator = false }: Readonly<{ separator?: boolean }>) {
  const { t } = useTranslation(["common", "editor"]);
  const fileRename = useFileRename();
  const view = getEditorView();
  if (!fileRename || !view || !fileRename.pathReferenceUnderCursor(view)) return null;
  return (
    <>
      <ContextMenuItem keys={builtInKey("renameSymbol")}
        data-testid="context-rename-file"
        onClick={() => {
          const current = getEditorView();
          if (current) fileRename.startFileRenameAtCursor(current);
        }}
      >
        <FilePen className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.renameFile)}
      </ContextMenuItem>
      {separator && <ContextMenuSeparator />}
    </>
  );
}

function CommentMenuEntry() {
  const { t } = useTranslation(["collab"]);
  const target = undefined;
  return (
    <ContextMenuItem keys={builtInKey("addComment")}
      data-testid="context-comment"
      disabled={!target}
      onClick={() => undefined}
    >
      <MessageSquarePlus className="mr-2 size-4" /> {t(($) => $.collab.comments.add)}
    </ContextMenuItem>
  );
}

function CommentMenuItem() {
  const ready = false;
  const canCompose = false;
  return ready && canCompose ? <CommentMenuEntry /> : null;
}

function ClipboardMenuItems() {
  const { t } = useTranslation(["common", "editor"]);
  const view = getEditorView();
  const selected = view !== null && hasSelectedText(view.state);
  const readOnly = !view || view.state.readOnly;
  return (
    <>
      <ContextMenuItem keys={builtInKey("cut")} disabled={!selected || readOnly} onClick={() => withView(cutSelection)}>
        <Scissors className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.cut)}
      </ContextMenuItem>
      <ContextMenuItem keys={builtInKey("copy")} disabled={!selected} onClick={() => withView(copySelection)}>
        <Copy className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.copy)}
      </ContextMenuItem>
      <ContextMenuItem keys={builtInKey("paste")} disabled={readOnly} onClick={() => withView(pasteClipboard)}>
        <ClipboardPaste className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.paste)}
      </ContextMenuItem>
      <ContextMenuItem keys={builtInKey("selectAll")} disabled={!view} onClick={() => withView(selectAllText)}>
        <TextSelect className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.selectAll)}
      </ContextMenuItem>
    </>
  );
}

function EditMenuItems() {
  const { t } = useTranslation(["common", "editor", "shell"]);
  const view = getEditorView();
  const selected = view !== null && hasSelectedText(view.state);
  return (
    <>
      <ContextMenuItem keys={builtInKey("askAiEditSelection")} onClick={() => withView(openInlineEdit)}>
        <Sparkles className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.askAi)}
      </ContextMenuItem>
      <ContextMenuItem data-testid="context-save-snippet" disabled={!selected} onClick={() => openSaveSnippet()}>
        <Braces className="mr-2 size-4" /> {t(($) => $.shell.snippets.saveAsSnippet)}
      </ContextMenuItem>
      <CommentMenuItem />
      <ContextMenuSeparator />
      <ClipboardMenuItems />
      <ContextMenuSeparator />
    </>
  );
}

function Submenu({
  icon: Icon,
  label,
  className = "w-56",
  children,
}: Readonly<{ icon: LucideIcon; label: string; className?: string; children: ReactNode }>) {
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <Icon className="mr-2 size-4" /> {label}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className={className}>{children}</ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function ImportExportSubmenu({ children }: Readonly<{ children?: ReactNode }>) {
  const { t } = useTranslation(["common", "editor"]);
  const setTableImportOpen = useTableImportStore((state) => state.setOpen);
  return (
    <Submenu icon={ArrowDownUp} label={t(($) => $.editor.contextMenu.importExport)} className="w-64">
      <ContextMenuItem onClick={() => setTableImportOpen(true)} data-testid="context-table-from-file">
        <Table className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.tableFromFile)}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => void saveEquationAsSvg()} data-testid="context-export-equation-svg">
        <FileDown className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.equationAsSvg)}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => void saveEquationAsPng()} data-testid="context-export-equation-png">
        <FileDown className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.equationAsPng)}
      </ContextMenuItem>
      {children}
    </Submenu>
  );
}

function LatexNavigationItems({ pdfSync }: Readonly<{ pdfSync: boolean }>) {
  const { t } = useTranslation(["common", "editor"]);
  const forwardSyncKey = useShortcutKey("forwardSync");
  return (
    <>
      {pdfSync && (
        <ContextMenuItem keys={forwardSyncKey} onClick={goToSyncTex}>
          <ArrowRight className="mr-2 size-4" /> {t(($) => $.editor.toolbar.goToPdf)}
        </ContextMenuItem>
      )}
      <ContextMenuItem keys={builtInKey("goToDefinition")}
        onClick={() => {
          const view = getEditorView();
          if (view && !goToDefinition(view)) {
            showLookupResult(t(($) => $.editor.contextMenu.noIndexedSymbol));
          }
        }}
      >
        <ArrowRightToLine className="mr-2 size-4" /> {t(($) => $.editor.toolbar.goToDefinition)}
      </ContextMenuItem>
      <ContextMenuItem keys={builtInKey("findReferences")}
        onClick={() => {
          const view = getEditorView();
          if (view && !findReferences(view)) {
            showLookupResult(t(($) => $.editor.contextMenu.noIndexedSymbol));
          }
        }}
      >
        <SearchCode className="mr-2 size-4" /> {t(($) => $.editor.toolbar.findReferences)}
      </ContextMenuItem>
      <ContextMenuItem keys={builtInKey("renameSymbol")}
        onClick={() => {
          const view = getEditorView();
          if (!view || startRename(view)) return;
          if (useIndexStore.getState().index) {
            showLookupResult(t(($) => $.editor.contextMenu.noRenamableSymbol));
          } else {
            explainMissingAnalysis(view.state.doc.toString());
          }
        }}
      >
        <Pencil className="mr-2 size-4" /> {t(($) => $.editor.toolbar.renameSymbol)}
      </ContextMenuItem>
      <RenameFileMenuItem />
      <ContextMenuSeparator />
    </>
  );
}

function openStyleRuleFromSelection() {
  const view = getEditorView();
  const selection = view?.state.selection.main;
  const selected = view && selection && !selection.empty ? view.state.sliceDoc(selection.from, selection.to) : "";
  useStyleRuleDialogStore.getState().show(selected.split("\n")[0].slice(0, 200));
}

function LatexMenuItems({ pdfSync }: Readonly<{ pdfSync: boolean }>) {
  const { t } = useTranslation(["common", "editor"]);
  return (
    <>
      <LatexNavigationItems pdfSync={pdfSync} />
      <Submenu icon={Type} label={t(($) => $.editor.contextMenu.format)}>
        <ContextMenuItem keys={builtInKey("bold")} onClick={insertBold}>
          <Bold className="mr-2 size-4" /> {t(($) => $.editor.toolbar.bold)}
        </ContextMenuItem>
        <ContextMenuItem keys={builtInKey("italic")} onClick={insertItalic}>
          <Italic className="mr-2 size-4" /> {t(($) => $.editor.toolbar.italic)}
        </ContextMenuItem>
        <ContextMenuItem onClick={insertUnderline}>
          <Underline className="mr-2 size-4" /> {t(($) => $.editor.toolbar.underline)}
        </ContextMenuItem>
        <ContextMenuItem onClick={insertCode}>
          <Code className="mr-2 size-4" /> {t(($) => $.editor.toolbar.inlineCode)}
        </ContextMenuItem>
      </Submenu>
      <Submenu icon={Plus} label={t(($) => $.editor.contextMenu.insert)}>
        <Submenu icon={Heading} label={t(($) => $.editor.toolbar.heading)} className="w-44">
          {HEADING_LEVELS.map((level) => (
            <ContextMenuItem key={level.hLabel} onClick={() => insertHeading(level)}>
              {level.label()}
            </ContextMenuItem>
          ))}
        </Submenu>
        <Submenu icon={List} label={t(($) => $.editor.toolbar.list)} className="w-44">
          <ContextMenuItem onClick={insertItemize}>{t(($) => $.editor.contextMenu.itemize)}</ContextMenuItem>
          <ContextMenuItem onClick={insertEnumerate}>{t(($) => $.editor.contextMenu.enumerate)}</ContextMenuItem>
        </Submenu>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={insertFigure}>
          <Image className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.figure)}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => insertTable(3, 3)}>
          <Table className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.table)}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={insertEquation}>
          <Sigma className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.equation)}
        </ContextMenuItem>
        <ContextMenuItem onClick={insertAlign}>
          <Rows3 className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.align)}
        </ContextMenuItem>
        <ContextMenuItem onClick={insertFraction}>
          <Divide className="mr-2 size-4" /> {t(($) => $.editor.toolbar.fraction)}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={insertBlockquote}>
          <Quote className="mr-2 size-4" /> {t(($) => $.editor.toolbar.blockquote)}
        </ContextMenuItem>
        <ContextMenuItem onClick={insertFootnote}>
          <Asterisk className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.footnote)}
        </ContextMenuItem>
        <ContextMenuItem onClick={insertRef}>
          <Tag className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.crossReference)}
        </ContextMenuItem>
        <ContextMenuItem onClick={insertLabel}>
          <Tag className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.label)}
        </ContextMenuItem>
      </Submenu>
      <ContextMenuItem onClick={openStyleRuleFromSelection} data-testid="context-make-style-rule">
        <SpellCheck className="mr-2 size-4" /> {t(($) => $.editor.contextMenu.makeStyleRule)}
      </ContextMenuItem>
      <ImportExportSubmenu />
    </>
  );
}

export function EditorContextMenuItems() {
  const { t } = useTranslation(["common", "editor"]);
  const engineLoaded = useFilesStore((s) => s.engineLoaded);
  const menuProfile = useFilesStore((s) =>
    sourceLanguageForPath(s.activePath) ??
    (s.engineLoaded ? s.engine.capabilities.formatting_profile : "none"),
  );
  const projectKind = useFilesStore((s) => s.projectKind);
  const engine = useFilesStore((s) => s.engine);
  const activePath = useFilesStore((s) => s.activePath);
  const syncTexSupported =
    projectKind !== "image" && projectKind !== "diagram" && engineLoaded && engineSyncsPath(engine, activePath);
  let items: ReactNode;
  if (!engineLoaded) {
    items = <ContextMenuItem disabled>{t(($) => $.editor.contextMenu.engineUnavailable)}</ContextMenuItem>;
  } else {
    items = <LatexMenuItems pdfSync={syncTexSupported} />;
  }
  return (
    <>
      {engineLoaded && <EditMenuItems />}
      {items}
    </>
  );
}
