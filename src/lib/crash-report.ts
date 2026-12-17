import { isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-shell";
import { platform as osPlatform, arch as osArch, version as osVersion } from "@tauri-apps/plugin-os";
import { appVersion, readRedactedAppLog } from "@/lib/tauri";

const NEW_ISSUE_URL = "https://github.com/AllenYolk/simpleafy/issues/new";
// Keep the assembled body comfortably under GitHub's new-issue URL limit.
const MAX_LOG_BYTES = 5000;
// Cap the *encoded* body length, since percent-encoding expands the raw text
// 2-3x and it is the encoded URL that GitHub limits (~8KB). We keep the whole
// URL comfortably under that.
const MAX_ENCODED_BODY = 7000;
const TRUNCATION_MARKER = "…(older lines left out)";
const SENT_NOTICE =
  "Opening this page puts this draft in the address bar, so github.com receives it before you submit. " +
  "It holds your system details, the error message and the end of app.log with home folder paths, " +
  "URL credentials and registered secrets replaced. Review it and remove anything else private before you submit.";

async function systemBlock(): Promise<string> {
  const lines: string[] = [];
  try {
    lines.push(`- Simpleafy: v${await appVersion()}`);
  } catch {
    /* ignore */
  }
  if (isTauri()) {
    try {
      lines.push(`- OS: ${osPlatform()} ${osArch()} (${osVersion()})`);
    } catch {
      /* ignore */
    }
  }
  lines.push(`- Time: ${new Date().toISOString()}`);
  return lines.join("\n");
}

// Cutting a string can leave half a surrogate pair, which encodeURIComponent refuses.
function dropLoneSurrogate(text: string): string {
  return /^[\uDC00-\uDFFF]/.test(text) ? text.slice(1) : text;
}

// The newest lines are the ones that describe the crash, so a draft that is too
// long for the URL drops the oldest ones.
function newestLines(text: string, length: number): string {
  const start = text.length - length;
  const cut = text.slice(start);
  // A cut in the middle of a line leaves a fragment, so start at the next line.
  if (start > 0 && text[start - 1] !== "\n") {
    const next = cut.indexOf("\n");
    return dropLoneSurrogate(next === -1 ? cut : cut.slice(next + 1));
  }
  return dropLoneSurrogate(cut);
}

function newestFitting(log: string, build: (text: string) => string): string {
  if (encodeURIComponent(build(log)).length <= MAX_ENCODED_BODY) return build(log);
  let lo = 0;
  let hi = log.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = build(TRUNCATION_MARKER + newestLines(log, mid));
    if (encodeURIComponent(candidate).length <= MAX_ENCODED_BODY) lo = mid;
    else hi = mid - 1;
  }
  return build(TRUNCATION_MARKER + newestLines(log, lo));
}

export async function reportCrashToGithub(errorTitle?: string): Promise<void> {
  const title = errorTitle ? `Crash: ${errorTitle}` : "Crash report";
  const sections: string[] = [
    "<!-- Please review the details below, then click Submit. -->",
    SENT_NOTICE,
    `### System\n${await systemBlock()}`,
  ];
  if (errorTitle) {
    sections.push(`### Error\n\`\`\`\n${errorTitle}\n\`\`\``);
  }
  let log = "";
  try {
    log = (await readRedactedAppLog(MAX_LOG_BYTES)).trim();
  } catch {
    /* log may be unreadable */
  }

  const logSection = (text: string) => `### Recent log (redacted app.log)\n\`\`\`\n${text}\n\`\`\``;
  const build = (logText: string) =>
    (logText ? [...sections, logSection(logText)] : sections).join("\n\n");

  const body = newestFitting(log, build);
  const url = `${NEW_ISSUE_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}&labels=crash`;
  try {
    await open(url);
  } catch {
    /* nothing more we can do */
  }
}
