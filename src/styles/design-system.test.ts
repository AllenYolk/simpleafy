import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hexLuminance } from "@/lib/peer-colors";
import { accentTokenDefaults } from "@/lib/theme-customization";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SOURCE_FILE = /\.(ts|tsx)$/;
const TEST_FILE = /\.(test|spec)\.(ts|tsx)$/;
const CLASS_STRING = /"[^"\n]*"|`[^`]*`/g;

const SPINNER_HOME = "src/components/ui/spinner.tsx";
const SETTINGS_ROW_HOME = "src/components/settings/SettingsRow.tsx";
const KIT_DIR = "src/components/ui/";
const CODE_BLOCK_HOME = "src/components/ui/code-block.tsx";
const COPYABLE_BLOCK_HOME = "src/components/ui/copyable-block.tsx";
const CODE_BLOCK_IMPORT = /from "(?:@\/components\/ui|\.)\/(?:code|copyable)-block"/;
const PLAIN_TEXT_BLOCKS: Record<string, string> = {
  "src/components/ErrorBoundary.tsx": "a crash report's stack trace",
  "src/components/ui/mermaid-diagram.tsx": "the failed diagram's source, already inside the chat's CopyableBlock",
  "src/components/settings/TexPackagesSection.tsx": "a package search error message",
  "src/components/settings/ai/AgentProgramField.tsx": "a program check's diagnostic output",
  "src/components/ai/ToolConfirm.tsx": "a command or file waiting for approval inside the approval card",
  "src/components/ai/activity/ResearchToolCard.tsx": "a tool result preview",
  "src/components/editor/compile-log-details.tsx": "compile log output",
  "src/components/editor/LogPane.tsx": "compile log output",
};
const NATIVE_TITLE_ALLOWED: Record<string, string> = {};
const NATIVE_TITLE_BACKLOG: Record<string, number> = {
  "src/components/editor/CheckpointsPanel.tsx": 1,
  "src/components/editor/EditorTabStrip.tsx": 1,
  "src/components/editor/FileTabStatus.tsx": 1,
  "src/components/editor/FontFamilyPicker.tsx": 1,
  "src/components/editor/diff/DiffView.tsx": 2,
  "src/components/files/FileReferencesDialog.tsx": 1,
  "src/components/files/FileTree.tsx": 1,
  "src/components/files/gitStatus.tsx": 2,
  "src/components/layout/McpActivityPanel.tsx": 2,
  "src/components/layout/ReferencesPanel.tsx": 1,
  "src/components/layout/SourceControl.tsx": 1,
  "src/components/library/Book.tsx": 1,
  "src/components/library/BulkDeleteButton.tsx": 2,
  "src/components/library/Library.tsx": 2,
  "src/components/library/overleaf/OverleafImportView.tsx": 1,
  "src/components/preflight/FindingRow.tsx": 1,
  "src/components/preview/PdfOutlinePanel.tsx": 2,
  "src/components/preview/PreviewPane.tsx": 1,
  "src/components/settings/McpServersManager.tsx": 1,
  "src/components/settings/ProofreadingDictionarySection.tsx": 2,
  "src/components/settings/SettingsSearch.tsx": 1,
  "src/components/settings/ThemeCustomization.tsx": 1,
  "src/components/ui/copyable-block.tsx": 1,
};
const INTRINSIC_TAG = /<([a-z][a-z0-9]*)(?=[\s/>])/g;
const NAMED_BY_TITLE = new Set(["iframe"]);
const PILL_ALLOWLIST: Record<string, string> = {};

function sourceFiles(): string[] {
  return readdirSync(join(ROOT, "src"), { recursive: true, encoding: "utf8" })
    .filter((path) => SOURCE_FILE.test(path) && !TEST_FILE.test(path))
    .map((path) => join("src", path).split(sep).join("/"));
}

function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

function nativeTitleLines(text: string): number[] {
  const lines: number[] = [];
  for (const match of text.matchAll(INTRINSIC_TAG)) {
    if (NAMED_BY_TITLE.has(match[1])) continue;
    let depth = 0;
    let quote: string | null = null;
    for (let index = match.index + match[0].length; index < text.length; index += 1) {
      const char = text[index];
      if (quote) {
        if (char === quote && text[index - 1] !== "\\") quote = null;
      } else if (char === '"' || char === "'" || char === "`") {
        quote = char;
      } else if (char === "{") {
        depth += 1;
      } else if (char === "}") {
        depth -= 1;
      } else if (char === ">" && depth === 0) {
        break;
      } else if (depth === 0 && /\s/.test(text[index - 1]) && text.startsWith("title=", index)) {
        lines.push(lineOf(text, index));
      }
    }
  }
  return lines;
}

function tokens(classString: string): Set<string> {
  return new Set(classString.replace(/^["`]|["`]$/g, "").split(/\s+/).filter(Boolean));
}

function findRawSpinners(text: string): number[] {
  const lines: number[] = [];
  for (const match of text.matchAll(/<(?:Loader2|LoaderCircle|Loader)\b/g)) {
    const end = text.indexOf(">", match.index);
    const element = text.slice(match.index, end < 0 ? undefined : end + 1);
    if (/animate-spin/.test(element)) lines.push(lineOf(text, match.index));
  }
  return lines;
}

const SETTINGS_ROW_TOKENS = ["flex", "items-center", "justify-between", "rounded-lg", "border", "bg-card", "p-3"];

function isSettingsRowCluster(classString: string): boolean {
  const set = tokens(classString);
  return SETTINGS_ROW_TOKENS.every((token) => set.has(token));
}

const PILL_TEXT = /^text-\[(?:(?:9|10|11)px|0\.5625rem|0\.625rem|0\.6875rem)\]$/;
const PILL_PADDING = /^px-(1|1\.5|2|2\.5)$/;
const PILL_VERTICAL = /^py-(0\.5|px)$/;
const PILL_TINT =
  /^bg-(muted|primary|secondary|destructive|(emerald|amber|red|green|sky|blue|violet|yellow|orange|rose)-\d+)(\/\d+)?$/;
const INTERACTIVE = /^(hover|focus-visible|focus|enabled:hover|group-hover):/;

function isHandWrittenPill(classString: string): boolean {
  const list = [...tokens(classString)];
  if (!list.includes("rounded-full")) return false;
  if (!list.some((token) => PILL_PADDING.test(token))) return false;
  if (!list.some((token) => PILL_TEXT.test(token))) return false;
  if (list.some((token) => token === "border" || token.startsWith("border-"))) return false;
  if (list.some((token) => INTERACTIVE.test(token))) return false;
  return list.some((token) => PILL_TINT.test(token) || PILL_VERTICAL.test(token));
}

function classStringOffenders(
  files: string[],
  matches: (classString: string) => boolean,
  skip: (path: string) => boolean,
): string[] {
  return files
    .filter((path) => !skip(path))
    .flatMap((path) => {
      const text = read(path);
      return [...text.matchAll(CLASS_STRING)]
        .filter(([classString]) => matches(classString))
        .map((match) => `${path}:${lineOf(text, match.index)}`);
    });
}

describe("design system guards", () => {
  const files = sourceFiles();

  it("scans the whole app", () => {
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain(SPINNER_HOME);
    expect(files).toContain(SETTINGS_ROW_HOME);
  });

  it("recognises a hand-rolled spinner and leaves still icons alone", () => {
    expect(findRawSpinners('<Loader2 className="size-4 animate-spin" />')).toEqual([1]);
    expect(findRawSpinners('\n<LoaderCircle\n  aria-hidden\n  className={cn("size-3", "animate-spin")}\n/>')).toEqual([2]);
    expect(findRawSpinners('<Loader2 className="size-4" /> <Spinner size="sm" />')).toEqual([]);
    expect(findRawSpinners('<RefreshCw className={cn("size-4", busy && "animate-spin")} />')).toEqual([]);
  });

  it("draws every loading spinner through the kit Spinner", () => {
    const offenders = files
      .filter((path) => path !== SPINNER_HOME)
      .flatMap((path) => findRawSpinners(read(path)).map((line) => `${path}:${line}`));
    expect(offenders).toEqual([]);
  });

  it("recognises the settings row card in any token order", () => {
    expect(isSettingsRowCluster('"flex items-center justify-between gap-4 rounded-lg border bg-card p-3"')).toBe(true);
    expect(isSettingsRowCluster('"p-3 bg-card border rounded-lg justify-between items-center flex gap-2"')).toBe(true);
    expect(isSettingsRowCluster('"rounded-lg border bg-card p-3"')).toBe(false);
    expect(isSettingsRowCluster('"flex items-center justify-between rounded-lg border bg-background p-3"')).toBe(false);
  });

  it("shows code only through CodeBlock, which brings the hover copy button", () => {
    const offenders = files
      .filter((path) => path !== CODE_BLOCK_HOME && path !== COPYABLE_BLOCK_HOME && !Object.hasOwn(PLAIN_TEXT_BLOCKS, path))
      .flatMap((path) => {
        const text = read(path);
        if (CODE_BLOCK_IMPORT.test(text)) return [];
        return [...text.matchAll(/<pre\b/g)].map((match) => `${path}:${lineOf(text, match.index)}`);
      });
    expect(offenders).toEqual([]);
  });

  it("keeps the plain text block allowlist current", () => {
    const stale = Object.keys(PLAIN_TEXT_BLOCKS).filter(
      (path) => !files.includes(path) || !/<pre\b/.test(read(path)),
    );
    expect(stale).toEqual([]);
    expect(files).toContain(CODE_BLOCK_HOME);
    expect(files).toContain(COPYABLE_BLOCK_HOME);
  });

  it("builds settings rows only through SettingsRow", () => {
    expect(
      classStringOffenders(files, isSettingsRowCluster, (path) => path === SETTINGS_ROW_HOME),
    ).toEqual([]);
  });

  it("recognises a native title on an HTML element and leaves component props and svg titles alone", () => {
    expect(nativeTitleLines("<span title={label}>x</span>")).toEqual([1]);
    expect(nativeTitleLines('<p\n  className="min-w-0"\n  title="Full path"\n>')).toEqual([3]);
    expect(nativeTitleLines("<time dateTime={iso} title={exact}>{when}</time>")).toEqual([1]);
    expect(nativeTitleLines("<Tooltip label={exact}><time dateTime={iso}>{when}</time></Tooltip>")).toEqual([]);
    expect(nativeTitleLines("<SidebarSection title={name} titleHint={path} />")).toEqual([]);
    expect(nativeTitleLines('<svg aria-hidden><title>{"Google"}</title></svg>')).toEqual([]);
    expect(nativeTitleLines("<iframe title={page} src={url} />")).toEqual([]);
    expect(nativeTitleLines('<div data-title="a" aria-label={title} onClick={() => go(a > b, { title: c })} />')).toEqual([]);
  });

  it("shows hover help through Tooltip, never the native title attribute", () => {
    const offenders = files
      .filter((path) => path.endsWith(".tsx") && !Object.hasOwn(NATIVE_TITLE_ALLOWED, path))
      .flatMap((path) => {
        const lines = nativeTitleLines(read(path));
        return lines.length > (NATIVE_TITLE_BACKLOG[path] ?? 0) ? lines.map((line) => `${path}:${line}`) : [];
      });
    expect(offenders).toEqual([]);
  });

  it("keeps the native title allowlist justified and the older backlog shrinking", () => {
    for (const [path, reason] of Object.entries(NATIVE_TITLE_ALLOWED)) {
      expect(reason.length).toBeGreaterThan(20);
      expect(nativeTitleLines(read(path)).length).toBeGreaterThan(0);
    }
    const stale = Object.entries(NATIVE_TITLE_BACKLOG)
      .filter(([path, count]) => !files.includes(path) || nativeTitleLines(read(path)).length < count)
      .map(([path]) => path);
    expect(stale).toEqual([]);
    expect(Object.keys(NATIVE_TITLE_BACKLOG).filter((path) => /collab/i.test(path))).toEqual([]);
  });

  it("recognises a hand-written status pill and leaves chips and buttons alone", () => {
    expect(isHandWrittenPill('"rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-600"')).toBe(true);
    expect(isHandWrittenPill('"shrink-0 rounded-full bg-muted px-2 text-[11px] text-muted-foreground"')).toBe(true);
    expect(isHandWrittenPill('"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"')).toBe(true);
    expect(isHandWrittenPill('"rounded-full border border-primary/30 bg-primary/10 px-1.5 text-[9px]"')).toBe(false);
    expect(isHandWrittenPill('"rounded-full bg-muted px-2 py-0.5 text-[10px] hover:bg-accent"')).toBe(false);
    expect(isHandWrittenPill('"rounded-full bg-muted px-3 py-1 text-xs"')).toBe(false);
    expect(isHandWrittenPill('"size-2 rounded-full bg-emerald-500"')).toBe(false);
  });

  it("draws status pills through Badge variants", () => {
    const offenders = classStringOffenders(
      files,
      isHandWrittenPill,
      (path) => path.startsWith(KIT_DIR) || path in PILL_ALLOWLIST,
    );
    expect(offenders).toEqual([]);
  });

  it("keeps every pill allowlist entry justified and still needed", () => {
    for (const [path, reason] of Object.entries(PILL_ALLOWLIST)) {
      expect(reason.length).toBeGreaterThan(20);
      const text = read(path);
      expect([...text.matchAll(CLASS_STRING)].some(([value]) => isHandWrittenPill(value))).toBe(true);
    }
  });
});

describe("AI and review visual contracts", () => {
  const css = read("src/styles/globals.css");
  const surfaces = [
    "src/components/ai/AiChrome.tsx",
    "src/components/ai/ExternalToolApprovals.tsx",
    "src/components/ai/ToolConfirm.tsx",
    "src/components/ai/ModelSelector.tsx",
    "src/components/ai/chat-parts.tsx",
    "src/components/ai/turns/TurnChangesCard.tsx",
    "src/components/editor/cm/inline-ai/InlineEditPanel.tsx",
    "src/components/editor/cm/inline-ai/DiffActionBar.tsx",
    "src/components/editor/cm/inline-ai/PromptPopover.tsx",
    "src/components/editor/cm/inline-ai/SentencePanel.tsx",
  ];

  it("keeps AI surfaces flat and free of gradient shells or shimmer", () => {
    for (const file of surfaces) {
      expect(read(file), file).not.toMatch(/AI_GRADIENT|ai-tool-approval-chrome|ai-shimmer|backdrop-blur|Wand2/);
      expect(read(file), file).not.toMatch(/(?:bg|text|border)-(?:emerald|amber|sky)-|--success|--comment-/);
    }
    expect(read("src/components/ai/AiChrome.tsx")).toContain("rounded-sm border border-border bg-popover");
    expect(css).not.toMatch(/ai-tool-approval|\.ai-prompt-surface/);
  });

  it("gives non-filled controls an outline and filled controls a single focus surface", () => {
    expect(css).not.toMatch(/outline:\s*none\s*!important/);
    expect(css).toMatch(/:focus-visible\s*\{\s*outline: 2px solid var\(--focus\);\s*outline-offset: 2px;/);
    const fill = css.match(/:where\(\s*button,[\s\S]*?\):focus-visible\s*\{([^}]+)\}/)?.[1];
    expect(fill).toContain("background-color: var(--focus)");
    expect(fill).toContain("outline: none");
    expect(fill).toContain("--tw-ring-shadow: 0 0 #0000");
    expect(css).toContain("box-shadow: inset 0 0 0 1px var(--ring)");
    const allowedFocusBorder = new Set([
      "focus-visible:border-[var(--signal)]",
      "focus-visible:border-transparent",
    ]);
    const tokens = sourceFiles().flatMap((file) =>
      [...read(file).matchAll(/(?:group-)?focus(?:-visible)?:!?border-[^\s"'`]+/g)]
        .map((match) => match[0])
        .filter((token) => !allowedFocusBorder.has(token))
        .map((token) => `${file}: ${token}`),
    );
    expect(tokens).toEqual([]);
  });

  it("keeps text AA contrast for the signal and neutral keyboard focus in both modes", () => {
    const signals = [...css.matchAll(/--signal: (#[0-9a-f]{6});/gi)].map(match => hexLuminance(match[1])).filter(value => value !== null);
    const focus = [...css.matchAll(/--focus: oklch\(([\d.]+) 0 0\);/g)].map(match => Number(match[1]) ** 3);
    expect(signals).toHaveLength(2);
    expect(focus).toHaveLength(2);
    const foregrounds = [hexLuminance("#fafafa"), hexLuminance("#171717")];
    const primaries = (["light", "dark"] as const).map(mode => hexLuminance(accentTokenDefaults(mode)["--primary"]));
    for (const [mode, paper] of [0.985 ** 3, 0.205 ** 3].entries()) {
      const signal = signals[mode];
      expect((Math.max(signal, paper) + 0.05) / (Math.min(signal, paper) + 0.05)).toBeGreaterThanOrEqual(4.5);
      const primary = primaries[mode];
      if (primary === null) throw new Error("invalid primary");
      expect((Math.max(focus[mode], primary) + 0.05) / (Math.min(focus[mode], primary) + 0.05)).toBeGreaterThanOrEqual(3);
      const ink = foregrounds[mode];
      if (ink === null) throw new Error("invalid focus foreground");
      expect((Math.max(focus[mode], ink) + 0.05) / (Math.min(focus[mode], ink) + 0.05)).toBeGreaterThanOrEqual(4.5);
      expect((Math.max(focus[mode], paper) + 0.05) / (Math.min(focus[mode], paper) + 0.05)).toBeGreaterThanOrEqual(3);
    }
    expect(css).toContain("--scope-boundary-muted: rgba(15, 23, 42, 0.20)");
    expect(css).toContain("--scope-boundary-muted: rgba(255, 255, 255, 0.24)");
    expect(css).toContain("--focus: Highlight");
    expect(css).toContain("--focus-foreground: HighlightText");
  });

  it("enforces strokeWidth={1.75} on every Spinner in monochrome cloud sync surfaces", () => {
    const cloudSurfaces = [
      "src/components/cloud/ToolbarCloudSyncButton.tsx",
      "src/components/cloud/LibraryCloudOnlySection.tsx",
      "src/components/library/ProjectCollection.tsx",
    ];
    const missing: string[] = [];
    for (const file of cloudSurfaces) {
      const text = read(file);
      for (const match of text.matchAll(/<Spinner\b[^>]*>/g)) {
        if (!/strokeWidth=\{1\.75\}/.test(match[0])) {
          missing.push(`${file}:${lineOf(text, match.index)}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
