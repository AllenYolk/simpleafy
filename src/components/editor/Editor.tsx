import { type ReactNode, Suspense, useEffect, useLayoutEffect, useRef } from "react";
import { lazy } from "@/lib/preloadable";
import { useTranslation } from "react-i18next";
import { Group, Panel, Separator, type GroupImperativeHandle } from "react-resizable-panels";
import { registerEditorMutationOwner } from "@/lib/editor-mutation-lease";
import { FileText, Settings2 } from "lucide-react";
import { Breadcrumbs } from "./Breadcrumbs";
import { CodeMirrorEditor } from "./CodeMirrorEditor";
import { EditorContextMenu } from "./EditorContextMenu";
import { EditorToolbar } from "./EditorToolbar";
import { navigateToProjectRange } from "@/lib/project-intelligence/navigation";
import { SelectionActionMenu } from "./SelectionActionMenu";
import { DiffView } from "./diff/DiffView";
import { SidebarCollapseToggle } from "@/components/layout/WorkspaceControls";
import { PANE_BAR_CLASS, usePaneBar } from "@/components/layout/pane-reorder";
import { Tooltip } from "@/components/ui/tooltip";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { getEditorView, wrapSelection } from "./cm/controller";
import { useFilesStore } from "@/store/files";
import { isManagedProjectPath, isReadOnlyLink } from "@/lib/project-paths";
import { inWidgetControl } from "@/lib/field-history";
import { ChangedOnDiskBanner } from "./ChangedOnDiskBanner";
import { CloseAssistantTabsButton, EditorTabStrip } from "./EditorTabStrip";
import { useDiffStore, diffKey } from "@/store/diff";
import { useSettingsStore } from "@/store/settings";
import { useZenStore } from "@/store/zen";
import { isImagePath } from "@/lib/image-mime";
import { basename } from "@/lib/path-utils";
import { cn, isMac } from "@/lib/utils";
import { formattingForPath, formattingProfileForPath } from "@/lib/document-engine";
import {
  PANEL_STYLE,
  panelLimitProps,
  percent,
  useSeparatorHitArea,
  useSeparatorKeyboard,
  type PanelLimits,
} from "@/lib/panel-layout";
import { sameEditorKey, useEditorKeymapStore } from "@/store/editor-keymap";
import { ProofreadingNotifications } from "./ProofreadingNotifications";
import { LoadingState } from "@/components/ui/empty";

const EditorOutlineRail = lazy(
  () => import("./EditorOutlineRail").then((module) => ({ default: module.EditorOutlineRail })),
  { warm: true },
);
const PdfFileView = lazy(() => import("./PdfFileView").then((module) => ({ default: module.PdfFileView })));
const ImageFileView = lazy(() => import("./ImageFileView").then((module) => ({ default: module.ImageFileView })));
const HtmlFilePreview = lazy(() => import("./HtmlFilePreview").then((module) => ({ default: module.HtmlFilePreview })));
const BibReferenceList = lazy(() => import("./BibReferenceList").then((module) => ({ default: module.BibReferenceList })));

const SOURCE_PANEL = "source-pane";
const PREVIEW_PANEL = "preview-pane";
const PREVIEW_PANE_LIMITS: PanelLimits = { minSize: 20 };
const PREVIEW_SPLIT_LIMITS = {
  [SOURCE_PANEL]: PREVIEW_PANE_LIMITS,
  [PREVIEW_PANEL]: PREVIEW_PANE_LIMITS,
};
const FORMATTING_SHORTCUTS: ReadonlyMap<string, "bold" | "italic"> = new Map([
  ["b", "bold"],
  ["i", "italic"],
]);

type SourcePreview = "html" | "bib";

function sourcePreviewKind(path: string | null): SourcePreview | null {
  if (!path) return null;
  if (/\.html?$/iu.test(path)) return "html";
  if (/\.bib$/iu.test(path)) return "bib";
  return null;
}

function editorKeyTaken(key: string): boolean {
  return Object.values(useEditorKeymapStore.getState().keys).some((bound) => sameEditorKey(bound, key));
}

function keepEditorFocus(event: MouseEvent) {
  if (!(event.target instanceof Element) || !event.target.classList.contains("cm-scroller")) return;
  event.preventDefault();
  getEditorView()?.focus();
}

function openFileKind(activePath: string | null) {
  return {
    isPdfFile: activePath?.toLowerCase().endsWith(".pdf"),
    isImageFile: activePath != null && isImagePath(activePath),
    isOpaqueFile:
      activePath != null &&
      /\.(zip|gz|eps|ttf|otf|woff2?)$/i.test(activePath),
  };
}

export function Editor() {
  const { t } = useTranslation(["common", "editor"]);
  const zen = useZenStore((s) => s.active);
  const paneBar = usePaneBar();
  const interactionRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = interactionRoot.current;
    if (!zen || !root) return;
    root.addEventListener("mousedown", keepEditorFocus);
    return () => root.removeEventListener("mousedown", keepEditorFocus);
  }, [zen]);
  useLayoutEffect(() => registerEditorMutationOwner({
    projectId: () => useFilesStore.getState().projectId,
    setLocked: (locked) => {
      const element = interactionRoot.current;
      if (!element) return;
      element.inert = locked;
      if (locked) element.setAttribute("aria-busy", "true");
      else element.removeAttribute("aria-busy");
    },
  }), []);
  const activePath = useFilesStore((s) => s.activePath);
  const manifestHome = useFilesStore((s) => s.manifestHome);
  const managedFile = !!activePath && isManagedProjectPath(activePath, manifestHome);
  const linkedFile = useFilesStore(
    (s) => !!s.activePath && isReadOnlyLink(s.activePath, s.tree),
  );
  const diffs = useDiffStore((s) => s.diffs);
  const activeKey = useDiffStore((s) => s.activeKey);
  const diffFocused = activeKey !== null && diffs.some((d) => diffKey(d) === activeKey);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.shiftKey || !(isMac ? e.metaKey : e.ctrlKey)) return;
      const el = document.activeElement as HTMLElement | null;
      if (!el?.closest(".cm-editor")) return;
      if (inWidgetControl(el)) return;
      const { activePath: path, engine, engineLoaded } = useFilesStore.getState();
      const key = e.key.toLowerCase();
      const action = FORMATTING_SHORTCUTS.get(key);
      if (!action) return;
      const f = formattingForPath(engine, engineLoaded, path, action);
      if (f?.kind !== "wrap") return;
      if (e.defaultPrevented && (key !== "i" || editorKeyTaken("Mod-i"))) return;
      e.preventDefault();
      wrapSelection(f.before, f.after);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hasOpenFile = activePath !== null;
  const { isPdfFile, isImageFile, isOpaqueFile } = openFileKind(activePath);
  const projectId = useFilesStore((s) => s.projectId);
  const projectKind = useFilesStore((s) => s.projectKind);
  const mainDoc = useFilesStore((s) => s.mainDoc);
  const isDiagramMainFile = projectKind === "diagram" && activePath === mainDoc;
  const engineLoaded = useFilesStore((s) => s.engineLoaded);
  const engine = useFilesStore((s) => s.engine);
  const toolbarProfile = formattingProfileForPath(engine, engineLoaded, activePath);
  const showLatexToolbar = !zen && toolbarProfile === "latex";
  const sourcePreview = sourcePreviewKind(activePath);
  const groupRef = useRef<GroupImperativeHandle>(null);
  const splitHitArea = useSeparatorHitArea(0.25);
  const onSeparatorKeyDown = useSeparatorKeyboard(groupRef, PREVIEW_SPLIT_LIMITS);
  const showBreadcrumbs =
    !zen &&
    !isDiagramMainFile && /\.(?:tex|latex|ltx)$/iu.test(activePath ?? "");

  const revealSource = (from: number) => {
    if (!activePath) return;
    void navigateToProjectRange({ path: activePath, range: { from, to: from }, source: "outline" });
  };

  const loading = <LoadingState className="h-full justify-center" label={t(($) => $.common.state.loading)} />;

  const renderSourcePreview = () => {
    if (!projectId || !activePath) return null;
    return (
      <Suspense fallback={loading}>
        {sourcePreview === "html" ? (
          <HtmlFilePreview projectId={projectId} path={activePath} />
        ) : sourcePreview === "bib" ? (
          <BibReferenceList path={activePath} onReveal={revealSource} />
        ) : null}
      </Suspense>
    );
  };

  const renderTextArea = () => (
    <div className="flex min-h-0 flex-1 flex-col">
      {managedFile ? (
        <output
          data-testid="managed-file-notice"
          className="border-b px-4 py-2 text-sm text-muted-foreground"
        >
          {t(($) => $.editor.shell.managedFileReadOnly, { file: activePath })}
        </output>
      ) : null}
      <ChangedOnDiskBanner />
      {linkedFile && !managedFile ? (
        <output
          data-testid="linked-file-notice"
          className="border-b px-4 py-2 text-sm text-muted-foreground"
        >
          {t(($) => $.editor.shell.linkedFileReadOnly, { file: activePath })}
        </output>
      ) : null}
      {showBreadcrumbs ? <Breadcrumbs /> : null}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <Group orientation="horizontal" groupRef={groupRef} resizeTargetMinimumSize={splitHitArea}>
          <Panel
            id={SOURCE_PANEL}
            defaultSize={percent(50)}
            {...panelLimitProps(PREVIEW_PANE_LIMITS)}
            style={PANEL_STYLE}
          >
            <div className="relative h-full">
              <EditorContextMenu>
                <CodeMirrorEditor />
              </EditorContextMenu>
              <Suspense fallback={null}>
                <EditorOutlineRail />
              </Suspense>
            </div>
            <SelectionActionMenu />
          </Panel>
          {sourcePreview ? (
            <>
              <Separator
                id="preview-split-resize"
                disableDoubleClick
                aria-label={t(($) => $.editor.toolbar.preview)}
                onKeyDownCapture={onSeparatorKeyDown}
                className="shrink-0 select-none bg-border/60 transition-colors hover:bg-primary/30 focus-visible:bg-focus focus-visible:text-focus-foreground w-1"
              />
              <Panel
                id={PREVIEW_PANEL}
                defaultSize={percent(50)}
                {...panelLimitProps(PREVIEW_PANE_LIMITS)}
                style={PANEL_STYLE}
              >
                {renderSourcePreview()}
              </Panel>
            </>
          ) : null}
        </Group>
      </div>
    </div>
  );

  const wholeFile = (className: string, view: ReactNode) => (
    <div className={cn("min-h-0 flex-1", className)}>
      <Suspense fallback={loading}>{view}</Suspense>
    </div>
  );

  const renderFileArea = () => {
    if (isDiagramMainFile) {
      return (
        <div className="min-h-0 flex-1 overflow-hidden">
          <EditorContextMenu>
            <CodeMirrorEditor />
          </EditorContextMenu>
          <SelectionActionMenu />
        </div>
      );
    }
    if (isPdfFile && projectId && activePath) {
      return wholeFile("overflow-auto bg-sidebar", <PdfFileView projectId={projectId} path={activePath} />);
    }
    if (isImageFile && projectId && activePath) {
      return wholeFile("overflow-hidden bg-sidebar", <ImageFileView projectId={projectId} path={activePath} />);
    }
    if (isOpaqueFile && activePath) {
      return (
        <div
          data-testid="binary-file-notice"
          className="flex flex-1 flex-col items-center justify-center text-center text-muted-foreground"
        >
          <FileText className="mb-3 size-10 opacity-30" />
          <p className="text-sm">{basename(activePath)}</p>
          <p className="text-xs">{t(($) => $.editor.shell.binaryFile)}</p>
        </div>
      );
    }
    return renderTextArea();
  };

  const renderBody = () => {
    if (diffFocused) {
      return (
        <ErrorBoundary
          fallback={
            <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
              {t(($) => $.editor.shell.diffCrashed)}
            </div>
          }
        >
          <DiffView />
        </ErrorBoundary>
      );
    }
    if (!hasOpenFile) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center text-center text-muted-foreground">
          <FileText className="mb-3 size-10 opacity-30" />
          <p className="text-sm">{t(($) => $.editor.shell.noFileOpen)}</p>
          <p className="text-xs">{t(($) => $.editor.shell.noFileOpenHint)}</p>
        </div>
      );
    }
    return (
      <>
        {showLatexToolbar && (
          <div className="shrink-0">
            <EditorToolbar />
          </div>
        )}
        {renderFileArea()}
      </>
    );
  };

  return (
    <div
      ref={interactionRoot}
      data-tour="project-editor"
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-background"
    >
      {!zen && (
        <div {...paneBar} className={cn("flex h-9 shrink-0 items-center border-b", PANE_BAR_CLASS)}>
          <div className="flex shrink-0 items-center border-r border-border pl-2 pr-1">
            <SidebarCollapseToggle />
          </div>
          <EditorTabStrip diffFocused={diffFocused} />
          <div className="flex shrink-0 items-center gap-1 border-l border-border pl-1 pr-2">
            <CloseAssistantTabsButton />
            <Tooltip label={t(($) => $.editor.shell.editorSettings)} side="bottom">
              <button
                type="button"
                aria-label={t(($) => $.editor.shell.editorSettings)}
                onClick={() => useSettingsStore.getState().openSettingsAt("appearance", "editor")}
                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
              >
                <Settings2 className="size-4" aria-hidden />
              </button>
            </Tooltip>
          </div>
        </div>
      )}
      {!diffFocused ? <ProofreadingNotifications path={activePath} surface="source" /> : null}
      {renderBody()}
    </div>
  );
}
