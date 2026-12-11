// @vitest-environment jsdom
import { EditorState, Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditScope } from "@/lib/edit-scope";
import {
  EMPTY_FROZEN_RANGE,
  editableLineBounds,
  frozenScopeExtension,
  frozenScopeField,
  isPositionFrozen,
  resolveFrozenRange,
  setFrozenScopeEffect,
  sourceOffsetToDocOffset,
  type FrozenScopeHintState,
} from "./frozen-scope";

const views: EditorView[] = [];

function mountView(doc: string, onHint?: (hint: FrozenScopeHintState) => void): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [frozenScopeExtension(onHint)],
    }),
  });
  views.push(view);
  return view;
}

afterEach(() => {
  for (const view of views.splice(0)) {
    const parent = view.dom.parentElement;
    view.destroy();
    parent?.remove();
  }
});

describe("frozen-scope pure geometry & CRLF conversion (#120)", () => {
  it("converts CRLF UTF-16 source offsets to normalized CodeMirror offsets without line drift", () => {
    const crlfSource = "\\section{Intro}\r\nLine two body\r\n\\section{Methods}\r\nMethod body\r\n";
    const doc = Text.of(crlfSource.split(/\r\n?|\n/u));
    const rawFrom = crlfSource.indexOf("\\section{Methods}");
    const rawTo = crlfSource.length;

    const cmFrom = sourceOffsetToDocOffset(crlfSource, rawFrom, doc);
    const cmTo = sourceOffsetToDocOffset(crlfSource, rawTo, doc);
    expect(doc.sliceString(cmFrom, cmTo)).toBe("\\section{Methods}\nMethod body\n");

    const scope: EditScope = {
      kind: "section",
      path: "main.tex",
      from: rawFrom,
      to: rawTo,
      text: crlfSource.slice(rawFrom, rawTo),
      label: "main.tex:3-4 · Methods",
    };
    const resolved = resolveFrozenRange(scope, "main.tex", crlfSource, doc);
    expect(resolved.mode).toBe("range");
    expect(editableLineBounds(resolved, doc)).toEqual({ startLine: 3, endLine: 4 });
  });

  it("freezes whole non-target files, clears target file scope, and ignores project (null) scope", () => {
    const doc = Text.of(["line 1", "line 2", "line 3"]);
    const fileScope: EditScope = {
      kind: "file",
      path: "sections/method.tex",
      from: 0,
      to: 10,
      text: "body",
      label: "sections/method.tex:1-3",
    };
    expect(resolveFrozenRange(null, "main.tex", undefined, doc)).toEqual(EMPTY_FROZEN_RANGE);
    expect(resolveFrozenRange(fileScope, "sections/method.tex", "body", doc)).toEqual(EMPTY_FROZEN_RANGE);
    expect(resolveFrozenRange(fileScope, "main.tex", "line 1\nline 2\nline 3", doc)).toMatchObject({
      mode: "whole-file",
      scopeLabel: "sections/method.tex:1-3",
    });
  });

  it("handles half-line selections at line boundaries while keeping position checks character-accurate", () => {
    const source = "Intro line\nPrefix target suffix\nOutro line";
    const doc = Text.of(source.split("\n"));
    const from = source.indexOf("target");
    const to = from + "target".length;
    const scope: EditScope = { kind: "selection", path: "main.tex", from, to, text: "target", label: "main.tex:2" };
    const state = resolveFrozenRange(scope, "main.tex", source, doc);
    expect(editableLineBounds(state, doc)).toEqual({ startLine: 2, endLine: 2 });
    expect(isPositionFrozen(state, doc, from - 2)).toBe(true);
    expect(isPositionFrozen(state, doc, from + 2)).toBe(false);
    expect(isPositionFrozen(state, doc, to + 2)).toBe(true);
  });
});

describe("frozenScopeExtension in CodeMirror (#120)", () => {
  it("decorates out-of-scope lines without horizontal border/padding shift, stays editable, maps edits, and clears immediately", () => {
    const source = "Frozen top\nEditable middle\nFrozen bottom";
    const hints: FrozenScopeHintState[] = [];
    const view = mountView(source, (hint) => hints.push(hint));

    const from = source.indexOf("Editable");
    const to = from + "Editable middle".length;
    const scope: EditScope = {
      kind: "selection",
      path: "main.tex",
      from,
      to,
      text: "Editable middle",
      label: "main.tex:2",
    };

    view.dispatch({ effects: setFrozenScopeEffect.of(resolveFrozenRange(scope, "main.tex", source, view.state.doc)) });

    const lines = [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-line")];
    expect(lines).toHaveLength(3);
    expect(lines[0].classList.contains("cm-frozen-line")).toBe(true);
    expect(lines[1].classList.contains("cm-frozen-line")).toBe(false);
    expect(lines[2].classList.contains("cm-frozen-line")).toBe(true);

    // Zero horizontal shift & full text contrast invariant: frozen and editable lines share identical padding-left, border-left-width, and opacity
    const frozenStyle = window.getComputedStyle(lines[0]);
    const normalStyle = window.getComputedStyle(lines[1]);
    expect(frozenStyle.paddingLeft).toBe(normalStyle.paddingLeft);
    expect(frozenStyle.borderLeftWidth).toBe(normalStyle.borderLeftWidth);
    expect(frozenStyle.opacity).toBe(normalStyle.opacity);

    // User can freely edit inside the frozen zone and boundaries remap via tr.changes
    expect(view.state.readOnly).toBe(false);
    view.dispatch({ changes: { from: 0, insert: "User " } });
    expect(view.state.doc.toString()).toContain("User Frozen top");
    const mapped = view.state.field(frozenScopeField);
    expect(mapped.editableFrom).toBe(from + 5);
    expect(mapped.editableTo).toBe(to + 5);
    expect(view.state.doc.sliceString(mapped.editableFrom, mapped.editableTo)).toBe("Editable middle");

    // Immediate clearance before any next turn
    view.dispatch({ effects: setFrozenScopeEffect.of(EMPTY_FROZEN_RANGE) });
    const afterClear = [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-frozen-line")];
    expect(afterClear).toHaveLength(0);
    expect(hints.at(-1)).toEqual({ visible: false, scopeLabel: null });
  });

  it("freezes all visible lines for non-target files and surfaces hint on left-edge hover", () => {
    const onHint = vi.fn();
    const view = mountView("Alpha\nBeta", onHint);
    const scope: EditScope = { kind: "file", path: "other.tex", from: 0, to: 5, text: "other", label: "other.tex:1" };
    view.dispatch({ effects: setFrozenScopeEffect.of(resolveFrozenRange(scope, "main.tex", "Alpha\nBeta", view.state.doc)) });

    const frozenLines = [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-frozen-line")];
    expect(frozenLines).toHaveLength(2);
    // Stub bounding rect so clientX - rect.left <= 16 triggers left-edge hover
    vi.spyOn(frozenLines[0], "getBoundingClientRect").mockReturnValue({
      left: 100, top: 0, right: 500, bottom: 20, width: 400, height: 20, x: 100, y: 0, toJSON: () => ({}),
    });
    frozenLines[0].dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 106 }));
    expect(onHint).toHaveBeenLastCalledWith({ visible: true, scopeLabel: "other.tex:1" });

    frozenLines[0].dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 250 }));
    expect(onHint).toHaveBeenLastCalledWith({ visible: false, scopeLabel: "other.tex:1" });
  });

  it("never animates text opacity or diagonal hatching on .cm-frozen-line and uses color-mix + --scope-boundary-muted", () => {
    const css = readFileSync(resolve(process.cwd(), "src/components/editor/cm/frozen-scope.css"), "utf8");
    expect(css).not.toMatch(/opacity\s*:/);
    expect(css).not.toContain("repeating-linear-gradient");
    expect(css).toContain("color-mix(");
    expect(css).toContain("var(--scope-boundary-muted)");
    expect(css).toContain("box-shadow: inset 2px 0 0 var(--scope-boundary-muted)");
  });

  it("renders a single labeled start divider and unlabeled end divider for range mode, handles first/last/empty ranges, and omits dividers in whole-file and none modes (#224)", () => {
    const source = "Line 1\nLine 2\nLine 3\nLine 4";
    const view = mountView(source);

    // 1. Middle range (line 2): labeled start + unlabeled end
    const from2 = source.indexOf("Line 2");
    const to2 = from2 + "Line 2".length;
    view.dispatch({
      effects: setFrozenScopeEffect.of(
        resolveFrozenRange(
          { kind: "selection", path: "main.tex", from: from2, to: to2, text: "Line 2", label: "Method" },
          "main.tex",
          source,
          view.state.doc,
        ),
      ),
    });
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-start"]')).toHaveLength(1);
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-label"]')).toHaveLength(1);
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-end"]')).toHaveLength(1);
    expect(view.dom.querySelector('[data-testid="scope-divider-end"]')?.textContent).toBe("");

    // 2. First-line range (line 1): start divider + end divider (trailing frozen lines exist)
    view.dispatch({
      effects: setFrozenScopeEffect.of(
        resolveFrozenRange(
          { kind: "selection", path: "main.tex", from: 0, to: 6, text: "Line 1", label: "Intro" },
          "main.tex",
          source,
          view.state.doc,
        ),
      ),
    });
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-start"]')).toHaveLength(1);
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-end"]')).toHaveLength(1);

    // 3. Last-line range (line 4): start divider only, NO end divider
    const from4 = source.indexOf("Line 4");
    view.dispatch({
      effects: setFrozenScopeEffect.of(
        resolveFrozenRange(
          { kind: "selection", path: "main.tex", from: from4, to: source.length, text: "Line 4", label: "Conclusion" },
          "main.tex",
          source,
          view.state.doc,
        ),
      ),
    });
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-start"]')).toHaveLength(1);
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-end"]')).toHaveLength(0);

    // 4. Empty range (from === to on line 2): still renders cleanly without throwing
    view.dispatch({
      effects: setFrozenScopeEffect.of({
        mode: "range",
        scopeLabel: "Empty",
        editableFrom: from2,
        editableTo: from2,
      }),
    });
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-start"]')).toHaveLength(1);

    // 5. Cross-file whole-file mode: NO inline divider
    view.dispatch({
      effects: setFrozenScopeEffect.of(
        resolveFrozenRange(
          { kind: "file", path: "other.tex", from: 0, to: 5, text: "other", label: "other.tex" },
          "main.tex",
          source,
          view.state.doc,
        ),
      ),
    });
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-start"]')).toHaveLength(0);
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-end"]')).toHaveLength(0);

    // 6. None mode: all dividers cleared
    view.dispatch({ effects: setFrozenScopeEffect.of(EMPTY_FROZEN_RANGE) });
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-start"]')).toHaveLength(0);
    expect(view.dom.querySelectorAll('[data-testid="scope-divider-end"]')).toHaveLength(0);
  });
});
