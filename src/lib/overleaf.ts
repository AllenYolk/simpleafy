import { Channel, invoke } from "@tauri-apps/api/core";

export const DEFAULT_OVERLEAF_SERVER = "https://www.overleaf.com";

export interface OverleafAccount {
  userId: string;
  email: string | null;
}

export interface OverleafSavedSignIn {
  server: string;
  userId: string;
  email: string | null;
  current: boolean;
  signedInAt: number | null;
}

export interface OverleafStatus {
  server: string;
  signedIn: boolean;
  email: string | null;
  userId?: string | null;
  accounts?: OverleafAccount[];
}

export interface OverleafProject {
  id: string;
  name: string;
  ownerName: string | null;
  owned: boolean;
  access: string;
  lastUpdated: string | null;
  lastUpdatedBy: string | null;
  archived: boolean;
  importedAs: string | null;
}

export interface OverleafInvite {
  id: string;
  projectId: string;
  projectName: string;
  inviter: string | null;
  expires: string | null;
}

export interface OverleafProjects {
  status: OverleafStatus;
  projects: OverleafProject[];
  invites?: OverleafInvite[];
}

export type OverleafImportEvent =
  | { phase: "downloading"; remoteId: string; received: number; total: number | null }
  | { phase: "importing"; remoteId: string }
  | {
      phase: "done";
      remoteId: string;
      projectId: string;
      mainDoc: string | null;
      compiler: string | null;
    }
  | { phase: "failed"; remoteId: string; error: string };

export interface OverleafImportOutcome {
  remoteId: string;
  projectId: string | null;
  error: string | null;
}

/** Host portion of an Overleaf server URL, falling back to the raw value. */
export function serverHost(server: string): string {
  try {
    return new URL(server).host;
  } catch {
    return server;
  }
}

const serverArg = (server: string | null | undefined) => server?.trim() || null;
const accountArg = (account: string | null | undefined) => account || null;

export function overleafStatus(server?: string | null): Promise<OverleafStatus> {
  return invoke<OverleafStatus>("overleaf_status", { server: serverArg(server) });
}

export function overleafSignIn(server: string | null | undefined, title: string): Promise<OverleafStatus> {
  return invoke<OverleafStatus>("overleaf_sign_in", { server: serverArg(server), title });
}

export function overleafSignInWithAppCookies(server: string | null | undefined): Promise<OverleafStatus> {
  return invoke<OverleafStatus>("overleaf_sign_in_with_app_cookies", { server: serverArg(server) });
}

export interface OverleafSignInBrowser {
  key: string;
  name: string;
  product: string;
  packaging: string | null;
}

export function overleafUseAccount(server: string | null | undefined, account: string): Promise<OverleafStatus> {
  return invoke<OverleafStatus>("overleaf_use_account", { server: serverArg(server), account });
}

export function overleafSignIns(): Promise<OverleafSavedSignIn[]> {
  return invoke<OverleafSavedSignIn[]>("overleaf_sign_ins");
}

export function overleafBrowserIcons(): Promise<Record<string, string>> {
  return invoke<Record<string, string>>("overleaf_browser_icons");
}

export function overleafSignInBrowsers(): Promise<OverleafSignInBrowser[]> {
  return invoke<OverleafSignInBrowser[]>("overleaf_sign_in_browsers");
}

export function overleafSignInWithBrowser(server: string | null | undefined, browser: string): Promise<OverleafStatus> {
  return invoke<OverleafStatus>("overleaf_sign_in_with_browser", { server: serverArg(server), browser });
}

export interface OverleafUnsentProject {
  project_id: string;
  name: string;
  changes: number;
  paths?: string[];
}

interface OverleafSignOut extends OverleafStatus {
  unsent?: OverleafUnsentProject[];
}

export function overleafSignOut(
  server?: string | null,
  keepLocalCopy = false,
  account?: string | null,
): Promise<OverleafSignOut> {
  return invoke<OverleafSignOut>("overleaf_sign_out", {
    server: serverArg(server),
    account: accountArg(account),
    keepLocalCopy,
  });
}

export function overleafListProjects(server?: string | null, account?: string | null): Promise<OverleafProjects> {
  return invoke<OverleafProjects>("overleaf_list_projects", { server: serverArg(server), account: accountArg(account) });
}

export async function overleafImportProjects(
  server: string | null | undefined,
  ids: readonly string[],
  onEvent: (event: OverleafImportEvent) => void,
  account?: string | null,
): Promise<OverleafImportOutcome[]> {
  const channel = new Channel<OverleafImportEvent>();
  channel.onmessage = onEvent;
  try {
    return await invoke<OverleafImportOutcome[]>("overleaf_import_projects", {
      server: serverArg(server),
      account: accountArg(account),
      ids: [...ids],
      onEvent: channel,
    });
  } finally {
    channel.onmessage = () => {};
  }
}

export function isOverleafError(error: unknown, code: string): boolean {
  let text = "";
  if (typeof error === "string") text = error;
  else if (error instanceof Error) text = error.message;
  return text.includes(`"overleaf.${code}"`);
}
