import { PdfShowToolbarButton, PdfToolbarControls } from "./PdfToolbarControls";
import { CompileLogControls } from "./CompileLogControls";
import { PdfOutlinePanel } from "./PdfOutlinePanel";
import { PdfSearchBar } from "./PdfSearchBar";
import { PdfViewerOverlay } from "./PdfViewerOverlay";
import {
  INITIAL_PDF_LOAD_STATE,
  INITIAL_PDF_OUTLINE_STATE,
  INITIAL_PDF_SEARCH_STATE,
  usePdfReader,
} from "./use-pdf-reader";
import { CompileControlsView } from "@/components/layout/CompileControls";
import { LogPane } from "@/components/editor/LogPane";
import { sendPreviewCommand, type PreviewWorkspaceCommand, type PreviewWorkspaceSnapshot } from "@/lib/preview-workspace";
import { PREVIEW_FORWARD_EVENT, PREVIEW_INVERSE_FAILED_EVENT, type PreviewForwardJump, type PreviewInverseFailure } from "@/lib/preview-forward";
import { notifyForwardDropped, notifyInverseProblem } from "@/features/synctex-notice";
import { usesNativeDockMenu } from "@/lib/native-dock-shortcuts";
import { matchesShortcut, useShortcutStore } from "@/store/shortcuts";
import { LATEX_ENGINE } from "@/lib/document-engine";
import { logError, logWarning } from "@/lib/log";
import { downloadBytes } from "@/lib/download-blob";
import { usePreviewGeometry } from "@/lib/preview-geometry";
import { copyOutputPath } from "./web-page-output";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { listenHere } from "@/lib/window-events";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Sparkles,
  FileText,
} from "lucide-react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { i18n, onLocaleApplied } from "@/i18n";
import { PdfViewer, type PdfLoadState } from "@/components/pdf/PdfViewer";
import type { PdfViewerProps } from "@simpleafy/preview";
import { Button } from "@/components/ui/button";
import {
  fingerprintCompileOutput,
  isCompileSuccessCheckpoint,
  sameCompileOutput,
  type CompileSuccessCheckpoint,
} from "@/lib/compile-checkpoint";
import { confirmOlderPdf } from "@/features/export";
import { pickSavePath } from "@/lib/native-file-dialog";
import { exportFileStem } from "@/lib/path-utils";
import {
  isPreviewWindowState,
  type PreviewWindowState,
} from "@/lib/preview-window";
import {
  readCompiledPdf,
  uint8ToBase64,
  writeBytesFile,
} from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

interface DetachedPreviewDocument {
  bytes: Uint8Array;
  checkpoint: CompileSuccessCheckpoint | null;
  identity: string;
}

interface InitialPreviewContext {
  projectId: string;
  state: PreviewWindowState | null;
}

function readInitialPreviewContext(): InitialPreviewContext {
  const params = new URLSearchParams(window.location.search);
  const projectId = params.get("project")?.trim() ?? "";
  const serialized = params.get("state");
  if (!serialized || serialized.length > 32_768) {
    return { projectId, state: null };
  }
  try {
    const candidate: unknown = JSON.parse(serialized);
    if (
      isPreviewWindowState(candidate) &&
      (!projectId || candidate.identity.projectId === projectId)
    ) {
      return {
        projectId: candidate.identity.projectId,
        state: candidate,
      };
    }
  } catch {
    // A malformed query payload is ignored and never used to select a file.
  }
  return { projectId, state: null };
}

function checkpointIdentity(
  checkpoint: CompileSuccessCheckpoint | null,
  byteLength: number,
): string {
  if (!checkpoint) return `preview-harness:${byteLength}`;
  return JSON.stringify({
    projectId: checkpoint.projectId,
    mainDocument: checkpoint.mainDocument,
    projectRevision: checkpoint.projectRevision,
    requestGeneration: checkpoint.requestGeneration,
    outputRevision: checkpoint.outputRevision,
    outputId: checkpoint.outputId,
  });
}

function previewStateKey(state: PreviewWindowState): string {
  return JSON.stringify({
    identity: state.identity,
    status: state.status,
    outputRevision: state.checkpoint?.outputRevision ?? null,
    outputId: state.checkpoint?.outputId ?? null,
  });
}

function checkpointMatchesCurrentState(
  checkpoint: CompileSuccessCheckpoint | null,
  state: PreviewWindowState | null,
): boolean {
  return (
    checkpoint !== null &&
    state?.status === "success" &&
    state.checkpoint !== null &&
    sameCompileOutput(checkpoint, state.checkpoint) &&
    checkpoint.mainDocument === state.identity.mainDocument &&
    checkpoint.projectRevision === state.identity.projectRevision &&
    checkpoint.requestGeneration === state.identity.requestGeneration
  );
}

function shouldAcceptPreviewState(
  candidate: PreviewWindowState,
  current: PreviewWindowState | null,
): boolean {
  if (!current || current.identity.projectId !== candidate.identity.projectId) {
    return true;
  }
  if (
    candidate.identity.projectRevision <
    current.identity.projectRevision
  ) {
    return false;
  }
  if (candidate.status === "success" && candidate.checkpoint) {
    return (
      candidate.identity.projectRevision >
        current.identity.projectRevision ||
      !current.checkpoint ||
      candidate.checkpoint.outputRevision >=
        current.checkpoint.outputRevision
    );
  }
  if (
    candidate.identity.requestGeneration !==
    current.identity.requestGeneration
  ) {
    return (
      candidate.identity.requestGeneration >
      current.identity.requestGeneration
    );
  }
  const currentRevision = current.checkpoint?.outputRevision ?? 0;
  const candidateRevision = candidate.checkpoint?.outputRevision ?? 0;
  if (candidateRevision < currentRevision) return false;

  const rank = (status: PreviewWindowState["status"]) => {
    if (status === "success") return 3;
    if (status === "error" || status === "unavailable") return 2;
    if (status === "compiling") return 1;
    return 0;
  };
  return rank(candidate.status) >= rank(current.status);
}

function previewWindowTitle(title: string): string {
  return i18n.t(($) => $.shell.windows.preview, { title });
}

function projectTitleFromWindowTitle(current: string): string {
  const marker = "\u0000";
  const [prefix = "", suffix = ""] = previewWindowTitle(marker).split(marker);
  return current.startsWith(prefix) && current.endsWith(suffix)
    ? current.slice(prefix.length, current.length - suffix.length)
    : current;
}

function PreviewMessage({
  title,
  detail,
  loading = false,
  onRetry,
}: Readonly<{
  title: string;
  detail: string;
  loading?: boolean;
  onRetry?: () => void;
}>) {
  const { t } = useTranslation(["common", "preview"]);
  return (
    <div
      className="flex max-w-sm flex-col items-center gap-3 px-6 text-center"
      role={loading ? "status" : "alert"}
      aria-live="polite"
    >
      {loading ? (
        <Spinner className="size-8 text-muted-foreground" />
      ) : (
        <FileText className="size-9 text-muted-foreground/50" />
      )}
      <div>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
      </div>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          {t(($) => $.common.actions.retry)}
        </Button>
      )}
    </div>
  );
}

export interface PreviewWindowProps {
  harnessBytes?: Uint8Array;
  disableNativeBridge?: boolean;
}

function inverseHandler(
  command: (request: PreviewWorkspaceCommand) => Promise<void>,
  workspace: PreviewWorkspaceSnapshot | null,
  checkpoint: CompileSuccessCheckpoint | null | undefined,
): PdfViewerProps["onInverse"] {
  if (workspace?.engine.capabilities.supports_synctex !== true || !checkpoint) return undefined;
  return (page, x, y, word, wordContext) =>
    void command({ action: "inverse", page, x, y, word, wordContext, checkpoint }).catch(() => {});
}

export function PreviewWindow({
  harnessBytes,
  disableNativeBridge = false,
}: Readonly<PreviewWindowProps> = {}) {
  const { t } = useTranslation(["common", "preview", "shell", "ai"]);
  const [initialContext] = useState(readInitialPreviewContext);
  const harnessDocument = harnessBytes
    ? {
        bytes: harnessBytes,
        checkpoint: null,
        identity: checkpointIdentity(null, harnessBytes.byteLength),
      }
    : null;
  const [projectId, setProjectId] = useState(initialContext.projectId);
  const [workspaceSnapshot, setWorkspace] = useState<PreviewWorkspaceSnapshot | null>(null);
  const workspace = workspaceSnapshot?.projectId === projectId ? workspaceSnapshot : null;
  const [logsOpen, setLogsOpen] = useState(false);
  const requestGeneration = workspace?.previewState?.identity.requestGeneration;
  useEffect(() => {
    if (requestGeneration === undefined || disableNativeBridge) return;
    const off = listenHere<{ projectId: string; requestGeneration: number }>("preview:show-logs", ({ payload }) => {
      if (payload?.projectId === projectId && payload.requestGeneration === requestGeneration) setLogsOpen(true);
    });
    return () => { void off.then((unlisten) => unlisten()); };
  }, [projectId, requestGeneration, disableNativeBridge]);
  const command = (request: PreviewWorkspaceCommand) => sendPreviewCommand(projectId, request);
  usePreviewGeometry(projectId, !disableNativeBridge && isTauri());
  const [compileState, setCompileState] =
    useState<PreviewWindowState | null>(initialContext.state);
  const [previewDocument, setPreviewDocument] =
    useState<DetachedPreviewDocument | null>(harnessDocument);
  const [artifactLoading, setArtifactLoading] = useState(false);
  const [artifactFailure, setArtifactFailure] = useState<string | null>(null);
  const [artifactRetry, setArtifactRetry] = useState(0);
  const [viewerReload, setViewerReload] = useState(0);
  const {
    rootRef,
    pdfRef,
    scrollBoxRef,
    searchInputRef,
    userAdjustedZoomRef,
    scale,
    setScale,
    setClampedScale,
    fitPreview,
    userZoom,
    layout,
    setLayout,
    rotation,
    setRotation,
    rotationPending,
    setRotationPending,
    rotateClockwise,
    inverted,
    setInverted,
    screenReaderMode,
    pdfPageColors,
    page,
    setPage,
    numPages,
    setNumPages,
    pageInput,
    setPageInput,
    jumpToPage,
    searchOpen,
    setSearchOpen,
    searchInput,
    setSearchInput,
    deferredSearch,
    searchState,
    setSearchState,
    outlineOpen,
    setOutlineOpen,
    outlineState,
    setOutlineState,
    pdfLoadState,
    setPdfLoadState,
    pdfPassword,
    setPdfPassword,
    passwordDraft,
    setPasswordDraft,
    submitPassword: unlockPdf,
    markLoadState,
    markPage,
    isFs,
    fsToolbarHidden,
    setFsToolbarHidden,
    toggleFullscreen,
  } = usePdfReader({
    positionKey: projectId,
    hasDocument: previewDocument !== null,
    // The compile log hides the PDF, so its scroll box measures 0×0 until the log closes.
    active: !logsOpen,
    initialLoadState: harnessDocument
      ? { status: "loading", documentIdentity: harnessDocument.identity }
      : INITIAL_PDF_LOAD_STATE,
  });
  const [retainedLoadFailure, setRetainedLoadFailure] = useState<string | null>(
    null,
  );
  const [hasRendered, setHasRendered] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState("");
  const projectIdRef = useRef(projectId);
  const compileStateRef = useRef(compileState);
  const previewDocumentRef = useRef(previewDocument);
  const lastReadyDocumentRef =
    useRef<DetachedPreviewDocument | null>(harnessDocument);
  const artifactLoadGenerationRef = useRef(0);
  const projectStateRevisionRef = useRef(
    initialContext.state?.projectStateRevision ?? 0,
  );
  projectIdRef.current = projectId;
  compileStateRef.current = compileState;
  const compileBlockedRef = useRef(false);
  compileBlockedRef.current = Boolean(workspace?.noMainDocument) || !(workspace?.engineLoaded ?? false);
  previewDocumentRef.current = previewDocument;

  useEffect(() => {
    if (disableNativeBridge || !isTauri()) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const { bindings } = useShortcutStore.getState();
      if (matchesShortcut(event, bindings.recompile)) {
        event.preventDefault();
        if (!compileBlockedRef.current) void sendPreviewCommand(projectIdRef.current, { action: "compile" });
        return;
      }
      if (usesNativeDockMenu() || !matchesShortcut(event, bindings.openSettings)) return;
      event.preventDefault();
      void sendPreviewCommand(projectIdRef.current, { action: "settings" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [disableNativeBridge]);

  const retargetProject = useCallback((nextProjectId: string) => {
    const normalized = nextProjectId.trim();
    if (!normalized || normalized.length > 4_096) return;
    ++artifactLoadGenerationRef.current;
    compileStateRef.current = null;
    setCompileState(null);
    setArtifactLoading(false);
    setArtifactFailure(null);
    setRetainedLoadFailure(null);
    setExportMessage("");
    if (projectIdRef.current !== normalized) {
      projectIdRef.current = normalized;
      setProjectId(normalized);
      setLogsOpen(false);
      setRotationPending(false);
      previewDocumentRef.current = null;
      lastReadyDocumentRef.current = null;
      userAdjustedZoomRef.current = false;
      setPreviewDocument(null);
      setHasRendered(false);
      setPdfLoadState(INITIAL_PDF_LOAD_STATE);
      setSearchState(INITIAL_PDF_SEARCH_STATE);
      setOutlineState(INITIAL_PDF_OUTLINE_STATE);
      setSearchInput("");
      setPdfPassword("");
      setPasswordDraft("");
      setPage(1);
      setNumPages(0);
      setRotation(0);
    }
  }, [setRotationPending, setPdfLoadState, setOutlineState, setPdfPassword, setSearchState, setPage, setSearchInput, setPasswordDraft, setRotation, setNumPages, userAdjustedZoomRef]);

  const acceptCompileState = useCallback(
    (candidate: unknown) => {
      if (!isPreviewWindowState(candidate)) return;
      if (
        candidate.projectStateRevision <
        projectStateRevisionRef.current
      ) {
        return;
      }
      projectStateRevisionRef.current = candidate.projectStateRevision;
      if (candidate.identity.projectId !== projectIdRef.current) {
        retargetProject(candidate.identity.projectId);
      }
      const displayedCheckpoint =
        previewDocumentRef.current?.checkpoint ?? null;
      if (
        candidate.status === "success" &&
        candidate.checkpoint &&
        displayedCheckpoint &&
        (candidate.checkpoint.outputRevision <
          displayedCheckpoint.outputRevision ||
          (candidate.checkpoint.outputRevision ===
            displayedCheckpoint.outputRevision &&
            compileStateRef.current !== null &&
            compileStateRef.current.status !== "success"))
      ) {
        return;
      }
      if (
        !shouldAcceptPreviewState(candidate, compileStateRef.current)
      ) {
        return;
      }
      compileStateRef.current = candidate;
      setCompileState(candidate);
      setArtifactFailure(null);
    },
    [retargetProject],
  );

  useEffect(() => {
    if (disableNativeBridge || !isTauri() || !projectId) return;
    setWorkspace(null);
    let disposed = false;
    const off = listenHere<PreviewWorkspaceSnapshot>("preview:workspace", ({ payload }) => {
      if (!disposed && payload?.projectId === projectId && typeof payload.log === "string" && typeof payload.status === "string" && Array.isArray(payload.errors) && payload.engine) {
        setWorkspace(payload);
        if (payload.previewState?.identity?.projectId === projectId) acceptCompileState(payload.previewState);
      }
    });
    void off.then(() => {
      if (!disposed) void sendPreviewCommand(projectId, { action: "ready" });
    });
    return () => { disposed = true; void off.then((unlisten) => unlisten()); };
  }, [projectId, disableNativeBridge, acceptCompileState]);

  useEffect(() => {
    if (disableNativeBridge) return;
    const forwardListener = listenHere<Partial<PreviewForwardJump> | null>(PREVIEW_FORWARD_EVENT, ({ payload }) => {
      const shown = previewDocumentRef.current?.checkpoint;
      const forThisWindow = payload?.projectId === projectIdRef.current;
      if (!payload?.hit || !Number.isInteger(payload.hit.page) || !forThisWindow) {
        return;
      }
      if (
        !shown ||
        !isCompileSuccessCheckpoint(payload.checkpoint) ||
        !sameCompileOutput(shown, payload.checkpoint)
      ) {
        // The editor window found the place, but this window shows another build.
        notifyForwardDropped(!shown);
        return;
      }
      const { hit, spot = null, typst } = payload;
      void import("@/features/synctex")
        .then(({ showForwardTarget }) => showForwardTarget({ hit, spot, typst: typst === true }))
        .catch((error: unknown) => logError("synctex forward", error));
    });
    const inverseFailureListener = listenHere<Partial<PreviewInverseFailure> | null>(PREVIEW_INVERSE_FAILED_EVENT, ({ payload }) => {
      if (payload?.projectId !== projectIdRef.current || typeof payload.problem !== "string") return;
      notifyInverseProblem(payload.problem as PreviewInverseFailure["problem"], payload.detail ?? "");
    });
    return () => {
      void forwardListener.then((unlisten) => unlisten());
      void inverseFailureListener.then((unlisten) => unlisten());
    };
  }, [disableNativeBridge]);

  useEffect(() => {
    if (disableNativeBridge) return;
    const refreshListener = listenHere<unknown>(
      "preview:refresh",
      (event) => acceptCompileState(event.payload),
    );
    const projectListener = listenHere<unknown>(
      "preview:project",
      (event) => {
        const payload = event.payload;
        if (
          payload &&
          typeof payload === "object" &&
          "projectId" in payload &&
          typeof payload.projectId === "string"
        ) {
          retargetProject(payload.projectId);
        }
      },
    );
    const projectStateListener = listen<{ projectId?: string; revision?: number }>(
      "project-state-changed",
      (event) => {
        const revision = event.payload?.revision;
        if (
          event.payload?.projectId !== projectIdRef.current ||
          typeof revision !== "number" ||
          !Number.isSafeInteger(revision) ||
          revision <= projectStateRevisionRef.current
        ) {
          return;
        }
        projectStateRevisionRef.current = revision;
        ++artifactLoadGenerationRef.current;
        compileStateRef.current = null;
        previewDocumentRef.current = null;
        lastReadyDocumentRef.current = null;
        setCompileState(null);
        setPreviewDocument(null);
        setHasRendered(false);
        setArtifactLoading(false);
        setArtifactFailure(null);
        setRetainedLoadFailure(null);
        setPdfLoadState(INITIAL_PDF_LOAD_STATE);
        setSearchState(INITIAL_PDF_SEARCH_STATE);
        setOutlineState(INITIAL_PDF_OUTLINE_STATE);
      },
    );
    return () => {
      ++artifactLoadGenerationRef.current;
      void refreshListener.then((unlisten) => unlisten());
      void projectListener.then((unlisten) => unlisten());
      void projectStateListener.then((unlisten) => unlisten());
    };
  }, [acceptCompileState, disableNativeBridge, retargetProject, setOutlineState, setPdfLoadState, setSearchState]);

  useEffect(() => {
    if (disableNativeBridge) return;
    void artifactRetry;
    const checkpoint = compileState?.checkpoint ?? null;
    if (
      compileState?.status !== "success" ||
      !checkpoint ||
      checkpoint.projectId !== projectId
    ) {
      setArtifactLoading(false);
      return;
    }
    if (
      sameCompileOutput(
        previewDocumentRef.current?.checkpoint ?? null,
        checkpoint,
      )
    ) {
      setArtifactLoading(false);
      return;
    }

    const generation = ++artifactLoadGenerationRef.current;
    const expectedStateKey = previewStateKey(compileState);
    setArtifactLoading(true);
    setArtifactFailure(null);
    void (async () => {
      try {
        const bytes = new Uint8Array(
          await readCompiledPdf(checkpoint.projectId),
        );
        if (
          generation !== artifactLoadGenerationRef.current ||
          projectIdRef.current !== checkpoint.projectId ||
          !compileStateRef.current ||
          previewStateKey(compileStateRef.current) !== expectedStateKey
        ) {
          return;
        }
        if (fingerprintCompileOutput(bytes) !== checkpoint.outputId) {
          throw new Error(
            "The compiled artifact changed before this window could verify it.",
          );
        }
        const nextDocument: DetachedPreviewDocument = {
          bytes,
          checkpoint,
          identity: checkpointIdentity(checkpoint, bytes.byteLength),
        };
        previewDocumentRef.current = nextDocument;
        setPreviewDocument(nextDocument);
        setPdfLoadState({
          status: "loading",
          documentIdentity: nextDocument.identity,
          message: i18n.t(($) => $.preview.window.loadingVerified),
        });
        setSearchState(INITIAL_PDF_SEARCH_STATE);
        setOutlineState({ status: "loading", items: [] });
        setPdfPassword("");
        setPasswordDraft("");
        if (!lastReadyDocumentRef.current) {
          setPage(1);
          setNumPages(0);
        }
        setRetainedLoadFailure(null);
        setArtifactFailure(null);
        setArtifactLoading(false);
      } catch {
        if (
          generation !== artifactLoadGenerationRef.current ||
          projectIdRef.current !== checkpoint.projectId ||
          !compileStateRef.current ||
          previewStateKey(compileStateRef.current) !== expectedStateKey
        ) {
          return;
        }
        setArtifactLoading(false);
        setArtifactFailure(i18n.t(($) => $.preview.window.artifactFailure));
      }
    })();
    return () => {
      if (generation === artifactLoadGenerationRef.current) {
        ++artifactLoadGenerationRef.current;
      }
    };
  }, [
    artifactRetry,
    compileState,
    disableNativeBridge,
    projectId, setPdfPassword, setPage, setPasswordDraft, setOutlineState, setSearchState, setNumPages, setPdfLoadState
  ]);

  const autoFitProjectRef = useRef<string | null>(null);
  const hasDocument = previewDocument !== null;
  useEffect(() => {
    if (
      logsOpen ||
      !hasDocument ||
      numPages < 1 ||
      autoFitProjectRef.current === projectId ||
      userAdjustedZoomRef.current
    ) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (userAdjustedZoomRef.current || !fitPreview("height")) return;
      autoFitProjectRef.current = projectId;
    });
    return () => cancelAnimationFrame(frame);
  }, [fitPreview, hasDocument, logsOpen, numPages, projectId, userAdjustedZoomRef]);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const projectTitle = getCurrentWindow()
      .title()
      .then(projectTitleFromWindowTitle)
      .catch(() => null);
    const apply = () => {
      projectTitle
        .then((title) =>
          active && title !== null
            ? getCurrentWindow().setTitle(previewWindowTitle(title))
            : undefined,
        )
        .catch(() => {});
    };
    const stop = onLocaleApplied(apply);
    return () => {
      active = false;
      stop();
    };
  }, []);

  const handlePdfLoadState = (next: PdfLoadState) => {
    const current = previewDocumentRef.current;
    if (!current || current.identity !== next.documentIdentity) return;
    markLoadState(next);
    if (next.status === "ready") {
      lastReadyDocumentRef.current = current;
      setHasRendered(true);
      setRetainedLoadFailure(null);
      return;
    }
    if (
      next.status !== "invalid" &&
      next.status !== "empty" &&
      next.status !== "unavailable" &&
      next.status !== "error"
    ) {
      return;
    }
    const fallback = lastReadyDocumentRef.current;
    if (
      !fallback ||
      fallback.identity === current.identity ||
      fallback.checkpoint?.projectId !== current.checkpoint?.projectId
    ) {
      return;
    }
    previewDocumentRef.current = fallback;
    setPreviewDocument(fallback);
    setPdfLoadState({
      status: "loading",
      documentIdentity: fallback.identity,
      message: t(($) => $.preview.window.restoringLast),
    });
    setRetainedLoadFailure(
      t(($) => $.preview.viewer.retainedFailure, {
        detail:
          next.message ?? t(($) => $.preview.window.retainedFailureDetail),
      }),
    );
    setPdfPassword("");
    setPasswordDraft("");
  };

  const retryViewer = () => {
    const current = previewDocumentRef.current;
    if (!current) return;
    setPdfLoadState({
      status: "loading",
      documentIdentity: current.identity,
      message: t(($) => $.preview.window.retryingLoad),
    });
    setViewerReload((generation) => generation + 1);
  };

  const submitPassword = () => {
    if (previewDocument) unlockPdf(previewDocument.identity, t(($) => $.preview.window.unlocking));
  };

  const olderPdf = Boolean(!disableNativeBridge && previewDocument && (
    !checkpointMatchesCurrentState(previewDocument.checkpoint, compileState) ||
    (workspace?.compileRevision === previewDocument.checkpoint?.outputRevision && workspace?.pdfStale) ||
    retainedLoadFailure || artifactFailure
  ));
  const olderPdfRef = useRef(olderPdf);
  olderPdfRef.current = olderPdf;
  const downloadDisplayedPdf = async () => {
    if (!previewDocument || exporting) return;
    const stem = previewDocument.checkpoint?.mainDocument.replace(/\.[^.]+$/u, "");
    const filename = `${exportFileStem(stem, "document")}.pdf`;
    setExporting(true);
    setExportMessage("");
    try {
      const destination = isTauri() ? await pickSavePath({
        defaultPath: filename,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      }) : filename;
      if (!destination || projectIdRef.current !== projectId) return;
      if (olderPdf || olderPdfRef.current || previewDocumentRef.current !== previewDocument) {
        if (!await confirmOlderPdf("preview") || projectIdRef.current !== projectId) return;
      }
      if (!isTauri()) {
        downloadBytes(previewDocument.bytes, "application/pdf", filename);
        setExportMessage(t(($) => $.preview.window.downloadStarted));
        return;
      }
      await writeBytesFile(
        destination,
        uint8ToBase64(previewDocument.bytes),
      );
      setExportMessage(t(($) => $.preview.window.downloadSaved));
    } catch (error) {
      void logError("download preview", error);
      setExportMessage(t(($) => $.preview.window.downloadFailed));
    } finally {
      setExporting(false);
    }
  };

  const copyPath = () => {
    if (disableNativeBridge || !isTauri()) return undefined;
    const shownDocument = previewDocument?.checkpoint?.mainDocument;
    return shownDocument ? () => void copyOutputPath(projectId, shownDocument) : undefined;
  };
  const placeholderTitle = (): string => {
    if (compileState?.status === "compiling") return t(($) => $.preview.window.compilingTitle);
    if (compileState?.status === "error") return t(($) => $.preview.window.compileFailedTitle);
    if (compileState?.status === "unavailable") {
      return t(($) => $.preview.window.compileUnavailableTitle);
    }
    if (artifactFailure) return t(($) => $.preview.window.artifactUnavailableTitle);
    return t(($) => $.preview.window.noVerifiedTitle);
  };
  const pdfLoadTitle = (): string => {
    if (pdfLoadState.status === "loading") return t(($) => $.preview.window.loadingTitle);
    if (pdfLoadState.status === "invalid") return t(($) => $.preview.viewer.invalidTitle);
    if (pdfLoadState.status === "empty") return t(($) => $.preview.viewer.emptyTitle);
    if (pdfLoadState.status === "unavailable") {
      return t(($) => $.preview.viewer.unavailableTitle);
    }
    return t(($) => $.preview.viewer.loadFailedTitle);
  };

  const staleCompileExplanation = () => {
    if (compileState?.status === "compiling") {
      return t(($) => $.preview.window.staleCompiling, {
        revision:
          previewDocument?.checkpoint?.projectRevision ??
          t(($) => $.preview.window.staleUnknownRevision),
      });
    }
    if (compileState?.status === "error" || compileState?.status === "unavailable") {
      return t(($) => $.preview.window.staleCompileFailed, {
        detail:
          compileState.message ?? t(($) => $.preview.window.staleCompileFailedDetail),
      });
    }
    return t(($) => $.preview.window.staleIdentity);
  };
  const staleExplanation =
    retainedLoadFailure ?? artifactFailure ?? staleCompileExplanation();

  const renderPreviewScrollArea = () => (
    <section
      ref={scrollBoxRef}
      data-testid="detached-preview-scroll"
      data-pdf-scroll-root
      data-select-all-scope
      aria-label={t(($) => $.preview.viewer.scrollArea)}
      className="isolate h-full overflow-auto focus-visible:bg-accent/20"
    >
      {previewDocument ? (
        <ErrorBoundary
          resetKey={`${previewDocument.identity}:${viewerReload}`}
          fallback={
            <div className="flex h-full items-center justify-center">
              <PreviewMessage
                title={t(($) => $.preview.viewer.crashedTitle)}
                detail={t(($) => $.preview.window.crashedDetail)}
                onRetry={retryViewer}
              />
            </div>
          }
        >
          <PdfViewer
            key={viewerReload}
            ref={pdfRef}
            data={previewDocument.bytes}
            documentIdentity={previewDocument.identity}
            password={pdfPassword || undefined}
            rotation={rotation}
            scale={scale}
            layout={layout}
            screenReaderMode={screenReaderMode}
            pageColors={pdfPageColors}
            reportWarning={logWarning}
            searchQuery={searchOpen ? deferredSearch : ""}
            onLoadStateChange={handlePdfLoadState}
            onSearchStateChange={setSearchState}
            onOutlineStateChange={setOutlineState}
            onInverse={inverseHandler(command, disableNativeBridge ? null : workspace, previewDocument?.checkpoint)}
            onPageChange={(current, total) => {
              markPage(current, total);
              if (!disableNativeBridge) void command({ action: "preview-page", page: current }).catch(() => {});
            }}
          />
        </ErrorBoundary>
      ) : (
        <div className="flex h-full items-center justify-center">
          <PreviewMessage
            loading={
              artifactLoading || compileState?.status === "compiling"
            }
            title={placeholderTitle()}
            detail={
              artifactFailure ??
              compileState?.message ??
              (compileState?.status === "compiling"
                ? t(($) => $.preview.window.compilingDetail)
                : t(($) => $.preview.window.noVerifiedDetail))
            }
            onRetry={
              artifactFailure
                ? () => setArtifactRetry((value) => value + 1)
                : undefined
            }
          />
        </div>
      )}
    </section>
  );

  const renderViewerOverlay = () => (
    previewDocument &&
      pdfLoadState.documentIdentity === previewDocument.identity &&
      pdfLoadState.status !== "ready" &&
      pdfLoadState.status !== "idle" &&
      (!hasRendered || pdfLoadState.status !== "loading") && (
        <PdfViewerOverlay
          loadState={pdfLoadState}
          passwordDraft={passwordDraft}
          onPasswordDraftChange={setPasswordDraft}
          onSubmitPassword={submitPassword}
        >
          <PreviewMessage
            loading={pdfLoadState.status === "loading"}
            title={pdfLoadTitle()}
            detail={
              pdfLoadState.status === "loading" &&
              pdfLoadState.progress !== undefined
                ? `${Math.round(pdfLoadState.progress * 100)}%`
                : pdfLoadState.message ??
                  t(($) => $.preview.viewer.loadFailedDetail)
            }
            onRetry={
              pdfLoadState.status === "loading"
                ? undefined
                : retryViewer
            }
          />
        </PdfViewerOverlay>
      )
  );

  const renderStaleNotice = () => (
    olderPdf &&
      previewDocument && (
        <output
          className="flex shrink-0 items-start gap-2 border-b border-amber-500/40 bg-amber-500/15 px-3 py-2 text-amber-950 dark:text-amber-100"
          aria-live="polite"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 text-xs">
            <p className="font-semibold uppercase tracking-wide">
              {t(($) => $.preview.window.staleHeading)}
            </p>
            <p>{staleExplanation}</p>
          </div>
          {artifactFailure && (
            <Button
              size="xs"
              variant="ghost"
              className="ml-auto shrink-0"
              onClick={() => setArtifactRetry((value) => value + 1)}
            >
              {t(($) => $.common.actions.retry)}
            </Button>
          )}
        </output>
      )
  );

  const renderPreviewSearchBar = () => (
    searchOpen && previewDocument && (
      <PdfSearchBar
        id="detached-pdf-search"
        inputRef={searchInputRef}
        query={searchInput}
        onQueryChange={setSearchInput}
        state={searchState}
        pdfRef={pdfRef}
        onClose={() => {
          setSearchOpen(false);
          setSearchInput("");
        }}
      />
    )
  );

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      data-testid="detached-preview-window"
      data-preview-layout={layout}
      data-preview-page={page}
      className="flex h-screen flex-col bg-background text-foreground"
    >
      {isFs && fsToolbarHidden && <PdfShowToolbarButton onShow={() => setFsToolbarHidden(false)} />}
      {!disableNativeBridge && <div className={cn("flex min-h-12 shrink-0 items-center gap-2 border-b px-2 py-1", isFs && fsToolbarHidden && "hidden")}>
        <CompileControlsView
          engine={workspace?.engine ?? LATEX_ENGINE} engineLoaded={workspace?.engineLoaded ?? false}
          setEngine={(engine, flavor) => command({ action: "engine", engine, flavor })}
          status={workspace?.status ?? "idle"} compileRevision={workspace?.compileRevision ?? 0}
          recompile={(options) => command({ action: "compile", fromScratch: options?.fromScratch })}
          stopCompile={() => command({ action: "stop" })}
          autoCompile={workspace?.autoCompile ?? false}
          setAutoCompile={(value) => { void command({ action: "auto-compile", value }); }}
          blockedReason={workspace?.noMainDocument ? t(($) => $.shell.openedFolder.noMain) : null}
          systemTexLocked={workspace?.systemTexLocked ?? false}
          onTrustForSystemTex={() => { void command({ action: "trust-folder" }); }}
        />
        <Button size="sm" variant="ghost" className="ml-auto" data-testid="preview-reattach"
          onClick={() => void getCurrentWindow().close()}>{t(($) => $.ai.shell.dockBack)}</Button>
      </div>}
      <div
        data-testid="detached-preview-toolbar"
        className={cn("flex h-[40px] shrink-0 items-center gap-[6px] border-b-[0.5px] border-[rgba(15,23,42,0.07)] bg-[var(--surface-card)] px-[10px] dark:border-[rgba(255,255,255,0.07)] [&_button]:shrink-0", isFs && fsToolbarHidden && "hidden")}
      >
        {!disableNativeBridge && (
          <CompileLogControls
            active={logsOpen}
            onFailure={() => {
              if (requestGeneration === undefined) setLogsOpen(true);
              else void command({ action: "first-error", requestGeneration }).catch((error) => {
                void logError("open compile error", error);
                setLogsOpen(true);
              });
            }}
            onToggle={() => setLogsOpen(!logsOpen)}
            status={workspace?.status ?? "idle"}
            errors={workspace?.logCleared ? [] : (workspace?.errors ?? [])}
            compileTimeMs={workspace?.compileTimeMs ?? null}
            stale={olderPdf}
            hasDocument={Boolean(previewDocument)}
            onRecompile={() => void command({ action: "compile" })}
          />
        )}
        {logsOpen && workspace?.errors.some((error) => error.kind === "error") &&
          <div className="ml-auto flex items-center">
            <Button variant="ghostPrimary" size="xs" onClick={() => void command({ action: "ask-ai" })}>
              <Sparkles data-icon="inline-start" />{t(($) => $.preview.toolbar.askAi)}
            </Button>
          </div>}
        {!logsOpen && <PdfToolbarControls
          isImage={false} hasDocument={!!previewDocument} numPages={numPages}
          page={page} pageInput={pageInput} setPageInput={setPageInput} jumpToPage={jumpToPage}
          pdfRef={pdfRef} layout={layout} setLayout={setLayout}
          outlineOpen={outlineOpen} setOutlineOpen={setOutlineOpen}
          searchOpen={searchOpen} setSearchOpen={setSearchOpen} searchInputRef={searchInputRef} setSearchInput={setSearchInput}
          scale={scale} setScale={setScale} setClampedScale={setClampedScale} userZoom={userZoom} fitPreview={fitPreview}
          exporting={exporting}
          exportDisplayedPreview={() => void downloadDisplayedPdf()}
          downloadActionLabel={() =>
            olderPdf ? t(($) => $.preview.actions.downloadStalePdf) : t(($) => $.preview.actions.downloadPdf)}
          inverted={inverted}
          setInverted={setInverted}
          onCopyPath={copyPath()}
          rotation={rotation} rotationPending={rotationPending} onRotate={rotateClockwise}
          isFs={isFs} setFsToolbarHidden={setFsToolbarHidden} toggleFullscreen={toggleFullscreen}
          detached onWindow={() => void getCurrentWindow().close()}
        />}
      </div>
      {logsOpen && workspace && <div className="min-h-0 flex-1" data-testid="detached-compile-log">
        <LogPane
          snapshot={workspace}
          onOpenLocation={(file, line, column) => command({ action: "source-location", file, line, column })}
          onClearLog={() => void command({ action: "clear-log" })}
          onRecompileFromScratch={() => void command({ action: "compile", fromScratch: true })}
        />
      </div>}

      {renderStaleNotice()}

      <div className={cn("relative min-h-0 flex-1 overflow-hidden bg-[var(--pdf-well)]", logsOpen && "hidden")}>
        {previewDocument && (
          <PdfOutlinePanel
            id="detached-pdf-outline"
            open={outlineOpen}
            state={outlineState}
            pdfRef={pdfRef}
            onClose={() => setOutlineOpen(false)}
            itemStyle="tree"
          />
        )}

        {renderPreviewSearchBar()}

        {renderPreviewScrollArea()}

        {renderViewerOverlay()}
      </div>

      <div className="sr-only" aria-live="polite">
        {exportMessage}
      </div>
    </div>
  );
}
