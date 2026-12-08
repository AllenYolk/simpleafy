import { useTranslation } from "react-i18next";
import { Check, MessageSquareText, RotateCcw, Square, X } from "lucide-react";
import type {
  InformationDelta,
  LengthDelta,
  SentenceTrackMode,
  SentenceTrackResult,
} from "@/lib/ai-sentence";
import { AiChrome } from "@/components/ai/AiChrome";
import { TrackPermissionBadge } from "@/components/ai/TrackPermissionBadge";
import { ModelSelector, type ModelSelectorGroup } from "@/components/ai/ModelSelector";
import { cn } from "@/lib/utils";

function infoLabelKey(delta: InformationDelta) {
  if (delta === "less") return "less" as const;
  if (delta === "more") return "more" as const;
  return "same" as const;
}

function lengthLabelKey(delta: LengthDelta) {
  if (delta === "shorter") return "shorter" as const;
  if (delta === "longer") return "longer" as const;
  return "same" as const;
}

export interface SentencePanelProps {
  readonly sentenceMode: SentenceTrackMode;
  readonly loading: boolean;
  readonly result: SentenceTrackResult | null;
  readonly restatementConfirmed: boolean;
  readonly selectedCandidateIndex: number | null;
  readonly providerId: string;
  readonly modelId: string;
  readonly modelGroups: ModelSelectorGroup[];
  readonly onModelChange: (providerId: string, modelId: string) => void;
  readonly onModeChange: (mode: SentenceTrackMode) => void;
  readonly onConfirmRestatement: () => void;
  readonly onSelectCandidate: (index: number | null) => void;
  readonly onApply: () => void;
  readonly onRetry: () => void;
  readonly onStop: () => void;
  readonly onClose: () => void;
}

export function SentencePanel({
  sentenceMode,
  loading,
  result,
  restatementConfirmed,
  selectedCandidateIndex,
  providerId,
  modelId,
  modelGroups,
  onModelChange,
  onModeChange,
  onConfirmRestatement,
  onSelectCandidate,
  onApply,
  onRetry,
  onStop,
  onClose,
}: SentencePanelProps) {
  const { t } = useTranslation(["common", "editor"]);
  const hasSelection = selectedCandidateIndex !== null;

  return (
    <AiChrome
      className="w-full p-2.5 text-popover-foreground"
    >
      <div className="flex flex-wrap items-center gap-2">
        <TrackPermissionBadge permission={sentenceMode === "annotate" ? "sentence_annotate" : "sentence_suggest"} />
        <span className="text-xs font-medium">
          {t(($) => $.editor.sentenceAi.title)}
        </span>

        <fieldset
          aria-label={t(($) => $.editor.sentenceAi.modeLabel)}
          className="m-0 inline-flex items-center rounded-sm border border-border bg-muted/40 p-0.5 text-[0.6875rem]"
        >
          <button
            type="button"
            disabled={loading}
            aria-pressed={sentenceMode === "suggest"}
            onClick={() => {
              if (sentenceMode !== "suggest") onModeChange("suggest");
            }}
            className={cn(
              "rounded px-2 py-0.5 transition-colors disabled:opacity-50",
              sentenceMode === "suggest"
                ? "bg-background font-medium text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(($) => $.editor.sentenceAi.modeSuggest)}
          </button>
          <button
            type="button"
            disabled={loading}
            aria-pressed={sentenceMode === "annotate"}
            onClick={() => {
              if (sentenceMode !== "annotate") onModeChange("annotate");
            }}
            className={cn(
              "rounded px-2 py-0.5 transition-colors disabled:opacity-50",
              sentenceMode === "annotate"
                ? "bg-background font-medium text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(($) => $.editor.sentenceAi.modeAnnotate)}
          </button>
        </fieldset>

        <div className="min-w-0 flex-1" />

        <ModelSelector
          compact
          disabled={loading}
          providerId={providerId}
          modelId={modelId}
          groups={modelGroups}
          onChange={onModelChange}
          className="max-w-28"
        />

        {loading ? (
          <button
            type="button"
            onClick={onStop}
            aria-label={t(($) => $.editor.inlineAi.stop)}
            className="flex size-6 shrink-0 items-center justify-center rounded-[4px] bg-secondary text-secondary-foreground hover:bg-accent"
          >
            <Square strokeWidth={1.75} className="size-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onRetry}
            aria-label={t(($) => $.editor.inlineAi.retry)}
            className="flex size-6 shrink-0 items-center justify-center rounded-[4px] text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <RotateCcw strokeWidth={1.75} className="size-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          aria-label={t(($) => $.common.actions.close)}
          className="flex size-6 shrink-0 items-center justify-center rounded-[4px] text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X strokeWidth={1.75} className="size-3.5" />
        </button>
      </div>

      {loading && (
        <p className="mt-2 text-xs font-medium">
          {sentenceMode === "annotate"
            ? t(($) => $.editor.sentenceAi.annotating)
            : t(($) => $.editor.sentenceAi.thinking)}
        </p>
      )}

      {!loading && result && (
        <div className="mt-2.5 space-y-2.5">
          <div className="rounded-sm border border-border/80 bg-muted/25 px-2.5 py-2">
            <p className="text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground">
              {t(($) => $.editor.sentenceAi.restatementLabel)}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-foreground" data-testid="sentence-restatement">
              {result.restatement}
            </p>
          </div>

          {result.mode === "suggest" && !restatementConfirmed && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-dashed border-border px-2.5 py-2">
              <p className="text-xs text-muted-foreground">
                {t(($) => $.editor.sentenceAi.candidatesCollapsedHint, {
                  count: result.candidates.length,
                })}
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="sentence-confirm-restatement"
                  onClick={onConfirmRestatement}
                  className="inline-flex items-center gap-1 rounded-[4px] bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <Check strokeWidth={1.75} className="size-3.5" />
                  {t(($) => $.editor.sentenceAi.restatementRight)}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-[4px] px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  {t(($) => $.editor.sentenceAi.keepOriginal)}
                </button>
              </div>
            </div>
          )}

          {result.mode === "suggest" && restatementConfirmed && (
            <div className="space-y-2" data-testid="sentence-candidates">
              <div className="flex items-center justify-between text-[0.6875rem] text-muted-foreground">
                <span>{t(($) => $.editor.sentenceAi.candidatesHeading)}</span>
                <span>
                  {hasSelection
                    ? t(($) => $.editor.sentenceAi.previewingDiff)
                    : t(($) => $.editor.sentenceAi.noneSelected)}
                </span>
              </div>

              <div className="space-y-1.5">
                {result.candidates.map((candidate, index) => {
                  const selected = selectedCandidateIndex === index;
                  const infoKey = infoLabelKey(candidate.information);
                  const lenKey = lengthLabelKey(candidate.length);
                  return (
                    <div
                      key={`${candidate.text}:${candidate.rationale}`}
                      data-testid={`sentence-candidate-${index}`}
                      data-selected={selected ? "true" : "false"}
                      className={cn(
                        "rounded-sm border px-2.5 py-2 transition-colors",
                        selected
                          ? "border-primary bg-primary/5"
                          : "border-border/80 bg-background/70 hover:border-border",
                      )}
                    >
                      <p className="font-mono text-xs leading-relaxed text-foreground">
                        {candidate.text}
                      </p>
                      <p className="mt-1 text-xs leading-snug text-muted-foreground">
                        {candidate.rationale}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem]">
                          <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                            {t(($) => $.editor.sentenceAi.deltaInfo, {
                              value: t(($) => $.editor.sentenceAi.infoValues[infoKey]),
                            })}
                          </span>
                          <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                            {t(($) => $.editor.sentenceAi.deltaTone, {
                              value: candidate.tone,
                            })}
                          </span>
                          <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                            {t(($) => $.editor.sentenceAi.deltaLength, {
                              value: t(($) => $.editor.sentenceAi.lengthValues[lenKey]),
                            })}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectCandidate(selected ? null : index)}
                          className={cn(
                            "rounded px-2 py-0.5 text-xs font-medium transition-colors",
                            selected
                              ? "bg-primary/15 text-primary hover:bg-primary/20"
                              : "border border-input text-foreground hover:bg-accent",
                          )}
                        >
                          {selected
                            ? t(($) => $.editor.sentenceAi.unselectCandidate)
                            : t(($) => $.editor.sentenceAi.previewCandidate)}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-[4px] px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  {t(($) => $.editor.sentenceAi.keepOriginal)}
                </button>
                <button
                  type="button"
                  disabled={!hasSelection}
                  data-testid="sentence-apply-selected"
                  onClick={onApply}
                  className="inline-flex items-center gap-1 rounded-[4px] bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
                >
                  <Check strokeWidth={1.75} className="size-3.5" />
                  {t(($) => $.editor.sentenceAi.applySelected)}
                </button>
              </div>
            </div>
          )}

          {result.mode === "annotate" && (
            <div className="space-y-1.5" data-testid="sentence-annotations">
              <p className="flex items-center gap-1 text-[0.6875rem] font-medium text-muted-foreground">
                <MessageSquareText strokeWidth={1.75} className="size-3" />
                {t(($) => $.editor.sentenceAi.annotationsHeading)}
              </p>
              {result.annotations.length === 0 ? (
                <p className="rounded-sm border border-border/80 bg-background/70 px-2.5 py-2 text-xs text-muted-foreground">
                  {t(($) => $.editor.sentenceAi.noIssues)}
                </p>
              ) : (
                result.annotations.map((item, index) => (
                  <div
                    key={`${item.category}:${item.issue}:${item.excerpt ?? ""}`}
                    data-testid={`sentence-annotation-${index}`}
                    className="rounded-sm border border-border/80 bg-background/70 px-2.5 py-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground">
                        {item.category}
                      </span>
                      {item.excerpt && (
                        <span className="truncate font-mono text-[0.6875rem] text-muted-foreground">
                          {item.excerpt}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-foreground">{item.issue}</p>
                  </div>
                ))
              )}
              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-[4px] px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  {t(($) => $.editor.sentenceAi.keepOriginal)}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </AiChrome>
  );
}
