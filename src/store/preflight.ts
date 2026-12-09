import { create } from "zustand";
import { CHECK_IDS, detectSubmissionProfile, runPreflight } from "@simpleafy/preflight";
import type { CheckId, Finding, PreflightEngine, PreflightReport, ProjectContext, SubmissionProfileId } from "@simpleafy/preflight";
import type { DocumentEngineDescriptor, TexFlavor } from "@/lib/tauri";
import { buildProjectContext, buildRefsContext, type PreflightContextInput } from "@/lib/preflight-context";
import { ConsistencyMissingApiKeyError, runConsistencyCheckRequest } from "@/lib/consistency-check";
import { i18n } from "@/i18n";
import { logError, logWarning } from "@/lib/log";
import { engineErrorMessage, useFilesStore } from "@/store/files";
import { isCompileCheckpointCurrent, useCompileStore } from "@/store/compile";
import { readProjectSources, useIndexStore } from "@/store/project-index";

export function preflightEngineFor(
  engine: DocumentEngineDescriptor["id"],
  flavor: TexFlavor | null | undefined,
): PreflightEngine {
  if (engine === "latex") return "bundled";
  if (engine === "latexmk") return flavor === "uplatex" || flavor === "platex" ? "unknown" : (flavor ?? "unknown");
  return "unknown";
}

function contextInput(files: ReturnType<typeof useFilesStore.getState>): PreflightContextInput {
  const indexState = useIndexStore.getState();
  return {
    mainDoc: files.mainDoc,
    treePaths: files.tree.filter((f) => !f.is_dir).map((f) => f.path),
    indexTexts: indexState.texts,
    openTexts: Object.fromEntries(Object.entries(files.files).map(([path, state]) => [path, state.content])),
    index: indexState.index,
  };
}

async function withMissingSources(
  projectId: string | null,
  project: ProjectContext,
  predicate: (path: string) => boolean,
): Promise<ProjectContext> {
  const missing = project.files.filter((file) => file.content === undefined && predicate(file.path)).map((file) => file.path);
  if (projectId === null || missing.length === 0) return project;
  const { texts, unreadable } = await readProjectSources(projectId, missing);
  if (unreadable.size > 0) void logWarning("preflight", `could not read ${[...unreadable].join(", ")}`);
  return {
    ...project,
    files: project.files.map((file) => (texts[file.path] === undefined ? file : { ...file, content: texts[file.path] })),
  };
}

function engineNotLoadedMessage(files: ReturnType<typeof useFilesStore.getState>): string {
  if (files.engineError) return engineErrorMessage(files.engineError);
  return i18n.t(($) => $.core.engine.error.stillLoading);
}

function compileInputFor(compileState: ReturnType<typeof useCompileStore.getState>): {
  outputIsCurrent: boolean;
  compile: { readonly status: "success" | "idle" | "error" | "unavailable"; readonly log: string };
} {
  const outputIsCurrent = isCompileCheckpointCurrent(compileState.lastCompileCheckpoint);
  const settledStatus =
    compileState.status === "success" && outputIsCurrent ? "success" : "idle";
  const compileStatus =
    compileState.status === "error" || compileState.status === "unavailable"
      ? compileState.status
      : settledStatus;
  return {
    outputIsCurrent,
    compile: { status: compileStatus, log: compileStatus === "idle" ? "" : compileState.log } as const,
  };
}

let preflightSeq = 0;
let consistencySeq = 0;
let consistencyAbort: AbortController | null = null;

const CONSISTENCY_TEX_SOURCE = /\.(?:tex|ltx)$/i;

function sourceTextsOf(
  project: ProjectContext,
  open: Readonly<Record<string, unknown>>,
  path: string,
  source: string,
): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const file of project.files) if (file.content !== undefined) texts[file.path] = file.content;
  if (open[path] !== undefined) texts[path] = source;
  return texts;
}

export type CheckFlags = Record<CheckId, boolean>;
const NO_FLAGS = Object.fromEntries(CHECK_IDS.map((id) => [id, false])) as CheckFlags;

interface PreflightStore {
  report: PreflightReport | null;
  sourceTexts: Readonly<Record<string, string>>;
  pageText: string[];
  running: boolean;
  showReader: boolean;
  error: string | null;
  ran: CheckFlags;
  enabled: CheckFlags | null;
  open: CheckFlags | null;
  submissionProfile: SubmissionProfileId | null;
  anonymousReview: boolean;
  consistencyFindings: Finding[];
  consistencyRunning: boolean;
  consistencyError: string | null;
  consistencyMissingKey: boolean;
  consistencyRanAt: number | null;
  consistencyTruncated: boolean;
  setRan: (f: CheckFlags) => void;
  setEnabled: (f: CheckFlags) => void;
  setOpen: (f: CheckFlags) => void;
  setSubmissionProfile: (profile: SubmissionProfileId) => void;
  setAnonymousReview: (value: boolean) => void;
  toggleReader: () => void;
  run: () => Promise<void>;
  runConsistencyCheck: () => Promise<void>;
  cancelConsistencyCheck: () => void;
  clearConsistencyCheck: () => void;
  reset: () => void;
}

export const usePreflightStore = create<PreflightStore>((set) => ({
  report: null,
  sourceTexts: {},
  pageText: [],
  running: false,
  showReader: false,
  error: null,
  ran: NO_FLAGS,
  enabled: null,
  open: null,
  submissionProfile: null,
  anonymousReview: false,
  consistencyFindings: [],
  consistencyRunning: false,
  consistencyError: null,
  consistencyMissingKey: false,
  consistencyRanAt: null,
  consistencyTruncated: false,

  setRan: (ran) => set({ ran }),
  setEnabled: (enabled) => set({ enabled }),
  setOpen: (open) => set({ open }),
  setSubmissionProfile: (submissionProfile) => set({ submissionProfile }),
  setAnonymousReview: (anonymousReview) => set({ anonymousReview }),
  toggleReader: () => set((s) => ({ showReader: !s.showReader })),
  cancelConsistencyCheck: () => {
    consistencySeq += 1;
    consistencyAbort?.abort();
    consistencyAbort = null;
    set({ consistencyRunning: false });
  },
  clearConsistencyCheck: () => {
    consistencySeq += 1;
    consistencyAbort?.abort();
    consistencyAbort = null;
    set({
      consistencyFindings: [],
      consistencyRunning: false,
      consistencyError: null,
      consistencyMissingKey: false,
      consistencyRanAt: null,
      consistencyTruncated: false,
    });
  },
  reset: () => {
    consistencySeq += 1;
    consistencyAbort?.abort();
    consistencyAbort = null;
    set({
      report: null,
      sourceTexts: {},
      pageText: [],
      running: false,
      showReader: false,
      error: null,
      ran: NO_FLAGS,
      enabled: null,
      open: null,
      submissionProfile: null,
      anonymousReview: false,
      consistencyFindings: [],
      consistencyRunning: false,
      consistencyError: null,
      consistencyMissingKey: false,
      consistencyRanAt: null,
      consistencyTruncated: false,
    });
  },

  run: async () => {
    const seq = ++preflightSeq;
    const pid = useFilesStore.getState().projectId;
    const stale = () => seq !== preflightSeq || useFilesStore.getState().projectId !== pid;
    set({ running: true, error: null });
    try {
      const files = useFilesStore.getState();
      if (!files.engineLoaded) {
        set({ running: false, error: engineNotLoadedMessage(files) });
        return;
      }
      const path = files.activePath ?? files.mainDoc;
      const source = files.files[path]?.content ?? files.files[files.mainDoc]?.content ?? "";

      const input = contextInput(files);
      const refs = buildRefsContext(input);
      const writingRules =
        files.engine.capabilities.source_preflight_profile === "latex" ? await import("@simpleafy/preflight/writing") : null;
      const project = writingRules
        ? await withMissingSources(pid, buildProjectContext(input), writingRules.isReviewsFile)
        : buildProjectContext(input);
      if (stale()) return;
      const state = usePreflightStore.getState();
      const profileSource = files.files[files.mainDoc]?.content ?? project.files.find((file) => file.path === files.mainDoc)?.content ?? source;
      const submissionProfile = state.submissionProfile ?? detectSubmissionProfile(profileSource);
      const compileState = useCompileStore.getState();
      const { outputIsCurrent, compile } = compileInputFor(compileState);

      const engine = preflightEngineFor(files.engine.id, files.engine.tex_flavor);
      const bytes = outputIsCurrent ? compileState.pdfBytes : null;
      const sourceProfile = files.engine.capabilities.source_preflight_profile;
      if (stale()) return;
      const common = {
        source,
        sourceProfile,
        refs,
        project,
        compile,
        submissionProfile,
        anonymousReview: state.anonymousReview,
        engine,
        ...(writingRules ? { writing: { settings: files.projectWritingSettings, rules: writingRules } } : {}),
      };
      const produce = async (): Promise<{ report: PreflightReport; pageText: string[] } | null> => {
        if (!bytes) {
          const report = runPreflight(common);
          if (stale()) return null;
          return { report, pageText: [] };
        }
        const { extractForPreflight } = await import("@simpleafy/preflight/pdf-extract");
        const ex = await extractForPreflight(bytes);
        if (stale()) return null;
        const report = runPreflight({
          ...common,
          pages: ex.pages,
          meta: { lang: ex.lang, title: ex.title, tagged: ex.tagged },
          extraction: ex.extraction,
          readerText: ex.pageText.join("\n"),
          struct: ex.struct,
          facts: ex.facts,
        });
        return { report, pageText: ex.pageText };
      };
      const produced = await produce();
      if (produced) {
        const sourceTexts = sourceTextsOf(common.project, files.files, path, source);
        set({ report: produced.report, sourceTexts, pageText: produced.pageText, running: false });
      }
    } catch (e) {
      if (!stale()) set({ running: false, error: String(e) });
      void logError("preflight", e);
    }
  },

  runConsistencyCheck: async () => {
    const seq = ++consistencySeq;
    consistencyAbort?.abort();
    const ctrl = new AbortController();
    consistencyAbort = ctrl;
    const pid = useFilesStore.getState().projectId;
    const stale = () => seq !== consistencySeq || useFilesStore.getState().projectId !== pid;
    set({
      consistencyRunning: true,
      consistencyError: null,
      consistencyMissingKey: false,
    });
    try {
      const files = useFilesStore.getState();
      if (!files.engineLoaded) {
        if (!stale()) {
          set({ consistencyRunning: false, consistencyError: engineNotLoadedMessage(files) });
        }
        return;
      }
      const input = contextInput(files);
      const project = await withMissingSources(
        pid,
        buildProjectContext(input),
        (path) => CONSISTENCY_TEX_SOURCE.test(path),
      );
      if (stale() || ctrl.signal.aborted) return;

      const result = await runConsistencyCheckRequest({ project, signal: ctrl.signal });
      if (stale() || ctrl.signal.aborted) return;

      set({
        consistencyFindings: result.findings,
        consistencyRunning: false,
        consistencyError: null,
        consistencyMissingKey: false,
        consistencyRanAt: Date.now(),
        consistencyTruncated: result.truncated,
      });
    } catch (e) {
      if (stale() || ctrl.signal.aborted) return;
      if (e instanceof ConsistencyMissingApiKeyError) {
        set({
          consistencyRunning: false,
          consistencyMissingKey: true,
          consistencyError: i18n.t(($) => $.preflight.panel.consistency.missingApiKey),
        });
        return;
      }
      set({
        consistencyRunning: false,
        consistencyMissingKey: false,
        consistencyError: e instanceof Error ? e.message : String(e),
      });
      void logError("consistency", e);
    } finally {
      if (consistencyAbort === ctrl) consistencyAbort = null;
    }
  },
}));
