import { loadedMathRender, loadMathRender, type MathRenderModule } from "@simpleafy/editor/math-render-loader";
import type { SnippetLanguage } from "@simpleafy/snippets";

function paintMath(element: HTMLElement, source: string, render: MathRenderModule): void {
  const result = render.renderMathSource(source, true);
  if (result.status === "ready") element.innerHTML = result.html;
  else element.remove();
}

export function renderSnippetMath(source: string, _language: SnippetLanguage): HTMLElement | null {
  if (!source.trim()) return null;
  const element = document.createElement("div");
  element.className = "overflow-x-auto";
  const loaded = loadedMathRender();
  if (loaded) paintMath(element, source, loaded);
  else
    loadMathRender().then(
      (render) => paintMath(element, source, render),
      () => element.remove(),
    );
  return element;
}
