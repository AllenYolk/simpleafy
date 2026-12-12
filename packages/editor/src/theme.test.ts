// @vitest-environment jsdom

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { editorTheme } from "./theme";

const views: EditorView[] = [];

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
});

function mountedEditorCss(): string {
  return [...document.head.querySelectorAll("style")]
    .map((style) => style.textContent ?? "")
    .join("\n");
}

describe("editorTheme", () => {
  it("keeps wrapped continuation lines flush-aligned without hanging text-indent", () => {
    const view = new EditorView({
      state: EditorState.create({
        doc: "A long paragraph that wraps across multiple visual lines without adding a hanging indent.",
        extensions: [editorTheme(), EditorView.lineWrapping],
      }),
      parent: document.body.appendChild(document.createElement("div")),
    });
    views.push(view);

    const css = mountedEditorCss();
    const lineRuleMatch = css.match(/\.cm-line\s*\{[^}]*\}/gu) ?? [];
    expect(lineRuleMatch.length).toBeGreaterThan(0);
    for (const rule of lineRuleMatch) {
      expect(rule).not.toMatch(/text-indent/iu);
    }

    const line = view.contentDOM.querySelector<HTMLElement>(".cm-line");
    expect(line).not.toBeNull();
    const style = getComputedStyle(line as HTMLElement);
    expect(style.paddingLeft).toBe("8px");
    expect(style.paddingRight).toBe("18px");
  });
});
