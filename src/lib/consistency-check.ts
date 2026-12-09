import { maskComments, type Finding, type ProjectContext, type Severity } from "@simpleafy/preflight";
import { hasConfiguredProvider, pickActiveProvider } from "@/lib/ai-providers";
import { completeViaBackend, type ProviderOverride } from "@/lib/agent-backend";
import { getConfig } from "@/lib/tauri";

export type ConsistencyCategory =
  | "terminology"
  | "unsupported_claim"
  | "repetition"
  | "passive_voice"
  | "contradiction";

export interface AssembledManuscript {
  readonly text: string;
  readonly orderedFiles: readonly string[];
  readonly fileContents: ReadonlyMap<string, string>;
  readonly truncated: boolean;
}

export interface ConsistencyCheckResult {
  readonly findings: Finding[];
  readonly filesChecked: readonly string[];
  readonly truncated: boolean;
}

export class ConsistencyMissingApiKeyError extends Error {
  constructor(message = "No direct AI API key is configured.") {
    super(message);
    this.name = "ConsistencyMissingApiKeyError";
  }
}

const TEX_FILE = /\.(?:tex|ltx)$/i;
const INPUT_COMMAND = /\\(?:input|include|subfile)\s*\{([^}]+)\}/g;
const MAX_MANUSCRIPT_CHARS = 120_000;
const REQUEST_TIMEOUT_MS = 90_000;
const FENCE = "```";

function normalizeProjectPath(path: string): string {
  return path.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+/g, "/");
}

function resolveIncludeTarget(
  rawTarget: string,
  fromFile: string,
  available: ReadonlyMap<string, string>,
): string | null {
  const cleaned = normalizeProjectPath(rawTarget.trim());
  if (!cleaned) return null;

  const dirIdx = fromFile.lastIndexOf("/");
  const baseDir = dirIdx >= 0 ? fromFile.slice(0, dirIdx + 1) : "";
  const candidates = new Set<string>();
  const addVariants = (candidate: string) => {
    const norm = normalizeProjectPath(candidate);
    candidates.add(norm);
    if (!TEX_FILE.test(norm)) {
      candidates.add(`${norm}.tex`);
      candidates.add(`${norm}.ltx`);
    }
  };
  addVariants(cleaned);
  if (baseDir && !cleaned.startsWith("/")) {
    addVariants(`${baseDir}${cleaned}`);
  }

  for (const candidate of candidates) {
    if (available.has(candidate)) return candidate;
  }
  return null;
}

/**
 * Reuses preflight's ProjectContext to stitch the LaTeX manuscript in reading order
 * (following \input / \include / \subfile from mainFile, then any remaining .tex files)
 * with explicit file headers and 1-indexed line prefixes for reliable source mapping.
 */
export function assembleManuscript(project: ProjectContext): AssembledManuscript {
  const fileContents = new Map<string, string>();
  for (const file of project.files) {
    if (file.content === undefined || !TEX_FILE.test(file.path)) continue;
    fileContents.set(normalizeProjectPath(file.path), file.content);
  }

  const ordered: string[] = [];
  const visited = new Set<string>();
  const visit = (path: string) => {
    if (visited.has(path) || !fileContents.has(path)) return;
    visited.add(path);
    ordered.push(path);
    const content = fileContents.get(path) ?? "";
    const unmasked = maskComments(content);
    for (const match of unmasked.matchAll(INPUT_COMMAND)) {
      const target = resolveIncludeTarget(match[1] ?? "", path, fileContents);
      if (target) visit(target);
    }
  };

  const mainPath = normalizeProjectPath(project.mainFile);
  if (fileContents.has(mainPath)) visit(mainPath);
  for (const path of [...fileContents.keys()].sort()) {
    visit(path);
  }

  const chunks: string[] = [];
  let used = 0;
  let truncated = false;

  for (const path of ordered) {
    const content = fileContents.get(path) ?? "";
    const lines = content.split(/\r?\n/);
    const header = `=== FILE: ${path} ===\n`;
    if (used + header.length >= MAX_MANUSCRIPT_CHARS) {
      truncated = true;
      break;
    }
    chunks.push(header);
    used += header.length;

    for (let i = 0; i < lines.length; i++) {
      const row = `L${i + 1}: ${lines[i]}\n`;
      if (used + row.length > MAX_MANUSCRIPT_CHARS) {
        truncated = true;
        break;
      }
      chunks.push(row);
      used += row.length;
    }
    if (truncated) break;
    chunks.push("\n");
    used += 1;
  }

  return {
    text: chunks.join("").trimEnd(),
    orderedFiles: ordered,
    fileContents,
    truncated,
  };
}

function lineOffsets(content: string): { from: number; to: number }[] {
  const offsets: { from: number; to: number }[] = [];
  let start = 0;
  for (let i = 0; i < content.length; i++) {
    if (content[i] === "\n") {
      const end = i > start && content[i - 1] === "\r" ? i - 1 : i;
      offsets.push({ from: start, to: end });
      start = i + 1;
    }
  }
  offsets.push({ from: start, to: content.length });
  return offsets;
}

function findNormalizedQuote(haystack: string, needle: string, baseOffset: number): { from: number; to: number } | null {
  const trimmed = needle.trim();
  if (!trimmed) return null;
  const direct = haystack.indexOf(trimmed);
  if (direct >= 0) {
    return { from: baseOffset + direct, to: baseOffset + direct + trimmed.length };
  }
  const tokens = trimmed.split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&"));
  if (tokens.length === 0) return null;
  const re = new RegExp(tokens.join("\\s+"), "u");
  const match = re.exec(haystack);
  if (!match) return null;
  return { from: baseOffset + match.index, to: baseOffset + match.index + match[0].length };
}

export function locateFindingRange(
  content: string,
  line: number | undefined,
  quote: string | undefined,
): { from: number; to: number } {
  if (!content) return { from: 0, to: 0 };
  const lines = lineOffsets(content);
  const clampedLine =
    typeof line === "number" && Number.isFinite(line)
      ? Math.max(1, Math.min(Math.floor(line), lines.length))
      : undefined;

  if (quote?.trim()) {
    if (clampedLine !== undefined) {
      const winStartLine = Math.max(1, clampedLine - 5);
      const winEndLine = Math.min(lines.length, clampedLine + 5);
      const winFrom = lines[winStartLine - 1]?.from ?? 0;
      const winTo = lines[winEndLine - 1]?.to ?? content.length;
      const hit = findNormalizedQuote(content.slice(winFrom, winTo), quote, winFrom);
      if (hit) return hit;
    }
    const globalHit = findNormalizedQuote(content, quote, 0);
    if (globalHit) return globalHit;
  }

  if (clampedLine !== undefined) {
    const span = lines[clampedLine - 1];
    if (span) {
      const rawLine = content.slice(span.from, span.to);
      const lead = rawLine.length - rawLine.trimStart().length;
      const trail = rawLine.length - rawLine.trimEnd().length;
      const from = span.from + lead;
      const to = Math.max(from, span.to - trail);
      if (to > from) return { from, to };
    }
  }

  for (const span of lines) {
    const rawLine = content.slice(span.from, span.to);
    if (rawLine.trim()) {
      const lead = rawLine.length - rawLine.trimStart().length;
      return { from: span.from + lead, to: span.to };
    }
  }

  return { from: 0, to: Math.min(1, content.length) };
}

function stripFence(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(FENCE) || !trimmed.endsWith(FENCE)) return trimmed;
  const newline = trimmed.indexOf("\n");
  const start = newline >= 0 ? newline + 1 : FENCE.length;
  const end = trimmed.length - FENCE.length;
  if (start > end) return trimmed;
  return trimmed.slice(start, end).trim();
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = stripFence(raw);
  for (const candidate of [
    cleaned,
    (() => {
      const s = cleaned.indexOf("{");
      const e = cleaned.lastIndexOf("}");
      return s >= 0 && e > s ? cleaned.slice(s, e + 1) : "";
    })(),
  ]) {
    if (!candidate) continue;
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // try next
    }
  }
  throw new Error("The consistency check model response was not valid JSON.");
}

function normalizeCategory(raw: unknown): ConsistencyCategory {
  const lower = typeof raw === "string" ? raw.trim().toLowerCase().replaceAll("-", "_") : "";
  if (lower === "terminology" || lower === "term" || lower === "notation") return "terminology";
  if (lower === "unsupported_claim" || lower === "claim" || lower === "evidence") return "unsupported_claim";
  if (lower === "repetition" || lower === "repetitive" || lower === "redundancy") return "repetition";
  if (lower === "passive_voice" || lower === "passive") return "passive_voice";
  if (lower === "contradiction" || lower === "conflict" || lower === "inconsistency") return "contradiction";
  return "terminology";
}

function normalizeSeverity(raw: unknown): Severity {
  const lower = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (lower === "error" || lower === "high") return "error";
  if (lower === "info" || lower === "low" || lower === "note") return "info";
  return "warning";
}

const RULE_BY_CATEGORY = {
  terminology: {
    id: "consistency-terminology",
    titleKey: "rules.consistency-terminology.title",
    detailKey: "rules.consistency-terminology.detail",
  },
  unsupported_claim: {
    id: "consistency-unsupported-claim",
    titleKey: "rules.consistency-unsupported-claim.title",
    detailKey: "rules.consistency-unsupported-claim.detail",
  },
  repetition: {
    id: "consistency-repetition",
    titleKey: "rules.consistency-repetition.title",
    detailKey: "rules.consistency-repetition.detail",
  },
  passive_voice: {
    id: "consistency-passive-voice",
    titleKey: "rules.consistency-passive-voice.title",
    detailKey: "rules.consistency-passive-voice.detail",
  },
  contradiction: {
    id: "consistency-contradiction",
    titleKey: "rules.consistency-contradiction.title",
    detailKey: "rules.consistency-contradiction.detail",
  },
} as const;

function resolveFilePath(
  rawFile: unknown,
  fileContents: ReadonlyMap<string, string>,
  mainFile: string,
): string | undefined {
  const candidate = typeof rawFile === "string" ? normalizeProjectPath(rawFile.trim()) : "";
  if (candidate && fileContents.has(candidate)) return candidate;
  if (candidate) {
    for (const key of fileContents.keys()) {
      if (key.endsWith(`/${candidate}`) || candidate.endsWith(`/${key}`)) return key;
    }
  }
  const normalizedMain = normalizeProjectPath(mainFile);
  if (fileContents.has(normalizedMain)) return normalizedMain;
  return fileContents.keys().next().value;
}

export function parseConsistencyFindings(
  raw: string,
  fileContents: ReadonlyMap<string, string>,
  mainFile: string,
): Finding[] {
  const obj = extractJsonObject(raw);
  if (!Array.isArray(obj.findings)) {
    throw new Error("The consistency check response did not include a findings array.");
  }

  const findings: Finding[] = [];
  for (const item of obj.findings) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const summary = typeof rec.title === "string" ? rec.title.trim() : "";
    const detail = typeof rec.detail === "string" ? rec.detail.trim() : "";
    if (!summary && !detail) continue;

    const category = normalizeCategory(rec.category);
    const rule = RULE_BY_CATEGORY[category];
    const file = resolveFilePath(rec.file, fileContents, mainFile);
    if (!file) continue;
    const content = fileContents.get(file) ?? "";
    const line = typeof rec.line === "number" ? rec.line : Number(rec.line);
    const quote = typeof rec.quote === "string" ? rec.quote : undefined;
    const { from, to } = locateFindingRange(content, Number.isFinite(line) ? line : undefined, quote);

    findings.push({
      id: rule.id,
      lens: "writing",
      severity: normalizeSeverity(rec.severity),
      title: {
        key: rule.titleKey,
        params: { summary: summary || detail },
      },
      detail: {
        key: rule.detailKey,
        params: { detail: detail || summary },
      },
      file,
      from,
      to,
      certainty: "advisory",
      machineCheckable: false,
      method: "source-heuristic",
    });
  }

  return findings;
}

const SYSTEM_PROMPT = [
  "You are a careful scientific manuscript reviewer performing a read-only full-manuscript consistency check on LaTeX source.",
  "Inspect the full manuscript for five concrete issue categories:",
  "1. terminology: inconsistent terminology, capitalization, hyphenation, or notation for the same concept across sections.",
  "2. unsupported_claim: strong empirical or theoretical claims lacking a citation, experiment reference, proof, or quantitative support.",
  "3. repetition: noticeable repeated wording or redundant phrasing in close proximity or across adjacent sections.",
  "4. passive_voice: dense clusters of passive voice that obscure who performed an action or weaken clarity.",
  "5. contradiction: conflicting numbers, claims, assumptions, or descriptions between different parts of the paper (e.g. abstract vs. experiments).",
  "Return ONLY a single valid JSON object with no markdown fences and no extra prose.",
  'Schema: {"findings": [{"category": "terminology"|"unsupported_claim"|"repetition"|"passive_voice"|"contradiction", "severity": "error"|"warning"|"info", "file": string, "line": number, "quote": string, "title": string, "detail": string}]}.',
  "Rules: file must match a === FILE: <path> === header verbatim. line must match the L<n> line number. quote must be an exact short substring from that line so the editor can highlight and jump to it. Keep findings concrete, high-signal, and non-redundant (at most 25 findings). Return an empty findings array if no real consistency issues exist. Never modify files or output full rewrites.",
].join(" ");

export async function runConsistencyCheckRequest(args: {
  readonly project: ProjectContext;
  readonly signal?: AbortSignal;
}): Promise<ConsistencyCheckResult> {
  const config = await getConfig();
  if (!hasConfiguredProvider(config)) {
    throw new ConsistencyMissingApiKeyError();
  }

  const assembled = assembleManuscript(args.project);
  if (!assembled.text.trim()) {
    return { findings: [], filesChecked: assembled.orderedFiles, truncated: false };
  }

  const active = pickActiveProvider(config);
  const override: ProviderOverride | undefined = active
    ? { provider_id: active.providerId, model_id: active.modelId }
    : undefined;

  const response = await completeViaBackend(
    {
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: [
                `Check this LaTeX manuscript (${assembled.orderedFiles.length} file(s)${assembled.truncated ? ", truncated at character budget" : ""}) for full-document consistency:`,
                "",
                assembled.text,
              ].join("\n"),
            },
          ],
        },
      ],
      temperature: 0.1,
      timeout_ms: REQUEST_TIMEOUT_MS,
    },
    args.signal,
    override,
  );

  const findings = parseConsistencyFindings(
    response.text,
    assembled.fileContents,
    args.project.mainFile,
  );

  return {
    findings,
    filesChecked: assembled.orderedFiles,
    truncated: assembled.truncated,
  };
}
