import { useEffect, useRef } from "react";
import { type Extension, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { Change, type DiffConfig } from "@codemirror/merge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DiffSetup } from "./InlineDiffPreview";

export type DiffChangeActionId = "accept" | "reject";
export type DiffChangeReversionReason = "manual" | "out-of-scope";

export interface DiffChangeAction {
  id: DiffChangeActionId;
  label: string;
  name: string;
  description?: string;
  title?: string;
  disabled: boolean;
  busy: boolean;
  run: () => void;
}

export interface DiffChangeControl {
  fromA: number;
  toA: number;
  fromB: number;
  toB: number;
  statusLabel?: string;
  statusName?: string;
  reversionReason?: DiffChangeReversionReason;
  description?: string;
  title?: string;
  muted: boolean;
  actions: readonly DiffChangeAction[];
}

const setControls = StateEffect.define<readonly DiffChangeControl[]>();
const UNDONE = Decoration.mark({ class: "cm-change-undone line-through opacity-55" });

const CONTROL_CLASS = cn(
  buttonVariants({ variant: "outline", size: "xs" }),
  "cm-change-control h-[18px] rounded-[4px] px-1.5 align-baseline font-sans text-[0.6875rem] leading-none",
);

const OUT_OF_SCOPE_BADGE_CLASS =
  "cm-change-control inline-flex h-[18px] items-center gap-1 rounded-[4px] border border-border bg-background/95 px-1.5 align-baseline font-sans text-[0.6875rem] font-medium leading-none text-[var(--signal,oklch(0.50_0.12_252))] dark:text-[var(--signal,oklch(0.72_0.10_252))]";

let widgetDescSeq = 0;

function createShieldOffSvg(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", "size-3.5 shrink-0");
  for (const d of [
    "m2 2 20 20",
    "M5 5a1 1 0 0 0-1 1v7c0 5 3.5 7.5 7.67 8.94a1 1 0 0 0 .67.01c2.35-.82 4.48-1.97 5.9-3.71",
    "M9.309 3.652A12.252 12.252 0 0 0 11.24 2.28a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1v7a9.784 9.784 0 0 1-.08 1.264",
  ]) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function attachSrDescription(wrapper: HTMLElement, target: HTMLElement, text: string | undefined): void {
  if (!text) return;
  const id = `cm-change-desc-${++widgetDescSeq}`;
  const hidden = document.createElement("span");
  hidden.id = id;
  hidden.className = "sr-only";
  hidden.textContent = text;
  wrapper.append(hidden);
  target.setAttribute("aria-describedby", id);
}

export class ControlWidget extends WidgetType {
  constructor(
    readonly control: DiffChangeControl,
    readonly position: number,
    readonly runAt: (position: number, actionId: DiffChangeActionId) => void,
  ) {
    super();
  }

  eq(other: ControlWidget): boolean {
    const mine = this.control;
    const theirs = other.control;
    if (
      other.position !== this.position ||
      theirs.statusLabel !== mine.statusLabel ||
      theirs.statusName !== mine.statusName ||
      theirs.reversionReason !== mine.reversionReason ||
      theirs.description !== mine.description ||
      theirs.title !== mine.title ||
      theirs.muted !== mine.muted ||
      theirs.actions.length !== mine.actions.length
    ) {
      return false;
    }
    return mine.actions.every((action, index) => {
      const next = theirs.actions[index];
      return (
        next.id === action.id &&
        next.label === action.label &&
        next.name === action.name &&
        next.description === action.description &&
        next.title === action.title &&
        next.disabled === action.disabled &&
        next.busy === action.busy
      );
    });
  }

  toDOM(): HTMLElement {
    const { control } = this;
    const wrapper = document.createElement("span");
    wrapper.className = "cm-change-controls ml-1.5 inline-flex items-center gap-1 align-baseline";
    wrapper.dataset.changeControl = String(this.position);
    if (control.reversionReason) {
      wrapper.dataset.reversionReason = control.reversionReason;
    }
    const controlDesc = control.description ?? control.title;
    if (control.statusLabel) {
      const note = document.createElement("span");
      const isOutOfScope = control.reversionReason === "out-of-scope";
      note.className = isOutOfScope
        ? OUT_OF_SCOPE_BADGE_CLASS
        : cn(CONTROL_CLASS, "border-transparent text-muted-foreground");
      if (control.reversionReason) {
        note.dataset.reversionReason = control.reversionReason;
      }
      if (isOutOfScope) {
        note.append(createShieldOffSvg());
      }
      const shown = document.createElement("span");
      shown.setAttribute("aria-hidden", "true");
      shown.textContent = control.statusLabel;
      note.append(shown);
      if (control.statusName) {
        const spoken = document.createElement("span");
        spoken.className = "sr-only";
        spoken.textContent = control.statusName;
        note.append(spoken);
      }
      wrapper.append(note);
      attachSrDescription(wrapper, note, controlDesc);
    }
    for (const action of control.actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = CONTROL_CLASS;
      button.textContent = action.label;
      button.setAttribute("aria-label", action.name);
      button.dataset.changeControl = String(this.position);
      button.dataset.changeAction = action.id;
      button.disabled = action.disabled;
      if (action.busy) button.setAttribute("aria-busy", "true");
      button.addEventListener("click", () => this.runAt(this.position, action.id));
      wrapper.append(button);
      attachSrDescription(wrapper, button, action.description ?? action.title ?? controlDesc);
    }
    return wrapper;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function decorationsOf(
  controls: readonly DiffChangeControl[],
  runAt: (position: number, actionId: DiffChangeActionId) => void,
  length: number,
): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  controls.forEach((control, position) => {
    const from = Math.min(control.fromB, length);
    const to = Math.min(Math.max(control.toB, from), length);
    if (control.muted && to > from) ranges.push(UNDONE.range(from, to));
    ranges.push(Decoration.widget({ widget: new ControlWidget(control, position, runAt), side: 1 }).range(to));
  });
  return Decoration.set(ranges, true);
}

function changeControls(runAt: (position: number, actionId: DiffChangeActionId) => void): Extension {
  return StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(value, transaction) {
      for (const effect of transaction.effects) {
        if (effect.is(setControls)) return decorationsOf(effect.value, runAt, transaction.state.doc.length);
      }
      return value;
    },
    provide: (decorations) => EditorView.decorations.from(decorations),
  });
}

function showChangeControls(view: EditorView, controls: readonly DiffChangeControl[]): void {
  view.dispatch({ effects: setControls.of(controls) });
}

function controlledDiff(controls: () => readonly DiffChangeControl[]): DiffConfig {
  return {
    override: () =>
      [...controls()]
        .sort((left, right) => left.fromA - right.fromA)
        .map((control) => new Change(control.fromA, control.toA, control.fromB, control.toB)),
  };
}

export function editorPositions(text: string): (offset: number) => number {
  const ends: number[] = [];
  for (let at = text.indexOf("\r\n"); at >= 0; at = text.indexOf("\r\n", at + 2)) ends.push(at + 2);
  return (offset) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (ends[middle] <= offset) low = middle + 1;
      else high = middle;
    }
    return offset - low;
  };
}

export function useChangeControls(controls: readonly DiffChangeControl[] | undefined): DiffSetup | undefined {
  const latest = useRef(controls);
  latest.current = controls;
  const shown = useRef<EditorView | null>(null);
  const built = useRef<{ layout: string; setup: DiffSetup } | null>(null);
  const layout = controls?.map((control) => `${control.fromA}-${control.toA}-${control.fromB}-${control.toB}`).join(",");
  if (layout === undefined) {
    built.current = null;
  } else if (built.current?.layout !== layout) {
    built.current = {
      layout,
      setup: {
        diffConfig: controlledDiff(() => latest.current ?? []),
        extension: changeControls((position, actionId) =>
          latest.current?.[position]?.actions.find((action) => action.id === actionId)?.run(),
        ),
        mounted(view) {
          shown.current = view;
          if (view) showChangeControls(view, latest.current ?? []);
        },
      },
    };
  }
  useEffect(() => {
    if (shown.current && controls) showChangeControls(shown.current, controls);
  }, [controls]);
  return built.current?.setup;
}
