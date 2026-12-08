import { useEffect, useRef } from "react";
import { type Extension, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { Change, type DiffConfig } from "@codemirror/merge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DiffSetup } from "./InlineDiffPreview";

export type DiffChangeActionId = "accept" | "reject";

export interface DiffChangeAction {
  id: DiffChangeActionId;
  label: string;
  name: string;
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
  title?: string;
  muted: boolean;
  actions: readonly DiffChangeAction[];
}

const setControls = StateEffect.define<readonly DiffChangeControl[]>();
const UNDONE = Decoration.mark({ class: "cm-change-undone line-through opacity-55" });

const CONTROL_CLASS = cn(
  buttonVariants({ variant: "outline", size: "xs" }),
  "cm-change-control h-4 px-1.5 align-baseline font-sans text-[0.625rem] leading-none",
);

class ControlWidget extends WidgetType {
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
    if (control.statusLabel) {
      const note = document.createElement("span");
      note.className = cn(CONTROL_CLASS, "border-transparent text-muted-foreground");
      if (control.title) note.title = control.title;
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
    }
    for (const action of control.actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = CONTROL_CLASS;
      button.textContent = action.label;
      button.setAttribute("aria-label", action.name);
      button.dataset.changeControl = String(this.position);
      button.dataset.changeAction = action.id;
      const title = action.title ?? control.title;
      if (title) button.title = title;
      button.disabled = action.disabled;
      if (action.busy) button.setAttribute("aria-busy", "true");
      button.addEventListener("click", () => this.runAt(this.position, action.id));
      wrapper.append(button);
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
