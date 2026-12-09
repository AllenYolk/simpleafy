export {
  buildStandaloneDoc,
  slugifyFigureName,
  bytesToBase64,
  normalizeFigureCode,
} from "@simpleafy/latex";
export { modelSupportsVision } from "@simpleafy/ai-core";
import type { FigurePreview } from "@simpleafy/ai-tools";

let lastPreview: FigurePreview | null = null;
export function setLastFigurePreview(v: FigurePreview | null) {
  lastPreview = v;
}
export function getLastFigurePreview(): FigurePreview | null {
  return lastPreview;
}

let insertTarget: { from: number; to: number } | null = null;
export function setFigureInsertTarget(v: { from: number; to: number } | null) {
  insertTarget = v;
}
export function getFigureInsertTarget(): { from: number; to: number } | null {
  return insertTarget;
}
