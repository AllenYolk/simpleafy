import { emit } from "@tauri-apps/api/event";
import { trimCharacter, trimTrailingCharacter } from "@/lib/trim-character";
import { currentRepositoryImportId } from "@/lib/tauri";

export interface ParsedRemote {
  protocol: "https" | "http" | "ssh" | "git";
  host: string;
  port: number | null;
  path: string;
}

const REMOTE_PROTOCOLS = new Set(["https", "http", "ssh", "git"]);

function cleanPath(path: string): string {
  const trimmed = trimCharacter(path, "/");
  return trimTrailingCharacter(trimmed.replace(/\.git$/, ""), "/");
}

function parseUrl(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

export function parseRemoteUrl(remote: string): ParsedRemote | null {
  const text = remote.trim();
  if (!text) return null;
  const schemeEnd = text.indexOf("://");
  if (schemeEnd >= 0) {
    const protocol = text.slice(0, schemeEnd).toLowerCase();
    if (!REMOTE_PROTOCOLS.has(protocol)) return null;
    const url = parseUrl(text);
    if (!url?.hostname) return null;
    return {
      protocol: protocol as ParsedRemote["protocol"],
      host: url.hostname.toLowerCase(),
      port: url.port ? Number(url.port) : null,
      path: cleanPath(url.pathname),
    };
  }
  const colon = text.indexOf(":");
  if (colon < 0) return null;
  const before = text.slice(0, colon);
  if (!before.includes("@") || before.includes("/") || before.includes("\\")) return null;
  const host = before.slice(before.lastIndexOf("@") + 1);
  if ([...host].length < 2) return null;
  return {
    protocol: "ssh",
    host: host.toLowerCase(),
    port: null,
    path: cleanPath(text.slice(colon + 1)),
  };
}

export function isAllowedRemoteUrl(url: string): boolean {
  const text = url.trim();
  if (!text) return false;
  const doubleColon = text.indexOf("::");
  if (doubleColon >= 0 && !text.slice(0, doubleColon).includes("/")) return false;
  const schemeEnd = text.indexOf("://");
  if (schemeEnd >= 0) {
    return REMOTE_PROTOCOLS.has(text.slice(0, schemeEnd).toLowerCase());
  }
  const colon = text.indexOf(":");
  if (colon < 0) return false;
  const before = text.slice(0, colon);
  if (before.includes("/") || before.includes("\\")) return false;
  const at = before.lastIndexOf("@");
  if (at < 0) return false;
  const host = before.slice(at + 1);
  return [...host].length > 1;
}

// Token prefixes of the hosts Simpleafy signs in to: GitHub (classic, OAuth,
// user-to-server, server-to-server, refresh, fine-grained) and GitLab
// (personal, OAuth application secret). Mirrors `TOKEN_PREFIXES` in git.rs.
const TOKEN_PREFIXES = ["ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_", "glpat-", "gloas-"];
const TOKEN_LIKE_LENGTH = 20;
const TOKEN_CHARACTERS = /^[A-Za-z0-9_-]+$/;

function looksLikeToken(user: string): boolean {
  const lower = user.toLowerCase();
  if (TOKEN_PREFIXES.some((prefix) => lower.startsWith(prefix))) return true;
  return [...user].length >= TOKEN_LIKE_LENGTH && TOKEN_CHARACTERS.test(user);
}

export function hasRemotePassword(url: string): boolean {
  const text = url.trim();
  const schemeEnd = text.indexOf("://");
  if (schemeEnd < 0) return false;
  const scheme = text.slice(0, schemeEnd).toLowerCase();
  if (scheme !== "http" && scheme !== "https") return false;
  const rest = text.slice(schemeEnd + 3);
  const authorityEnd = rest.search(/[/?#]/);
  const authority = authorityEnd < 0 ? rest : rest.slice(0, authorityEnd);
  const at = authority.lastIndexOf("@");
  if (at < 0) return false;
  const userinfo = authority.slice(0, at);
  return userinfo.includes(":") || looksLikeToken(userinfo);
}

const HOSTED_LABELS: Record<string, string> = {
  "github.com": "GitHub",
  "gitlab.com": "GitLab",
  "codeberg.org": "Codeberg",
};

function hostOf(urlOrBase: string): string | null {
  const text = urlOrBase.trim();
  if (text.includes("://")) {
    const url = parseUrl(text);
    if (!url?.hostname) return null;
    const host = url.hostname.toLowerCase();
    return url.port ? `${host}:${url.port}` : host;
  }
  return parseRemoteUrl(text)?.host ?? null;
}

export function hostLabel(urlOrBase: string): string {
  const host = hostOf(urlOrBase);
  if (!host) return urlOrBase.trim();
  return HOSTED_LABELS[host] ?? host;
}

/** The web address of a Git remote. HTTPS remotes keep their own host; SSH
 * remotes are read as the same host over https. */
export function remoteWebUrl(remote: string | null | undefined): string | null {
  const text = (remote ?? "").trim();
  const parsed = parseRemoteUrl(text);
  if (!parsed?.path) return null;
  if (parsed.protocol === "https" || parsed.protocol === "http") {
    const url = parseUrl(text);
    if (!url) return null;
    const port = url.port ? `:${url.port}` : "";
    return `${url.protocol}//${url.hostname.toLowerCase()}${port}/${parsed.path}`;
  }
  return `https://${parsed.host}/${parsed.path}`;
}

export const IMPORT_CANCEL_EVENT = "import-cancel";

const CANCEL_RESENDS_MS = [250, 1000] as const;

export function cancelRepositoryImport(): Promise<void> {
  const cancelId = currentRepositoryImportId();
  if (!cancelId) return emit(IMPORT_CANCEL_EVENT);
  const send = () => emit(IMPORT_CANCEL_EVENT, { cancelId });
  for (const delay of CANCEL_RESENDS_MS) {
    setTimeout(() => void send().catch(() => {}), delay);
  }
  return send();
}
