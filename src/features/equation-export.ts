import { enclosingMathEnvironment } from "@/components/editor/cm/hover-math";
import { activeSelectionText } from "@/components/editor/selection-text";
import { getEditorView } from "@simpleafy/editor";
import {
  revealInDir,
  writeBytesFile,
} from "@/lib/tauri";
import { E2E_HOOKS } from "@/lib/e2e-flags";
import { pickSavePath } from "@/lib/native-file-dialog";
import { notifyError, toast } from "@/lib/toast";
import { decodeAppError, describeError } from "@/lib/app-error";
import { i18n } from "@/i18n";
import { bytesToBase64 } from "@/lib/base64";

type Convert = (tex: string, display: boolean) => string;

let mathjaxConvert: Promise<Convert> | null = null;

async function loadMathJax(): Promise<Convert> {
  if (!mathjaxConvert) {
    mathjaxConvert = (async () => {
      const { mathjax } = await import("mathjax-full/js/mathjax.js");
      const { TeX } = await import("mathjax-full/js/input/tex.js");
      const { SVG } = await import("mathjax-full/js/output/svg.js");
      const { liteAdaptor } = await import("mathjax-full/js/adaptors/liteAdaptor.js");
      const { RegisterHTMLHandler } = await import("mathjax-full/js/handlers/html.js");
      const { AllPackages } = await import("mathjax-full/js/input/tex/AllPackages.js");
      const adaptor = liteAdaptor({ fontSize: 16 });
      RegisterHTMLHandler(adaptor);
      const tex = new TeX({
        packages: AllPackages,
        inlineMath: [
          ["$", "$"],
          ["\\(", "\\)"],
        ],
      });
      const svg = new SVG({ fontCache: "local" });
      const doc = mathjax.document("", { InputJax: tex, OutputJax: svg });
      return (input: string, display: boolean) => {
        const node = doc.convert(input, { display });
        const markup = adaptor.outerHTML(node);
        // MathJax renders compile errors as an merror node instead of
        // throwing; surface them so the caller can report the real problem.
        const errorMatch = markup.match(/data-mjx-error="([^"]*)"/);
        if (errorMatch) {
          throw new Error(
            `MathJax could not render this equation: ${errorMatch[1]}`,
          );
        }
        return markup;
      };
    })().catch((error) => {
      mathjaxConvert = null;
      throw error;
    });
  }
  return mathjaxConvert;
}

export async function equationToSvgDocument(tex: string, display = true): Promise<string> {
  const convert = await loadMathJax();
  const markup = convert(tex, display);
  const start = markup.indexOf("<svg");
  const end = markup.lastIndexOf("</svg>");
  if (start < 0 || end < 0) {
    throw new Error("MathJax produced no SVG for this equation.");
  }
  const svg = markup.slice(start, end + "</svg>".length);
  if (!svg.includes("xmlns=")) {
    return svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

export async function svgDocumentToPngBytes(
  svg: string,
  scale = 3,
  background: string | null = null,
): Promise<Uint8Array> {
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("the SVG could not be rasterized"));
      element.src = url;
    });
    const width = Math.max(1, Math.ceil((image.width || 300) * scale));
    const height = Math.max(1, Math.ceil((image.height || 60) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas is unavailable in this window");
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(image, 0, 0, width, height);
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!pngBlob) throw new Error("the PNG could not be encoded");
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function equationAtCursor(): { tex: string; display: boolean } | null {
  const view = getEditorView();
  if (!view) return null;
  const selection = activeSelectionText();
  if (selection?.trim()) {
    const inner = selection.trim();
    const display = /^\$\$|^\\\[/.test(inner);
    const tex = inner
      .replace(/^\$\$/, "")
      .replace(/\$\$$/, "")
      .replace(/^\\\[/, "")
      .replace(/\\\]$/, "");
    return { tex: tex.trim(), display };
  }
  const text = view.state.doc.toString();
  const math = enclosingMathEnvironment(text, view.state.selection.main.head);
  if (math) {
    return { tex: math.body.trim(), display: math.environment !== "inline" };
  }
  return null;
}


type ExportEquation = { language: "latex"; tex: string; display: boolean };

function exportEquationAtCursor(): ExportEquation | null {
  const equation = equationAtCursor();
  return equation && { language: "latex", ...equation };
}

function exportSvg(equation: ExportEquation): Promise<string> {
  return equationToSvgDocument(equation.tex, equation.display);
}

async function exportPng(equation: ExportEquation, scale: number, background: string | null): Promise<Uint8Array> {
  return svgDocumentToPngBytes(await equationToSvgDocument(equation.tex, equation.display), scale, background);
}

const EQUATION_EXPORT_TOAST_KEY = "equation-export";

export function equationFailureMessage(error: unknown, fallback: string): string {
  return decodeAppError(error) ? describeError(error) : fallback;
}

async function saveBytes(defaultName: string, filters: { name: string; extensions: string[] }[], bytes: Uint8Array, kind: string): Promise<void> {
  const dest = await pickSavePath({ defaultPath: defaultName, filters });
  if (!dest) return;
  await writeBytesFile(dest, bytesToBase64(bytes));
  toast.successUnique(EQUATION_EXPORT_TOAST_KEY, i18n.t(($) => $.editor.equationExport.saved, { kind }), {
    label: i18n.t(($) => $.editor.equationExport.showInFolder),
    onClick: () => void revealInDir(dest),
  });
}

export async function saveEquationAsSvg(): Promise<void> {
  const equation = exportEquationAtCursor();
  if (!equation) {
    toast.info(i18n.t(($) => $.editor.equationExport.noEquation));
    return;
  }
  try {
    const svg = await exportSvg(equation);
    await saveBytes(
      "equation.svg",
      [{ name: i18n.t(($) => $.editor.equationExport.svgImage), extensions: ["svg"] }],
      new TextEncoder().encode(svg),
      i18n.t(($) => $.editor.equationExport.svgKind),
    );
  } catch (e) {
    notifyError(
      "export equation svg",
      e,
      equationFailureMessage(e, i18n.t(($) => $.researchTools.equation.exportSvgFailed)),
    );
  }
}

export async function saveEquationAsPng(scale = 3, background: string | null = "#ffffff"): Promise<void> {
  const equation = exportEquationAtCursor();
  if (!equation) {
    toast.info(i18n.t(($) => $.editor.equationExport.noEquation));
    return;
  }
  try {
    const bytes = await exportPng(equation, scale, background);
    await saveBytes(
      "equation.png",
      [{ name: i18n.t(($) => $.editor.equationExport.pngImage), extensions: ["png"] }],
      bytes,
      i18n.t(($) => $.editor.equationExport.pngKind),
    );
  } catch (e) {
    notifyError(
      "export equation png",
      e,
      equationFailureMessage(e, i18n.t(($) => $.researchTools.equation.exportImageFailed)),
    );
  }
}

if (E2E_HOOKS && typeof window !== "undefined") {
  const w = window as unknown as Record<string, unknown>;
  w.__e2eEquationSvg = equationToSvgDocument;
}
