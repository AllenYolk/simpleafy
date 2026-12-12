import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Cpu, Download, FolderOpen, HardDrive, Info, Trash2 } from "lucide-react";
import { installPhaseLabel, useEngineStore } from "@/store/engine";
import {
  sectionDiffersFromDefaults,
  useSettingsStore,
  validateExcludeTextcmdInput,
  type DefaultLatexEngine,
  type LatexdiffMarkupStyle,
  type LatexdiffMathMarkup,
} from "@/store/settings";
import { TexPackagesSection } from "./TexPackagesSection";
import * as tauri from "@/lib/tauri";
import type { LatexdiffProbeResult, TexDistribution } from "@/lib/tauri";
const { setCustomTexFolder, setTexDistribution, texDistributions } = tauri;
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { notifyError } from "@/lib/toast";
import { pickOpenPath } from "@/lib/native-file-dialog";
import { useDisplayPath } from "@/lib/display-path";
import { SettingsPath } from "@/components/settings/SettingsPath";
import { Badge } from "@/components/ui/badge";
import { isTauri } from "@tauri-apps/api/core";
import { Tooltip } from "@/components/ui/tooltip";
import { ResetToDefaults } from "@/components/settings/ResetToDefaults";
import { i18n } from "@/i18n";
import { formatList, formatNumber } from "@/lib/intl";
import { latexmkUsable } from "@/lib/tex-distributions";
import { Spinner } from "@/components/ui/spinner";
import { SectionHeading } from "@/components/ui/section-heading";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { SettingsSearchRowHit } from "./settings-search";

const ENGINE_CHOICES: DefaultLatexEngine[] = ["tectonic", "latexmk"];

function distroTooltip(distro: TexDistribution, binDir: string): string {
  const tools = [distro.latexmk && "latexmk", distro.tlmgr && "tlmgr"].filter(
    (tool): tool is string => typeof tool === "string",
  );
  return tools.length > 0
    ? i18n.t(($) => $.settings.engine.distributions.rowTooltip, {
        tools: formatList(tools),
        binDir,
      })
    : i18n.t(($) => $.settings.engine.distributions.rowTooltipNoTools, { binDir });
}

type EnginePage = "overview" | "environment" | "latexdiff";

export function EngineSection({
  searchTarget,
  scrollRef,
}: Readonly<{
  searchTarget?: SettingsSearchRowHit | null;
  scrollRef?: RefObject<HTMLDivElement | null>;
}> = {}) {
  const { t } = useTranslation(["common", "settings"]);
  const [page, setPage] = useState<EnginePage>("overview");
  const previous = useRef<EnginePage>("overview");
  const scroll = useRef({ overview: 0, environment: 0, latexdiff: 0 });
  const root = useRef<HTMLDivElement>(null);
  const { info, refresh } = useEngineStore();
  const defaultLatexEngine = useSettingsStore((s) => s.defaultLatexEngine);
  const setDefaultLatexEngine = useSettingsStore((s) => s.setDefaultLatexEngine);
  const resetEnginePreferences = useSettingsStore((s) => s.resetEnginePreferences);
  const engineChanged = useSettingsStore((s) => sectionDiffersFromDefaults("engine", s));

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const navigate = (next: EnginePage) => {
    scroll.current[page] = scrollRef?.current?.scrollTop ?? 0;
    setPage(next);
  };

  useLayoutEffect(() => {
    if (searchTarget?.path[0] !== "engine") return;
    const key = searchTarget.path[1];
    if (key === "latexdiff") setPage("latexdiff");
    else if (["environment", "distributions", "tagging", "packages", "tinytex"].includes(key)) {
      setPage("environment");
    } else setPage("overview");
  }, [searchTarget]);

  useLayoutEffect(() => {
    const from = previous.current;
    if (from === page) return;
    previous.current = page;
    const trigger = root.current?.querySelector<HTMLElement>(`[data-engine-link="${from}"]`);
    if (scrollRef?.current) scrollRef.current.scrollTop = trigger ? scroll.current[page] : 0;
    (trigger ?? root.current?.querySelector<HTMLElement>("[data-engine-back]"))?.focus({ preventScroll: true });
  }, [page, scrollRef]);

  const missing = !!info && !latexmkUsable(info);
  const status = !info
    ? t(($) => $.settings.engine.checking)
    : !missing
      ? t(($) => $.settings.engine.available)
      : info.latexmk_blocker?.code === "tex.latexmk_needs_perl"
        ? t(($) => $.settings.engine.latexmkNeedsPerl)
        : t(($) => $.settings.engine.latexmkMissing);
  const section = t(($) => $.settings.engine.sectionName);

  return (
    <div ref={root} className="@container flex min-w-0 flex-col gap-5">
      {page !== "overview" && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-engine-back=""
          className="-ml-2 self-start px-2"
          aria-label={t(($) => $.settings.engine.back, { page: section })}
          onClick={() => navigate("overview")}
        >
          <ChevronLeft /> {section}
        </Button>
      )}
      {page === "environment" && <TexEnvironment />}
      {page === "latexdiff" && <LatexdiffSettings />}
      {page === "overview" && (
        <>
          <section className="space-y-3" data-settings-row="">
            <div className="space-y-1">
              <SectionHeading id="engine-heading">
                {t(($) => $.settings.engine.defaultEngine.heading)}
              </SectionHeading>
              <p className="text-xs text-muted-foreground">{t(($) => $.settings.engine.defaultEngine.hint)}</p>
            </div>
            <RadioGroup
              aria-labelledby="engine-heading"
              value={defaultLatexEngine}
              onValueChange={(value) => setDefaultLatexEngine(value as DefaultLatexEngine)}
              className="gap-0 divide-y rounded-lg border bg-background"
            >
              {ENGINE_CHOICES.map((choice) => {
                const system = choice === "latexmk";
                const name = t(($) => $.settings.engine.choices[choice].name);
                return (
                  <div
                    key={choice}
                    data-settings-row=""
                    className="flex min-w-0 flex-col items-start gap-2 px-3 py-2 @lg:flex-row @lg:items-center @lg:gap-3"
                  >
                    <div className="flex min-h-8 items-center gap-2 @lg:mr-auto">
                      <RadioGroupItem
                        id={choice}
                        value={choice}
                        disabled={system && (!info || missing)}
                        aria-describedby={`${choice}-status`}
                      />
                      <label htmlFor={choice} className="cursor-pointer text-sm font-medium">{name}</label>
                      {system && (
                        <Tooltip wide label={t(($) => $.settings.engine.choices.latexmk.detail)}>
                          <button type="button" aria-label={t(($) => $.settings.engine.choices.latexmk.detail)} className="rounded p-1 text-muted-foreground">
                            <Info className="size-3.5" />
                          </button>
                        </Tooltip>
                      )}
                    </div>
                    <span id={`${choice}-status`} aria-live="polite" className="ml-6 text-xs text-muted-foreground @lg:ml-0">
                      {system ? status : t(($) => $.settings.engine.choices.tectonic.status)}
                    </span>
                    {system && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="ml-6 h-auto min-h-8 whitespace-normal @lg:ml-0"
                        data-engine-link="environment"
                        onClick={() => navigate("environment")}
                      >
                        {missing ? t(($) => $.settings.engine.environment.setup) : t(($) => $.settings.engine.environment.open)}
                      </Button>
                    )}
                  </div>
                );
              })}
            </RadioGroup>
          </section>
          <section className="space-y-2">
            <SectionHeading>{t(($) => $.settings.engine.tools)}</SectionHeading>
            <Button
              type="button"
              variant="outline"
              className="h-10 w-full justify-between rounded-lg"
              data-engine-link="latexdiff"
              onClick={() => navigate("latexdiff")}
            >
              {"latexdiff"} <ChevronRight />
            </Button>
          </section>
          <ResetToDefaults
            sectionName={section}
            confirmationDescription={t(($) => $.settings.engine.resetDescription)}
            onReset={resetEnginePreferences}
            changed={engineChanged}
          />
        </>
      )}
    </div>
  );
}

function TexEnvironment() {
  const { t } = useTranslation(["common", "settings"]);
  const displayPath = useDisplayPath();
  const { info, installing, progress, refresh, refreshPackages, install, cancelInstall, remove } =
    useEngineStore();
  const cancellingInstall = useEngineStore((s) => s.cancellingInstall);
  const installPhase = useEngineStore((s) => s.installPhase);
  const partialDownloadBytes = useEngineStore((s) => s.partialDownloadBytes);
  const [distros, setDistros] = useState<TexDistribution[]>([]);

  useEffect(() => {
    void refreshPackages();
  }, [refreshPackages]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: info triggers a reload after remove()
  useEffect(() => {
    if (installing || !isTauri()) return;
    void texDistributions().then(setDistros).catch(() => {});
  }, [installing, info]);

  const kind = info?.kind ?? "none";
  const canCancelInstall = installing && installPhase !== "packages";

  const applyTexChoice = async (save: () => Promise<unknown>, context: string) => {
    try {
      await save();
      await refresh();
      await refreshPackages();
      setDistros(await texDistributions());
    } catch (error) {
      notifyError(context, error);
    }
  };

  const chooseDistribution = (binDir: string | null) =>
    applyTexChoice(() => setTexDistribution(binDir), "choose tex distribution");

  const chooseTexFolder = async () => {
    const folder = await pickOpenPath({
      directory: true,
      multiple: false,
      title: t(($) => $.settings.engine.distributions.chooseFolderTitle),
    });
    if (!folder || Array.isArray(folder)) return;
    await applyTexChoice(() => setCustomTexFolder(folder), "choose tex folder");
  };

  const cancelInstallButton = () => (
    <button
      type="button"
      onClick={() => void cancelInstall()}
      disabled={cancellingInstall}
      className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-[0.6875rem] hover:bg-accent disabled:opacity-60"
    >
      {t(($) => $.common.actions.cancel)}
    </button>
  );

  const tinytexActionLabel = () => {
    if (installing) return installPhaseLabel(installPhase, progress);
    if (partialDownloadBytes > 0) {
      return t(($) => $.settings.engine.tinytex.resume, {
        size: formatNumber(Math.round(partialDownloadBytes / 1_000_000)),
      });
    }
    return t(($) => $.settings.engine.tinytex.download);
  };

  return (
    <section data-settings-row="" className="flex flex-col gap-4">
      <h3 className="text-sm font-semibold">{t(($) => $.settings.engine.environment.heading)}</h3>
      {info?.latexmk && (
        <p className="break-all font-mono text-xs text-muted-foreground"><SettingsPath path={info.latexmk} /></p>
      )}
      <div className="flex items-center gap-1.5">
        <SectionHeading>
          {t(($) => $.settings.engine.distributions.heading)}
        </SectionHeading>
        <Tooltip
          wide
          side="right"
          label={t(($) => $.settings.engine.distributions.tooltip)}
        >
          <Info className="size-3.5 cursor-help text-muted-foreground/60 hover:text-muted-foreground" />
        </Tooltip>
      </div>

      <div className="flex flex-col gap-2">
        {distros.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {t(($) => $.settings.engine.distributions.empty)}
          </p>
        )}
        {distros.map((distro) => (
          <div key={distro.bin_dir} className="rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <HardDrive className="size-4 shrink-0 text-muted-foreground" />
              <span className="text-sm">{distro.label}</span>
              <Tooltip wide side="right" label={distroTooltip(distro, displayPath(distro.bin_dir))}>
                <Info className="size-3.5 shrink-0 cursor-help text-muted-foreground/60 hover:text-muted-foreground" />
              </Tooltip>
              {distro.latexmk && (
                <Badge variant={distro.needs_perl ? "warning" : "success"} size="sm">
                  {distro.needs_perl ? t(($) => $.settings.engine.latexmkNeedsPerl) : "latexmk"}
                </Badge>
              )}
              {distro.tlmgr && (
                <Badge variant="muted" size="sm">
                  {"tlmgr"}
                </Badge>
              )}
              {distro.active && (
                <Tooltip side="right" label={t(($) => $.settings.engine.distributions.inUseTooltip)}>
                  <Badge variant="default" size="sm">
                    {t(($) => $.settings.engine.distributions.inUse)}
                  </Badge>
                </Tooltip>
              )}
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                {distro.preferred && (
                  <Tooltip side="left" label={t(($) => $.settings.engine.distributions.automaticTooltip)}>
                    <button
                      type="button"
                      onClick={() => void chooseDistribution(null)}
                      className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-[0.6875rem] hover:bg-accent"
                    >
                      {t(($) => $.settings.engine.distributions.automatic)}
                    </button>
                  </Tooltip>
                )}
                {!distro.active && distro.latexmk && !distro.needs_perl && (
                  <button
                    type="button"
                    onClick={() => void chooseDistribution(distro.bin_dir)}
                    className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-[0.6875rem] hover:bg-accent"
                  >
                    {t(($) => $.settings.engine.distributions.use)}
                  </button>
                )}
                {distro.kind === "simpleafy-tinytex" && info?.tinytex_outdated && (
                  <button
                    type="button"
                    onClick={() => void install()}
                    disabled={installing}
                    className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-[0.6875rem] hover:bg-accent disabled:opacity-60"
                  >
                    <Download className="size-3" /> {t(($) => $.settings.engine.tinytex.update)}
                  </button>
                )}
                {distro.kind === "simpleafy-tinytex" && canCancelInstall && cancelInstallButton()}
                {distro.kind === "simpleafy-tinytex" && (
                  <button
                    type="button"
                    onClick={() => void remove()}
                    className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-[0.6875rem] hover:bg-accent"
                  >
                    <Trash2 className="size-3" /> {t(($) => $.common.actions.remove)}
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1 truncate font-mono text-[0.625rem] text-muted-foreground/70"><SettingsPath path={distro.bin_dir} /></p>
          </div>
        ))}
        {!distros.some((d) => d.kind === "simpleafy-tinytex") && (
          <div className="rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <Download className="size-4 shrink-0 text-muted-foreground" />
              <span className="text-sm">{"TinyTeX"}</span>
            </div>
            <p className="mt-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
              {t(($) => $.settings.engine.tinytex.detail)}
            </p>
            {distros.some((distro) => distro.active && distro.complete) && (
              <p className="mt-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
                {t(($) => $.settings.engine.distributions.tinytexChooseHint)}
              </p>
            )}
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void install()}
                disabled={installing}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs text-primary-foreground hover:opacity-90 disabled:opacity-60"
              >
                {installing ? <Spinner size="sm" /> : <Download className="size-3.5" />}
                {tinytexActionLabel()}
              </button>
              {canCancelInstall && cancelInstallButton()}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void chooseTexFolder()}
            className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-[0.6875rem] hover:bg-accent"
          >
            <FolderOpen className="size-3" /> {t(($) => $.settings.engine.distributions.chooseFolder)}
          </button>
          <p className="min-w-0 flex-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
            {t(($) => $.settings.engine.distributions.chooseFolderHint)}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <SectionHeading>
          {t(($) => $.settings.engine.tagging.heading)}
        </SectionHeading>
        <Tooltip
          wide
          side="right"
          label={t(($) => $.settings.engine.tagging.tooltip)}
        >
          <Info className="size-3.5 cursor-help text-muted-foreground/60 hover:text-muted-foreground" />
        </Tooltip>
      </div>

      <div className="rounded-lg border p-3">
        <div className="flex items-center gap-2">
          <Cpu className="size-4 shrink-0 text-muted-foreground" />
          <span className="text-sm">{t(($) => $.settings.engine.tagging.status[kind])}</span>
        </div>
        {info?.version && (
          <p className="mt-1 truncate pl-6 font-mono text-[0.6875rem] text-muted-foreground">
            {info.version}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {t(($) => $.settings.engine.tagging.hint[kind])}
          </span>
        </div>
      </div>

      <div data-settings-row=""><TexPackagesSection /></div>
    </section>
  );
}

function LatexdiffSettings() {
  const { t } = useTranslation(["common", "settings"]);
  const latexdiffMarkupStyle = useSettingsStore((s) => s.latexdiffMarkupStyle);
  const setLatexdiffMarkupStyle = useSettingsStore((s) => s.setLatexdiffMarkupStyle);
  const latexdiffMathMarkup = useSettingsStore((s) => s.latexdiffMathMarkup);
  const setLatexdiffMathMarkup = useSettingsStore((s) => s.setLatexdiffMathMarkup);
  const latexdiffFlatten = useSettingsStore((s) => s.latexdiffFlatten);
  const setLatexdiffFlatten = useSettingsStore((s) => s.setLatexdiffFlatten);
  const latexdiffExcludeTextcmd = useSettingsStore((s) => s.latexdiffExcludeTextcmd);
  const setLatexdiffExcludeTextcmd = useSettingsStore((s) => s.setLatexdiffExcludeTextcmd);
  const [ldProbe, setLdProbe] = useState<LatexdiffProbeResult | null>(null);
  useEffect(() => {
    let cancelled = false;
    let probeFn: (() => Promise<LatexdiffProbeResult>) | undefined;
    try {
      probeFn = typeof tauri.latexdiffProbe === "function" ? tauri.latexdiffProbe : undefined;
    } catch {
      probeFn = undefined;
    }
    if (isTauri() && probeFn) {
      void probeFn()
        .then((res) => {
          if (!cancelled) setLdProbe(res ?? null);
        })
        .catch(() => {
          if (!cancelled) setLdProbe(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, []);
  const invalidExcludeToken = validateExcludeTextcmdInput(latexdiffExcludeTextcmd);

  return (
    <section className="space-y-3" data-settings-row="">
      <div className="flex items-center gap-1.5">
        <SectionHeading>
          {t(($) => $.settings.engine.latexdiff.heading)}
        </SectionHeading>
        <Tooltip
          wide
          side="right"
          label={t(($) => $.settings.engine.latexdiff.tooltip)}
        >
          <Info className="size-3.5 cursor-help text-muted-foreground/60 hover:text-muted-foreground" />
        </Tooltip>
      </div>

      <div
        data-testid="settings-latexdiff-section"
        className="space-y-3 rounded-lg border p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-foreground">
            {t(($) => $.settings.engine.latexdiff.sourceLabel)}
          </span>
          <Badge
            data-testid="latexdiff-probe-badge"
            variant={
              ldProbe?.available
                ? "success"
                : ldProbe === null
                  ? "muted"
                  : "warning"
            }
            size="sm"
          >
            {!ldProbe
              ? t(($) => $.settings.engine.latexdiff.sourceChecking)
              : ldProbe.source === "external"
                ? t(($) => $.settings.engine.latexdiff.sourceExternal)
                : ldProbe.source === "bundled"
                  ? t(($) => $.settings.engine.latexdiff.sourceBundled, {
                      version: ldProbe.version ?? "1.4.0",
                    })
                  : t(($) => $.settings.engine.latexdiff.sourceMissing)}
          </Badge>
        </div>
        {ldProbe?.latexdiffPath ? (
          <p className="truncate font-mono text-[0.625rem] text-muted-foreground">
            <SettingsPath path={ldProbe.latexdiffPath} />
          </p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="block font-medium text-foreground">
              {t(($) => $.settings.engine.latexdiff.markupStyleLabel)}
            </span>
            <select
              aria-label={t(($) => $.settings.engine.latexdiff.markupStyleLabel)}
              data-testid="latexdiff-markup-style"
              value={latexdiffMarkupStyle}
              onChange={(e) =>
                setLatexdiffMarkupStyle(e.target.value as LatexdiffMarkupStyle)
              }
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              <option value="UNDERLINE">
                {t(($) => $.settings.engine.latexdiff.markupUnderline)}
              </option>
              <option value="CHANGEBAR">
                {t(($) => $.settings.engine.latexdiff.markupChangebar)}
              </option>
              <option value="CFONT">
                {t(($) => $.settings.engine.latexdiff.markupCfont)}
              </option>
            </select>
            <span className="block text-[0.6875rem] text-muted-foreground">
              {t(($) => $.settings.engine.latexdiff.markupStyleHint)}
            </span>
          </label>

          <label className="space-y-1 text-xs">
            <span className="block font-medium text-foreground">
              {t(($) => $.settings.engine.latexdiff.mathMarkupLabel)}
            </span>
            <select
              aria-label={t(($) => $.settings.engine.latexdiff.mathMarkupLabel)}
              data-testid="latexdiff-math-markup"
              value={latexdiffMathMarkup}
              onChange={(e) =>
                setLatexdiffMathMarkup(e.target.value as LatexdiffMathMarkup)
              }
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              <option value="coarse">
                {t(($) => $.settings.engine.latexdiff.mathCoarse)}
              </option>
              <option value="off">
                {t(($) => $.settings.engine.latexdiff.mathOff)}
              </option>
              <option value="whole">
                {t(($) => $.settings.engine.latexdiff.mathWhole)}
              </option>
            </select>
            <span className="block text-[0.6875rem] text-muted-foreground">
              {t(($) => $.settings.engine.latexdiff.mathMarkupHint)}
            </span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <div className="min-w-0">
            <span className="block text-xs font-medium text-foreground">
              {t(($) => $.settings.engine.latexdiff.flattenLabel)}
            </span>
            <span className="block text-[0.6875rem] text-muted-foreground">
              {t(($) => $.settings.engine.latexdiff.flattenHint)}
            </span>
          </div>
          <Switch
            aria-label={t(($) => $.settings.engine.latexdiff.flattenLabel)}
            data-testid="latexdiff-flatten-switch"
            checked={latexdiffFlatten}
            onCheckedChange={setLatexdiffFlatten}
          />
        </div>

        <div className="block space-y-1 text-xs">
          <label
            htmlFor="latexdiff-exclude-input"
            className="block font-medium text-foreground"
          >
            {t(($) => $.settings.engine.latexdiff.excludeLabel)}
          </label>
          <Input
            id="latexdiff-exclude-input"
            data-testid="latexdiff-exclude-input"
            aria-label={t(($) => $.settings.engine.latexdiff.excludeLabel)}
            value={latexdiffExcludeTextcmd}
            onChange={(e) => setLatexdiffExcludeTextcmd(e.target.value)}
            placeholder={t(($) => $.settings.engine.latexdiff.excludePlaceholder)}
            className="h-8 font-mono text-xs"
          />
          {invalidExcludeToken ? (
            <span className="block text-[0.6875rem] text-destructive" role="alert">
              {t(($) => $.settings.engine.latexdiff.excludeInvalid, {
                token: invalidExcludeToken,
              })}
            </span>
          ) : (
            <span className="block text-[0.6875rem] text-muted-foreground">
              {t(($) => $.settings.engine.latexdiff.excludeHint)}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
