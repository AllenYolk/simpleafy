import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { trackPointerDrag } from "@simpleafy/workspace/drag";
import { contains, nearestEdge, zoneAt, zoneRect, type Rect } from "@simpleafy/workspace/geometry";
import { PANES, isMovablePane, moveChanges, usePaneLayoutStore, type DropTarget, type PaneId } from "@/store/pane-layout";

const DROP_INSET_PX = 4;
const OUTER_EDGE_PX = 24;
const EDGE_SHARE = 0.25;
const OUTER_STRIP_SHARE = 0.25;
const PANE_IDS: readonly string[] = PANES;
const INTERACTIVE = [
  "button",
  "a[href]",
  "input",
  "textarea",
  "select",
  "label",
  "summary",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='button']",
  "[role='tab']",
  "[role='link']",
  "[role='menuitem']",
  "[role='checkbox']",
  "[role='switch']",
  "[role='radio']",
  "[role='slider']",
  "[role='combobox']",
  "[role='textbox']",
  "[role='option']",
  "[aria-haspopup]",
  "[data-state]",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export const PANE_BAR_CLASS = "group/pane-bar data-[pane-grab=true]:cursor-grab";

export interface PaneReorder {
  movable(pane: PaneId): boolean;
  begin(pane: PaneId, bar: HTMLElement, event: ReactPointerEvent<HTMLElement>): void;
}

const PaneReorderContext = createContext<PaneReorder | null>(null);

export function usePaneReorder(): PaneReorder | null {
  return useContext(PaneReorderContext);
}

export function PaneDragGrip({ pane }: Readonly<{ pane: PaneId }>) {
  const reorder = usePaneReorder();
  const { t } = useTranslation(["shell"]);
  if (!reorder?.movable(pane)) return null;
  return (
    <Tooltip
      label={t(($) => $.shell.toolbar.dragPanesHint)}
      wide
      className="mx-0.5 shrink-0 self-center cursor-grab text-muted-foreground opacity-30 transition-opacity hover:opacity-100 focus-within:opacity-100 group-hover/pane-bar:opacity-100 group-focus-within/pane-bar:opacity-100 group-data-[pane-dragging=true]/pane-bar:opacity-100"
    >
      <GripVertical aria-hidden data-pane-drag-grip="" data-testid={`pane-drag-grip-${pane}`} className="size-3.5" />
    </Tooltip>
  );
}

export function paneOfElement(element: Element | null): PaneId | null {
  let panel = element?.closest("[data-panel]") ?? null;
  while (panel) {
    if (PANE_IDS.includes(panel.id)) return panel.id as PaneId;
    panel = panel.parentElement?.closest("[data-panel]") ?? null;
  }
  return null;
}

export function emptyBarTarget(target: EventTarget | null, bar: Element): boolean {
  if (!(target instanceof Element) || !bar.contains(target)) return false;
  const control = target.closest(INTERACTIVE);
  return control === null || control.contains(bar);
}

interface PaneDrop {
  pane: PaneId;
  target: DropTarget;
  box: Rect;
}

function inset(box: Rect): Rect {
  return {
    left: box.left + DROP_INSET_PX,
    top: box.top + DROP_INSET_PX,
    width: Math.max(0, box.width - 2 * DROP_INSET_PX),
    height: Math.max(0, box.height - 2 * DROP_INSET_PX),
  };
}

function paneRects(root: HTMLElement, dragged: PaneId): { pane: PaneId; rect: DOMRect }[] {
  return [...root.querySelectorAll<HTMLElement>("[data-panel]")]
    .filter((element) => PANE_IDS.includes(element.id) && element.id !== dragged)
    .map((element) => ({ pane: element.id as PaneId, rect: element.getBoundingClientRect() }))
    .filter(({ rect }) => rect.width > 0 && rect.height > 0);
}

function zoneUnder(root: HTMLElement, pane: PaneId, x: number, y: number): PaneDrop | null {
  if (!isMovablePane(pane)) return null;
  const area = root.getBoundingClientRect();
  const [edge, edgeDistance] = nearestEdge(area, x, y, false);
  if (edgeDistance < 0) return null;
  const own = root.querySelector(`[data-panel][id="${pane}"]`)?.getBoundingClientRect();
  if (edgeDistance <= OUTER_EDGE_PX && edge !== "left" && !(own && contains(own, x, y))) {
    return { pane, target: { kind: "edge", side: edge }, box: inset(zoneRect(area, edge, OUTER_STRIP_SHARE)) };
  }
  const hit = paneRects(root, pane).find(({ rect }) => contains(rect, x, y));
  if (!hit) return null;
  const side = zoneAt(hit.rect, x, y, EDGE_SHARE);
  if (side === "center") return null;
  if (hit.pane === "sidebar" && side !== "right") return null;
  return { pane, target: { kind: "pane", pane: hit.pane, side }, box: inset(zoneRect(hit.rect, side)) };
}

function dropAt(root: HTMLElement, pane: PaneId, x: number, y: number): PaneDrop | null {
  const drop = zoneUnder(root, pane, x, y);
  return drop && moveChanges(usePaneLayoutStore.getState().layout, pane, drop.target) ? drop : null;
}

export function PaneReorderProvider({
  rootRef,
  visiblePanes,
  children,
}: Readonly<{
  rootRef: RefObject<HTMLElement | null>;
  visiblePanes: readonly PaneId[];
  children: ReactNode;
}>) {
  const cleanup = useRef<(() => void) | null>(null);
  const [drag, setDrag] = useState<{ pane: PaneId; source: Rect | null; drop: PaneDrop | null } | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  const visibleKey = visiblePanes.join("|");

  const reorder = useMemo<PaneReorder>(() => {
    const visible = visibleKey === "" ? [] : visibleKey.split("|");
    const movableVisible = visible.filter((id) => isMovablePane(id as PaneId));
    return {
      movable(pane) {
        return isMovablePane(pane) && movableVisible.length > 1 && movableVisible.includes(pane);
      },
      begin(pane, bar, event) {
        const root = rootRef.current;
        if (!root) return;
        cleanup.current?.();
        event.preventDefault();
        let latest: PaneDrop | null = null;
        let source: Rect | null = null;
        cleanup.current = trackPointerDrag(event, {
          start() {
            bar.dataset.paneDragging = "true";
            const own = root.querySelector(`[data-panel][id="${pane}"]`)?.getBoundingClientRect();
            source = own && own.width > 0 && own.height > 0 ? inset(own) : null;
            setDrag({ pane, source, drop: null });
          },
          move(point) {
            latest = dropAt(root, pane, point.clientX, point.clientY);
            setDrag({ pane, source, drop: latest });
          },
          end(dropped) {
            delete bar.dataset.paneDragging;
            cleanup.current = null;
            setDrag(null);
            if (dropped && latest) usePaneLayoutStore.getState().move(pane, latest.target);
          },
        });
      },
    };
  }, [rootRef, visibleKey]);

  const drop = drag?.drop ?? null;

  return (
    <PaneReorderContext.Provider value={reorder}>
      {children}
      {drag &&
        createPortal(
          <div aria-hidden data-pane-reorder="dragging" className="fixed inset-0 z-50 cursor-grabbing select-none">
            {drag.source && (
              <div
                data-pane-drag-source={drag.pane}
                className="pointer-events-none fixed rounded-md border border-dashed border-primary/50 bg-primary/10"
                style={drag.source}
              />
            )}
            {drop && (
              <div
                data-pane-drop={drop.target.kind === "edge" ? `edge-${drop.target.side}` : `${drop.target.pane}-${drop.target.side}`}
                className="pointer-events-none fixed rounded-md border border-primary bg-primary/15 transition-[left,top,width,height] duration-100 motion-reduce:transition-none"
                style={drop.box}
              />
            )}
          </div>,
          document.body,
        )}
    </PaneReorderContext.Provider>
  );
}

export interface PaneBarProps {
  "data-pane-bar"?: "";
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: ReactPointerEvent<HTMLElement>) => void;
}

function showGrab(bar: HTMLElement): void {
  bar.dataset.paneGrab = "true";
}

function clearGrab(bar: HTMLElement): void {
  delete bar.dataset.paneGrab;
}

export function usePaneBar(): PaneBarProps {
  const reorder = usePaneReorder();
  return useMemo<PaneBarProps>(() => {
    if (!reorder) return {};
    const grabbable = (event: ReactPointerEvent<HTMLElement>): PaneId | null => {
      if (document.fullscreenElement) return null;
      const pane = paneOfElement(event.currentTarget);
      if (pane === null || !reorder.movable(pane)) return null;
      return emptyBarTarget(event.target, event.currentTarget) ? pane : null;
    };
    return {
      "data-pane-bar": "",
      onPointerDown(event) {
        if (event.button !== 0 || event.defaultPrevented) return;
        const pane = grabbable(event);
        if (pane !== null) reorder.begin(pane, event.currentTarget, event);
      },
      onPointerMove(event) {
        if (event.buttons === 0 && grabbable(event) !== null) showGrab(event.currentTarget);
        else clearGrab(event.currentTarget);
      },
      onPointerLeave(event) {
        clearGrab(event.currentTarget);
      },
    };
  }, [reorder]);
}
