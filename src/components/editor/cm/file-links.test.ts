// @vitest-environment jsdom

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TREE_DRAG_TYPE } from "@/lib/tree-drag";
import { useFilesStore } from "@/store/files";
import { setEditorView } from "./controller";
import { appLinkInsertion, fileLinkInsertion, projectFileLinksExtension } from "./file-links";

const views: EditorView[] = [];

function withoutCursor(doc: string, cursor: number): string {
  return cursor < 0 ? doc : doc.slice(0, cursor) + doc.slice(cursor + 1);
}

function open(activePath: string, doc: string, mainDoc = "main.tex"): EditorView {
  useFilesStore.setState({ projectId: "links", activePath, mainDoc });
  const cursor = doc.indexOf("|");
  const view = new EditorView({
    parent: document.body.appendChild(document.createElement("div")),
    state: EditorState.create({
      doc: withoutCursor(doc, cursor),
      selection: { anchor: cursor < 0 ? doc.length : cursor },
      extensions: [projectFileLinksExtension()],
    }),
  });
  views.push(view);
  setEditorView(view);
  return view;
}

function insertion(activePath: string, doc: string, target: string, embedImages = false, mainDoc = "main.tex") {
  const view = open(activePath, doc, mainDoc);
  return fileLinkInsertion(view.state, view.state.selection.main.head, "latex", target, {
    fromFile: activePath,
    mainDoc,
  }, { embedImages });
}

function transfer(data: Record<string, string>) {
  return { types: Object.keys(data), getData: (type: string) => data[type] ?? "", files: [] };
}

function drop(view: EditorView, path: string): boolean {
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.assign(event, { dataTransfer: transfer({ "text/plain": path, [TREE_DRAG_TYPE]: path }), clientX: 0, clientY: 0 });
  view.contentDOM.dispatchEvent(event);
  return event.defaultPrevented;
}

function paste(view: EditorView, text: string): boolean {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(event, { clipboardData: transfer({ "text/plain": text }) });
  view.contentDOM.dispatchEvent(event);
  return event.defaultPrevented;
}

afterEach(() => {
  while (views.length > 0) views.pop()?.destroy();
  setEditorView(null);
  document.body.replaceChildren();
  useFilesStore.setState({ projectId: null, activePath: null, mainDoc: "", tree: [] });
});

describe("a file dropped from the Files panel", () => {
  it("keeps the bare path inside a LaTeX file command and links everywhere else", () => {
    expect(insertion("chapters/one.tex", String.raw`\includegraphics[width=3cm]{|}`, "img/a.png", true)).toEqual({
      kind: "text",
      text: "img/a.png",
    });
    expect(insertion("chapters/one.tex", String.raw`\input{|}`, "chapters/two.tex", true)).toEqual({
      kind: "text",
      text: "chapters/two.tex",
    });
    expect(insertion("chapters/one.tex", "See |", "data/notes.txt", true)).toEqual({
      kind: "text",
      text: String.raw`\href{data/notes.txt}{notes}`,
    });
    expect(insertion("chapters/one.tex", "|", "img/a.png", true)).toEqual({ kind: "figure" });
  });

  it("inserts at the drop point instead of the plain project path", () => {
    const view = open("chapters/one.tex", "See .");
    vi.spyOn(view, "posAtCoords").mockReturnValue(4);
    expect(drop(view, "notes/plan.md")).toBe(true);
    expect(view.state.doc.toString()).toBe("See \\href{notes/plan.md}{plan}.");
  });

  it("adds a figure for a picture dropped into LaTeX", async () => {
    const view = open("main.tex", "|");
    expect(drop(view, "figures/plot.png")).toBe(true);
    await vi.waitFor(() => expect(view.state.doc.toString()).toContain(String.raw`\includegraphics`));
    expect(view.state.doc.toString()).toContain("figures/plot.png");
  });

  it("leaves ordinary text drops and other file types to the editor", () => {
    const view = open("refs.bib", "|");
    expect(drop(view, "notes/plan.md")).toBe(false);
    const latex = open("chapters/one.tex", "|");
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: transfer({ "text/plain": "hello" }) });
    latex.contentDOM.dispatchEvent(event);
    expect(latex.state.doc.toString()).not.toContain("\\href");
  });

  it("does not edit a read-only document", () => {
    useFilesStore.setState({ projectId: "links", activePath: "chapters/one.tex", mainDoc: "main.tex" });
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement("div")),
      state: EditorState.create({ doc: "", extensions: [projectFileLinksExtension(), EditorState.readOnly.of(true)] }),
    });
    views.push(view);
    drop(view, "notes/plan.md");
    expect(view.state.doc.toString()).toBe("");
  });
});

describe("a link pasted from the preview", () => {
  it("turns the app origin into a path relative to the main document", () => {
    const view = open("chapters/one.tex", "See |");
    expect(paste(view, "http://tauri.localhost/img/a.png")).toBe(true);
    expect(view.state.doc.toString()).toBe("See \\href{img/a.png}{a}");
  });

  it("writes a link outside a destination and leaves other URLs alone", () => {
    const view = open("chapters/one.tex", "|");
    expect(appLinkInsertion(view.state, 0, "tauri://localhost/img/a.png")).toBe(String.raw`\href{img/a.png}{a}`);
    expect(appLinkInsertion(view.state, 0, "https://example.com/a.pdf")).toBeNull();
    expect(appLinkInsertion(view.state, 0, "two words")).toBeNull();
    paste(view, "https://example.com/a.pdf");
    expect(view.state.doc.toString()).toBe("https://example.com/a.pdf");
  });

  it("uses the main document's folder in LaTeX", () => {
    const latex = open("chapters/one.tex", "|", "main.tex");
    expect(appLinkInsertion(latex.state, 0, "http://tauri.localhost/img/a.png")).toBe(String.raw`\href{img/a.png}{a}`);
    const inCommand = open("chapters/one.tex", String.raw`\includegraphics{|}`, "main.tex");
    expect(appLinkInsertion(inCommand.state, 17, "http://tauri.localhost/img/a.png")).toBe("img/a.png");
  });
});

describe("a link dragged from the preview", () => {
  function dropUrl(view: EditorView, data: Record<string, string>): void {
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: transfer(data), clientX: 0, clientY: 0 });
    view.contentDOM.dispatchEvent(event);
  }

  it("lands as a relative link, not the app's address", () => {
    const view = open("chapters/one.tex", "See |");
    dropUrl(view, {
      "text/uri-list": "# dragged\r\nhttp://tauri.localhost/%D0%A1%D0%B2%D0%B5%D0%B4%D0%B5%D0%BD%D0%B8%D1%8F.md",
      "text/plain": "http://tauri.localhost/%D0%A1%D0%B2%D0%B5%D0%B4%D0%B5%D0%BD%D0%B8%D1%8F.md",
    });
    expect(view.state.doc.toString()).toContain("\\href{Сведения.md}{Сведения}");
    expect(view.state.doc.toString()).not.toContain("tauri.localhost");
  });

  it("leaves links to other sites to the editor", () => {
    const view = open("chapters/one.tex", "See |");
    dropUrl(view, { "text/uri-list": "https://example.com/a.pdf", "text/plain": "https://example.com/a.pdf" });
    expect(view.state.doc.toString()).not.toContain("\\href");
  });
});
