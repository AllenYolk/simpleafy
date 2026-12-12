import {
  memo,
  useCallback,
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Sparkles, X } from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { FilePathMenuItems } from "@/components/files/FilePathMenuItems";
import { useStripReorder, type StripItemProps } from "@/components/layout/strip-reorder";
import { SIDEWAYS_FADE, type SidewaysScrollActive, useSidewaysScroll } from "@/hooks/use-sideways-scroll";
import { useFilesStore } from "@/store/files";
import { useDiffStore, type DiffSide, type OpenDiff } from "@/store/diff";
import { basename } from "@/lib/path-utils";
import { cn } from "@/lib/utils";
import { FileTabStatus } from "./FileTabStatus";
import {
  closeAssistantTabs,
  closeEditorTab,
  closeEditorTabsAround,
  editorTabKey,
  editorTabs,
  reorderEditorTabs,
  type CloseScope,
  type EditorTab,
} from "./editor-tabs";

const DIFF_TAB_SIDE_LABEL = {
  working: "diffWorkingTree",
  staged: "diffIndex",
  disk: "diffOnDisk",
  compare: "diffCompare",
} as const satisfies Record<DiffSide, string>;

const MIDDLE_BUTTON = 1;

const ACTIVE_TAB: SidewaysScrollActive = { selector: "[data-active-tab]", attribute: "data-active-tab" };

function preventMiddleScroll(event: ReactMouseEvent) {
  if (event.button === MIDDLE_BUTTON) event.preventDefault();
}

interface ScopeItem {
  scope: CloseScope;
  label: string;
  disabled: boolean;
}

function useEditorTabPlacement(tab: EditorTab): { position: number; total: number } {
  const openTabs = useFilesStore((s) => s.openTabs);
  const tabOrder = useFilesStore((s) => s.tabOrder);
  const diffs = useDiffStore((s) => s.diffs);
  return useMemo(() => {
    const tabs = editorTabs(openTabs, tabOrder, diffs);
    const key = editorTabKey(tab);
    return { position: tabs.findIndex((entry) => editorTabKey(entry) === key), total: tabs.length };
  }, [diffs, openTabs, tab, tabOrder]);
}

function EditorTabMenu({ tab }: Readonly<{ tab: EditorTab }>) {
  return (
    <ContextMenuContent className="w-60" data-testid="editor-tab-menu">
      <EditorTabMenuItems tab={tab} />
    </ContextMenuContent>
  );
}

function EditorTabMenuItems({ tab }: Readonly<{ tab: EditorTab }>) {
  const { t } = useTranslation(["common", "editor"]);
  const assistantCount = useFilesStore((s) => s.assistantTabs.length);
  const { position, total } = useEditorTabPlacement(tab);
  const items: ScopeItem[] = [
    { scope: "others", label: t(($) => $.editor.shell.closeOthers), disabled: total < 2 },
    { scope: "left", label: t(($) => $.editor.shell.closeLeft), disabled: position === 0 },
    { scope: "right", label: t(($) => $.editor.shell.closeRight), disabled: position >= total - 1 },
    { scope: "all", label: t(($) => $.editor.shell.closeAll), disabled: false },
  ];
  return (
    <>
      <ContextMenuItem data-testid="editor-tab-menu-close" onClick={() => closeEditorTab(tab)}>
        {t(($) => $.common.actions.close)}
      </ContextMenuItem>
      {items.map((item) => (
        <ContextMenuItem
          key={item.scope}
          data-testid={`editor-tab-menu-close-${item.scope}`}
          disabled={item.disabled}
          onClick={() => closeEditorTabsAround(editorTabKey(tab), item.scope)}
        >
          {item.label}
        </ContextMenuItem>
      ))}
      {tab.kind === "file" && (
        <>
          <ContextMenuSeparator />
          <FilePathMenuItems path={tab.id} />
        </>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        data-testid="editor-tab-menu-close-assistant"
        disabled={assistantCount === 0}
        onClick={closeAssistantTabs}
      >
        {t(($) => $.editor.shell.closeAssistantTabs)}
      </ContextMenuItem>
    </>
  );
}

interface TabDrag {
  reorderItem: (key: string) => StripItemProps;
  dragging: boolean;
}

function EditorTabItem({
  tab,
  active,
  dragging,
  reorderItem,
  closeLabel,
  onActivate,
  children,
}: Readonly<TabDrag & {
  tab: EditorTab;
  active: boolean;
  closeLabel: string;
  onActivate: () => void;
  children: ReactNode;
}>) {
  const onAuxClick = (event: ReactMouseEvent) => {
    if (event.button !== MIDDLE_BUTTON) return;
    event.preventDefault();
    closeEditorTab(tab);
  };
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild onMouseDown={preventMiddleScroll} onAuxClick={onAuxClick}>
        <div
          {...reorderItem(editorTabKey(tab))}
          data-active-tab={active ? "" : undefined}
          className={cn(
            "group flex h-[26px] shrink-0 items-center gap-[6px] rounded-[7px] px-[9px] text-[0.75rem] whitespace-nowrap transition-colors",
            active || dragging
              ? "bg-[#F1F3F6] font-medium text-[#18191D] shadow-[0_0.5px_1px_rgba(15,23,42,0.04)] dark:bg-[#23262E] dark:text-[#ECEEF2] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.07)]"
              : "font-[450] text-[#5F6572] hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]"
          )}
        >
          <button
            type="button"
            onClick={onActivate}
            className="flex items-center gap-[6px]"
          >
            {active && (
              <span
                aria-hidden
                data-testid="editor-tab-active-dot"
                className="size-[5px] shrink-0 rounded-full bg-[var(--signal)]"
              />
            )}
            {children}
          </button>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={(e) => {
              e.stopPropagation();
              closeEditorTab(tab);
            }}
            className={cn(
              "ml-[1px] inline-flex size-4 cursor-pointer items-center justify-center rounded text-[#5F6572] transition-opacity hover:bg-[var(--nav-track)] hover:opacity-100 focus-visible:opacity-100 dark:text-[#9DA3B0]",
              active
                ? "opacity-70"
                : "opacity-0 group-hover:opacity-70 group-focus-within:opacity-70",
            )}
          >
            <X className="size-[11px]" />
          </button>
        </div>
      </ContextMenuTrigger>
      <EditorTabMenu tab={tab} />
    </ContextMenu>
  );
}

function AssistantTabMark() {
  const { t } = useTranslation(["editor"]);
  const label = t(($) => $.editor.shell.assistantTab);
  return (
    <span title={label} data-testid="editor-tab-assistant-mark" className="inline-flex text-primary">
      <Sparkles aria-hidden="true" className="size-3" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

const FileTab = memo(function FileTab({
  path,
  order,
  active,
  assistant,
  closeLabel,
  ...drag
}: Readonly<TabDrag & {
  path: string;
  order: number;
  active: boolean;
  assistant: boolean;
  closeLabel: string;
}>) {
  const tab = useMemo<EditorTab>(() => ({ kind: "file", id: path, order }), [path, order]);
  return (
    <EditorTabItem
      {...drag}
      tab={tab}
      active={active}
      closeLabel={closeLabel}
      onActivate={() => useFilesStore.getState().setActive(path)}
    >
      {basename(path)}
      {assistant ? <AssistantTabMark /> : null}
      <FileTabStatus path={path} />
    </EditorTabItem>
  );
});

const DiffTab = memo(function DiffTab({
  id,
  diff,
  active,
  closeLabel,
  sideLabel,
  ...drag
}: Readonly<TabDrag & {
  id: string;
  diff: OpenDiff;
  active: boolean;
  closeLabel: string;
  sideLabel: string;
}>) {
  const tab = useMemo<EditorTab>(
    () => ({ kind: "diff", id, d: diff, order: diff.order }),
    [id, diff],
  );
  return (
    <EditorTabItem
      {...drag}
      tab={tab}
      active={active}
      closeLabel={closeLabel}
      onActivate={() => useDiffStore.getState().setActiveDiff(id)}
    >
      {diff.path ? basename(diff.path) : null}
      <span className="text-muted-foreground">{sideLabel}</span>
    </EditorTabItem>
  );
});

export function EditorTabStrip({ diffFocused }: Readonly<{ diffFocused: boolean }>) {
  const { t } = useTranslation(["common", "editor"]);
  const openTabs = useFilesStore((s) => s.openTabs);
  const tabOrder = useFilesStore((s) => s.tabOrder);
  const activePath = useFilesStore((s) => s.activePath);
  const assistantTabs = useFilesStore((s) => s.assistantTabs);
  const diffs = useDiffStore((s) => s.diffs);
  const activeKey = useDiffStore((s) => s.activeKey);
  const tabs = useMemo(() => editorTabs(openTabs, tabOrder, diffs), [openTabs, tabOrder, diffs]);
  const fileFocused = !diffFocused;
  const keys = useMemo(() => tabs.map(editorTabKey), [tabs]);
  const reorder = useStripReorder(keys, reorderEditorTabs);
  const [strip, setStrip] = useState<HTMLDivElement | null>(null);
  const stripRef = reorder.strip.ref;
  const attachStrip = useCallback(
    (node: HTMLDivElement | null) => {
      stripRef.current = node;
      setStrip(node);
    },
    [stripRef],
  );
  useSidewaysScroll(strip, ACTIVE_TAB);
  const drag = (tab: EditorTab): TabDrag => ({ reorderItem: reorder.item, dragging: reorder.dragging === editorTabKey(tab) });
  const renderTab = (tab: EditorTab) => {
    if (tab.kind === "file") {
      return (
        <FileTab
          {...drag(tab)}
          key={`f:${tab.id}`}
          path={tab.id}
          order={tab.order}
          active={tab.id === activePath && fileFocused}
          assistant={assistantTabs.includes(tab.id)}
          closeLabel={t(($) => $.editor.shell.closeFile, { name: basename(tab.id) })}
        />
      );
    }
    return (
      <DiffTab
        {...drag(tab)}
        key={`d:${tab.id}`}
        id={tab.id}
        diff={tab.d}
        active={activeKey === tab.id && diffFocused}
        closeLabel={t(($) => $.editor.shell.closeDiffTab, {
          name: tab.d.path ? basename(tab.d.path) : (tab.d.title ?? t(($) => $.editor.shell.diffCompare)),
        })}
        sideLabel={tab.d.title ?? t(($) => $.editor.shell[DIFF_TAB_SIDE_LABEL[tab.d.side]])}
      />
    );
  };

  return (
    <div
      {...reorder.strip}
      ref={attachStrip}
      className={cn("relative flex min-w-0 flex-1 items-center gap-[3px] overflow-x-auto no-scrollbar", SIDEWAYS_FADE)}
    >
      {tabs.length === 0 && (
        <span className="px-2 text-xs text-muted-foreground">
          {t(($) => $.editor.shell.noFileOpenTab)}
        </span>
      )}
      {tabs.map((tab) => renderTab(tab))}
      {reorder.indicator}
    </div>
  );
}

export function CloseAssistantTabsButton() {
  const { t } = useTranslation(["editor"]);
  const count = useFilesStore((s) => s.assistantTabs.length);
  if (count === 0) return null;
  const label = t(($) => $.editor.shell.closeAssistantTabsCount, { count });
  return (
    <div className="flex shrink-0 items-center gap-1 pl-1">
      <Tooltip label={label} side="bottom">
        <button
          type="button"
          aria-label={label}
          data-testid="editor-close-assistant-tabs"
          onClick={closeAssistantTabs}
          className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
        >
          <Sparkles className="size-3.5" aria-hidden />
          <span aria-hidden>{count}</span>
          <X className="size-3" aria-hidden />
        </button>
      </Tooltip>
    </div>
  );
}
