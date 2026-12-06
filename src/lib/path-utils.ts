export function isSeparator(char: string | undefined): boolean {
  return char === "/" || char === "\\";
}

const VERBATIM_UNC = "\\\\?\\UNC\\";
const VERBATIM = "\\\\?\\";

/** Windows' `\\?\` form, which `canonicalize` returns, in its everyday spelling. */
export function withoutVerbatimPrefix(path: string): string {
  if (path.startsWith(VERBATIM_UNC)) return `\\\\${path.slice(VERBATIM_UNC.length)}`;
  if (path.startsWith(VERBATIM)) return path.slice(VERBATIM.length);
  return path;
}

export function withoutTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end -= 1;
  return value.slice(0, end);
}

function lastSeparator(path: string): number {
  return Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
}

export function basename(path: string): string {
  return path.slice(lastSeparator(path) + 1);
}

export function dirname(path: string): string {
  const index = lastSeparator(path);
  return index < 0 ? "" : path.slice(0, index);
}

export const UNSAFE_FILE_NAME_CHARACTERS = /[^\p{L}\p{M}\p{N}_.-]+/gu;

const FILE_STEM_EDGE = new Set(["_", "."]);
const WINDOWS_RESERVED_STEM = /^(?:con|prn|aux|nul|(?:com|lpt)[1-9])(?:\.|$)/iu;

export function exportFileStem(name: string | null | undefined, fallback: string): string {
  const stem = (name ?? "").replace(UNSAFE_FILE_NAME_CHARACTERS, "_");
  let start = 0;
  let end = stem.length;
  while (start < end && FILE_STEM_EDGE.has(stem[start])) start += 1;
  while (end > start && FILE_STEM_EDGE.has(stem[end - 1])) end -= 1;
  const trimmed = stem.slice(start, end);
  if (!trimmed) return fallback;
  return WINDOWS_RESERVED_STEM.test(trimmed) ? `${fallback}_${trimmed}` : trimmed;
}

/** Case-folded path key used to compare paths on case-insensitive filesystems. */
export function foldPath(path: string): string {
  let folded = "";
  for (const character of path.normalize("NFC")) {
    const upper = character.toUpperCase();
    folded += (Array.from(upper).length === 1 ? upper : character).toLowerCase();
  }
  return folded;
}

const WINDOWS_RESERVED_COMPONENT_STEM = /^(?:CON|PRN|AUX|NUL|(?:COM|LPT)[1-9\u00B9\u00B2\u00B3])$/u;

/** True when a single path component names a reserved Windows device. */
export function isWindowsReservedComponent(component: string): boolean {
  const stem = component.split(".")[0] ?? "";
  return WINDOWS_RESERVED_COMPONENT_STEM.test(stem.replaceAll(/[a-z]/gu, (letter) => letter.toUpperCase()));
}

export function numberedPath(candidate: string, isTaken: (path: string) => boolean): string {
  if (!isTaken(candidate)) return candidate;
  const slash = candidate.lastIndexOf("/");
  const dot = candidate.lastIndexOf(".");
  const stem = dot > slash + 1 ? candidate.slice(0, dot) : candidate;
  const extension = dot > slash + 1 ? candidate.slice(dot) : "";
  for (let attempt = 2; ; attempt += 1) {
    const next = `${stem}-${attempt}${extension}`;
    if (!isTaken(next)) return next;
  }
}

export function relativeFilePath(fromFile: string, target: string): string {
  const base = dirname(fromFile).split("/").filter(Boolean);
  const parts = target.split("/").filter(Boolean);
  let shared = 0;
  while (shared < base.length && shared < parts.length - 1 && base[shared] === parts[shared]) shared++;
  return [...base.slice(shared).map(() => ".."), ...parts.slice(shared)].join("/");
}
