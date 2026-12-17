import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isTauri: vi.fn(() => true),
  open: vi.fn(async (_url: string) => {}),
  platform: vi.fn(() => "macos"),
  arch: vi.fn(() => "aarch64"),
  version: vi.fn(() => "15.1"),
  appVersion: vi.fn(async () => "0.4.4"),
  readRedactedAppLog: vi.fn(async (_max: number) => "line one\nline two\n"),
}));

vi.mock("@tauri-apps/api/core", () => ({ isTauri: mocks.isTauri }));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: mocks.open }));
vi.mock("@tauri-apps/plugin-os", () => ({
  platform: mocks.platform,
  arch: mocks.arch,
  version: mocks.version,
}));
// Only the redacted reader is on offer, so a draft that reached for the raw
// app.log would fail here instead of passing quietly.
vi.mock("@/lib/tauri", () => ({ appVersion: mocks.appVersion, readRedactedAppLog: mocks.readRedactedAppLog }));

import { reportCrashToGithub } from "./crash-report";

function openedUrl(): URL {
  expect(mocks.open).toHaveBeenCalledOnce();
  return new URL(mocks.open.mock.calls[0][0]);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isTauri.mockReturnValue(true);
  mocks.platform.mockReturnValue("macos");
  mocks.appVersion.mockResolvedValue("0.4.4");
  mocks.readRedactedAppLog.mockResolvedValue("line one\nline two\n");
  mocks.open.mockResolvedValue(undefined);
});

describe("reportCrashToGithub", () => {
  it("opens a pre-filled crash issue with system details, the error and the redacted log", async () => {
    await reportCrashToGithub("TypeError: x is undefined");
    const url = openedUrl();
    expect(`${url.origin}${url.pathname}`).toBe("https://github.com/AllenYolk/simpleafy/issues/new");
    expect(url.searchParams.get("title")).toBe("Crash: TypeError: x is undefined");
    expect(url.searchParams.get("labels")).toBe("crash");
    const body = url.searchParams.get("body") ?? "";
    expect(body).toContain("<!-- Please review the details below, then click Submit. -->");
    expect(body).toContain("- Simpleafy: v0.4.4");
    expect(body).toContain("- OS: macos aarch64 (15.1)");
    expect(body).toMatch(/- Time: \d{4}-\d{2}-\d{2}T/);
    expect(body).toContain("### Error\n```\nTypeError: x is undefined\n```");
    expect(body).toContain("### Recent log (redacted app.log)\n```\nline one\nline two\n```");
    expect(mocks.readRedactedAppLog).toHaveBeenCalledWith(5000);
  });

  it("says in the draft itself what opening it sends to github.com", async () => {
    await reportCrashToGithub("boom");
    const body = openedUrl().searchParams.get("body") ?? "";
    expect(body).toContain("github.com receives it before you submit");
    expect(body).toContain("the end of app.log with home folder paths, URL credentials and registered secrets replaced");
    expect(body).toContain("remove anything else private before you submit");
  });

  it("uses a generic title and leaves out the error and empty log sections", async () => {
    mocks.readRedactedAppLog.mockResolvedValue("   \n");
    await reportCrashToGithub();
    const url = openedUrl();
    expect(url.searchParams.get("title")).toBe("Crash report");
    const body = url.searchParams.get("body") ?? "";
    expect(body).not.toContain("### Error");
    expect(body).not.toContain("### Recent log");
  });

  it("skips system lines it cannot read and still opens the issue", async () => {
    mocks.appVersion.mockRejectedValue(new Error("no ipc"));
    mocks.platform.mockImplementation(() => {
      throw new Error("no os plugin");
    });
    mocks.readRedactedAppLog.mockRejectedValue(new Error("unreadable"));
    await reportCrashToGithub("boom");
    const body = openedUrl().searchParams.get("body") ?? "";
    expect(body).not.toContain("- Simpleafy:");
    expect(body).not.toContain("- OS:");
    expect(body).toContain("- Time:");
    expect(body).not.toContain("### Recent log");
  });

  it("omits OS details outside the desktop shell", async () => {
    mocks.isTauri.mockReturnValue(false);
    await reportCrashToGithub("boom");
    const body = openedUrl().searchParams.get("body") ?? "";
    expect(body).not.toContain("- OS:");
    expect(mocks.platform).not.toHaveBeenCalled();
  });

  it("keeps the newest log lines when the body has to be cut to fit the URL", async () => {
    const log = Array.from({ length: 400 }, (_, i) => `entry ${i} with spaces & symbols/é`).join("\n");
    mocks.readRedactedAppLog.mockResolvedValue(log);
    await reportCrashToGithub("boom");
    const url = openedUrl();
    const body = url.searchParams.get("body") ?? "";
    expect(encodeURIComponent(body).length).toBeLessThanOrEqual(7000);
    expect(body).toContain("entry 399 with spaces");
    expect(body).not.toContain("entry 0 with spaces");
    expect(body).toContain("```\n…(older lines left out)entry ");
    expect(body).toContain("### Error\n```\nboom\n```");
  });

  it("cuts a log that ends in an emoji without breaking the URL", async () => {
    mocks.readRedactedAppLog.mockResolvedValue(`${"x".repeat(6000)}🙂`);
    await reportCrashToGithub("boom");
    const body = openedUrl().searchParams.get("body") ?? "";
    expect(encodeURIComponent(body).length).toBeLessThanOrEqual(7000);
    expect(body.endsWith("🙂\n```")).toBe(true);
  });

  it("swallows a failure to open the browser", async () => {
    mocks.open.mockRejectedValue(new Error("no shell"));
    await expect(reportCrashToGithub("boom")).resolves.toBeUndefined();
  });
});
