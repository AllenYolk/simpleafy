// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enEditor from "@/i18n/locales/en/editor.json" with { type: "json" };

interface FakeState {
  projectId: string;
  mainDoc: string;
  activePath: string;
  engine?: { id: string; tex_flavor?: string };
  engineLoaded?: boolean;
  files: Record<string, { content: string }>;
  setContent: ReturnType<typeof vi.fn>;
  saveFile: ReturnType<typeof vi.fn>;
  writeProjectFile: ReturnType<typeof vi.fn>;
}

const mocks = vi.hoisted(() => ({
  view: null as null | { state: { doc: { toString: () => string } }; dispatch: ReturnType<typeof vi.fn> },
  state: {} as FakeState,
  readFile: vi.fn(),
  success: vi.fn(),
  log: vi.fn(),
  readOnly: vi.fn(),
  systemFonts: vi.fn(),
}));

vi.mock("@/components/editor/cm/controller", () => ({ getEditorView: () => mocks.view }));
vi.mock("@/lib/tauri", () => ({ readFileContent: mocks.readFile }));
vi.mock("@/lib/toast", () => ({ toast: { success: mocks.success } }));
vi.mock("@/lib/log", () => ({ logError: mocks.log }));
vi.mock("@/lib/read-only-files", () => ({ readOnlyEditMessage: mocks.readOnly }));
vi.mock("@/lib/system-fonts", () => ({ listSystemFonts: mocks.systemFonts }));
vi.mock("@/store/files", () => ({
  useFilesStore: Object.assign((select: (value: FakeState) => unknown) => select(mocks.state), {
    getState: () => mocks.state,
  }),
}));

import { DocumentSettingsDialog } from "./DocumentSettingsDialog";

const settings = enEditor.typstSettings;
const doc = enEditor.documentSettings;

const MAIN = [
  String.raw`\documentclass[11pt]{article}`,
  String.raw`\begin{document}`,
  "Hi",
  String.raw`\end{document}`,
  ""
].join("\n");

const MAIN_WITH_MARGIN = [
  String.raw`\documentclass[11pt]{article}`,
  String.raw`\usepackage[margin=2cm]{geometry}`,
  String.raw`\begin{document}`,
  "Hi",
  String.raw`\end{document}`,
  ""
].join("\n");

function editorWith(text: string) {
  mocks.view = { state: { doc: { toString: () => text } }, dispatch: vi.fn() };
  return mocks.view;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.view = null;
  mocks.state = {
    projectId: "paper",
    mainDoc: "main.tex",
    activePath: "main.tex",
    engine: { id: "latex" },
    engineLoaded: true,
    files: {},
    setContent: vi.fn(),
    saveFile: vi.fn(),
    writeProjectFile: vi.fn(),
  };
  mocks.readOnly.mockReturnValue(null);
  mocks.systemFonts.mockResolvedValue([
    { name: "Inter", monospace: false },
    { name: "Brand Sans", monospace: false },
  ]);
});

describe("DocumentSettingsDialog for LaTeX", () => {
  it("reads the preamble and adds geometry for a new margin", async () => {
    const view = editorWith(MAIN);
    render(<DocumentSettingsDialog onClose={vi.fn()} />);
    expect(await screen.findByText(doc.latexDescription.replace("{{file}}", "main.tex"))).toBeVisible();
    expect(screen.getByLabelText(settings.fields.fontSize)).toHaveTextContent("11pt");
    expect(screen.queryByTestId("document-settings-variants")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(settings.fields.margin), { target: { value: "2cm" } });
    fireEvent.change(screen.getByLabelText(settings.fields.lang), { target: { value: "british" } });
    fireEvent.click(screen.getByRole("button", { name: settings.apply }));
    await waitFor(() => expect(view.dispatch).toHaveBeenCalledOnce());
    const at = MAIN.indexOf("\\begin");
    expect(view.dispatch.mock.calls[0][0].changes).toEqual([
      { from: at, to: at, insert: "\\usepackage[margin=2cm]{geometry}\n\\usepackage[british]{babel}\n" },
    ]);
  });

  it("explains classes that own the layout and compilers without system fonts", async () => {
    mocks.state.engine = { id: "latexmk", tex_flavor: "pdflatex" };
    editorWith("\\documentclass[conference]{IEEEtran}\n\\begin{document}\n\\end{document}\n");
    render(<DocumentSettingsDialog onClose={vi.fn()} />);
    expect(await screen.findByText(doc.classNotice.replace("{{name}}", "IEEEtran"))).toBeVisible();
    expect(screen.getByLabelText(settings.fields.margin)).toBeDisabled();
    expect(screen.getByText(doc.locked.class.replace("{{name}}", "IEEEtran"))).toBeVisible();
    expect(screen.getByLabelText(settings.fields.font)).toBeDisabled();
    expect(screen.getByText(doc.locked.engine)).toBeVisible();
  });

  it("lists the system fonts LaTeX can load", async () => {
    editorWith(MAIN);
    render(<DocumentSettingsDialog onClose={vi.fn()} />);
    fireEvent.focus(await screen.findByLabelText(settings.fields.font));
    const listbox = await screen.findByRole("listbox", { name: doc.availableFonts });
    await within(listbox).findByText("Inter");
    expect(within(listbox).getByText("Brand Sans")).toBeInTheDocument();
  });

  it("reports a main file without \\documentclass", async () => {
    editorWith("\\section{Intro}\n");
    render(<DocumentSettingsDialog onClose={vi.fn()} />);
    expect(await screen.findByText(doc.noDocumentClass)).toBeVisible();
  });

  it("refuses to edit a read-only main file", async () => {
    const view = editorWith(MAIN);
    mocks.readOnly.mockReturnValue("This folder is read-only.");
    render(<DocumentSettingsDialog onClose={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText(settings.fields.margin), { target: { value: "2cm" } });
    fireEvent.click(screen.getByRole("button", { name: settings.apply }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This folder is read-only.");
    expect(view.dispatch).not.toHaveBeenCalled();
  });
});

describe("DocumentSettingsDialog failures and storage", () => {
  it("reports a main file it could not read", async () => {
    mocks.state.activePath = "other.tex";
    mocks.readFile.mockRejectedValue(new Error("gone"));
    render(<DocumentSettingsDialog onClose={vi.fn()} />);
    expect(await screen.findByText(settings.readFailed)).toBeVisible();
    expect(mocks.log).toHaveBeenCalledWith("read document settings", expect.any(Error));
  });

  it("needs a project to read a main file that is not loaded", async () => {
    mocks.state.activePath = "other.tex";
    mocks.state.projectId = "";
    render(<DocumentSettingsDialog onClose={vi.fn()} />);
    expect(await screen.findByText(settings.readFailed)).toBeVisible();
    expect(mocks.readFile).not.toHaveBeenCalled();
  });

  it("edits the loaded buffer of a main file in another tab and saves it", async () => {
    mocks.state.activePath = "other.tex";
    mocks.state.files = { "main.tex": { content: MAIN } };
    mocks.state.setContent.mockReturnValue(true);
    mocks.state.saveFile.mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<DocumentSettingsDialog onClose={onClose} />);
    fireEvent.change(await screen.findByLabelText(settings.fields.margin), { target: { value: "2cm" } });
    fireEvent.click(screen.getByRole("button", { name: settings.apply }));
    await waitFor(() => expect(mocks.state.saveFile).toHaveBeenCalledWith("main.tex"));
    expect(mocks.state.setContent).toHaveBeenCalledWith("main.tex", expect.stringContaining("margin=2cm"));
    expect(mocks.readFile).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("writes the file to disk when the loaded buffer refuses the edit", async () => {
    mocks.state.activePath = "other.tex";
    mocks.state.files = { "main.tex": { content: MAIN } };
    mocks.state.setContent.mockReturnValue(false);
    mocks.state.writeProjectFile.mockResolvedValue(undefined);
    render(<DocumentSettingsDialog onClose={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText(settings.fields.margin), { target: { value: "2cm" } });
    fireEvent.click(screen.getByRole("button", { name: settings.apply }));
    await waitFor(() =>
      expect(mocks.state.writeProjectFile).toHaveBeenCalledWith("paper", "main.tex", expect.stringContaining("margin=2cm")),
    );
    expect(mocks.state.saveFile).not.toHaveBeenCalled();
  });

  it("keeps the dialog open with a reason when writing fails", async () => {
    mocks.state.activePath = "other.tex";
    mocks.readFile.mockResolvedValue(MAIN);
    mocks.state.writeProjectFile.mockRejectedValue(new Error("disk full"));
    const onClose = vi.fn();
    render(<DocumentSettingsDialog onClose={onClose} />);
    fireEvent.change(await screen.findByLabelText(settings.fields.margin), { target: { value: "2cm" } });
    fireEvent.click(screen.getByRole("button", { name: settings.apply }));
    expect(await screen.findByRole("alert")).toHaveTextContent(settings.saveFailed);
    expect(mocks.log).toHaveBeenCalledWith("write document settings", expect.any(Error));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: settings.apply })).toBeEnabled();
  });

  it("treats a value that only gains spaces as unchanged", async () => {
    editorWith(MAIN_WITH_MARGIN);
    const onClose = vi.fn();
    render(<DocumentSettingsDialog onClose={onClose} />);
    fireEvent.change(await screen.findByLabelText(settings.fields.margin), { target: { value: " 2cm " } });
    expect(screen.getByRole("button", { name: settings.apply })).toBeDisabled();
  });

  it("reports a font list it could not load and stops offering it", async () => {
    editorWith(MAIN);
    mocks.systemFonts.mockRejectedValue(new Error("no fonts"));
    render(<DocumentSettingsDialog onClose={vi.fn()} />);
    const font = await screen.findByLabelText(settings.fields.font);
    fireEvent.focus(font);
    await waitFor(() => expect(mocks.log).toHaveBeenCalledWith("list fonts for document settings", expect.any(Error)));
    fireEvent.click(font);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(mocks.systemFonts).toHaveBeenCalledOnce();
  });
});
