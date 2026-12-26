import { Fragment, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  ChevronDown,
  Image as ImageIcon,
  Package,
  Plus,
  Search,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { editorFind, getEditorView } from "./cm/controller";
import { goToSyncTex } from "@/features/synctex";
import { engineSyncsPath } from "@/lib/document-engine";
import { useSettingsStore } from "@/store/settings";
import { ProjectInfoIcon } from "@/components/editor/ProjectInfo";
import { useFilesStore } from "@/store/files";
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
  ToolbarMenuHost,
  ToolbarMenuItem,
} from "@/components/ui/toolbar-overflow";

export function Divider() {
  return (
    <span
      aria-hidden
      className="mx-[2px] h-[14px] w-px shrink-0 bg-[rgba(15,23,42,0.07)] dark:bg-[rgba(255,255,255,0.07)]"
    />
  );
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
  "data-testid": dataTestId,
}: Readonly<{
  onClick: () => void;
  title: string;
  keys?: string;
  children: ReactNode;
  wide?: boolean;
  active?: boolean;
  disabled?: boolean;
  "data-tour"?: string;
  "data-testid"?: string;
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
        data-testid={dataTestId}
        className={cn(
          "flex h-[26px] shrink-0 items-center justify-center rounded-[6px] text-[#5F6572] transition-colors hover:bg-[var(--nav-track)] hover:text-[#18191D] focus-visible:bg-focus focus-visible:text-focus-foreground disabled:pointer-events-none disabled:opacity-50 dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2] [&_svg]:size-[14px]",
          wide ? "w-auto px-1.5" : "w-[26px]",
          active && "bg-[var(--nav-track)] text-[#18191D] dark:text-[#ECEEF2]",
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
        <Icon className="size-[14px]" />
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

export function EditorToolbar({
  readOnly = false,
  showInsert = true,
}: Readonly<{
  readOnly?: boolean;
  showInsert?: boolean;
}> = {}) {
  const { t } = useTranslation(["common", "editor"]);
  const insertTrigger = useRef<HTMLButtonElement>(null);
  const [insertOpen, setInsertOpen] = useState(false);
  const projectKind = useFilesStore((s) => s.projectKind);
  const activePath = useFilesStore((s) => s.activePath);
  const engineLoaded = useFilesStore((s) => s.engineLoaded);
  const engine = useFilesStore((s) => s.engine);
  const syncTexSupported =
    projectKind !== "image" && projectKind !== "diagram" && engineLoaded && engineSyncsPath(engine, activePath);
  const latexProject = engineLoaded && engine.source_format === "latex";
  const forwardSyncKey = useShortcutKey("forwardSync");
  const findKey = builtInKey("findAndReplace");
  const insertLabel = t(($) => $.editor.toolbar.insert);

  const restoreEditorFocus = (event: Event) => {
    event.preventDefault();
    const view = getEditorView();
    if (!view) return;
    if (!document.querySelector('[role="dialog"]')) {
      view.focus();
    }
  };

  return (
    <div data-testid="editor-header-tools" className="flex shrink-0 items-center gap-[3px]">
      {showInsert && (
        <DropdownMenu open={insertOpen} onOpenChange={setInsertOpen} modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              ref={insertTrigger}
              data-testid="editor-insert-trigger"
              aria-label={insertLabel}
              onMouseDown={(e) => e.preventDefault()}
              className="inline-flex h-[24px] shrink-0 items-center gap-[4px] rounded-[6px] bg-[rgba(15,23,42,0.045)] px-[8px] text-[0.71875rem] font-medium whitespace-nowrap text-[#5F6572] transition-colors hover:bg-[rgba(15,23,42,0.08)] hover:text-[#18191D] focus-visible:bg-focus focus-visible:text-focus-foreground dark:bg-[rgba(255,255,255,0.055)] dark:text-[#9DA3B0] dark:hover:bg-[rgba(255,255,255,0.1)] dark:hover:text-[#ECEEF2]"
            >
              <Plus aria-hidden className="size-[12px]" />
              <span>{insertLabel}</span>
              <ChevronDown aria-hidden className="size-[12px]" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="min-w-56"
            onCloseAutoFocus={restoreEditorFocus}
          >
            {!readOnly && (
              <>
                <ToolbarMenuHost>
                  <ProjectCitationPicker variant="menu" />
                </ToolbarMenuHost>
                <ToolbarMenuItem
                  icon={ImageIcon}
                  label={t(($) => $.editor.toolbar.insertFigure)}
                  onSelect={insertFigure}
                />
                <ToolbarMenuHost>
                  <TableSizePicker menuRow />
                </ToolbarMenuHost>
                <ToolbarMenuHost>
                  <SymbolPicker menuRow />
                </ToolbarMenuHost>
                <DropdownMenuSeparator />
              </>
            )}
            {latexProject && (
              <ToolbarMenuItem
                icon={Package}
                label={t(($) => $.editor.toolbar.latexPackages)}
                onSelect={openLatexPackages}
              />
            )}
            <DropdownMenuItem
              onSelect={() => {
                insertTrigger.current?.focus();
                useSettingsStore.getState().setWordCountOpen(true);
              }}
            >
              <ProjectInfoIcon />
              {t(($) => $.editor.projectInfo.trigger)}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <IconBtn
        data-testid="editor-find-button"
        onClick={editorFind}
        title={t(($) => $.editor.toolbar.find)}
        keys={findKey}
      >
        <Search className="size-[14px]" />
      </IconBtn>

      {syncTexSupported && (
        <IconBtn
          data-testid="editor-forward-sync-button"
          onClick={goToSyncTex}
          title={t(($) => $.editor.toolbar.goToPdf)}
          keys={forwardSyncKey}
        >
          <ArrowRight className="size-[14px]" />
        </IconBtn>
      )}
    </div>
  );
}
