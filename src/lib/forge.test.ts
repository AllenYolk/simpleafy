import { beforeEach, describe, expect, it, vi } from "vitest";
import enErrors from "@/i18n/locales/en/errors.json" with { type: "json" };
import { describeError } from "@/lib/app-error";

const { invoke, emit } = vi.hoisted(() => ({
  invoke: vi.fn(),
  emit: vi.fn(async (_event: string, _payload?: unknown) => {}),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => true, Channel: class {} }));
vi.mock("@tauri-apps/api/event", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/event")>()),
  emit,
}));

import { gitCloneProject } from "@/lib/tauri";
import {
  IMPORT_CANCEL_EVENT,
  cancelRepositoryImport,
  hasRemotePassword,
  hostLabel,
  isAllowedRemoteUrl,
  parseRemoteUrl,
  remoteWebUrl,
} from "./forge";

beforeEach(() => {
  invoke.mockReset();
});

describe("parseRemoteUrl", () => {
  it("parses https, scp, ssh and git remotes and refuses Windows paths", () => {
    expect(parseRemoteUrl("git@gitlab.com:group/sub/paper.git")).toEqual({
      protocol: "ssh",
      host: "gitlab.com",
      port: null,
      path: "group/sub/paper",
    });
    expect(parseRemoteUrl("ssh://git@host.org:2222/o/r.git")?.port).toBe(2222);
    expect(parseRemoteUrl("https://user:pw@GitLab.com/g/p.git")).toEqual({
      protocol: "https",
      host: "gitlab.com",
      port: null,
      path: "g/p",
    });
    expect(parseRemoteUrl("git://host.org/o/r")?.protocol).toBe("git");
    for (const path of ["C:\\Users\\a@b\\repo", "C:/Users/a@b/repo", "\\\\srv\\share@x:y", "relative/path", ""]) {
      expect(parseRemoteUrl(path)).toBeNull();
    }
  });
});

describe("remote address checks", () => {
  it("allows the same remote addresses as the Rust check", () => {
    for (const allowed of [
      "git@github.com:o/r.git",
      "ssh://git@host:22/o/r.git",
      "https://host.org/o/r.git",
      "http://192.168.1.10:3000/o/r.git",
      "me@nas:paper",
    ]) {
      expect(isAllowedRemoteUrl(allowed), allowed).toBe(true);
    }
    for (const refused of [
      "C:/Users/a@b/repo",
      "C:\\Users\\a@b\\repo",
      "\\\\srv\\share@x:y",
      "ext::sh -c x",
      "fd::17",
      "file:///etc/passwd",
      "host.org:o/r.git",
      "git@h:o/r",
      "",
      "   ",
    ]) {
      expect(isAllowedRemoteUrl(refused), refused).toBe(false);
    }
  });

  it("spots a password in a remote address", () => {
    expect(hasRemotePassword("https://u:pw@h.org/x.git")).toBe(true);
    expect(hasRemotePassword("https://u@h.org/x.git")).toBe(false);
    expect(hasRemotePassword("git@h.org:o/r.git")).toBe(false);
    expect(hasRemotePassword("https://h.org/x.git?a=b:c@d")).toBe(false);
  });

  it("spots an access token in the user name position and keeps ordinary user names", () => {
    for (const token of [
      "ghp_abcdefghijklmnopqrstuvwxyz0123456789",
      "gho_abc",
      "ghu_abc",
      "ghs_abc",
      "github_pat_11AAAA",
      "glpat-AbCd_1234-xyz",
      "gloas-abc",
      "0123456789abcdef0123456789abcdef01234567",
      "abcdefghijklmnopqrst",
    ]) {
      expect(hasRemotePassword(`https://${token}@github.com/o/r.git`), token).toBe(true);
      expect(hasRemotePassword(`http://${token}@h.org/o/r.git`), token).toBe(true);
    }
    for (const user of ["u", "octocat", "zoe-q", "first.last", "me%40corp.example", "abcdefghijklmnopqrs"]) {
      expect(hasRemotePassword(`https://${user}@h.org/o/r.git`), user).toBe(false);
    }
    expect(hasRemotePassword("ssh://ghp_abcdefghijklmnopqrstuvwxyz@h.org/o/r.git")).toBe(false);
    expect(hasRemotePassword("ghp_abcdefghijklmnopqrstuvwxyz@h.org:o/r.git")).toBe(false);
  });
});

describe("remoteWebUrl", () => {
  it("builds the web address of a remote", () => {
    expect(remoteWebUrl("https://x-access-token:tok@github.com/owner/repo.git")).toBe(
      "https://github.com/owner/repo",
    );
    expect(remoteWebUrl("ssh://git@github.com:22/owner/repo.git")).toBe("https://github.com/owner/repo");
    expect(remoteWebUrl("git@example.org:group/repo.git")).toBe("https://example.org/group/repo");
    expect(remoteWebUrl("not a url")).toBeNull();
  });

  it("keeps every case of the GitHub-only helper it replaced", () => {
    expect(remoteWebUrl("git@github.com:owner/repo.git")).toBe("https://github.com/owner/repo");
    expect(remoteWebUrl("ssh://git@github.com/owner/repo.git")).toBe("https://github.com/owner/repo");
    expect(remoteWebUrl("ssh://github.com/owner/repo.git")).toBe("https://github.com/owner/repo");
    expect(remoteWebUrl("https://github.com/owner/repo")).toBe("https://github.com/owner/repo");
    expect(remoteWebUrl(null)).toBeNull();
    expect(remoteWebUrl("")).toBeNull();
  });

  it("keeps plain http and non-default ports", () => {
    expect(remoteWebUrl("http://192.168.1.10:3000/o/r.git")).toBe("http://192.168.1.10:3000/o/r");
    expect(remoteWebUrl("https://git.example.org:8443/lab/paper/")).toBe(
      "https://git.example.org:8443/lab/paper",
    );
  });
});

describe("labels", () => {
  it("labels known hosts by name and others by host and port", () => {
    expect(hostLabel("https://github.com")).toBe("GitHub");
    expect(hostLabel("git@gitlab.com:g/p.git")).toBe("GitLab");
    expect(hostLabel("https://codeberg.org/me/paper.git")).toBe("Codeberg");
    expect(hostLabel("https://git.example.org:8443/x")).toBe("git.example.org:8443");
    expect(hostLabel("https://example.org/gitlab")).toBe("example.org");
  });
});

describe("Git errors that name the account", () => {
  const envelope = (code: string, params: Record<string, string>) =>
    `@simpleafy/error:${JSON.stringify({ code, params })}`;

  it("names the account in a refusal when the backend knows which sign-in it used", () => {
    const params = { host: "GitHub", account: "octocat@github.com" };
    const denied = describeError(envelope("git.access_denied", { ...params, context: "account" }));
    expect(denied).toBe(
      enErrors.git.access_denied_account.replace("{{host}}", "GitHub").replace("{{account}}", "octocat@github.com"),
    );
    expect(denied).toContain("octocat@github.com");
    expect(denied).not.toContain("{{");

    const rejected = describeError(envelope("git.auth_rejected", params));
    expect(rejected).toContain("octocat@github.com");
    expect(rejected).not.toContain("{{");
  });

  it("keeps the plain refusal when Git used its own sign-in", () => {
    const denied = describeError(envelope("git.access_denied", { host: "GitHub" }));
    expect(denied).toBe(enErrors.git.access_denied.replace("{{host}}", "GitHub"));
  });
});

describe("cancelling a repository import", () => {
  it("names the import this window started last, and sends the cancel again", async () => {
    vi.useFakeTimers();
    try {
      invoke.mockResolvedValueOnce("project-1").mockResolvedValueOnce("project-2");
      const sentId = () => (invoke.mock.lastCall as [string, { cancelId: string }])[1].cancelId;
      await gitCloneProject("https://gitlab.com/g/one.git");
      const firstId = sentId();
      await gitCloneProject("https://gitlab.com/g/other.git");
      const cloneId = sentId();
      expect(firstId).toMatch(/^[0-9a-f-]{36}$/);
      expect(cloneId).toMatch(/^[0-9a-f-]{36}$/);
      expect(cloneId).not.toBe(firstId);

      emit.mockClear();
      await cancelRepositoryImport();
      expect(emit).toHaveBeenCalledWith(IMPORT_CANCEL_EVENT, { cancelId: cloneId });
      await vi.advanceTimersByTimeAsync(1000);
      expect(emit).toHaveBeenCalledTimes(3);
      for (const call of emit.mock.calls) {
        expect(call).toEqual([IMPORT_CANCEL_EVENT, { cancelId: cloneId }]);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
