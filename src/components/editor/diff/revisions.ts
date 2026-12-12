import * as tauri from "@/lib/tauri";
import type { DiffFileItem, DiffRevision } from "@/store/diff";
import { useFilesStore } from "@/store/files";
import { diffRevisionToGitRev } from "./sides";

function optionalTauri<K extends keyof typeof tauri>(key: K): (typeof tauri)[K] | undefined {
  try {
    const fn = tauri[key];
    return typeof fn === "function" ? fn : undefined;
  } catch {
    return undefined;
  }
}

const BINARY_EXTS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svgz", "pdf", "zip", "gz",
  "tar", "tgz", "7z", "rar", "woff", "woff2", "ttf", "otf", "eot", "mp4", "mov",
  "avi", "mkv", "mp3", "wav", "flac", "exe", "dll", "so", "dylib", "o", "a",
  "class", "jar", "bin", "dat", "wasm",
]);

export function normalizeDiffPath(path: string): string {
  return path.replaceAll("\\", "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

export function isBinaryDiffPath(path: string): boolean {
  return BINARY_EXTS.has(path.split(".").pop()?.toLowerCase() ?? "");
}

export function hasNullByte(text: string): boolean {
  return text.includes("\u0000");
}

function isInternalProjectPath(path: string): boolean {
  const normalized = normalizeDiffPath(path);
  return (
    normalized === ".git" ||
    normalized.startsWith(".git/") ||
    normalized === ".simpleafy" ||
    normalized.startsWith(".simpleafy/") ||
    normalized === ".oleafly" ||
    normalized.startsWith(".oleafly/")
  );
}

export async function readRevisionText(
  projectId: string,
  rev: DiffRevision,
  rawPath: string,
): Promise<string> {
  const path = normalizeDiffPath(rawPath);
  if (!path) return "";
  switch (rev.kind) {
    case "worktree": {
      const open = useFilesStore.getState().files[path]?.content;
      if (open !== undefined) return open;
      return await tauri.readFileContent(projectId, path).catch(() => "");
    }
    case "disk":
      return await tauri.readFileContent(projectId, path);
    case "index":
      return await tauri.gitShow(projectId, "INDEX", path);
    case "git":
      if (rev.rev === "EMPTY_TREE") return "";
      return await tauri.gitShow(projectId, rev.rev, path);
    case "checkpoint": {
      const readCp = optionalTauri("checkpointReadText");
      if (!readCp) return "";
      return await readCp(projectId, rev.snapshotRoot, path).catch(() => "");
    }
  }
}

function countTextLines(text: string): number {
  if (!text) return 0;
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\n") count += 1;
  }
  return text.endsWith("\n") ? count : count + 1;
}

async function computeCheckpointVsCheckpoint(
  projectId: string,
  leftRoot: string,
  rightRoot: string,
): Promise<DiffFileItem[]> {
  const checkpointFilesFn = optionalTauri("checkpointFiles");
  if (!checkpointFilesFn) return [];
  const [leftList, rightList] = await Promise.all([
    checkpointFilesFn(projectId, leftRoot),
    checkpointFilesFn(projectId, rightRoot),
  ]);
  const leftMap = new Map(
    leftList
      .filter((f) => !f.folder_settings && !isInternalProjectPath(f.path))
      .map((f) => [normalizeDiffPath(f.path), f]),
  );
  const rightMap = new Map(
    rightList
      .filter((f) => !f.folder_settings && !isInternalProjectPath(f.path))
      .map((f) => [normalizeDiffPath(f.path), f]),
  );
  const allPaths = Array.from(new Set([...leftMap.keys(), ...rightMap.keys()])).sort();
  const items: DiffFileItem[] = [];
  for (const path of allPaths) {
    const l = leftMap.get(path);
    const r = rightMap.get(path);
    if ((l && !l.stored) || (r && !r.stored)) {
      items.push({ path, status: "U", unstored: true, binary: isBinaryDiffPath(path) });
      continue;
    }
    if (!l && r) {
      items.push({ path, status: "A", binary: isBinaryDiffPath(path) });
    } else if (l && !r) {
      items.push({ path, status: "D", binary: isBinaryDiffPath(path) });
    } else if (l && r && l.content_hash !== r.content_hash) {
      items.push({ path, status: "M", binary: isBinaryDiffPath(path) });
    }
  }
  return items;
}

async function computeCheckpointVsOther(
  projectId: string,
  checkpointRev: Extract<DiffRevision, { kind: "checkpoint" }>,
  otherRev: DiffRevision,
  checkpointOnLeft: boolean,
): Promise<DiffFileItem[]> {
  const checkpointFilesFn = optionalTauri("checkpointFiles");
  if (!checkpointFilesFn) return [];
  const cpFiles = (await checkpointFilesFn(projectId, checkpointRev.snapshotRoot)).filter(
    (f) => !f.folder_settings && !isInternalProjectPath(f.path),
  );
  const cpMap = new Map(cpFiles.map((f) => [normalizeDiffPath(f.path), f]));

  // Gather candidate paths from the current workspace tree for worktree/disk/git comparisons.
  const treePaths = useFilesStore
    .getState()
    .tree.filter((entry) => !entry.is_dir && !isInternalProjectPath(entry.path))
    .map((entry) => normalizeDiffPath(entry.path));
  const treeSet = new Set(treePaths);
  const allPaths = Array.from(new Set([...cpMap.keys(), ...treePaths])).sort();

  const MAX_COMPARE_BYTES = 2_000_000;
  const items: DiffFileItem[] = [];

  for (const path of allPaths) {
    const cp = cpMap.get(path);
    const inTree = treeSet.has(path);

    if (cp && !cp.stored) {
      items.push({
        path,
        status: "U",
        unstored: true,
        binary: isBinaryDiffPath(path),
      });
      continue;
    }

    if (otherRev.kind === "worktree" || otherRev.kind === "disk") {
      if (cp && !inTree) {
        items.push({
          path,
          status: checkpointOnLeft ? "D" : "A",
          binary: isBinaryDiffPath(path),
        });
        continue;
      }
      if (!cp && inTree) {
        const text = isBinaryDiffPath(path) ? "" : await readRevisionText(projectId, otherRev, path);
        const lines = countTextLines(text);
        items.push({
          path,
          status: checkpointOnLeft ? "A" : "D",
          insertions: checkpointOnLeft ? lines : 0,
          deletions: checkpointOnLeft ? 0 : lines,
          binary: isBinaryDiffPath(path) || hasNullByte(text),
        });
        continue;
      }
    }

    if (isBinaryDiffPath(path)) {
      continue;
    }
    if (cp && cp.bytes > MAX_COMPARE_BYTES) {
      items.push({ path, status: "M", binary: false });
      continue;
    }

    const [cpText, otherText] = await Promise.all([
      cp ? readRevisionText(projectId, checkpointRev, path) : Promise.resolve(""),
      readRevisionText(projectId, otherRev, path),
    ]);
    if (cpText === otherText) continue;

    if (!cpText && otherText) {
      items.push({
        path,
        status: checkpointOnLeft ? "A" : "D",
        binary: hasNullByte(otherText),
      });
    } else if (cpText && !otherText) {
      items.push({
        path,
        status: checkpointOnLeft ? "D" : "A",
        binary: hasNullByte(cpText),
      });
    } else {
      items.push({
        path,
        status: "M",
        binary: hasNullByte(cpText) || hasNullByte(otherText),
      });
    }
  }

  return items;
}

export async function computeDiffFiles(
  projectId: string,
  left: DiffRevision,
  right: DiffRevision,
): Promise<DiffFileItem[]> {
  if (left.kind === "disk" || right.kind === "disk") {
    return [];
  }

  if (left.kind === "checkpoint" && right.kind === "checkpoint") {
    if (left.snapshotRoot === right.snapshotRoot) return [];
    return computeCheckpointVsCheckpoint(projectId, left.snapshotRoot, right.snapshotRoot);
  }

  if (left.kind === "checkpoint") {
    return computeCheckpointVsOther(projectId, left, right, true);
  }
  if (right.kind === "checkpoint") {
    return computeCheckpointVsOther(projectId, right, left, false);
  }

  const leftGit = diffRevisionToGitRev(left);
  const rightGit = diffRevisionToGitRev(right);
  const gitDiffFilesFn = optionalTauri("gitDiffFiles");
  if (!leftGit || !rightGit || !gitDiffFilesFn) {
    return [];
  }
  if (leftGit === rightGit) return [];

  const list = await gitDiffFilesFn(projectId, leftGit, rightGit);
  return list.map((item) => ({
    path: normalizeDiffPath(item.path),
    status: item.status,
    oldPath: item.oldPath ? normalizeDiffPath(item.oldPath) : null,
    insertions: item.insertions,
    deletions: item.deletions,
    binary: item.binary,
  }));
}

export function pickPreferredDiffFile(
  files: readonly DiffFileItem[],
  preferred?: string | null,
): string {
  if (preferred) {
    const normalized = normalizeDiffPath(preferred);
    if (files.some((file) => file.path === normalized)) return normalized;
  }
  const texText = files.find(
    (file) => file.path.toLowerCase().endsWith(".tex") && !file.unstored && !file.binary,
  );
  if (texText) return texText.path;
  const anyTex = files.find((file) => file.path.toLowerCase().endsWith(".tex"));
  if (anyTex) return anyTex.path;
  return files[0]?.path ?? "";
}
