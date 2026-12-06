import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { figureSnippet } from "@/components/editor/latex-commands";
import {
  importableImageFiles,
  importImageFiles,
  nativeDroppedImages,
  PASTED_FIGURE_WIDTH,
  suggestedFigureLabel,
  type ImportedImage,
} from "@/components/editor/figure-import";
import { isNativeFileDrop } from "@/lib/native-drop";

export type FigureSnippetFor = (imported: ImportedImage) => { template: string; selStart: number; selEnd: number };

interface TransferData {
  types: readonly string[];
  files: ArrayLike<File>;
}

export function imageTransferFiles(data: TransferData | null | undefined): File[] {
  if (!data || Array.from(data.types).includes("text/plain")) return [];
  return importableImageFiles(data.files);
}

function latexFigureSnippet(imported: ImportedImage) {
  return figureSnippet({
    path: imported.latexPath,
    width: PASTED_FIGURE_WIDTH,
    caption: "",
    label: suggestedFigureLabel(imported.path),
  });
}

export function figureSnippetBuilder(): FigureSnippetFor {
  return latexFigureSnippet;
}

export function insertFigureSnippet(
  view: EditorView,
  snippet: ReturnType<FigureSnippetFor>,
  at: number | null,
): number {
  const selection = view.state.selection.main;
  const from = Math.min(at ?? selection.from, view.state.doc.length);
  const to = at === null ? selection.to : from;
  view.dispatch({
    changes: { from, to, insert: snippet.template },
    selection: { anchor: from + snippet.selStart, head: from + snippet.selEnd },
  });
  return from + snippet.template.length;
}

async function insertImportedFigures(
  view: EditorView,
  files: File[],
  at: number | null,
): Promise<void> {
  let position = at;
  const snippetFor = figureSnippetBuilder();
  await importImageFiles(files, (imported) => {
    position = insertFigureSnippet(view, snippetFor(imported), position);
  });
  view.focus();
}

function acceptNativeFileDrag(event: DragEvent, view: EditorView): boolean {
  if (!view.state.readOnly && isNativeFileDrop(event.dataTransfer)) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  }
  return false;
}

export function imagePasteExtension(): Extension {
  return EditorView.domEventHandlers({
    dragenter: acceptNativeFileDrag,
    dragover: acceptNativeFileDrag,
    paste: (event, view) => {
      const files = imageTransferFiles(event.clipboardData);
      if (files.length === 0 || view.state.readOnly) return false;
      event.preventDefault();
      void insertImportedFigures(view, files, null);
      return true;
    },
    drop: (event, view) => {
      if (view.state.readOnly) return false;
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
      const files = imageTransferFiles(event.dataTransfer);
      if (files.length > 0) {
        event.preventDefault();
        void insertImportedFigures(view, files, at);
        return true;
      }
      if (!isNativeFileDrop(event.dataTransfer)) return false;
      event.preventDefault();
      void nativeDroppedImages().then((images) =>
        images.length > 0 ? insertImportedFigures(view, images, at) : undefined,
      );
      return true;
    },
  });
}
