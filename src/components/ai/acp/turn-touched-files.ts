import type { AcpEvent, AcpPermission } from "@/lib/acp";

const TOOL_CALL_EVENTS: ReadonlySet<string> = new Set(["tool_call", "tool_call_update"]);

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Every path a tool call names: its locations and the files its diffs touch. */
export function toolCallPaths(data: Record<string, unknown>): string[] {
  const paths: string[] = [];
  for (const location of Array.isArray(data.locations) ? data.locations : []) {
    const path = record(location)?.path;
    if (typeof path === "string") paths.push(path);
  }
  for (const entry of Array.isArray(data.content) ? data.content : []) {
    const item = record(entry);
    if (item?.type === "diff" && typeof item.path === "string") paths.push(item.path);
  }
  return paths;
}

function slashes(value: string): string {
  return value.trim().replaceAll("\\", "/");
}

/**
 * One key per file, whatever spelling the agent used for it: a path inside
 * the project is keyed by its place in the project, and the project folder
 * itself is not a file.
 */
export function touchedFileKey(raw: string, projectPath: string | null | undefined): string | null {
  const path = slashes(raw);
  if (!path) return null;
  const root = slashes(projectPath ?? "").replace(/\/+$/, "");
  if (root && (path === root || path === `${root}/`)) return null;
  const relative = root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  const key = relative.replace(/^(?:\.\/)+/, "").replace(/\/+$/, "");
  return key && key !== "." ? key : null;
}

function permissionPaths(permission: AcpPermission): string[] {
  return [...(permission.locations ?? []), ...(permission.diffs ?? []).map((diff) => diff.path)];
}

function newestTurnId(events: readonly AcpEvent[] | undefined): string | null {
  for (let index = (events?.length ?? 0) - 1; index >= 0; index -= 1) {
    const turnId = events?.[index]?.turnId;
    if (turnId) return turnId;
  }
  return null;
}

/**
 * How many files the newest turn of a session has touched, counted from the
 * paths its tool calls name in their locations and diffs. A location can name
 * a file the agent only read, so the count follows what the agent reports
 * rather than what reached the disk. `null` when the session has no turn.
 */
export function countTurnTouchedFiles(
  events: readonly AcpEvent[] | undefined,
  permissions: readonly AcpPermission[] | undefined,
  projectPath: string | null | undefined,
): number | null {
  const turnId = newestTurnId(events);
  if (!turnId) return null;
  const files = new Set<string>();
  const add = (raw: string) => {
    const key = touchedFileKey(raw, projectPath);
    if (key) files.add(key);
  };
  for (const event of events ?? []) {
    if (event.turnId !== turnId || !TOOL_CALL_EVENTS.has(event.kind)) continue;
    for (const path of toolCallPaths(event.data)) add(path);
  }
  for (const permission of permissions ?? []) {
    if (permission.turnId !== turnId) continue;
    for (const path of permissionPaths(permission)) add(path);
  }
  return files.size;
}
