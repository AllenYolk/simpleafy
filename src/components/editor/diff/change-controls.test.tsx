// @vitest-environment jsdom

import { cleanup, fireEvent, render } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { getChunks } from "@codemirror/merge";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../cm/theme", () => ({ editorTheme: () => [] }));

import { ControlWidget, type DiffChangeControl, editorPositions, useChangeControls } from "./change-controls";
import { InlineDiffPreview } from "./InlineDiffPreview";

const OLD = "one two three\nkeep\n";
const NEW = "one 2 three\nkeep\nfour\n";

function controls(overrides: Partial<DiffChangeControl>[] = []): DiffChangeControl[] {
  const base: DiffChangeControl[] = [
    {
      fromA: 4,
      toA: 7,
      fromB: 4,
      toB: 5,
      muted: false,
      actions: [
        {
          id: "accept",
          label: "Accept",
          name: "Accept the change on line 1",
          disabled: false,
          busy: false,
          run: vi.fn(),
        },
        {
          id: "reject",
          label: "Reject",
          name: "Reject the change on line 1",
          disabled: false,
          busy: false,
          run: vi.fn(),
        },
      ],
    },
    {
      fromA: 19,
      toA: 19,
      fromB: 17,
      toB: 22,
      statusLabel: "Edited",
      statusName: "The change on line 3 was edited",
      title: "Changed after this turn",
      muted: false,
      actions: [],
    },
  ];
  return base.map((control, index) => ({ ...control, ...overrides[index] }));
}

function Controlled({
  list,
  oldText = OLD,
  newText = NEW,
}: Readonly<{ list?: DiffChangeControl[]; oldText?: string; newText?: string }>) {
  const setup = useChangeControls(list);
  return <InlineDiffPreview path="main.tex" oldText={oldText} newText={newText} setup={setup} />;
}

function previewView(container: HTMLElement): EditorView {
  const content = container.querySelector(".cm-content");
  const view = content ? EditorView.findFromDOM(content as HTMLElement) : null;
  if (!view) throw new Error("the diff preview editor is not mounted");
  return view;
}

function shownChanges(view: EditorView): number[][] {
  return (getChunks(view.state)?.chunks ?? []).flatMap((chunk) =>
    chunk.changes.map((change) => [
      chunk.fromA + change.fromA,
      chunk.fromA + change.toA,
      chunk.fromB + change.fromB,
      chunk.fromB + change.toB,
    ]),
  );
}

function control(container: HTMLElement, name: string): HTMLElement | null {
  return (
    (container.querySelector(`[aria-label="${name}"]`) as HTMLElement | null) ??
    ([...container.querySelectorAll<HTMLElement>("[data-change-control]")].find((node) =>
      node.textContent?.includes(name),
    ) ??
      null)
  );
}

afterEach(() => cleanup());

describe("useChangeControls", () => {
  it("shows exactly the listed changes, each with its own accept and reject controls", () => {
    const listed = controls();
    const { container } = render(<Controlled list={listed} />);
    const view = previewView(container);
    expect(shownChanges(view)).toEqual([
      [4, 7, 4, 5],
      [19, 19, 17, 22],
    ]);

    const accept = control(container, "Accept the change on line 1");
    const reject = control(container, "Reject the change on line 1");
    expect(accept?.tagName).toBe("BUTTON");
    expect(accept).toHaveTextContent("Accept");
    expect(reject?.tagName).toBe("BUTTON");
    expect(reject).toHaveTextContent("Reject");
    expect(reject).toHaveAttribute("type", "button");
    fireEvent.mouseDown(reject as HTMLElement);
    expect(view.state.selection.main.head).toBe(0);
    fireEvent.click(accept as HTMLElement);
    expect(listed[0].actions[0].run).toHaveBeenCalledTimes(1);
    fireEvent.click(reject as HTMLElement);
    expect(listed[0].actions[1].run).toHaveBeenCalledTimes(1);

    const edited = control(container, "The change on line 3 was edited");
    expect(edited?.tagName).toBe("SPAN");
    const editedBadge = edited?.querySelector("[aria-describedby]");
    expect(editedBadge).not.toBeNull();
    expect(editedBadge).not.toHaveAttribute("title");
    const editedDescId = editedBadge?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(editedDescId)).toHaveTextContent("Changed after this turn");
    expect(edited?.querySelector('[aria-hidden="true"]')).toHaveTextContent("Edited");
    expect(edited?.querySelector(".sr-only")).toHaveTextContent("The change on line 3 was edited");
    expect(container.querySelector(".cm-change-undone")).toBeNull();
  });

  it("updates the controls in place when only their states change", () => {
    const first = controls();
    const { container, rerender } = render(<Controlled list={first} />);
    const view = previewView(container);
    const run = vi.fn();
    rerender(
      <Controlled
        list={controls([
          {
            muted: true,
            statusLabel: "Rejected",
            actions: [
              {
                id: "accept",
                label: "Accept",
                name: "Accept the change on line 1",
                disabled: false,
                busy: true,
                run,
              },
            ],
          },
        ])}
      />,
    );
    expect(previewView(container)).toBe(view);
    view.dispatch({ selection: { anchor: 3 } });
    const accept = control(container, "Accept the change on line 1");
    expect(accept).toHaveTextContent("Accept");
    expect(accept).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".cm-change-undone")?.textContent).toBe("2");
    fireEvent.click(accept as HTMLElement);
    expect(run).toHaveBeenCalledTimes(1);
    expect(first[0].actions[0].run).not.toHaveBeenCalled();

    rerender(
      <Controlled
        list={controls([
          {
            title: "Wait",
            actions: [
              {
                id: "reject",
                label: "Reject",
                name: "Reject the change on line 1",
                disabled: true,
                busy: false,
                run: vi.fn(),
              },
            ],
          },
        ])}
      />,
    );
    const waiting = control(container, "Reject the change on line 1");
    expect(waiting).toBeDisabled();
    expect(waiting).not.toHaveAttribute("title");
    const waitDescId = waiting?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(waitDescId)).toHaveTextContent("Wait");
  });

  it("distinguishes out-of-scope reversion from manual undo and refreshes when reversionReason changes (#121)", () => {
    const manualControl = controls([
      {
        muted: true,
        reversionReason: "manual",
        statusLabel: "Rejected",
        statusName: "Change 1 rejected",
        actions: [
          { id: "accept", label: "Accept", name: "Accept change 1", disabled: false, busy: false, run: vi.fn() },
        ],
      },
    ]);
    const oosControl = controls([
      {
        muted: true,
        reversionReason: "out-of-scope",
        statusLabel: "Out-of-scope reverted",
        statusName: "Change 1 reverted as out-of-scope",
        actions: [
          { id: "accept", label: "Keep anyway", name: "Keep anyway: main.tex line 1", disabled: false, busy: false, run: vi.fn() },
        ],
      },
    ]);
    const wManual = new ControlWidget(manualControl[0], 0, vi.fn());
    const wOos = new ControlWidget(oosControl[0], 0, vi.fn());
    expect(wManual.eq(wOos)).toBe(false);
    expect(wOos.eq(new ControlWidget(oosControl[0], 0, vi.fn()))).toBe(true);

    const { container, rerender } = render(<Controlled list={manualControl} />);
    const manualBadge = container.querySelector('[data-reversion-reason="manual"] > span[data-reversion-reason="manual"]');
    expect(manualBadge).toHaveTextContent("Rejected");
    expect(manualBadge?.querySelector("svg")).toBeNull();

    rerender(<Controlled list={oosControl} />);
    const oosBadge = container.querySelector('span[data-reversion-reason="out-of-scope"]');
    expect(oosBadge).toHaveTextContent("Out-of-scope reverted");
    expect(oosBadge?.querySelector("svg")).not.toBeNull();
    expect(container.querySelector("[title]")).toBeNull();
  });

  it("builds a new view when the changes move, and a plain one without changes", () => {
    const { container, rerender } = render(<Controlled list={controls()} />);
    const view = previewView(container);
    rerender(<Controlled list={controls().slice(0, 1)} />);
    const moved = previewView(container);
    expect(moved).not.toBe(view);
    expect(control(container, "The change on line 3 was edited")).toBeNull();

    rerender(<Controlled />);
    expect(previewView(container)).not.toBe(moved);
    expect(container.querySelector("[data-change-control]")).toBeNull();
  });
});

describe("editorPositions", () => {
  it("counts each CRLF line break as one position, the way CodeMirror does", () => {
    const before = "one\r\ntwo three\r\n";
    const after = "one\r\ntwo 3\r\n";
    const inA = editorPositions(before);
    const inB = editorPositions(after);
    expect([0, 3, 5, 9, 14, 16].map(inA)).toEqual([0, 3, 4, 8, 13, 14]);
    expect([0, 5, 9].map(editorPositions("one\ntwo\rthree"))).toEqual([0, 5, 9]);

    const [change] = controls([{ fromA: inA(9), toA: inA(14), fromB: inB(9), toB: inB(10), muted: true }]);
    const { container } = render(<Controlled list={[change]} oldText={before} newText={after} />);
    expect(shownChanges(previewView(container))).toEqual([[8, 13, 8, 9]]);
    expect(container.querySelector(".cm-change-undone")?.textContent).toBe("3");
  });
});
