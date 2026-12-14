import { Text, type EditorState } from "@codemirror/state";
import type { ProjectIndex } from "@/lib/index/types";
import { TextPositionIndex } from "@/lib/language-service/position";

export type EditScopeKind = "selection" | "section" | "file" | "project";

export interface EditScope {
  readonly kind: Exclude<EditScopeKind, "project">;
  readonly path: string;
  /** Half-open UTF-16 offsets in the source, including its original line endings. */
  readonly from: number;
  readonly to: number;
  readonly text: string;
  readonly label: string;
}

export function resolveEditScope(
  kind: EditScope["kind"],
  path: string,
  source: string,
  editor: EditorState | null,
  index: ProjectIndex | null,
): EditScope | null {
  if (kind === "selection" && editor?.selection.main.empty) return null;
  let from = 0;
  let to = source.length;
  let title = "";
  const positions = new TextPositionIndex(source);
  if (kind !== "file") {
    if (!editor) return null;
    const offset = (position: number) => {
      const line = editor.doc.lineAt(position);
      return positions.positionToOffset({ line: line.number - 1, character: position - line.from });
    };
    const selection = editor.selection.main;
    if (kind === "selection") {
      from = offset(selection.from);
      to = offset(selection.to);
    } else {
      if (!index) return null;
      const cursor = offset(selection.from);
      const sections = index.defs.filter((symbol) => symbol.kind === "section" && symbol.file === path)
        .sort((left, right) => left.from - right.from);
      let active = sections.length - 1;
      while (active >= 0 && sections[active].from > cursor) active--;
      if (active < 0) return null;
      const section = sections[active];
      from = section.from;
      to = sections.slice(active + 1).find((next) => (next.level ?? 2) <= (section.level ?? 2))?.from ?? source.length;
      const documentEnd = index.uses.find((use) => use.file === path && use.kind === "envuse" && use.name === "document"
        && use.from >= from && source.slice(use.from, use.to).startsWith("\\end"));
      if (documentEnd) to = Math.min(to, documentEnd.from);
      if (cursor >= to) return null;
      title = section.name;
    }
    if (!Text.of(source.split(/\r\n?|\n/u)).eq(editor.doc)) return null;
  }
  const text = source.slice(from, to);
  if (kind !== "file" && !text.trim()) return null;
  const start = positions.offsetToPosition(from);
  const end = positions.offsetToPosition(to);
  const lastLine = end.character === 0 && to > from ? end.line : end.line + 1;
  const lines = start.line + 1 === lastLine ? `${lastLine}` : `${start.line + 1}-${lastLine}`;
  return { kind, path, from, to, text, label: `${path}:${lines}${title ? ` · ${title}` : ""}` };
}

export function editScopePrompt(scope: EditScope): string {
  return [
    "Requested edit scope:",
    `Kind: ${scope.kind}`,
    `File: ${JSON.stringify(scope.path)}`,
    `Source UTF-16 range: [${scope.from}, ${scope.to})`,
    `Location: ${JSON.stringify(scope.label)}`,
    scope.kind === "file"
      ? "Make changes only in this file. All other files are outside this request."
      : "Make changes only within this range of this file. All other source content is outside this request.",
  ].join("\n");
}

export function editScopeMatches(scope: EditScope, source: string): boolean {
  return (scope.kind === "file" ? source : source.slice(scope.from, scope.to)) === scope.text;
}
