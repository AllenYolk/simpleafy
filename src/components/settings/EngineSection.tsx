import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronLeft, ChevronRight, Download, FolderOpen, HardDrive, Info, Trash2 } from "lucide-react";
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
import { latexdiffProbe, setCustomTexFolder, setTexDistribution, texDistributions } from "@/lib/tauri";
import type { LatexdiffProbeResult, TexDistribution } from "@/lib/tauri";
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
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { Button } from "@/components/ui/button";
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

type EnginePage = "overview" | "environment" | "latexdiff" | "packages";

export function EngineSection({
  searchTarget,
  scrollRef,
}: Readonly<{
  searchTarget?: SettingsSearchRowHit | null;
  scrollRef?: RefObject<HTMLDivElement | null>;
}>) {
  const { t } = useTranslation(["common", "settings"]);
  const [page, setPage] = useState<EnginePage>("overview");
  const previous = useRef<EnginePage>("overview");
  const scroll = useRef<Partial<Record<EnginePage, number>>>({});
  const root = useRef<HTMLDivElement>(null);
  const { info, refresh, installing, installPhase, installError, progress } = useEngineStore();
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
    if (key === "latexdiff" || key === "packages") setPage(key);
    else if (["environment", "distributions", "tagging", "tinytex"].includes(key)) {
      setPage("environment");
    } else setPage("overview");
  }, [searchTarget]);

  useLayoutEffect(() => {
    const from = previous.current;
    if (from === page) return;
    previous.current = page;
    const trigger = root.current?.querySelector<HTMLElement>(`[data-engine-link="${from}"]`);
    if (scrollRef?.current) scrollRef.current.scrollTop = trigger ? scroll.current[page] ?? 0 : 0;
    (trigger ?? root.current?.querySelector<HTMLElement>("[data-engine-back]"))?.focus({ preventScroll: true });
  }, [page, scrollRef]);

  const missing = !!info && !latexmkUsable(info);
  const availability = !info
    ? t(($) => $.settings.engine.checking)
    : !missing
      ? t(($) => $.settings.engine.available)
      : info.latexmk_blocker?.code === "tex.latexmk_needs_perl"
        ? t(($) => $.settings.engine.latexmkNeedsPerl)
        : t(($) => $.settings.engine.latexmkMissing);
  const status = installing
    ? installPhaseLabel(installPhase, progress)
    : installError ? t(($) => $.settings.engine.tinytex.failed) : availability;
  const section = t(($) => $.settings.engine.sectionName);
  const parent = page === "packages" ? t(($) => $.settings.engine.environment.heading) : section;

  return (
    <div ref={root} className="@container flex min-w-0 flex-col gap-5">
      {page !== "overview" && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-engine-back=""
          className="-ml-2 self-start px-2"
          aria-label={t(($) => $.settings.engine.back, { page: parent })}
          onClick={() => navigate(page === "packages" ? "environment" : "overview")}
        >
          <ChevronLeft /> {parent}
        </Button>
      )}
      {(page === "environment" || page === "packages") && (
        <TexEnvironment packages={page === "packages"} onPackages={() => navigate("packages")} searchTarget={searchTarget} />
      )}
      {page === "latexdiff" && <LatexdiffSettings searchTarget={searchTarget} />}
      {page === "overview" && (
        <>
          <section className="space-y-3" data-settings-row="">
            <div className="space-y-1">
              <SectionHeading id="engine-heading">
                {t(($) => $.settings.engine.defaultEngine.heading)}
              </SectionHeading>
              <p className="text-xs text-muted-foreground">{t(($) => $.settings.engine.defaultEngine.hint)}</p>
            </div>
            <div role="radiogroup" aria-labelledby="engine-heading" className="divide-y rounded-lg border bg-background">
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
                      <label className="-ml-1 flex items-center gap-2 rounded px-1 py-1 text-sm font-medium has-[:focus-visible]:bg-focus has-[:focus-visible]:text-focus-foreground">
                        <input
                          type="radio"
                          name="default-latex-engine"
                          value={choice}
                          checked={defaultLatexEngine === choice}
                          onChange={() => setDefaultLatexEngine(choice)}
                          disabled={system && (!info || missing)}
                          aria-describedby={`${choice}-status`}
                          className="size-4 cursor-pointer accent-primary disabled:cursor-not-allowed"
                        />
                        {name}
                      </label>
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
            </div>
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
          <div className="@max-lg:[&>div]:flex-col @max-lg:[&>div]:items-start">
            <ResetToDefaults
              sectionName={section}
              confirmationDescription={t(($) => $.settings.engine.resetDescription)}
              onReset={resetEnginePreferences}
              changed={engineChanged}
            />
          </div>
        </>
      )}
    </div>
  );
}

function TexEnvironment({
  packages,
  onPackages,
  searchTarget,
}: Readonly<{
  packages: boolean;
  onPackages: () => void;
  searchTarget?: SettingsSearchRowHit | null;
}>) {
  const { t } = useTranslation(["common", "settings"]);
  const displayPath = useDisplayPath();
  const {
    info, installing, removing, cancellingInstall, installPhase, progress, installError,
    partialDownloadBytes, refresh, install, cancelInstall, remove, packageOperations, busyPkg,
  } = useEngineStore();
  const [distros, setDistros] = useState<TexDistribution[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useLayoutEffect(() => {
    if (searchTarget?.path[1] === "distributions" || searchTarget?.path[1] === "tinytex") {
      setExpanded(true);
    }
  }, [searchTarget]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh the list after a selection, installation or removal
  useEffect(() => {
    if (!isTauri() || installing) return;
    let cancelled = false;
    void texDistributions().then((list) => {
      if (!cancelled) setDistros(list);
    }).catch((error) => {
      if (!cancelled) {
        setDistros([]);
        notifyError("detect TeX distributions", error);
      }
    });
    return () => { cancelled = true; };
  }, [info, installing]);

  const active = distros?.find((distro) => distro.active);
  const managed = distros?.some((distro) => distro.kind === "simpleafy-tinytex");
  const needsSetup = !!info && !latexmkUsable(info);
  const showManagement = expanded || needsSetup || installing || !!installError;
  const busy = installing || removing || packageOperations > 0 || !!busyPkg;
  const canCancelInstall = installing && installPhase !== "packages";
  const applyTexChoice = async (save: () => Promise<unknown>, context: string) => {
    try {
      await save();
      await refresh();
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

  if (packages) {
    return (
      <TexPackagesSection
        key={info?.tlmgr ?? info?.system_package_manager}
        distribution={active?.tlmgr === info?.tlmgr ? active?.label : undefined}
      />
    );
  }

  const action = installing
    ? installPhaseLabel(installPhase, progress)
    : partialDownloadBytes > 0
      ? t(($) => $.settings.engine.tinytex.resume, {
          size: formatNumber(Math.round(partialDownloadBytes / 1_000_000)),
        })
      : managed ? t(($) => $.settings.engine.tinytex.update) : t(($) => $.settings.engine.tinytex.download);

  return (
    <section className="flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere]">
      <div className="space-y-2" data-settings-row="">
        <SectionHeading>{t(($) => $.settings.engine.environment.heading)}</SectionHeading>
        <div className="space-y-3 rounded-lg border bg-background p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium">
              <HardDrive className="size-4 shrink-0 text-muted-foreground" />
              {active?.label ?? (distros === null
                ? t(($) => $.settings.engine.checking)
                : t(($) => $.settings.engine.distributions.noActive))}
              {active && (
                <Badge variant="secondary">
                  {active.preferred ? t(($) => $.settings.engine.distributions.manual)
                    : t(($) => $.settings.engine.distributions.automatic)}
                </Badge>
              )}
            </div>
            <Button type="button" size="sm" variant="outline" data-engine-link="packages" onClick={onPackages}>
              {t(($) => $.settings.engine.packages.open)}
            </Button>
          </div>
          <div data-settings-row="" className="space-y-1 border-t pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium">{t(($) => $.settings.engine.tagging.heading)}</span>
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                {!info ? t(($) => $.settings.engine.checking) : info.lualatex
                  ? t(($) => $.settings.engine.tagging.available)
                  : t(($) => $.settings.engine.tagging.missing)}
                <Tooltip wide label={t(($) => $.settings.engine.tagging.tooltip)}>
                  <button type="button" aria-label={t(($) => $.settings.engine.tagging.tooltip)} className="rounded p-1">
                    <Info className="size-3.5" />
                  </button>
                </Tooltip>
              </span>
            </div>
            <p className="text-muted-foreground">{t(($) => $.settings.engine.tagging.hint)}</p>
          </div>
        </div>
      </div>
      {needsSetup || installing || installError ? (
        <div data-settings-row="" tabIndex={-1}>
          <SectionHeading>{t(($) => $.settings.engine.distributions.heading)}</SectionHeading>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          className="h-auto min-h-9 justify-start whitespace-normal px-1 text-left"
          aria-expanded={showManagement}
          aria-controls="tex-distributions"
          data-settings-row=""
          onClick={() => setExpanded(!expanded)}
        >
          {showManagement ? <ChevronDown /> : <ChevronRight />}
          {t(($) => $.settings.engine.distributions.heading)}
        </Button>
      )}
      {showManagement && (
        <div id="tex-distributions" className="space-y-3">
          {installError && (
            <p role="alert" className="rounded-md border border-destructive/30 p-2 text-xs text-destructive">
              {installError}
            </p>
          )}
          {distros?.length === 0 && !installing && (
            <p className="text-xs text-muted-foreground">{t(($) => $.settings.engine.distributions.empty)}</p>
          )}
          {distros?.map((distro) => (
            <div key={distro.bin_dir} className="space-y-2 rounded-lg border bg-background p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{distro.label}</span>
                <Tooltip wide side="right" label={distroTooltip(distro, displayPath(distro.bin_dir))}>
                  <button type="button" aria-label={t(($) => $.settings.engine.distributions.tools, { name: distro.label })} className="rounded p-1 text-muted-foreground">
                    <Info className="size-3.5" />
                  </button>
                </Tooltip>
                {distro.active && <Badge>{t(($) => $.settings.engine.distributions.inUse)}</Badge>}
                {distro.latexmk && (
                  <Badge variant={distro.needs_perl ? "warning" : "success"}>
                    {distro.needs_perl ? t(($) => $.settings.engine.latexmkNeedsPerl) : "latexmk"}
                  </Badge>
                )}
                {distro.tlmgr && <Badge variant="secondary">{"tlmgr"}</Badge>}
                {distro.preferred && (
                  <Tooltip wide label={t(($) => $.settings.engine.distributions.automaticTooltip)}>
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void chooseDistribution(null)}>
                      {t(($) => $.settings.engine.distributions.automatic)}
                    </Button>
                  </Tooltip>
                )}
                {!distro.active && distro.latexmk && !distro.needs_perl && (
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void chooseDistribution(distro.bin_dir)}>
                    {t(($) => $.settings.engine.distributions.use)}
                  </Button>
                )}
              </div>
              <p className="font-mono text-xs text-muted-foreground"><SettingsPath path={distro.bin_dir} /></p>
              {distro.active && info?.latexmk && (
                <p className="font-mono text-xs text-muted-foreground"><SettingsPath path={info.latexmk} /></p>
              )}
            </div>
          ))}
          {!active && info?.latexmk && (
            <p className="font-mono text-xs text-muted-foreground"><SettingsPath path={info.latexmk} /></p>
          )}
          {(distros || installing || installError) && (
            <div data-settings-row="" className="space-y-2 rounded-lg border bg-background p-3">
              <h4 className="text-sm font-medium">{t(($) => $.settings.engine.tinytex.heading)}</h4>
              {!managed && !installing && (
                <p className="text-xs text-muted-foreground">
                  {t(($) => $.settings.engine.tinytex.detail)}
                  {active?.complete && <> {t(($) => $.settings.engine.distributions.tinytexChooseHint)}</>}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {(!managed || info?.tinytex_outdated || installing || installError) && (
                  <Button type="button" size="sm" className="h-auto min-h-8 whitespace-normal py-1.5" disabled={busy} onClick={() => void install()}>
                    {installing ? <Spinner size="sm" /> : <Download />}
                    {action}
                  </Button>
                )}
                {canCancelInstall && (
                  <Button type="button" variant="outline" size="sm" onClick={() => void cancelInstall()} disabled={cancellingInstall}>
                    {t(($) => $.common.actions.cancel)}
                  </Button>
                )}
                {managed && (
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirmRemove(true)}>
                    <Trash2 /> {t(($) => $.common.actions.remove)}
                  </Button>
                )}
              </div>
            </div>
          )}
          <div className="space-y-2" data-settings-row="">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void chooseTexFolder()}>
              <FolderOpen /> {t(($) => $.settings.engine.distributions.folder.label)}
            </Button>
            <p className="text-xs text-muted-foreground">{t(($) => $.settings.engine.distributions.folder.hint)}</p>
          </div>
        </div>
      )}
      <ConfirmationDialog
        open={confirmRemove}
        title={t(($) => $.settings.engine.tinytex.confirmTitle)}
        description={t(($) => $.settings.engine.tinytex.confirmDescription)}
        confirmLabel={t(($) => $.common.actions.remove)}
        destructive
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => {
          setConfirmRemove(false);
          void remove();
        }}
      />
    </section>
  );
}

function LatexdiffSettings({ searchTarget }: Readonly<{ searchTarget?: SettingsSearchRowHit | null }>) {
  const { t } = useTranslation(["common", "settings"]);
  const latexdiffMarkupStyle = useSettingsStore((s) => s.latexdiffMarkupStyle);
  const setLatexdiffMarkupStyle = useSettingsStore((s) => s.setLatexdiffMarkupStyle);
  const latexdiffMathMarkup = useSettingsStore((s) => s.latexdiffMathMarkup);
  const setLatexdiffMathMarkup = useSettingsStore((s) => s.setLatexdiffMathMarkup);
  const latexdiffFlatten = useSettingsStore((s) => s.latexdiffFlatten);
  const setLatexdiffFlatten = useSettingsStore((s) => s.setLatexdiffFlatten);
  const latexdiffExcludeTextcmd = useSettingsStore((s) => s.latexdiffExcludeTextcmd);
  const setLatexdiffExcludeTextcmd = useSettingsStore((s) => s.setLatexdiffExcludeTextcmd);
  const [probe, setProbe] = useState<LatexdiffProbeResult | null | undefined>(undefined);
  useEffect(() => {
    if (!isTauri()) {
      setProbe(null);
      return;
    }
    let cancelled = false;
    void latexdiffProbe()
      .then((result) => {
        if (!cancelled) setProbe(result ?? null);
      })
      .catch((error) => {
        if (!cancelled) {
          setProbe(null);
          notifyError("detect latexdiff", error);
        }
      });
    return () => { cancelled = true; };
  }, []);
  const invalidExcludeToken = validateExcludeTextcmdInput(latexdiffExcludeTextcmd);
  const [advanced, setAdvanced] = useState(false);
  useLayoutEffect(() => {
    if (invalidExcludeToken || searchTarget?.path[2] === "advanced") setAdvanced(true);
  }, [invalidExcludeToken, searchTarget]);

  const source = probe === undefined
    ? t(($) => $.settings.engine.checking)
    : !probe?.available
      ? t(($) => $.settings.engine.latexdiff.sourceMissing)
      : probe.source === "external"
        ? t(($) => $.settings.engine.latexdiff.sourceExternal)
        : t(($) => $.settings.engine.latexdiff.sourceBundled, { version: probe.version ?? "" }).trim();

  return (
    <section className="min-w-0 space-y-4 [overflow-wrap:anywhere]" data-testid="settings-latexdiff-section" data-settings-row="">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading>{t(($) => $.settings.engine.latexdiff.heading)}</SectionHeading>
          <Badge
            data-testid="latexdiff-probe-badge"
            variant={probe === undefined ? "secondary" : probe?.available ? "success" : "warning"}
            className="max-w-full whitespace-normal leading-snug"
            aria-live="polite"
          >
            {source}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">{t(($) => $.settings.engine.latexdiff.description)}</p>
        {probe !== undefined && !probe?.available && (
          <p className="text-xs">{probe?.message || t(($) => $.settings.engine.latexdiff.installHint)}</p>
        )}
      </div>
      <div className="grid gap-4 rounded-lg border bg-background p-3 @xl:grid-cols-2">
        <label className="min-w-0 space-y-1.5 text-xs" data-settings-row="">
          <span className="block font-medium text-foreground">
            {t(($) => $.settings.engine.latexdiff.markup.label)}
          </span>
          <select
            aria-label={t(($) => $.settings.engine.latexdiff.markup.label)}
            data-testid="latexdiff-markup-style"
            value={latexdiffMarkupStyle}
            onChange={(e) =>
              setLatexdiffMarkupStyle(e.target.value as LatexdiffMarkupStyle)
            }
            className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            <option value="UNDERLINE">
              {t(($) => $.settings.engine.latexdiff.markup.underline)}
            </option>
            <option value="CHANGEBAR">
              {t(($) => $.settings.engine.latexdiff.markup.changebar)}
            </option>
            <option value="CFONT">
              {t(($) => $.settings.engine.latexdiff.markup.cfont)}
            </option>
          </select>
          <span className="block text-[0.6875rem] text-muted-foreground">
            {t(($) => $.settings.engine.latexdiff.markup.hint)}
          </span>
        </label>

        <label className="min-w-0 space-y-1.5 text-xs" data-settings-row="">
          <span className="block font-medium text-foreground">
            {t(($) => $.settings.engine.latexdiff.math.label)}
          </span>
          <select
            aria-label={t(($) => $.settings.engine.latexdiff.math.label)}
            data-testid="latexdiff-math-markup"
            value={latexdiffMathMarkup}
            onChange={(e) =>
              setLatexdiffMathMarkup(e.target.value as LatexdiffMathMarkup)
            }
            className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            <option value="coarse">
              {t(($) => $.settings.engine.latexdiff.math.coarse)}
            </option>
            <option value="off">
              {t(($) => $.settings.engine.latexdiff.math.off)}
            </option>
            <option value="whole">
              {t(($) => $.settings.engine.latexdiff.math.whole)}
            </option>
          </select>
          <span className="block text-[0.6875rem] text-muted-foreground">
            {t(($) => $.settings.engine.latexdiff.math.hint)}
          </span>
        </label>
      </div>

      <Button
        type="button"
        variant="ghost"
        className="w-full justify-start px-1"
        aria-expanded={advanced}
        aria-controls="latexdiff-advanced"
        disabled={!!invalidExcludeToken}
        onClick={() => setAdvanced(!advanced)}
        data-settings-row=""
      >
        {advanced ? <ChevronDown /> : <ChevronRight />}
        {t(($) => $.settings.engine.latexdiff.advanced.heading)}
      </Button>
      {advanced && (
        <div id="latexdiff-advanced" className="space-y-4 rounded-lg border bg-background p-3">
          <div className="flex items-center justify-between gap-3" data-settings-row="">
            <div className="min-w-0">
              <span className="block text-xs font-medium text-foreground">
                {t(($) => $.settings.engine.latexdiff.advanced.flatten.label)}
              </span>
              <span className="block text-[0.6875rem] text-muted-foreground">
                {t(($) => $.settings.engine.latexdiff.advanced.flatten.hint)}
              </span>
            </div>
            <Switch
              aria-label={t(($) => $.settings.engine.latexdiff.advanced.flatten.label)}
              data-testid="latexdiff-flatten-switch"
              checked={latexdiffFlatten}
              onCheckedChange={setLatexdiffFlatten}
            />
          </div>

          <div className="space-y-1.5 text-xs" data-settings-row="">
            <label
              htmlFor="latexdiff-exclude-input"
              className="block font-medium text-foreground"
            >
              {t(($) => $.settings.engine.latexdiff.advanced.exclude.label)}
            </label>
            <Input
              id="latexdiff-exclude-input"
              data-testid="latexdiff-exclude-input"
              aria-label={t(($) => $.settings.engine.latexdiff.advanced.exclude.label)}
              aria-invalid={!!invalidExcludeToken}
              aria-describedby="latexdiff-exclude-hint"
              value={latexdiffExcludeTextcmd}
              onChange={(e) => setLatexdiffExcludeTextcmd(e.target.value)}
              placeholder={t(($) => $.settings.engine.latexdiff.advanced.exclude.placeholder)}
              className="h-8 font-mono text-xs"
            />
            {invalidExcludeToken ? (
              <span id="latexdiff-exclude-hint" className="block text-xs text-destructive" role="alert">
                {t(($) => $.settings.engine.latexdiff.advanced.exclude.invalid, {
                  token: invalidExcludeToken,
                })}
              </span>
            ) : (
              <span id="latexdiff-exclude-hint" className="block text-xs text-muted-foreground">
                {t(($) => $.settings.engine.latexdiff.advanced.exclude.hint)}
              </span>
            )}
          </div>
          {(probe?.latexdiffPath || probe?.perlPath) && (
            <div data-settings-row="" className="space-y-1 border-t pt-3 text-xs">
              <p className="font-medium">{t(($) => $.settings.engine.latexdiff.advanced.paths.label)}</p>
              {probe.latexdiffPath && (
                <p className="font-mono text-muted-foreground"><SettingsPath path={probe.latexdiffPath} /></p>
              )}
              {probe.perlPath && (
                <p className="font-mono text-muted-foreground"><SettingsPath path={probe.perlPath} /></p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
