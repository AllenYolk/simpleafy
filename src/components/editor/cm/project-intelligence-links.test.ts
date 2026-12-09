// @vitest-environment jsdom

import { CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { setEditorDocumentPath } from "@simpleafy/editor";
import { afterEach, describe, expect, it } from "vitest";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { projectIntelligenceCompletion } from "./project-intelligence";
import { stubRangeGeometry } from "../../../../packages/editor/src/test-geometry";

stubRangeGeometry();

const FILES = [
  "main.tex",
  "notes/index.md",
  "notes/plan.md",
  "notes/Сведения о земельном участке.md",
  "chapters/one.typ",
  "chapters/two.typ",
  "img/map.png",
  ".simpleafy/build/main.pdf",
];

const views: EditorView[] = [];

function viewFor(active: string, doc: string): EditorView {
  const cursor = doc.indexOf("|");
  const text = cursor < 0 ? doc : doc.slice(0, cursor) + doc.slice(cursor + 1);
  useFilesStore.setState({
    projectId: "links",
    activePath: active,
    mainDoc: "main.tex",
    tree: FILES.map((path) => ({ path, is_dir: false })),
    files: { [active]: { content: text, dirty: false } },
  });
  setEditorDocumentPath(active);
  const view = new EditorView({
    parent: document.body.appendChild(document.createElement("div")),
    state: EditorState.create({ doc: text, selection: { anchor: cursor < 0 ? doc.length : cursor } }),
  });
  views.push(view);
  return view;
}

function complete(view: EditorView, explicit: boolean): CompletionResult | null {
  const value = projectIntelligenceCompletion(new CompletionContext(view.state, view.state.selection.main.head, explicit));
  if (value && typeof (value as Promise<unknown>).then === "function") throw new Error("expected a synchronous result");
  return value as CompletionResult | null;
}

function validForOf(result: CompletionResult | null): RegExp {
  if (!(result?.validFor instanceof RegExp)) throw new Error("expected a validFor pattern");
  return result.validFor;
}

function labels(result: CompletionResult | null): string[] {
  return (result?.options ?? []).map((option) => String(option.label));
}

function accept(view: EditorView, result: CompletionResult | null, label: string) {
  const option = result?.options.find((candidate) => candidate.label === label);
  if (!result || typeof option?.apply !== "function") throw new Error(`missing ${label}`);
  option.apply(view, option, result.from, view.state.selection.main.head);
  const text = view.state.doc.toString();
  const head = view.state.selection.main.head;
  return `${text.slice(0, head)}|${text.slice(head)}`;
}

afterEach(() => {
  while (views.length > 0) views.pop()?.destroy();
  document.body.replaceChildren();
  setEditorDocumentPath(null);
  useIndexStore.getState().reset();
  useFilesStore.setState({ projectId: null, activePath: null, files: {}, tree: [], mainDoc: "" });
});

describe("Ctrl+Space in a LaTeX \\href", () => {
  it("lists project files relative to the main document, but only when asked", () => {
    const view = viewFor("chapters/one.tex", String.raw`\href{|}{}`);
    expect(labels(complete(view, true))).toEqual(expect.arrayContaining(["notes/plan.md", "img/map.png"]));
    expect(labels(complete(view, false))).not.toContain("notes/plan.md");
  });

  it("fills the empty link text with the escaped file name", () => {
    const view = viewFor("chapters/one.tex", String.raw`\href{|}{}`);
    expect(accept(view, complete(view, true), "notes/plan.md")).toBe(String.raw`\href{notes/plan.md}{plan}|`);
  });

  it("keeps the list open and filtering while the path is typed after Ctrl+Space", () => {
    const validFor = validForOf(complete(viewFor("chapters/one.tex", String.raw`\href{no|}{}`), true));
    expect(validFor.test("notes/pl")).toBe(true);
    expect(validFor.test("notes/plan.md")).toBe(true);
    expect(validFor.test("notes}")).toBe(false);
    expect(validFor.test("notes plan")).toBe(false);
  });
});
