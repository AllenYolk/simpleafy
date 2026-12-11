import "./frozen-scope.css";
import { type Extension, type Range, StateEffect, StateField, type Text } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { create } from "zustand";
import { i18n } from "@/i18n";
import type { EditScope } from "@/lib/edit-scope";
import { TextPositionIndex } from "@/lib/language-service/position";

export interface FrozenRangeState {
  readonly mode: "none" | "whole-file" | "range";
  readonly scopeLabel: string | null;
  readonly editableFrom: number;
  readonly editableTo: number;
}

export const EMPTY_FROZEN_RANGE: FrozenRangeState = {
  mode: "none",
  scopeLabel: null,
  editableFrom: 0,
  editableTo: 0,
};

export interface FrozenScopeHintState {
  readonly visible: boolean;
  readonly scopeLabel: string | null;
}

export const useFrozenScopeHintStore = create<FrozenScopeHintState>(() => ({
  visible: false,
  scopeLabel: null,
}));

export const useFrozenScopeModeStore = create<{ mode: FrozenRangeState["mode"]; scopeLabel: string | null }>(() => ({
  mode: "none",
  scopeLabel: null,
}));

export function setFrozenScopeHint(next: FrozenScopeHintState): void {
  const current = useFrozenScopeHintStore.getState();
  if (current.visible === next.visible && current.scopeLabel === next.scopeLabel) return;
  useFrozenScopeHintStore.setState(next);
}

export function setFrozenScopeMode(mode: FrozenRangeState["mode"], scopeLabel: string | null): void {
  const current = useFrozenScopeModeStore.getState();
  if (current.mode === mode && current.scopeLabel === scopeLabel) return;
  useFrozenScopeModeStore.setState({ mode, scopeLabel });
}

export function sourceOffsetToDocOffset(source: string, rawOffset: number, doc: Text): number {
  const clamped = Math.max(0, Math.min(rawOffset, source.length));
  const positions = new TextPositionIndex(source);
  const at = positions.offsetToPosition(clamped);
  const lineNumber = Math.max(1, Math.min(doc.lines, at.line + 1));
  const line = doc.line(lineNumber);
  return Math.max(line.from, Math.min(line.to, line.from + at.character));
}

export function resolveFrozenRange(
  activeScope: EditScope | null,
  activePath: string | null,
  rawSource: string | undefined,
  doc: Text,
): FrozenRangeState {
  if (!activeScope || !activePath) return EMPTY_FROZEN_RANGE;
  if (activePath !== activeScope.path) {
    return {
      mode: "whole-file",
      scopeLabel: activeScope.label,
      editableFrom: 0,
      editableTo: 0,
    };
  }
  if (activeScope.kind === "file") return EMPTY_FROZEN_RANGE;
  const source = rawSource ?? doc.toString();
  const from = sourceOffsetToDocOffset(source, activeScope.from, doc);
  const to = sourceOffsetToDocOffset(source, activeScope.to, doc);
  const editableFrom = Math.min(from, to);
  const editableTo = Math.max(from, to);
  return {
    mode: "range",
    scopeLabel: activeScope.label,
    editableFrom,
    editableTo,
  };
}

export function editableLineBounds(
  state: FrozenRangeState,
  doc: Text,
): { startLine: number; endLine: number } | null {
  if (state.mode !== "range") return null;
  const from = Math.max(0, Math.min(state.editableFrom, doc.length));
  const to = Math.max(from, Math.min(state.editableTo, doc.length));
  const startLine = doc.lineAt(from).number;
  const endOffset = to > from && doc.lineAt(to).from === to ? to - 1 : to;
  const endLine = doc.lineAt(Math.max(from, endOffset)).number;
  return { startLine, endLine };
}

export function isPositionFrozen(state: FrozenRangeState, _doc: Text, pos: number): boolean {
  if (state.mode === "none") return false;
  if (state.mode === "whole-file") return true;
  return pos < state.editableFrom || pos > state.editableTo;
}

export const setFrozenScopeEffect = StateEffect.define<FrozenRangeState>();

function sameFrozenRange(left: FrozenRangeState, right: FrozenRangeState): boolean {
  return (
    left.mode === right.mode &&
    left.scopeLabel === right.scopeLabel &&
    left.editableFrom === right.editableFrom &&
    left.editableTo === right.editableTo
  );
}

class ScopeDividerWidget extends WidgetType {
  constructor(
    private readonly kind: "start" | "end",
    private readonly label: string | null,
  ) {
    super();
  }

  eq(other: ScopeDividerWidget): boolean {
    return this.kind === other.kind && this.label === other.label;
  }

  toDOM(): HTMLElement {
    const row = document.createElement("div");
    row.className = "cm-scope-divider";
    row.setAttribute("data-testid", this.kind === "start" ? "scope-divider-start" : "scope-divider-end");
    row.setAttribute("aria-hidden", this.kind === "end" ? "true" : "false");

    const leftLine = document.createElement("span");
    leftLine.className = "cm-scope-divider-line";
    row.appendChild(leftLine);

    if (this.kind === "start") {
      const pill = document.createElement("span");
      pill.className = "cm-scope-divider-pill";
      pill.setAttribute("data-testid", "scope-divider-label");

      const svgNS = "http://www.w3.org/2000/svg";
      const icon = document.createElementNS(svgNS, "svg");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("fill", "none");
      icon.setAttribute("stroke", "currentColor");
      icon.setAttribute("stroke-width", "2");
      icon.setAttribute("aria-hidden", "true");
      const circle = document.createElementNS(svgNS, "circle");
      circle.setAttribute("cx", "12");
      circle.setAttribute("cy", "12");
      circle.setAttribute("r", "8");
      const dot = document.createElementNS(svgNS, "circle");
      dot.setAttribute("cx", "12");
      dot.setAttribute("cy", "12");
      dot.setAttribute("r", "3");
      icon.appendChild(circle);
      icon.appendChild(dot);
      pill.appendChild(icon);

      const text = document.createElement("span");
      text.textContent = this.label
        ? i18n.t(($) => $.editor.frozenScope.activeRange, { label: this.label })
        : i18n.t(($) => $.editor.frozenScope.outsideHint);
      pill.appendChild(text);
      row.appendChild(pill);

      const rightLine = document.createElement("span");
      rightLine.className = "cm-scope-divider-line";
      row.appendChild(rightLine);
    }

    return row;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildScopeDividerDecorations(state: FrozenRangeState, doc: Text): DecorationSet {
  if (state.mode !== "range") return Decoration.none;
  const bounds = editableLineBounds(state, doc);
  if (!bounds) return Decoration.none;
  const ranges: Range<Decoration>[] = [];
  const startLine = doc.line(bounds.startLine);
  ranges.push(
    Decoration.widget({
      widget: new ScopeDividerWidget("start", state.scopeLabel),
      block: true,
      side: -1,
    }).range(startLine.from),
  );
  if (bounds.endLine < doc.lines) {
    const endLine = doc.line(bounds.endLine);
    ranges.push(
      Decoration.widget({
        widget: new ScopeDividerWidget("end", null),
        block: true,
        side: 1,
      }).range(endLine.to),
    );
  }
  return Decoration.set(ranges, true);
}

export const frozenScopeField = StateField.define<FrozenRangeState>({
  create: () => EMPTY_FROZEN_RANGE,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setFrozenScopeEffect)) return effect.value;
    }
    if (tr.docChanged && value.mode === "range") {
      const nextFrom = Math.max(0, Math.min(tr.changes.mapPos(value.editableFrom, 1), tr.newDoc.length));
      const nextTo = Math.max(nextFrom, Math.min(tr.changes.mapPos(value.editableTo, 1), tr.newDoc.length));
      if (nextFrom !== value.editableFrom || nextTo !== value.editableTo) {
        return { ...value, editableFrom: nextFrom, editableTo: nextTo };
      }
    }
    return value;
  },
});

export const scopeDividerField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    const prev = tr.startState.field(frozenScopeField, false);
    const next = tr.state.field(frozenScopeField, false);
    if (!next || next.mode !== "range") return Decoration.none;
    if (tr.docChanged || !prev || !sameFrozenRange(prev, next)) {
      return buildScopeDividerDecorations(next, tr.newDoc);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const FROZEN_LINE_DECORATION = Decoration.line({ class: "cm-frozen-line" });
const LEFT_EDGE_HOVER_PX = 16;

function buildVisibleFrozenDecorations(view: EditorView): DecorationSet {
  const state = view.state.field(frozenScopeField, false);
  if (!state || state.mode === "none") return Decoration.none;
  const doc = view.state.doc;
  const bounds = editableLineBounds(state, doc);
  const ranges: Range<Decoration>[] = [];
  const seenLines = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    const firstLine = doc.lineAt(from).number;
    const lastLine = doc.lineAt(to).number;
    for (let lineNum = firstLine; lineNum <= lastLine; lineNum += 1) {
      if (seenLines.has(lineNum)) continue;
      seenLines.add(lineNum);
      if (bounds && lineNum >= bounds.startLine && lineNum <= bounds.endLine) continue;
      ranges.push(FROZEN_LINE_DECORATION.range(doc.line(lineNum).from));
    }
  }
  return Decoration.set(ranges, true);
}

export function frozenScopeExtension(
  onHintChange: (hint: FrozenScopeHintState) => void = setFrozenScopeHint,
): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      hoveringEdge = false;
      private readonly onMouseMove: (event: MouseEvent) => void;
      private readonly onMouseLeave: () => void;

      constructor(readonly view: EditorView) {
        this.decorations = buildVisibleFrozenDecorations(view);
        this.onMouseMove = (event: MouseEvent) => {
          const target = event.target instanceof Element ? event.target.closest(".cm-frozen-line") : null;
          if (!target) {
            if (this.hoveringEdge) {
              this.hoveringEdge = false;
              this.syncHint();
            }
            return;
          }
          const rect = target.getBoundingClientRect();
          const nearLeftEdge = event.clientX - rect.left <= LEFT_EDGE_HOVER_PX;
          if (nearLeftEdge !== this.hoveringEdge) {
            this.hoveringEdge = nearLeftEdge;
            this.syncHint();
          }
        };
        this.onMouseLeave = () => {
          if (!this.hoveringEdge) return;
          this.hoveringEdge = false;
          this.syncHint();
        };
        view.contentDOM.addEventListener("mousemove", this.onMouseMove);
        view.contentDOM.addEventListener("mouseleave", this.onMouseLeave);
        this.syncHint();
      }

      update(update: ViewUpdate) {
        const prev = update.startState.field(frozenScopeField, false);
        const next = update.state.field(frozenScopeField, false);
        if (
          update.docChanged ||
          update.viewportChanged ||
          (prev && next && !sameFrozenRange(prev, next))
        ) {
          this.decorations = buildVisibleFrozenDecorations(update.view);
          if (next?.mode === "none") this.hoveringEdge = false;
        }
        if (
          update.selectionSet ||
          update.focusChanged ||
          update.docChanged ||
          (prev && next && !sameFrozenRange(prev, next))
        ) {
          this.syncHint();
        }
      }

      syncHint() {
        const state = this.view.state.field(frozenScopeField, false);
        if (!state || state.mode === "none") {
          setFrozenScopeMode("none", null);
          onHintChange({ visible: false, scopeLabel: null });
          return;
        }
        setFrozenScopeMode(state.mode, state.scopeLabel);
        const cursorInFrozen =
          this.view.hasFocus &&
          isPositionFrozen(state, this.view.state.doc, this.view.state.selection.main.head);
        onHintChange({
          visible: cursorInFrozen || this.hoveringEdge,
          scopeLabel: state.scopeLabel,
        });
      }

      destroy() {
        this.view.contentDOM.removeEventListener("mousemove", this.onMouseMove);
        this.view.contentDOM.removeEventListener("mouseleave", this.onMouseLeave);
        setFrozenScopeMode("none", null);
        onHintChange({ visible: false, scopeLabel: null });
      }
    },
    {
      decorations: (value) => value.decorations,
    },
  );
  return [frozenScopeField, scopeDividerField, plugin];
}
