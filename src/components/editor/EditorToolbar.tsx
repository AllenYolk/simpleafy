import { Fragment, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  Image as ImageIcon,
  Package,
  Quote,
  Redo2,
  Search,
  Undo2,
} from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { editorFind, editorRedo, editorUndo } from "./cm/controller";
import { useEditorHistory } from "./history-signal";
import { goToSyncTex } from "@/features/synctex";
import { engineSyncsPath } from "@/lib/document-engine";
import { Breadcrumbs } from "@/components/editor/Breadcrumbs";
import { ProjectInfoButton } from "@/components/editor/ProjectInfo";
import { useFilesStore } from "@/store/files";
import { useActiveFileReadOnly } from "@/lib/read-only-files";
import { runCiteSimpleafyAction } from "@/features/cite-simpleafy";
import { openLatexPackages } from "@/components/packages/open";
import { cn } from "@/lib/utils";
import { ariaKeyShortcuts } from "@/lib/keyboard";
import { builtInKey } from "@/lib/built-in-keys";
import { useShortcutKey } from "@/store/shortcuts";
import { insertFigure } from "@/components/editor/latex-commands";
import { SymbolPicker } from "@/components/editor/SymbolPicker";
import { TableSizePicker } from "@/components/editor/TableSizePicker";
import { ProjectCitationPicker } from "@/components/editor/ProjectCitationPicker";
import {
  CONTROL_GAP,
  DIVIDER_WIDTH,
  ICON_BUTTON_WIDTH,
  type ToolbarControl,
  ToolbarMenuItem,
  ToolbarOverflow,
  toolbarPicker,
} from "@/components/ui/toolbar-overflow";

export function Divider() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-border" />;
}

export function IconBtn({
  onClick,
  title,
  keys,
  children,
  wide,
  active,
  disabled,
  "data-tour": dataTour,
}: Readonly<{
  onClick: () => void;
  title: string;
  keys?: string;
  children: ReactNode;
  wide?: boolean;
  active?: boolean;
  disabled?: boolean;
  "data-tour"?: string;
}>) {
  return (
    <Tooltip label={title} keys={keys} side="bottom">
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        aria-label={title}
        aria-keyshortcuts={ariaKeyShortcuts(keys)}
        aria-pressed={active}
        disabled={disabled}
        data-tour={dataTour}
        className={cn(
          "flex h-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground disabled:pointer-events-none disabled:opacity-50",
          wide ? "w-auto px-1.5" : "w-7",
          active && "bg-primary/10 text-foreground",
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

export function btnControl(
  id: string,
  Icon: LucideIcon,
  label: string,
  onClick: () => void,
  extra: { active?: boolean; disabled?: boolean; tooltip?: string; keys?: string; flagsMore?: boolean } = {},
): ToolbarControl {
  return {
    id,
    width: ICON_BUTTON_WIDTH,
    active: extra.flagsMore ?? extra.active,
    render: () => (
      <IconBtn onClick={onClick} title={extra.tooltip ?? label} keys={extra.keys} active={extra.active} disabled={extra.disabled}>
        <Icon className="size-4" />
      </IconBtn>
    ),
    renderMenu: () => (
      <ToolbarMenuItem
        key={id}
        icon={Icon}
        label={label}
        keys={extra.keys}
        disabled={extra.disabled}
        checked={extra.active}
        onSelect={onClick}
      />
    ),
  };
}

export function dividerControl(id: string): ToolbarControl {
  return {
    id,
    width: DIVIDER_WIDTH,
    render: () => <Divider />,
    renderMenu: () => null,
  };
}

export function groupControl(id: string, controls: readonly ToolbarControl[], divided: boolean): ToolbarControl {
  const widths = [...(divided ? [DIVIDER_WIDTH] : []), ...controls.map((control) => control.width)];
  return {
    id,
    width: widths.reduce((sum, width) => sum + width, 0) + CONTROL_GAP * Math.max(0, widths.length - 1),
    tools: controls.reduce((sum, control) => sum + (control.tools ?? 1), 0),
    active: controls.some((control) => control.active),
    render: () => (
      <>
        {divided && <Divider />}
        {controls.map((control) => (
          <Fragment key={control.id}>{control.render()}</Fragment>
        ))}
      </>
    ),
    renderMenu: () => (
      <Fragment key={id}>
        {controls.map((control) => (
          <Fragment key={control.id}>{control.renderMenu()}</Fragment>
        ))}
      </Fragment>
    ),
  };
}

export function EditorToolbar() {
  const { t } = useTranslation(["common", "editor"]);
  const projectKind = useFilesStore((s) => s.projectKind);
  const activePath = useFilesStore((s) => s.activePath);
  const activeReadOnly = useActiveFileReadOnly();
  const engineLoaded = useFilesStore((s) => s.engineLoaded);
  const engine = useFilesStore((s) => s.engine);
  const syncTexSupported =
    projectKind !== "image" && projectKind !== "diagram" && engineLoaded && engineSyncsPath(engine, activePath);
  const latexProject = engineLoaded && engine.source_format === "latex";
  const forwardSyncKey = useShortcutKey("forwardSync");

  const controls = useMemo<ToolbarControl[]>(() => {
    const list: ToolbarControl[] = [
      toolbarPicker("cite", ICON_BUTTON_WIDTH, (menu) => <ProjectCitationPicker variant={menu ? "menu" : "bar"} />),
      btnControl("figure", ImageIcon, t(($) => $.editor.toolbar.insertFigure), insertFigure),
      toolbarPicker("table", ICON_BUTTON_WIDTH, (menuRow) => <TableSizePicker menuRow={menuRow} />),
      toolbarPicker("symbols", ICON_BUTTON_WIDTH, (menuRow) => <SymbolPicker menuRow={menuRow} />),
    ];

    list.push(dividerControl("document-actions"));
    if (latexProject) {
      list.push(btnControl("packages", Package, t(($) => $.editor.toolbar.latexPackages), openLatexPackages));
    }
    list.push(
      toolbarPicker("project-info", ICON_BUTTON_WIDTH, () => <ProjectInfoButton surface="source" />),
      btnControl("find", Search, t(($) => $.editor.toolbar.find), editorFind, { keys: builtInKey("findAndReplace") }),
    );

    return list;
  }, [t, latexProject]);

  const history = useEditorHistory();
  const mainDoc = useFilesStore((s) => s.mainDoc);
  const isDiagramMainFile = projectKind === "diagram" && activePath === mainDoc;
  const showBreadcrumbs = !isDiagramMainFile && /\.(?:tex|latex|ltx)$/iu.test(activePath ?? "");
  const showBibCite = Boolean(activePath?.toLowerCase().endsWith(".bib") && !activeReadOnly);
  const hasTrailingActions = showBibCite || syncTexSupported;

  return (
      <div data-testid="editor-toolbar" className="flex h-9 items-center gap-0.5 border-b px-2">
        <div data-testid="editor-toolbar-left" className="flex shrink-0 items-center gap-0.5">
          <IconBtn onClick={editorUndo} disabled={!history.canUndo} title={t(($) => $.editor.toolbar.undo)} keys={builtInKey("undo")}>
            <Undo2 className="size-4" />
          </IconBtn>
          <IconBtn onClick={editorRedo} disabled={!history.canRedo} title={t(($) => $.editor.toolbar.redo)} keys={builtInKey("redo")}>
            <Redo2 className="size-4" />
          </IconBtn>
        </div>

        {showBreadcrumbs && <Breadcrumbs inline />}

        <ToolbarOverflow
          data-testid="editor-toolbar-actions"
          controls={controls}
          maxVisible={4}
          label={t(($) => $.editor.toolbar.moreOptions)}
          className="ml-auto min-w-7 flex-[1_1_9.5rem] justify-end"
        />

        {hasTrailingActions && (
          <div data-testid="editor-toolbar-trailing" className="flex shrink-0 items-center gap-0.5">
            {showBibCite && activePath && (
              <IconBtn
                onClick={() => void runCiteSimpleafyAction({ path: activePath })}
                title={t(($) => $.editor.toolbar.citeSimpleafy)}
              >
                <Quote className="size-4" />
              </IconBtn>
            )}
            {syncTexSupported && (
              <>
                <Divider />
                <IconBtn onClick={goToSyncTex} title={t(($) => $.editor.toolbar.goToPdf)} keys={forwardSyncKey}>
                  <ArrowRight className="size-4" />
                </IconBtn>
              </>
            )}
          </div>
        )}
      </div>
  );
}
