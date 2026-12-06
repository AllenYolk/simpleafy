import { loadNamespace } from "@/i18n";

try {
  await loadNamespace("notes");
} catch {
  // The notes namespace is optional; the DOM shims below are what matter.
}

if (typeof Range !== "undefined") {
  const rect = new DOMRect(0, 0, 0, 0);
  Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect;
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
}
