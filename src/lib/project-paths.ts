import type { FileEntry, ManifestHome } from "@simpleafy/backend-port";

const MANAGED_ROOT_FILES = new Set(["project.json"]);
const MANAGED_DIRECTORIES = new Set([".git", ".simpleafy"]);

export function isManagedProjectPath(path: string, home: ManifestHome): boolean {
  const normalized = path.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized) return false;
  const [head, ...rest] = normalized.split("/");
  const lower = head.toLowerCase();
  if (rest.length === 0) {
    return MANAGED_ROOT_FILES.has(lower) && (home === "library" || home === "folder");
  }
  return MANAGED_DIRECTORIES.has(lower);
}

const BINARY_PROJECT_FILE = /\.(pdf|png|jpe?g|gif|webp|bmp|svg|eps|zip|gz|ttf|otf|woff2?|xlsx|xls|ods)$/i;

export function isBinaryProjectPath(path: string): boolean {
  return BINARY_PROJECT_FILE.test(path);
}

const readOnlyLinks = new WeakMap<readonly FileEntry[], ReadonlySet<string>>();

function readOnlyLinksIn(tree: readonly FileEntry[]): ReadonlySet<string> {
  let links = readOnlyLinks.get(tree);
  if (!links) {
    links = new Set(tree.filter((entry) => entry.read_only).map((entry) => entry.path));
    readOnlyLinks.set(tree, links);
  }
  return links;
}

export function isReadOnlyLink(path: string, tree: readonly FileEntry[]): boolean {
  return readOnlyLinksIn(tree).has(path);
}

const symbolicLinks = new WeakMap<readonly FileEntry[], ReadonlyMap<string, string>>();

function symbolicLinksIn(tree: readonly FileEntry[]): ReadonlyMap<string, string> {
  let links = symbolicLinks.get(tree);
  if (!links) {
    links = new Map(
      tree.flatMap((entry) =>
        entry.link === undefined ? [] : [[entry.path, entry.link] as const],
      ),
    );
    symbolicLinks.set(tree, links);
  }
  return links;
}

/** The text the symbolic link at `path` was created with, when the tree lists it as a link. */
export function symbolicLinkTarget(path: string, tree: readonly FileEntry[]): string | undefined {
  return symbolicLinksIn(tree).get(path);
}

export function isReadOnlyProjectPath(
  path: string,
  home: ManifestHome,
  tree: readonly FileEntry[],
): boolean {
  return isManagedProjectPath(path, home) || isReadOnlyLink(path, tree);
}
