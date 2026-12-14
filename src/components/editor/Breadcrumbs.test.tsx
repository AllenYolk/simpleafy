// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/editor.json" with { type: "json" };
import { useFilesStore } from "@/store/files";
import { Breadcrumbs } from "./Breadcrumbs";
import { cursorSignalExtension } from "./cm/cursor-signal";
import { setEditorView } from "./cm/controller";

const DOC = ["\\section{Methods}", "Intro.", "\\subsection{}", "Body text."].join("\n");

let view: EditorView | null = null;

function mountEditor(head: number, doc = DOC) {
  view = new EditorView({
    state: EditorState.create({ doc, selection: { anchor: head }, extensions: [cursorSignalExtension()] }),
    parent: document.body,
  });
  setEditorView(view);
}

afterEach(() => {
  setEditorView(null);
  view?.destroy();
  view = null;
});

describe("Breadcrumbs", () => {
  it("renders nothing without an open file", () => {
    useFilesStore.setState({ activePath: null });
    const { container } = render(<Breadcrumbs />);
    expect(container).toBeEmptyDOMElement();
  });

  it("names the file path in standalone mode while no editor is mounted", () => {
    useFilesStore.setState({ activePath: "chapters/intro.tex" });
    render(<Breadcrumbs />);
    const nav = screen.getByRole("navigation", { name: en.breadcrumbs.label });
    expect(nav).toHaveTextContent("chapters/intro.tex");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("lists the sections around the cursor and jumps to one on click", async () => {
    useFilesStore.setState({ activePath: "chapters/intro.tex" });
    mountEditor(DOC.indexOf("Body"));
    render(<Breadcrumbs />);
    const nav = screen.getByRole("navigation", { name: en.breadcrumbs.label });
    expect(within(nav).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "chapters/intro.tex",
      "Methods",
      en.breadcrumbs.untitled,
    ]);
    const methods = screen.getByRole("button", { name: "Methods" });
    expect(methods).not.toHaveAttribute("title");
    fireEvent.mouseEnter(methods);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(en.breadcrumbs.goTo.replace("{{title}}", "Methods"));
    expect(screen.getByRole("button", { name: en.breadcrumbs.untitled })).toBeInTheDocument();

    const mouseDown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    methods.dispatchEvent(mouseDown);
    expect(mouseDown.defaultPrevented).toBe(true);
    fireEvent.click(methods);
    expect(view?.state.selection.main.head).toBe(DOC.indexOf("Methods"));
  });

  it("renders nothing in inline mode for a root-level file outside any section", () => {
    useFilesStore.setState({ activePath: "main.tex" });
    mountEditor(0, `% Preamble\n${DOC}`);
    const { container } = render(<Breadcrumbs inline />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the current section when the editor mounts after the toolbar", () => {
    useFilesStore.setState({ activePath: "main.tex" });
    render(<Breadcrumbs inline />);
    act(() => mountEditor(DOC.indexOf("Body")));
    expect(screen.getByRole("button", { name: "Methods" })).toBeInTheDocument();
  });

  it("shows only section navigation in inline mode for a root-level file without duplicating the file name", () => {
    useFilesStore.setState({ activePath: "main.tex" });
    mountEditor(DOC.indexOf("Body"));
    render(<Breadcrumbs inline />);
    const nav = screen.getByRole("navigation", { name: en.breadcrumbs.label });
    expect(within(nav).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Methods",
      en.breadcrumbs.untitled,
    ]);
    expect(nav).not.toHaveTextContent("main.tex");
    expect(nav.querySelectorAll('[data-slot="breadcrumb-separator"]')).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Methods" }));
    expect(view?.state.selection.main.head).toBe(DOC.indexOf("Methods"));
  });

  it("shows the parent directory without repeating the basename for nested paths in inline mode", async () => {
    useFilesStore.setState({ activePath: "chapters/sub/intro.tex" });
    mountEditor(DOC.indexOf("Body"));
    render(<Breadcrumbs inline />);
    const nav = screen.getByRole("navigation", { name: en.breadcrumbs.label });
    expect(within(nav).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "chapters/sub/",
      "Methods",
      en.breadcrumbs.untitled,
    ]);
    expect(nav).not.toHaveTextContent("intro.tex");
    expect(nav.querySelectorAll('[data-slot="breadcrumb-separator"]')).toHaveLength(2);

    const dirLabel = screen.getByText("chapters/sub/");
    expect(dirLabel).not.toHaveAttribute("title");
    fireEvent.mouseEnter(dirLabel);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("chapters/sub/intro.tex");
  });

  it("follows the cursor and picks up an edited heading", () => {
    useFilesStore.setState({ activePath: "main.tex" });
    mountEditor(DOC.indexOf("Body"));
    render(<Breadcrumbs inline />);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Methods",
      en.breadcrumbs.untitled,
    ]);

    act(() => {
      view?.dispatch({ selection: { anchor: DOC.indexOf("Methods") } });
    });
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Methods"]);

    act(() => {
      view?.dispatch({
        changes: { from: DOC.indexOf("Methods"), to: DOC.indexOf("Methods") + "Methods".length, insert: "Results" },
      });
    });
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Results"]);
  });

  it("keeps showing the parent directory in inline mode for a nested file even without sections", () => {
    useFilesStore.setState({ activePath: "chapters/intro.tex" });
    render(<Breadcrumbs inline />);
    const nav = screen.getByRole("navigation", { name: en.breadcrumbs.label });
    expect(within(nav).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["chapters/"]);
    expect(nav).not.toHaveTextContent("intro.tex");
  });
});
