import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  GitCompare,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  PdfViewer,
  type PdfSearchState,
  type PdfViewerHandle,
} from "@/components/pdf/PdfViewer";
import { INITIAL_PDF_SEARCH_STATE } from "./use-pdf-reader";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { CopyableBlock } from "@/components/ui/copyable-block";
import { latexdiffExportPdf, latexdiffExportTex } from "@/lib/tauri";
import { pickSavePath } from "@/lib/native-file-dialog";
import { notifyError, toast } from "@/lib/toast";
import { useDiffPdfStore } from "@/store/diff-pdf";
import { useFilesStore } from "@/store/files";

const MIN_SCALE = 0.5;
const MAX_SCALE = 3.0;
const SCALE_STEP = 0.15;

export function DiffPdfPreviewMode() {
  const { t } = useTranslation(["common", "preview"]);
  const projectId = useDiffPdfStore((s) => s.projectId);
  const status = useDiffPdfStore((s) => s.status);
  const stage = useDiffPdfStore((s) => s.stage);
  const leftLabel = useDiffPdfStore((s) => s.leftLabel);
  const rightLabel = useDiffPdfStore((s) => s.rightLabel);
  const runId = useDiffPdfStore((s) => s.runId);
  const pdfBytes = useDiffPdfStore((s) => s.pdfBytes);
  const hasDiffTex = useDiffPdfStore((s) => s.hasDiffTex);
  const errorSummary = useDiffPdfStore((s) => s.errorSummary);
  const log = useDiffPdfStore((s) => s.log);
  const errors = useDiffPdfStore((s) => s.errors);
  const workspaceStale = useDiffPdfStore((s) => s.workspaceStale);
  const cancel = useDiffPdfStore((s) => s.cancel);
  const regenerate = useDiffPdfStore((s) => s.regenerate);
  const retrySafeMode = useDiffPdfStore((s) => s.retrySafeMode);
  const exit = useDiffPdfStore((s) => s.exit);
  const switchToSourceDiff = useDiffPdfStore((s) => s.switchToSourceDiff);
  const markWorkspaceStale = useDiffPdfStore((s) => s.markWorkspaceStale);

  const pdfRef = useRef<PdfViewerHandle>(null);
  const [scale, setScale] = useState(1.0);
  const [page, setPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchState, setSearchState] = useState<PdfSearchState>(INITIAL_PDF_SEARCH_STATE);
  const [logExpanded, setLogExpanded] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Gently mark workspace stale when files are edited in the left editor, without leaving Diff PDF mode.
  const filesMap = useFilesStore((s) => s.files);
  const initialFilesRef = useRef(filesMap);
  useEffect(() => {
    if (status === "ready") {
      initialFilesRef.current = useFilesStore.getState().files;
    }
  }, [status, runId]);
  useEffect(() => {
    if (!projectId || status !== "ready") return;
    if (filesMap !== initialFilesRef.current) {
      markWorkspaceStale(projectId);
    }
  }, [filesMap, projectId, status, markWorkspaceStale]);

  const handlePageChange = (current: number, total: number) => {
    setPage(current);
    setNumPages(total);
  };

  const handleExportPdf = async () => {
    if (!runId || exporting) return;
    setExporting(true);
    try {
      const dest = await pickSavePath({
        defaultPath: "diff.pdf",
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (!dest) return;
      await latexdiffExportPdf(runId, dest);
      toast.success(t(($) => $.preview.diffPdf.exportedPdf));
    } catch (err) {
      notifyError("export diff pdf", err, t(($) => $.preview.diffPdf.exportFailed));
    } finally {
      setExporting(false);
    }
  };

  const handleExportTex = async () => {
    if (!runId || exporting) return;
    setExporting(true);
    try {
      const dest = await pickSavePath({
        defaultPath: "diff.tex",
        filters: [{ name: "LaTeX", extensions: ["tex"] }],
      });
      if (!dest) return;
      await latexdiffExportTex(runId, dest);
      toast.success(t(($) => $.preview.diffPdf.exportedTex));
    } catch (err) {
      notifyError("export diff tex", err, t(($) => $.preview.diffPdf.exportFailed));
    } finally {
      setExporting(false);
    }
  };

  const stageLabel = (() => {
    if (stage === "latexdiff") return t(($) => $.preview.diffPdf.stageLatexdiff);
    if (stage === "compile") return t(($) => $.preview.diffPdf.stageCompile);
    if (stage === "extract") return t(($) => $.preview.diffPdf.stageExtract);
    return t(($) => $.preview.diffPdf.errorTitle);
  })();

  return (
    <div
      data-testid="diff-pdf-preview-mode"
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <div
        data-testid="diff-pdf-banner"
        className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b border-border bg-[var(--surface-card)] px-2.5 py-1.5"
      >
        <Badge variant="primaryGhost" size="sm">
          {t(($) => $.preview.diffPdf.bannerBadge)}
        </Badge>
        <span
          data-testid="diff-pdf-revisions"
          className="min-w-0 truncate text-xs font-medium text-foreground"
        >
          {`${leftLabel} → ${rightLabel}`}
        </span>

        {workspaceStale ? (
          <Badge data-testid="diff-pdf-stale-badge" variant="warning" size="sm">
            {t(($) => $.preview.diffPdf.workspaceUpdated)}
          </Badge>
        ) : null}

        <div className="ml-auto flex items-center gap-1">
          {status === "ready" && runId ? (
            <Button
              variant="outline"
              size="xs"
              disabled={exporting}
              onClick={() => void handleExportPdf()}
            >
              <Download className="size-3" />
              {t(($) => $.preview.diffPdf.exportPdf)}
            </Button>
          ) : null}

          <Tooltip label={t(($) => $.preview.diffPdf.regenerate)}>
            <Button
              variant="ghost"
              size="xs"
              disabled={status === "running"}
              onClick={() => void regenerate()}
              aria-label={t(($) => $.preview.diffPdf.regenerate)}
            >
              <RefreshCw className="size-3" />
              {t(($) => $.preview.diffPdf.regenerate)}
            </Button>
          </Tooltip>

          <Button
            variant="ghost"
            size="xs"
            onClick={exit}
            data-testid="diff-pdf-exit"
          >
            <ArrowLeft className="size-3" />
            {t(($) => $.preview.diffPdf.backToPreview)}
          </Button>
        </div>
      </div>

      {status === "ready" && pdfBytes ? (
        <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-border/70 bg-[var(--surface-card)] px-2.5 text-[0.6875rem]">
          {numPages > 0 ? (
            <span className="font-mono tabular-nums text-muted-foreground">
              {t(($) => $.preview.diffPdf.pageIndicator, { page, total: numPages })}
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-1">
            {searchOpen ? (
              <div className="flex items-center gap-1">
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(($) => $.preview.diffPdf.searchPlaceholder)}
                  aria-label={t(($) => $.preview.diffPdf.searchPlaceholder)}
                  className="h-6 w-36 text-xs"
                />
                {searchState.total > 0 ? (
                  <span className="font-mono text-[0.625rem] tabular-nums text-muted-foreground">
                    {`${searchState.current}/${searchState.total}`}
                  </span>
                ) : null}
                <Tooltip label={t(($) => $.preview.diffPdf.prevMatch)}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    aria-label={t(($) => $.preview.diffPdf.prevMatch)}
                    onClick={() => pdfRef.current?.findPrevious()}
                  >
                    <ChevronUp className="size-3" />
                  </Button>
                </Tooltip>
                <Tooltip label={t(($) => $.preview.diffPdf.nextMatch)}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    aria-label={t(($) => $.preview.diffPdf.nextMatch)}
                    onClick={() => pdfRef.current?.findNext()}
                  >
                    <ChevronDown className="size-3" />
                  </Button>
                </Tooltip>
                <Tooltip label={t(($) => $.preview.diffPdf.closeSearch)}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    aria-label={t(($) => $.preview.diffPdf.closeSearch)}
                    onClick={() => {
                      setSearchOpen(false);
                      setSearchQuery("");
                    }}
                  >
                    <X className="size-3" />
                  </Button>
                </Tooltip>
              </div>
            ) : (
              <Tooltip label={t(($) => $.preview.diffPdf.toggleSearch)}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  aria-label={t(($) => $.preview.diffPdf.toggleSearch)}
                  onClick={() => setSearchOpen(true)}
                >
                  <Search className="size-3.5" />
                </Button>
              </Tooltip>
            )}
            <Tooltip label={t(($) => $.preview.diffPdf.zoomOut)}>
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                aria-label={t(($) => $.preview.diffPdf.zoomOut)}
                onClick={() =>
                  setScale((s) => Math.max(MIN_SCALE, Number((s - SCALE_STEP).toFixed(2))))
                }
              >
                <Minus className="size-3" />
              </Button>
            </Tooltip>
            <span className="w-10 text-center font-mono tabular-nums text-muted-foreground">
              {`${Math.round(scale * 100)}%`}
            </span>
            <Tooltip label={t(($) => $.preview.diffPdf.zoomIn)}>
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                aria-label={t(($) => $.preview.diffPdf.zoomIn)}
                onClick={() =>
                  setScale((s) => Math.min(MAX_SCALE, Number((s + SCALE_STEP).toFixed(2))))
                }
              >
                <Plus className="size-3" />
              </Button>
            </Tooltip>
          </div>
        </div>
      ) : null}

      <div className="relative min-h-0 flex-1 overflow-auto bg-[var(--pdf-well)]">
        {status === "running" ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <Spinner size="md" />
            <p className="text-sm text-foreground">
              {t(($) => $.preview.diffPdf.generating)}
            </p>
            <Button variant="outline" size="sm" onClick={() => void cancel()}>
              {t(($) => $.preview.diffPdf.cancel)}
            </Button>
          </div>
        ) : null}

        {status === "ready" && pdfBytes ? (
          <ErrorBoundary
            resetKey={runId ?? "diff-pdf"}
            fallback={
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-destructive">
                {t(($) => $.preview.diffPdf.errorTitle)}
              </div>
            }
          >
            <PdfViewer
              ref={pdfRef}
              data={pdfBytes}
              documentIdentity={`diff-pdf:${runId ?? "active"}`}
              scale={scale}
              layout="single"
              expectText
              searchQuery={searchOpen ? searchQuery : ""}
              onPageChange={handlePageChange}
              onSearchStateChange={setSearchState}
            />
          </ErrorBoundary>
        ) : null}

        {status === "missing" ? (
          <div
            data-testid="diff-pdf-missing"
            className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center"
          >
            <AlertTriangle className="size-8 text-amber-500" />
            <h3 className="text-sm font-medium text-foreground">
              {t(($) => $.preview.diffPdf.missingTitle)}
            </h3>
            <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
              {errorSummary ?? t(($) => $.preview.diffPdf.missingDetail)}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button size="sm" variant="outline" onClick={switchToSourceDiff}>
                <GitCompare className="size-3.5" />
                {t(($) => $.preview.diffPdf.switchToSourceDiff)}
              </Button>
              <Button size="sm" variant="ghost" onClick={exit}>
                {t(($) => $.preview.diffPdf.backToPreview)}
              </Button>
            </div>
          </div>
        ) : null}

        {status === "error" || status === "cancelled" ? (
          <div
            data-testid="diff-pdf-error"
            className="mx-auto flex max-w-xl flex-col gap-3 p-6"
          >
            <div className="flex items-start gap-2.5 rounded-lg border border-border bg-background p-4">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">
                    {status === "cancelled"
                      ? t(($) => $.preview.diffPdf.cancelledTitle)
                      : stageLabel}
                  </span>
                </div>
                {errorSummary ? (
                  <p className="text-xs leading-relaxed text-muted-foreground" role="alert">
                    {errorSummary}
                  </p>
                ) : null}
                {errors.length > 0 ? (
                  <ul className="mt-2 space-y-1 text-xs text-destructive">
                    {errors.slice(0, 5).map((err, idx) => (
                      <li key={`${err.file ?? "diff"}-${err.line ?? idx}-${idx}`}>
                        {err.line ? `L${err.line}: ` : ""}
                        {err.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Tooltip label={t(($) => $.preview.diffPdf.retrySafeModeHint)}>
                <Button
                  size="sm"
                  onClick={() => void retrySafeMode()}
                  data-testid="diff-pdf-safe-retry"
                >
                  <ShieldCheck className="size-3.5" />
                  {t(($) => $.preview.diffPdf.retrySafeMode)}
                </Button>
              </Tooltip>
              {hasDiffTex && runId ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exporting}
                  onClick={() => void handleExportTex()}
                  data-testid="diff-pdf-export-tex"
                >
                  <FileCode2 className="size-3.5" />
                  {t(($) => $.preview.diffPdf.exportTex)}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                onClick={switchToSourceDiff}
                data-testid="diff-pdf-switch-source"
              >
                <GitCompare className="size-3.5" />
                {t(($) => $.preview.diffPdf.switchToSourceDiff)}
              </Button>
            </div>

            {log.trim().length > 0 ? (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setLogExpanded((v) => !v)}
                  className="text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  {logExpanded
                    ? t(($) => $.preview.diffPdf.hideLog)
                    : t(($) => $.preview.diffPdf.showLog)}
                </button>
                {logExpanded ? (
                  <CopyableBlock source={log}>
                    <pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[0.6875rem] leading-relaxed text-foreground">
                      {log}
                    </pre>
                  </CopyableBlock>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
