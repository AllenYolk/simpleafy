import { Children, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  SlidersHorizontal,
  FileArchive,
  GitFork,
  Package,
  PanelLeft,
  PanelLeftClose,
  Settings as SettingsIcon,
  Sparkles,
  SquareTerminal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { railSections, railTabIds, railTabLabel, type AppContext, type RailTabContribution } from "@simpleafy/registry";
import { useSettingsStore, type RailTab } from "@/store/settings";
import { useAiEnabled } from "@/store/ai-gate";
import { useFilesStore } from "@/store/files";
import { ProjectInfoIcon } from "@/components/editor/ProjectInfo";
import { openLatexPackages } from "@/components/packages/open";
import { useTerminalsStore } from "@/store/terminals";
import { useMcpActivityStore } from "@/store/mcp-activity";
import { useShortcutKey } from "@/store/shortcuts";
import { useTheme } from "@/lib/theme";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { intentProps } from "@/lib/preloadable";
import { ToolbarAction } from "@/components/layout/ToolbarAction";
import { TOOLBAR_OVERFLOW } from "@/lib/use-toolbar-layout";
import { applyRailOrder, useRailOrder } from "@/components/layout/rail-order";
import { useStripReorder, type StripItemProps } from "@/components/layout/strip-reorder";
import { CONTROL_GAP, ICON_BUTTON_WIDTH, MENU_ACTIVE, MENU_ICON, ToolbarOverflow, type ToolbarControl } from "@/components/ui/toolbar-overflow";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { ariaKeyShortcuts } from "@/lib/keyboard";

const dockBtn = (active: boolean) =>
  cn(
    "size-[26px] rounded-[7px] text-[#5F6572] hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2] [&_svg]:size-[14.5px]",
    active && "bg-[var(--nav-item-active)] text-[#18191D] shadow-[var(--nav-item-active-shadow)] hover:bg-[var(--nav-item-active)] dark:text-[#ECEEF2]",
  );

const S1_RAIL_TAB_CLASS = (active: boolean) =>
  cn(
    "relative flex h-full w-full items-center justify-center rounded-[6.5px] transition-colors",
    active
      ? "bg-[var(--nav-rail-active)] text-[#18191D] shadow-[0_1px_2px_rgba(15,23,42,0.08),0_0_0_0.5px_rgba(15,23,42,0.06)] dark:text-[#ECEEF2] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),inset_0_0.5px_0_rgba(255,255,255,0.08)]"
      : "text-[#5F6572] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]",
  );

function useRailBadge(tab: RailTabContribution): number {
  return tab.useBadge?.() ?? 0;
}

const ACTIVITY_DOT = "pointer-events-none absolute right-1 top-1 size-1.5 rounded-full bg-primary";

function HiddenViewDot({ tab }: Readonly<{ tab: RailTabContribution }>) {
  return useRailBadge(tab) > 0 ? <span data-testid="rail-more-badge" aria-hidden className={ACTIVITY_DOT} /> : null;
}

function RailMenuItem({
  tab,
  ctx,
  active,
  onSelect,
}: Readonly<{ tab: RailTabContribution; ctx: AppContext; active: boolean; onSelect: () => void }>) {
  const { t } = useTranslation(["shell"]);
  const badge = useRailBadge(tab);
  const Icon = tab.icon;
  return (
    <DropdownMenuItem onSelect={onSelect} className={cn("gap-2", active && MENU_ACTIVE)}>
      <Icon aria-hidden className={MENU_ICON} />
      <span className="min-w-0 flex-1 truncate">{railTabLabel(tab, ctx)}</span>
      {badge > 0 && (
        <Badge size="sm" aria-label={t(($) => $.shell.rail.pendingBadge, { count: badge })}>
          {badge > 99 ? "99+" : badge}
        </Badge>
      )}
    </DropdownMenuItem>
  );
}

function ViewButton({
  tab,
  ctx,
  active,
  dragging,
  drag,
  onSelect,
}: Readonly<{
  tab: RailTabContribution;
  ctx: AppContext;
  active: boolean;
  dragging: string | null;
  drag: StripItemProps;
  onSelect: () => void;
}>) {
  const { t } = useTranslation(["shell"]);
  const badge = useRailBadge(tab);
  const Icon = tab.icon;
  const name = railTabLabel(tab, ctx);
  return (
    <Tooltip label={name} side="bottom" suppressed={dragging !== null} className="flex h-full min-w-[26px] flex-1">
      <button
        type="button"
        {...drag}
        data-tour={`rail-${tab.id}`}
        aria-label={name}
        aria-current={active ? "page" : undefined}
        onClick={onSelect}
        className={S1_RAIL_TAB_CLASS(active || dragging === tab.id)}
      >
        <Icon className="size-[14.5px]" aria-hidden />
        {badge > 0 && (
          <output
            aria-label={t(($) => $.shell.rail.pendingBadge, { count: badge })}
            className="pointer-events-none absolute top-[2px] right-[5px] inline-flex h-[13px] min-w-[13px] items-center justify-center rounded-full bg-[var(--signal)] px-[3px] text-[0.53125rem] font-bold leading-none text-white dark:text-[#0D0E12]"
          >
            {badge > 99 ? "99+" : badge}
          </output>
        )}
      </button>
    </Tooltip>
  );
}

export function SidebarViews() {
  const { t } = useTranslation(["shell"]);
  const railTab = useSettingsStore((s) => s.railTab);
  const projectId = useFilesStore((s) => s.projectId);
  const projectKind = useFilesStore((s) => s.projectKind);
  const setRailTab = useSettingsStore((s) => s.setRailTab);
  const showTree = useSettingsStore((s) => s.showTree);
  const toggleTree = useSettingsStore((s) => s.toggleTree);
  const mcpEnabled = useMcpActivityStore((s) => s.serverRunning);
  const aiEnabled = useAiEnabled();
  const { theme } = useTheme();

  useEffect(() => {
    if ((!mcpEnabled || !aiEnabled) && railTab === "mcp") setRailTab("files");
  }, [aiEnabled, mcpEnabled, railTab, setRailTab]);

  const select = (tab: RailTab) => {
    setRailTab(tab);
    if (!showTree) toggleTree();
  };

  const ctx: AppContext = { projectId, projectKind, theme, mcpEnabled };
  const [order, setOrder] = useRailOrder(railTabIds());
  const tabs = applyRailOrder(railSections(ctx).flat(), order);
  const reorder = useStripReorder(order, setOrder);

  const controls: ToolbarControl[] = tabs.map((tab) => ({
    id: tab.id,
    width: ICON_BUTTON_WIDTH + CONTROL_GAP,
    active: railTab === tab.id,
    render: () => (
      <ViewButton
        tab={tab}
        ctx={ctx}
        active={railTab === tab.id}
        dragging={reorder.dragging}
        drag={reorder.item(tab.id)}
        onSelect={() => select(tab.id as RailTab)}
      />
    ),
    renderMenu: () => (
      <RailMenuItem tab={tab} ctx={ctx} active={railTab === tab.id} onSelect={() => select(tab.id as RailTab)} />
    ),
  }));

  return (
    <div {...reorder.strip} data-tour="project-sidebar" className="relative flex w-full min-w-0 flex-1 items-center">
      <ToolbarOverflow
        controls={controls}
        label={t(($) => $.shell.rail.more)}
        data-testid="s1-rail-track"
        className="h-[30px] w-full gap-[2px] rounded-[8.5px] bg-[var(--nav-track)] p-[2px] shadow-[inset_0_1px_1.5px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.38)]"
        showAllUntilMeasured
        pushMenu={() => true}
        moreBadge={(hidden) =>
          hidden.map((control) => {
            const tab = tabs.find((candidate) => candidate.id === control.id);
            return tab ? <HiddenViewDot key={tab.id} tab={tab} /> : null;
          })
        }
      />
      {reorder.indicator}
    </div>
  );
}

export function SidebarCollapseToggle() {
  const { t } = useTranslation(["shell"]);
  const showTree = useSettingsStore((s) => s.showTree);
  const toggleTree = useSettingsStore((s) => s.toggleTree);
  const keys = useShortcutKey("toggleSidebar");
  const label = showTree ? t(($) => $.shell.dock.sidebar.hide) : t(($) => $.shell.dock.sidebar.show);
  return (
    <Tooltip label={label} keys={keys} side="bottom">
      <button
        type="button"
        aria-label={label}
        aria-keyshortcuts={ariaKeyShortcuts(keys)}
        onClick={toggleTree}
        className="flex size-[26px] shrink-0 items-center justify-center rounded-[6px] text-[#5F6572] transition-colors hover:bg-[var(--nav-track)] hover:text-[#18191D] focus-visible:bg-focus focus-visible:text-focus-foreground dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]"
      >
        {showTree ? <PanelLeftClose className="size-[14px]" /> : <PanelLeft className="size-[14px]" />}
      </button>
    </Tooltip>
  );
}

export function WorkspaceDockControls({ onExportZip, onFork, children, overflow = 0 }: Readonly<{
  onExportZip?: () => void;
  onFork?: () => void;
  children?: ReactNode;
  overflow?: number;
}>) {
  const hideSettings = overflow >= TOOLBAR_OVERFLOW.settings;
  const [menuOpen, setMenuOpen] = useState(false);
  const pointerToggled = useRef(false);
  const { t } = useTranslation(["shell", "workspace", "editor"]);
  const projectId = useFilesStore((s) => s.projectId);
  const latexProject = useFilesStore((s) => s.engineLoaded && s.engine.source_format === "latex");
  const afterMenuClose = useRef<(() => void) | null>(null);
  const terminalOpen = useSettingsStore((s) => s.terminalOpen);
  const setTerminalOpen = useSettingsStore((s) => s.setTerminalOpen);
  const terminalActivity = useTerminalsStore((s) => s.tabs.some((tab) => tab.bell));
  const terminalActivityId = useId();
  const showTerminalActivity = terminalActivity && !terminalOpen;
  const assistantOpen = useSettingsStore((s) => s.assistantOpen);
  const setAssistantOpen = useSettingsStore((s) => s.setAssistantOpen);
  const aiEnabled = useAiEnabled();
  const setSettingsOpen = useSettingsStore((s) => s.setSettingsOpen);
  const terminalKey = useShortcutKey("toggleTerminal");
  const settingsKey = useShortcutKey("openSettings");
  const terminalLabel = terminalOpen ? t(($) => $.shell.dock.terminal.hide) : t(($) => $.shell.dock.terminal.show);
  const assistantLabel = assistantOpen
    ? t(($) => $.shell.dock.assistant.hide)
    : t(($) => $.shell.dock.assistant.show);
  const settingsLabel = t(($) => $.shell.dock.settings);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Resizing changes which actions this menu owns.
  useEffect(() => setMenuOpen(false), [overflow]);

  return (
    <div className="contents">
      <ToolbarAction name="terminal">
      <Tooltip label={terminalLabel} keys={terminalKey} side="bottom">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="rail-terminal-toggle"
          aria-label={t(($) => $.shell.regions.terminal)}
          aria-keyshortcuts={ariaKeyShortcuts(terminalKey)}
          aria-pressed={terminalOpen}
          aria-describedby={showTerminalActivity ? terminalActivityId : undefined}
          onClick={() => setTerminalOpen(!terminalOpen)}
          className={cn(dockBtn(terminalOpen), "relative")}
        >
          <SquareTerminal className="size-[14.5px]" aria-hidden />
          {showTerminalActivity && (
            <>
              <span
                data-testid="rail-terminal-activity"
                aria-hidden
                className={ACTIVITY_DOT}
              />
              <span id={terminalActivityId} className="sr-only">
                {t(($) => $.workspace.terminal.activity)}
              </span>
            </>
          )}
        </Button>
      </Tooltip>
      </ToolbarAction>
      {aiEnabled && (
      <ToolbarAction name="assistant">
      <Tooltip label={assistantLabel} side="bottom">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="rail-assistant-toggle"
          data-tour="rail-assistant-toggle"
          aria-label={t(($) => $.shell.regions.assistant)}
          aria-pressed={assistantOpen}
          onClick={() => setAssistantOpen(!assistantOpen)}
          className={dockBtn(assistantOpen)}
        >
          <Sparkles className="size-[14.5px]" aria-hidden />
        </Button>
      </Tooltip>
      </ToolbarAction>
      )}
      <ToolbarAction name="settings" order={TOOLBAR_OVERFLOW.settings} hidden={hideSettings}>
        <Tooltip label={settingsLabel} keys={settingsKey} side="bottom">
          <Button type="button" variant="ghost" size="icon" className={dockBtn(false)}
            data-testid={hideSettings ? undefined : "open-settings"} aria-label={settingsLabel}
            aria-keyshortcuts={ariaKeyShortcuts(settingsKey)}
            onClick={() => setSettingsOpen(true)} {...intentProps("settings")}><SettingsIcon className="size-[14.5px]" /></Button>
        </Tooltip>
      </ToolbarAction>
      <ToolbarAction name="menu">
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen} submenuSide="left">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t(($) => $.shell.toolbar.moreActions)} data-testid="workspace-menu" className={dockBtn(false)}
            onPointerDown={() => { pointerToggled.current = true; }}
            onClick={() => {
              if (pointerToggled.current) { pointerToggled.current = false; return; }
              setMenuOpen((open) => !open);
            }}>
            <SlidersHorizontal className="size-[14.5px]" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={() => {
          // Let Radix restore the trigger before a dialog captures its opener.
          if (afterMenuClose.current) queueMicrotask(afterMenuClose.current);
          afterMenuClose.current = null;
        }}>
          {projectId && (
            <DropdownMenuItem onSelect={() => {
              afterMenuClose.current = () => useSettingsStore.getState().setWordCountOpen(true);
            }}>
              <ProjectInfoIcon />{t(($) => $.editor.projectInfo.trigger)}
            </DropdownMenuItem>
          )}
          {projectId && latexProject && (
            <DropdownMenuItem onSelect={() => { afterMenuClose.current = openLatexPackages; }}>
              <Package className="size-4" />{t(($) => $.editor.toolbar.latexPackages)}
            </DropdownMenuItem>
          )}
          {children}
          {Children.toArray(children).length > 0 && (onExportZip || onFork || hideSettings) && <DropdownMenuSeparator />}
          {onExportZip && <DropdownMenuItem onSelect={onExportZip}>
            <FileArchive className="size-4" />{t(($) => $.shell.toolbar.exportSourceZip)}
          </DropdownMenuItem>}
          {onFork && <DropdownMenuItem onSelect={onFork}>
            <GitFork className="size-4" />{t(($) => $.shell.toolbar.forkProject)}
          </DropdownMenuItem>}
          {hideSettings && <DropdownMenuItem data-testid="open-settings" keys={settingsKey} onSelect={() => setSettingsOpen(true)}>
            <SettingsIcon className="size-4" />{settingsLabel}
          </DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      </ToolbarAction>
    </div>
  );
}
