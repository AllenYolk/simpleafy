import { beforeEach, describe, expect, it } from "vitest";
import { LATEX_ENGINE, UNKNOWN_ENGINE } from "@/lib/document-engine";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { preflightDiagnostics } from "./preflight-linter";

beforeEach(() => {
  useFilesStore.setState({ engine: LATEX_ENGINE, mainDoc: "main.tex", files: {} });
  useIndexStore.setState({ texts: {} });
});

describe("preflightDiagnostics", () => {
  it("runs only the rules of the project's source language", async () => {
    useFilesStore.setState({ engine: UNKNOWN_ENGINE });
    expect(await preflightDiagnostics("\\includegraphics{plot.png}", "latex")).toEqual([]);
  });

  it("keeps the LaTeX markers", async () => {
    const text = "See \\href{https://example.com}{click here}.";
    const diagnostics = await preflightDiagnostics(text, "latex");
    expect(diagnostics.map((diagnostic) => diagnostic.from)).toEqual([text.indexOf("\\href")]);
  });

  it("leaves LaTeX alt text out of the editor until the document asks for a tagged PDF", async () => {
    expect(await preflightDiagnostics("\\includegraphics{plot.png}", "latex")).toEqual([]);
    expect(
      await preflightDiagnostics("\\DocumentMetadata{pdfversion=2.0}\n\\includegraphics{plot.png}", "latex"),
    ).toEqual([]);
    const tagged = "\\DocumentMetadata{lang=en,tagging=on}\n\\includegraphics{plot.png}";
    const diagnostics = await preflightDiagnostics(tagged, "latex");
    expect(diagnostics.map((diagnostic) => tagged.slice(diagnostic.from, diagnostic.to))).toEqual([
      "\\includegraphics{plot.png}",
    ]);
    expect(diagnostics[0].message).toContain("alt text");
    const universal = await preflightDiagnostics(
      "\\DocumentMetadata{pdfstandard=ua-2}\n\\includegraphics{plot.png}",
      "latex",
    );
    expect(universal.some((diagnostic) => diagnostic.message.includes("alt text"))).toBe(true);
    expect(
      await preflightDiagnostics("% \\DocumentMetadata{tagging=on}\n\\includegraphics{plot.png}", "latex"),
    ).toEqual([]);
  });

  it("asks for alt text in a chapter when the main document is tagged", async () => {
    useFilesStore.setState({ mainDoc: "main.tex" });
    useIndexStore.setState({
      texts: { "main.tex": "\\DocumentMetadata{tagging=on}\n\\documentclass{article}" },
    });
    expect(await preflightDiagnostics("\\includegraphics{plot.png}", "latex")).toHaveLength(1);
    useIndexStore.setState({ texts: { "main.tex": "\\documentclass{article}" } });
    expect(await preflightDiagnostics("\\includegraphics{plot.png}", "latex")).toEqual([]);
  });

  it("reads the open main document before the saved copy", async () => {
    useFilesStore.setState({
      mainDoc: "main.tex",
      files: { "main.tex": { content: "\\DocumentMetadata{tagging=on}\n\\documentclass{article}" } } as never,
    });
    useIndexStore.setState({ texts: { "main.tex": "\\documentclass{article}" } });
    expect(await preflightDiagnostics("\\includegraphics{plot.png}", "latex")).toHaveLength(1);
  });
});

describe("writing diagnostics", () => {
  it("offers a one-click fix and an Ignore action for writing findings", async () => {
    const { EditorState } = await import("@codemirror/state");
    const text = "Convolutional neural network(CNN) works.";
    const diagnostics = await preflightDiagnostics(text, "latex");
    const writing = diagnostics.find((diagnostic) => text.slice(diagnostic.from, diagnostic.to) === "network(CNN)");
    expect(writing?.actions?.map((action) => action.name)).toEqual(["Add a space", "Ignore"]);
    let state = EditorState.create({ doc: `Moved. ${text}` });
    const view = {
      get state() {
        return state;
      },
      dispatch: (spec: Parameters<typeof state.update>[0]) => {
        state = state.update(spec).state;
      },
    } as unknown as import("@codemirror/view").EditorView;
    const shift = "Moved. ".length;
    writing?.actions?.[0].apply(view, (writing?.from ?? 0) + shift, (writing?.to ?? 0) + shift);
    expect(state.doc.toString()).toBe("Moved. Convolutional neural network (CNN) works.");
  });

  it("leaves writing findings out of the editor when the project turns underlines off", async () => {
    const text = "Convolutional neural network(CNN) works.";
    useFilesStore.setState({ projectWritingSettings: { ...useFilesStore.getState().projectWritingSettings, underlines: false } });
    expect(await preflightDiagnostics(text, "latex")).toEqual([]);
  });
});
