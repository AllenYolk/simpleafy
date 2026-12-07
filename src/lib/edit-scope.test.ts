import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { buildIndex } from "@/lib/index/build";
import { resolveEditScope } from "./edit-scope";

const source = String.raw`\documentclass{article}
\begin{document}
\section{Methods}
First body 😀.
\subsection{Details}
Nested body.
\section{Results}
Final body.
\end{document}`;

describe("requested edit scopes", () => {
  it("extends the indexed heading through its body and child sections without changing symbol spans", () => {
    const index = buildIndex({ "main.tex": source });
    const editor = EditorState.create({ doc: source, selection: { anchor: source.indexOf("First body") } });
    const scope = resolveEditScope("section", "main.tex", source, editor, index);
    expect(scope).toMatchObject({ from: source.indexOf("\\section{Methods}"), to: source.indexOf("\\section{Results}") });
    expect(scope?.text).toContain("Nested body.");
    expect(scope?.label).toBe("main.tex:3-6 · Methods");
    expect(index.defs.find((symbol) => symbol.name === "Methods")?.to).toBe(source.indexOf("First body") - 1);
  });

  it("picks the deepest section at the cursor and stops the last section before document end", () => {
    const index = buildIndex({ "main.tex": source });
    const editor = (text: string) => EditorState.create({ doc: source, selection: { anchor: source.indexOf(text) } });
    expect(resolveEditScope("section", "main.tex", source, editor("Nested body"), index)?.text)
      .toBe("\\subsection{Details}\nNested body.\n");
    expect(resolveEditScope("section", "main.tex", source, editor("Final body"), index)?.text)
      .toBe("\\section{Results}\nFinal body.\n");
    expect(resolveEditScope("section", "main.tex", source, editor("documentclass"), index)).toBeNull();
    expect(resolveEditScope("section", "main.tex", source, editor("\\end"), index)).toBeNull();
  });

  it("keeps a selected section when its exclusive endpoint is the next heading", () => {
    const from = source.indexOf("\\section{Methods}");
    const to = source.indexOf("\\section{Results}");
    const editor = EditorState.create({ doc: source, selection: { anchor: from, head: to } });
    const scope = resolveEditScope("section", "main.tex", source, editor, buildIndex({ "main.tex": source }));
    expect(scope?.text).toBe(source.slice(from, to));
  });

  it("maps reversed editor selections to CRLF source offsets without splitting UTF-16 characters", () => {
    const original = "first\r\n😀 last\r\n";
    const editor = EditorState.create({ doc: original, selection: { anchor: 8, head: 6 } });
    const scope = resolveEditScope("selection", "main.tex", original, editor, null);
    expect(scope).toMatchObject({ from: 7, to: 9, text: "😀", label: "main.tex:2" });
  });

  it("never converts a missing selection or unavailable section into a larger scope", () => {
    const editor = EditorState.create({ doc: source });
    expect(resolveEditScope("selection", "main.tex", source, editor, null)).toBeNull();
    expect(resolveEditScope("section", "main.tex", source, editor, null)).toBeNull();
    expect(resolveEditScope("selection", "main.tex", "changed", editor, null)).toBeNull();
    expect(resolveEditScope("selection", "main.tex", source, null, null)).toBeNull();
  });

  it("takes the entire current file independently of an editor selection", () => {
    expect(resolveEditScope("file", "main.tex", source, null, null))
      .toMatchObject({ from: 0, to: source.length, text: source });
    expect(resolveEditScope("file", "empty.tex", "", null, null)).toMatchObject({ from: 0, to: 0, text: "" });
  });
});
