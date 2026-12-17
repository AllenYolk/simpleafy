import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  FileCheck2,
  FileSearch,
  Info,
  Link2,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  SpellCheck,
  Square,
  Wand2,
  X,
} from "lucide-react";
import { askAiAboutFindings } from "@/features/ask-ai-preflight";
import { fixWritingFindings } from "@/features/writing-actions";
import { verificationFinding, updateVerifiedEntry } from "@/lib/citation/verification";
import { useReferencesStore } from "@/store/references";
import { LazyTurnChangesCard } from "@/components/ai/turns/LazyTurnChangesCard";
import { notifyError } from "@/lib/toast";
import { useScrollMemory } from "@/hooks/use-scroll-memory";
import { usePreflightStore } from "@/store/preflight";
import { useFilesStore } from "@/store/files";
import { useCompileStore } from "@/store/compile";
import { useSettingsStore } from "@/store/settings";
import { useAiEnabled } from "@/store/ai-gate";
import {
  CHECK_IDS,
  detectSubmissionProfile,
  findingAppliesTo,
  SUBMISSION_PROFILE_IDS,
} from "@simpleafy/preflight";
import type { CheckId, Finding, PreflightReport, Severity, SubmissionProfileId } from "@simpleafy/preflight";
import { ScoreRing } from "./ScoreRing";
import { FindingRow } from "./FindingRow";
import { WritingOptions } from "./WritingOptions";
import { cn } from "@/lib/utils";
import { SidebarPanelHeader } from "@/components/layout/SidebarSection";
import { Popover } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { PreflightTranslate } from "./message";

type Flags = Record<CheckId, boolean>;

const SEV_ORDER: Severity[] = ["error", "warning", "info"];

const PREFLIGHT_CARD_CLASS =
  "rounded-[9px] border-[0.5px] border-[var(--surface-card-border)] bg-[var(--surface-card)]/75 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:bg-white/[0.03] dark:shadow-none";

const PREFLIGHT_RUN_CHIP_CLASS =
  "inline-flex h-6 min-w-[52px] shrink-0 items-center justify-center gap-1 rounded-full border-[0.5px] border-[var(--surface-card-border)] bg-[var(--surface-card)] px-2.5 text-[0.6875rem] font-medium text-[#18191D] shadow-[0_1px_1.5px_rgba(15,23,42,0.04)] transition-colors hover:bg-[var(--nav-track)] disabled:opacity-40 dark:border-[rgba(255,255,255,0.12)] dark:bg-white/[0.06] dark:text-[#ECEEF2] dark:shadow-none dark:hover:bg-white/[0.11]";

const PREFLIGHT_RUN_ALL_CLASS =
  "inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] border-[0.5px] border-[color-mix(in_srgb,var(--signal)_28%,transparent)] bg-[color-mix(in_srgb,var(--signal)_9%,var(--surface-card))] px-3 py-1.5 text-xs font-medium text-[var(--signal)] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:bg-[color-mix(in_srgb,var(--signal)_15%,var(--surface-card))] disabled:opacity-50 dark:border-[color-mix(in_srgb,var(--signal)_34%,transparent)] dark:bg-[color-mix(in_srgb,var(--signal)_14%,var(--surface-card))] dark:hover:bg-[color-mix(in_srgb,var(--signal)_22%,var(--surface-card))]";

const PREFLIGHT_CHECKBOX_CLASS =
  "border-[var(--surface-card-border)] bg-[var(--surface-card)] shadow-none data-[state=checked]:border-[var(--signal)] data-[state=checked]:bg-[var(--signal)] data-[state=checked]:text-white dark:bg-white/[0.04] dark:data-[state=checked]:text-[#0D0E12]";

const CHECKS: { id: CheckId; icon: typeof FileSearch }[] = [
  { id: "compile", icon: FileCheck2 },
  { id: "submission", icon: Send },
  { id: "refs", icon: Link2 },
  { id: "writing", icon: SpellCheck },
  { id: "privacy", icon: ShieldAlert },
];

function includes(f: Finding, shown: Flags): boolean {
  return CHECK_IDS.some((id) => shown[id] && findingAppliesTo(f, id));
}
const isOutputFinding = (f: Finding) =>
  f.id.startsWith("pdf-") ||
  f.id.startsWith("output-") ||
  f.id.startsWith("compile-");
const bySeverity = (f: Finding[]) => SEV_ORDER.flatMap((sev) => f.filter((x) => x.severity === sev));

export function PreflightPanel() {
  const { t } = useTranslation(["common", "preflight"]);
  const tp = t as unknown as PreflightTranslate;
  const aiEnabled = useAiEnabled();
  const report = usePreflightStore((s) => s.report);
  const running = usePreflightStore((s) => s.running);
  const error = usePreflightStore((s) => s.error);
  const run = usePreflightStore((s) => s.run);
  const ran = usePreflightStore((s) => s.ran);
  const storedEnabled = usePreflightStore((s) => s.enabled);
  const storedOpen = usePreflightStore((s) => s.open);
  const setRan = usePreflightStore((s) => s.setRan);
  const setEnabled = usePreflightStore((s) => s.setEnabled);
  const setOpen = usePreflightStore((s) => s.setOpen);
  const storedSubmissionProfile = usePreflightStore((s) => s.submissionProfile);
  const setSubmissionProfile = usePreflightStore((s) => s.setSubmissionProfile);
  const anonymousReview = usePreflightStore((s) => s.anonymousReview);
  const setAnonymousReview = usePreflightStore((s) => s.setAnonymousReview);

  const mainDoc = useFilesStore((s) => s.mainDoc);
  const projectId = useFilesStore((s) => s.projectId);
  const verified = useReferencesStore(s => s.verifiedProjectId === projectId ? s.verified : undefined);
  const verificationRows = useMemo(() => Object.entries(verified ?? {}).flatMap(([path, entries]) =>
    Object.values(entries).map(entry => ({ path, entry, finding: verificationFinding(path, entry) }))), [verified]);
  const checksRef = useRef<HTMLDivElement>(null);
  useScrollMemory({ scrollRef: checksRef, projectId, slot: "preflight" });
  const lastCompiledAt = useCompileStore((s) => s.lastCompiledAt);
  const engineLabel = useFilesStore((s) => s.engine.label);
  const sourcePreflight = useFilesStore((s) => s.engine.capabilities.source_preflight_profile);
  const detection = useMemo(() => {
    void lastCompiledAt;
    const source = useFilesStore.getState().files[mainDoc]?.content ?? "";
    const suggested: Flags = {
      compile: true,
      a11y: true,
      refs: true,
      submission: true,
      privacy: true,
      writing: true,
    };
    const suggestedOpen: Flags = {
      compile: true,
      a11y: false,
      refs: false,
      submission: false,
      privacy: false,
      writing: false,
    };
    return { suggested, suggestedOpen, profile: detectSubmissionProfile(source) };
  }, [mainDoc, lastCompiledAt]);
  const enabled = storedEnabled ?? detection.suggested;
  const expanded = storedOpen ?? detection.suggestedOpen;
  const submissionProfile = storedSubmissionProfile ?? detection.profile;
  const [busy, setBusy] = useState<CheckId | "all" | null>(null);

  const flip = (id: CheckId) => setEnabled({ ...enabled, [id]: !enabled[id] });
  const toggleOpen = (id: CheckId) => setOpen({ ...expanded, [id]: !expanded[id] });

  const runOne = async (id: CheckId) => {
    setBusy(id);
    setRan({ ...ran, [id]: true });
    setOpen({ ...expanded, [id]: true });
    await run();
    setBusy(null);
  };
  const runEnabled = async () => {
    setBusy("all");
    setRan(Object.fromEntries(CHECK_IDS.map((id) => [id, id !== "a11y" && enabled[id]])) as Flags);
    setOpen(
      Object.fromEntries(CHECK_IDS.map((id) => [id, id !== "a11y" && (enabled[id] || expanded[id])])) as Flags,
    );
    await run();
    setBusy(null);
  };
  const spinning = (id: CheckId) => busy === id || busy === "all";

  const enabledCount = CHECKS.filter((c) => enabled[c.id]).length;
  const runEnabledLabel = () => {
    if (running) return t(($) => $.preflight.panel.analyzing);
    if (CHECKS.every((c) => !enabled[c.id] || ran[c.id])) {
      return t(($) => $.preflight.panel.rerunEnabled, { count: enabledCount });
    }
    return t(($) => $.preflight.panel.runEnabled, { count: enabledCount });
  };

  return (
    <div
      className="flex h-full flex-col"
      data-testid="preflight-panel"
      data-running={running ? "true" : "false"}
      data-report={report ? "true" : "false"}
      data-error={error ?? ""}
    >
      <SidebarPanelHeader
        icon={ShieldCheck}
        title={t(($) => $.preflight.panel.title)}
        className="relative"
      >
        <Popover
          align="right"
          ariaLabel={t(($) => $.preflight.panel.aboutLabel)}
          trigger={<Info className="size-3.5" />}
          className="w-80 p-3"
        >
          <p className="text-xs font-semibold">{t(($) => $.preflight.panel.aboutTitle)}</p>
          <p className="mt-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
            {t(($) => $.preflight.panel.aboutIntro)}
          </p>
          <dl className="mt-2 space-y-1.5 text-[0.6875rem] leading-relaxed">
            {CHECKS.map((check) => (
              <div key={check.id}>
                <dt className="inline font-medium text-foreground">{tp(`preflight:checks.${check.id}.label`)}:{" "}</dt>
                <dd className="inline text-muted-foreground">{tp(`preflight:checks.${check.id}.info`)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 border-t border-border pt-2 text-[0.6875rem] leading-relaxed text-muted-foreground">
            {t(($) => $.preflight.panel.aboutFooter)}
          </p>
        </Popover>
      </SidebarPanelHeader>

      <div ref={checksRef} className="flex flex-1 flex-col gap-2 overflow-auto p-3">
        {enabledCount > 1 && (
          <button
            type="button"
            data-testid="preflight-run-enabled"
            onClick={() => void runEnabled()}
            disabled={running}
            className={PREFLIGHT_RUN_ALL_CLASS}
          >
            {running ? <RefreshCw className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
            {runEnabledLabel()}
          </button>
        )}

        {CHECKS.map((c) => {
          const Icon = c.icon;
          const label = tp(`preflight:checks.${c.id}.label`);
          const on = enabled[c.id];
          const isOpen = expanded[c.id];
          const showResults = on && ran[c.id] && !!report;
          return (
            <div key={c.id} data-testid={`preflight-check-card-${c.id}`} className={cn(PREFLIGHT_CARD_CLASS, !on && "opacity-70")}>
              <div className="flex items-center gap-2.5 p-3">
                <label htmlFor={`preflight-${c.id}`} className="shrink-0">
                  <Checkbox
                    id={`preflight-${c.id}`}
                    checked={on}
                    onCheckedChange={() => flip(c.id)}
                    aria-label={tp("preflight:panel.enableCheck", { check: label })}
                    className={PREFLIGHT_CHECKBOX_CLASS}
                  />
                </label>
                <button type="button" onClick={() => toggleOpen(c.id)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate text-sm font-medium">{label}</span>
                </button>
                <button type="button"
                  data-testid={`preflight-run-${c.id}`}
                  onClick={() => void runOne(c.id)}
                  disabled={!on || running}
                  aria-label={
                    ran[c.id]
                      ? tp("preflight:panel.rerunCheck", { check: label })
                      : tp("preflight:panel.runCheck", { check: label })
                  }
                  className={PREFLIGHT_RUN_CHIP_CLASS}
                >
                  {spinning(c.id) ? (
                    <RefreshCw className="size-3 animate-spin" />
                  ) : (
                    <>
                      <Play className="size-3" />{" "}
                      {ran[c.id] ? t(($) => $.preflight.panel.rerun) : t(($) => $.preflight.panel.run)}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => toggleOpen(c.id)}
                  aria-label={isOpen ? t(($) => $.preflight.panel.collapse) : t(($) => $.preflight.panel.expand)}
                  className="shrink-0 text-muted-foreground"
                >
                  <ChevronDown className={cn("size-4 transition-transform", isOpen && "rotate-180")} />
                </button>
              </div>

              {isOpen && (
                <div className="border-t border-[var(--surface-card-border)] px-3 py-2.5">
                  <p className="text-[0.625rem] font-medium uppercase tracking-wide text-muted-foreground">
                    {tp(`preflight:checks.${c.id}.who`)}
                  </p>
                  <p className="mt-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
                    {tp(`preflight:checks.${c.id}.detail`)}
                  </p>
                  {c.id === "submission" && (
                    <div className="mt-3 rounded-md border border-[var(--surface-card-border)] bg-[var(--nav-track)]/60 p-2.5">
                      <label htmlFor="preflight-submission-profile" className="text-[0.625rem] font-medium uppercase tracking-wide text-muted-foreground">
                        {t(($) => $.preflight.panel.publicationProfile)}
                      </label>
                      <Select
                        value={submissionProfile}
                        onValueChange={(value) => setSubmissionProfile(value as SubmissionProfileId)}
                      >
                        <SelectTrigger id="preflight-submission-profile" className="mt-1.5 h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {SUBMISSION_PROFILE_IDS.map((id) => (
                            <SelectItem key={id} value={id} className="text-xs">
                              {tp(`preflight:profiles.${id}.label`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="mt-1.5 text-[0.625rem] leading-relaxed text-muted-foreground">
                        {tp(`preflight:profiles.${submissionProfile}.description`)}
                      </p>
                    </div>
                  )}
                  {c.id === "privacy" && (
                    <label
                      htmlFor="preflight-anonymous-review"
                      className="mt-3 flex items-center justify-between gap-3 rounded-md border border-[var(--surface-card-border)] bg-[var(--nav-track)]/60 px-2.5 py-2"
                    >
                      <span>
                        <span className="block text-xs font-medium">
                          {t(($) => $.preflight.panel.anonymousReview)}
                        </span>
                        <span className="mt-0.5 block text-[0.625rem] leading-relaxed text-muted-foreground">
                          {t(($) => $.preflight.panel.anonymousReviewHint)}
                        </span>
                      </span>
                      <Switch
                        id="preflight-anonymous-review"
                        checked={anonymousReview}
                        onCheckedChange={setAnonymousReview}
                        aria-label={t(($) => $.preflight.panel.anonymousReviewToggle)}
                      />
                    </label>
                  )}
                  {c.id === "writing" && sourcePreflight === "latex" && <WritingOptions />}
                  {sourcePreflight === "none" && c.id !== "refs" && (
                    <p className="mt-2 rounded bg-muted/60 px-2 py-1.5 text-[0.625rem] text-muted-foreground">
                      {t(($) => $.preflight.panel.engineUnsupported, { engine: engineLabel })}
                    </p>
                  )}
                  {on && c.id === "refs" && projectId && verificationRows.map(({ path, entry, finding }) => (
                      <FindingRow key={JSON.stringify([path, entry.key])} finding={finding}>
                        {entry.review && <LazyTurnChangesCard projectId={projectId} changes={entry.review.changes} />}
                        {entry.review?.hash !== entry.contentHash && entry.tier === "fieldMismatch" && (
                          <button type="button" className={PREFLIGHT_RUN_CHIP_CLASS}
                            onClick={() => void updateVerifiedEntry(projectId, path, entry).catch(error => notifyError("update verified bibliography entry", error))}>
                            {t(($) => $.preflight.verification.update)}
                          </button>
                        )}
                      </FindingRow>
                    ))}
                  {showResults ? (
                    <CheckResults id={c.id} report={report} hasVerification={c.id === "refs" && verificationRows.length > 0} />
                  ) : (
                    on && (c.id !== "refs" || !verificationRows.length) && (
                      <p className="mt-2 text-[0.6875rem] italic text-muted-foreground">
                        {t(($) => $.preflight.panel.runToSeeResults)}
                      </p>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}

        {error && (
          <p className="px-1 text-xs text-red-500">{t(($) => $.preflight.panel.failed, { error })}</p>
        )}

        {aiEnabled && <ConsistencyCard />}

      </div>
    </div>
  );
}

const CheckResults = memo(function CheckResults({ id, report, hasVerification }: { id: CheckId; report: PreflightReport; hasVerification: boolean }) {
  const { t } = useTranslation(["common", "preflight"]);
  const tp = t as unknown as PreflightTranslate;
  const aiEnabled = useAiEnabled();
  const coverage = report.coverage[id];
  const { findings, fixable, oneClick, src, out } = useMemo(() => {
    const shown = Object.fromEntries(CHECK_IDS.map((check) => [check, check === id])) as Flags;
    const f = report.findings.filter((x) => includes(x, shown));
    return {
      findings: f,
      fixable: f.filter((x) => x.severity === "error" || x.severity === "warning"),
      oneClick: f.filter((x) => x.lens === "writing" && x.fix),
      src: bySeverity(f.filter((x) => !isOutputFinding(x))),
      out: bySeverity(f.filter(isOutputFinding)),
    };
  }, [id, report]);

  const group = (label: string, items: Finding[]) =>
    items.length > 0 && (
      <div className="mt-2 flex flex-col gap-1.5">
        <p className="text-[0.625rem] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {items.map((f, i) => (
          <FindingRow key={`${f.id}:${f.file ?? ""}:${f.from ?? f.page ?? i}`} finding={f} />
        ))}
      </div>
    );

  return (
    <div className="mt-3">
      <div className="flex justify-center py-1">
        <ScoreRing
          label={tp(`preflight:scores.${id}`)}
          score={coverage === "not_run" || coverage === "unsupported" ? null : report.scores[id]}
        />
      </div>

      {id === "compile" && coverage === "not_run" && (
        <p className="mt-2 rounded-md border border-[var(--surface-card-border)] bg-[var(--nav-track)]/60 px-2.5 py-2 text-[0.6875rem] text-muted-foreground">
          {t(($) => $.preflight.panel.compileFirst)}
        </p>
      )}
      {coverage === "partial" && (
        <p className="mt-2 rounded-md border border-[var(--surface-card-border)] bg-[var(--nav-track)]/60 px-2.5 py-2 text-[0.6875rem] text-muted-foreground">
          {t(($) => $.preflight.panel.partialCoverage)}
        </p>
      )}
      {coverage === "unsupported" && (
        <p className="mt-2 rounded-md border border-[var(--surface-card-border)] px-2.5 py-2 text-[0.6875rem] text-muted-foreground">
          {t(($) => $.preflight.panel.unsupportedCoverage)}
        </p>
      )}

      {group(t(($) => $.preflight.panel.groupSource), src)}
      {group(t(($) => $.preflight.panel.groupOutput), out)}

      {oneClick.length > 1 && (
        <button
          type="button"
          data-testid="preflight-writing-fix-all"
          onClick={() => void fixWritingFindings(oneClick)}
          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--surface-card-border)] bg-[var(--surface-card)] px-2 py-1.5 text-xs text-foreground hover:bg-[var(--nav-track)] dark:bg-white/[0.05] dark:hover:bg-white/[0.1]"
        >
          <Wand2 className="size-3.5" /> {t(($) => $.preflight.panel.writing.fixAll, { count: oneClick.length })}
        </button>
      )}

      {aiEnabled && fixable.length > 1 && (
        <button
          type="button"
          onClick={() => void askAiAboutFindings(fixable)}
          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--surface-card-border)] bg-[var(--surface-card)] px-2 py-1.5 text-xs text-foreground hover:bg-[var(--nav-track)] dark:bg-white/[0.05] dark:hover:bg-white/[0.1]"
        >
          <Sparkles className="size-3.5" /> {t(($) => $.preflight.panel.fixAll, { count: fixable.length })}
        </button>
      )}

      {findings.length === 0 && !hasVerification && coverage === "evaluated" && (
        <p className="mt-2 rounded-md border border-[var(--surface-card-border)] bg-[var(--nav-track)]/60 px-2.5 py-4 text-center text-xs text-muted-foreground">
          {t(($) => $.preflight.panel.noProblems)}
        </p>
      )}

    </div>
  );
});

const ConsistencyCard = memo(function ConsistencyCard() {
  const { t } = useTranslation(["common", "preflight"]);
  const findings = usePreflightStore((s) => s.consistencyFindings);
  const running = usePreflightStore((s) => s.consistencyRunning);
  const error = usePreflightStore((s) => s.consistencyError);
  const missingKey = usePreflightStore((s) => s.consistencyMissingKey);
  const ranAt = usePreflightStore((s) => s.consistencyRanAt);
  const truncated = usePreflightStore((s) => s.consistencyTruncated);
  const runConsistencyCheck = usePreflightStore((s) => s.runConsistencyCheck);
  const cancelConsistencyCheck = usePreflightStore((s) => s.cancelConsistencyCheck);
  const clearConsistencyCheck = usePreflightStore((s) => s.clearConsistencyCheck);
  const [open, setOpen] = useState(() => running || missingKey || Boolean(error) || findings.length > 0);

  useEffect(() => {
    if (running || missingKey || error) setOpen(true);
  }, [error, missingKey, running]);

  const ordered = useMemo(() => bySeverity(findings), [findings]);
  const hasRan = ranAt !== null;

  const trigger = () => {
    setOpen(true);
    void runConsistencyCheck();
  };

  const openAiSettings = () => {
    const settings = useSettingsStore.getState();
    settings.setSettingsInitialSection("ai");
    settings.setSettingsOpen(true);
  };

  return (
    <div
      data-testid="preflight-consistency-card"
      className={PREFLIGHT_CARD_CLASS}
    >
      <div className="flex items-center gap-2.5 p-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <FileSearch className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate text-sm font-medium">
            {t(($) => $.preflight.panel.consistency.label)}
          </span>
        </button>

        {running ? (
          <button
            type="button"
            data-testid="preflight-consistency-stop"
            onClick={cancelConsistencyCheck}
            className={PREFLIGHT_RUN_CHIP_CLASS}
          >
            <Square className="size-3" /> {t(($) => $.preflight.panel.consistency.stop)}
          </button>
        ) : (
          <button
            type="button"
            data-testid="preflight-consistency-run"
            onClick={trigger}
            className={PREFLIGHT_RUN_CHIP_CLASS}
          >
            <Play className="size-3" />{" "}
            {hasRan ? t(($) => $.preflight.panel.rerun) : t(($) => $.preflight.panel.run)}
          </button>
        )}

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? t(($) => $.preflight.panel.collapse) : t(($) => $.preflight.panel.expand)}
          className="shrink-0 text-muted-foreground"
        >
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </button>
      </div>

      {open && (
        <div className="border-t border-[var(--surface-card-border)] px-3 py-2.5">
          <p className="text-[0.625rem] font-medium uppercase tracking-wide text-muted-foreground">
            {t(($) => $.preflight.panel.consistency.who)}
          </p>
          <p className="mt-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
            {t(($) => $.preflight.panel.consistency.detail)}
          </p>

          {running && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <RefreshCw className="size-3 animate-spin" />
              {t(($) => $.preflight.panel.consistency.running)}
            </p>
          )}

          {missingKey && error && (
            <div
              data-testid="preflight-consistency-missing-key"
              className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs"
            >
              <p className="leading-relaxed text-foreground">{error}</p>
              <button
                type="button"
                onClick={openAiSettings}
                className={cn(PREFLIGHT_RUN_CHIP_CLASS, "mt-2 rounded-md")}
              >
                {t(($) => $.preflight.panel.consistency.openAiSettings)}
              </button>
            </div>
          )}

          {!missingKey && error && (
            <p data-testid="preflight-consistency-error" className="mt-2 text-xs text-red-500">
              {t(($) => $.preflight.panel.consistency.failed, { error })}
            </p>
          )}

          {!running && truncated && (
            <p className="mt-2 rounded-md border border-[var(--surface-card-border)] bg-[var(--nav-track)]/60 px-2.5 py-1.5 text-[0.6875rem] text-muted-foreground">
              {t(($) => $.preflight.panel.consistency.truncated)}
            </p>
          )}

          {!running && hasRan && ordered.length > 0 && (
            <div className="mt-2 flex flex-col gap-1.5" data-testid="preflight-consistency-findings">
              {ordered.map((finding, index) => (
                <FindingRow
                  key={`${finding.id}:${finding.file ?? ""}:${finding.from ?? index}:${finding.to ?? index}`}
                  finding={finding}
                />
              ))}
              <button
                type="button"
                data-testid="preflight-consistency-clear"
                onClick={clearConsistencyCheck}
                className="mt-1 inline-flex w-full items-center justify-center gap-1 rounded-md border border-[var(--surface-card-border)] px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-3" /> {t(($) => $.preflight.panel.consistency.clear)}
              </button>
            </div>
          )}

          {!running && hasRan && !error && ordered.length === 0 && (
            <p className="mt-2 rounded-md border border-[var(--surface-card-border)] bg-[var(--nav-track)]/60 px-2.5 py-4 text-center text-xs text-muted-foreground">
              {t(($) => $.preflight.panel.consistency.noProblems)}
            </p>
          )}

          {!running && !hasRan && !error && (
            <p className="mt-2 text-[0.6875rem] italic text-muted-foreground">
              {t(($) => $.preflight.panel.consistency.runToSeeResults)}
            </p>
          )}
        </div>
      )}
    </div>
  );
});

