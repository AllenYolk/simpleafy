/**
 * Derive the original project-relative file path from a conflict copy created
 * by `src-tauri/src/cloud/engine.rs::conflict_path`:
 *   `<dir>/<stem> (<label> YYYY-MM-DD[ N| hex8])[.<ext>]`
 */
const CONFLICT_SUFFIX = /^(.+) \([^()]+ \d{4}-\d{2}-\d{2}(?: (?:\d+|[0-9a-f]{8}))?\)$/;

const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "ico",
  "tif",
  "tiff",
  "pdf",
  "eps",
  "ps",
  "zip",
  "tar",
  "gz",
  "tgz",
  "xz",
  "bz2",
  "7z",
  "rar",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "mp3",
  "mp4",
  "wav",
  "mov",
  "avi",
  "mkv",
  "npy",
  "npz",
  "pt",
  "pth",
  "onnx",
  "h5",
  "hdf5",
  "parquet",
  "feather",
  "sqlite",
  "db",
  "bin",
  "exe",
  "dylib",
  "so",
  "dll",
  "o",
  "a",
  "docx",
  "xlsx",
  "pptx",
]);

export function parseConflictOriginalPath(copyPath: string): string | null {
  const slash = copyPath.lastIndexOf("/");
  const directory = slash >= 0 ? copyPath.slice(0, slash) : null;
  const filename = slash >= 0 ? copyPath.slice(slash + 1) : copyPath;
  const dot = filename.lastIndexOf(".");
  const hasExt = dot > 0;
  const stem = hasExt ? filename.slice(0, dot) : filename;
  const ext = hasExt ? filename.slice(dot + 1) : null;
  const match = CONFLICT_SUFFIX.exec(stem);
  if (!match) return null;
  const originalName = ext !== null ? `${match[1]}.${ext}` : match[1];
  return directory !== null ? `${directory}/${originalName}` : originalName;
}

export function isBinaryConflictPath(path: string): boolean {
  const filename = path.slice(path.lastIndexOf("/") + 1);
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) return false;
  return BINARY_EXTENSIONS.has(filename.slice(dot + 1).toLowerCase());
}
