import { i18n } from "@/i18n";

/**
 * Live collaboration was removed from the frontend, so nothing is ever shared:
 * every write goes through the regular file-write path.
 */
export function sharedDocumentLive(projectId: string | null): boolean {
  void projectId;
  return false;
}

export class SharedReadOnlyError extends Error {
  constructor() {
    super(i18n.t(($) => $.collab.access.viewOnly));
    this.name = "SharedReadOnlyError";
  }
}

export function sharedViewOnly(projectId: string | null): boolean {
  void projectId;
  return false;
}

export class SharedConnectingError extends Error {
  constructor() {
    super(i18n.t(($) => $.collab.access.connecting));
    this.name = "SharedConnectingError";
  }
}

export function sharedConnecting(projectId: string | null): boolean {
  void projectId;
  return false;
}

export function sharedWriteRefusal(projectId: string | null): SharedReadOnlyError | SharedConnectingError | null {
  void projectId;
  return null;
}

export async function writeSharedText(
  projectId: string,
  path: string,
  text: string,
  base?: string | null,
): Promise<boolean> {
  void projectId;
  void path;
  void text;
  void base;
  return false;
}

export function sharedBaseOption(
  projectId: string | null,
  base: string | undefined,
): [] | [{ base: string }] {
  void projectId;
  void base;
  return [];
}
