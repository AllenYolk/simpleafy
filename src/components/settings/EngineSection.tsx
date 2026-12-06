import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Cpu, Download, FolderOpen, HardDrive, Info, Trash2 } from "lucide-react";
import { installPhaseLabel, useEngineStore } from "@/store/engine";
import {
  sectionDiffersFromDefaults,
  useSettingsStore,
  type DefaultLatexEngine,
} from "@/store/settings";
import { TexPackagesSection } from "./TexPackagesSection";
import {
  hasPandoc,
  setCustomTexFolder,
  setTexDistribution,
  texDistributions,
  type TexDistribution,
} from "@/lib/tauri";
import { notifyError } from "@/lib/toast";
import { pickOpenPath } from "@/lib/native-file-dialog";
import { useDisplayPath } from "@/lib/display-path";
import { SettingsPath } from "@/components/settings/SettingsPath";
import { ensurePandoc } from "@/features/pandoc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isTauri } from "@tauri-apps/api/core";
import { Tooltip } from "@/components/ui/tooltip";
import { ResetToDefaults } from "@/components/settings/ResetToDefaults";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { i18n } from "@/i18n";
import { formatList, formatNumber } from "@/lib/intl";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";
import { SectionHeading } from "@/components/ui/section-heading";
import { CheckBadge } from "@/components/ui/check-badge";
import { useSettingsTab } from "@/components/settings/use-settings-tab";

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

function MarkdownEngineTab() {
  const { t } = useTranslation(["common", "settings"]);
  const [pandoc, setPandoc] = useState<"checking" | "ready" | "missing" | "installing">("checking");
  const refresh = useCallback(async () => {
    try {
      setPandoc((await hasPandoc()) ? "ready" : "missing");
    } catch {
      setPandoc("missing");
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const install = async () => {
    setPandoc("installing");
    const ok = await ensurePandoc({ notify: true });
    setPandoc(ok ? "ready" : "missing");
  };
  return (
    <>
      <div className="flex items-center gap-1.5">
        <SectionHeading>
          {t(($) => $.settings.engine.markdown.heading)}
        </SectionHeading>
        <Tooltip
          wide
          side="right"
          label={t(($) => $.settings.engine.markdown.tooltip)}
        >
          <Info className="size-3.5 cursor-help text-muted-foreground/60 hover:text-muted-foreground" />
        </Tooltip>
      </div>
      <div
        className={cn(
          "rounded-lg border p-3",
          pandoc === "ready" && "border-primary",
        )}
        data-testid="markdown-engine-pandoc"
      >
        <div className="flex items-center gap-2">
          <Cpu className="size-4 text-muted-foreground" />
          <span className="text-sm">{"pandoc"}</span>
          {pandoc === "ready" && <CheckBadge tone="success" />}
          {pandoc === "missing" && (
            <Button type="button" size="sm" variant="outline" className="ml-auto h-7" onClick={() => void install()}>
              {t(($) => $.settings.engine.markdown.repair)}
            </Button>
          )}
          {pandoc === "installing" && (
            <span className="ml-auto text-xs text-muted-foreground">
              {t(($) => $.settings.engine.markdown.downloading)}
            </span>
          )}
        </div>
        <p className="mt-1 text-[0.6875rem] text-muted-foreground">
          {pandoc === "checking" && t(($) => $.settings.engine.markdown.status.checking)}
          {pandoc === "ready" && t(($) => $.settings.engine.markdown.status.ready)}
          {pandoc === "missing" && t(($) => $.settings.engine.markdown.status.missing)}
          {pandoc === "installing" && t(($) => $.settings.engine.markdown.status.installing)}
        </p>
      </div>
      <div className="rounded-lg border border-primary p-3">
        <div className="flex items-center gap-2">
          <Cpu className="size-4 text-muted-foreground" />
          <span className="text-sm">{t(($) => $.settings.engine.choices.tectonic.name)}</span>
          <CheckBadge />
        </div>
        <p className="mt-1 text-[0.6875rem] text-muted-foreground">
          {t(($) => $.settings.engine.markdown.tectonicDetail)}
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(($) => $.settings.engine.markdown.note)}
      </p>
    </>
  );
}

const ENGINE_TABS = ["latex", "markdown", "quarto", "calepin"] as const;

type EngineTab = (typeof ENGINE_TABS)[number];

function engineTabForTarget(target: string | null): EngineTab | null {
  return notebookToolForSettingsTarget(target);
}

export function EngineSection() {
  const { t } = useTranslation(["common", "settings"]);
  const displayPath = useDisplayPath();
  const { info, installing, progress, refresh, refreshPackages, install, cancelInstall, remove } =
    useEngineStore();
  const cancellingInstall = useEngineStore((s) => s.cancellingInstall);
  const defaultLatexEngine = useSettingsStore((s) => s.defaultLatexEngine);
  const setDefaultLatexEngine = useSettingsStore((s) => s.setDefaultLatexEngine);
  const resetEnginePreferences = useSettingsStore((s) => s.resetEnginePreferences);
  const engineChanged = useSettingsStore((s) => sectionDiffersFromDefaults("engine", s));
  const installPhase = useEngineStore((s) => s.installPhase);
  const partialDownloadBytes = useEngineStore((s) => s.partialDownloadBytes);
  const [distros, setDistros] = useState<TexDistribution[]>([]);
  const scrollTarget = useSettingsStore((s) => s.settingsScrollTarget);
  const setScrollTarget = useSettingsStore((s) => s.setSettingsScrollTarget);
  const [tab, setTab] = useSettingsTab("engine", () => engineTabForTarget(scrollTarget) ?? "latex", ENGINE_TABS);
  useEffect(() => {
    const target = engineTabForTarget(scrollTarget);
    if (!target) return;
    setTab(target);
    setScrollTarget(null);
  }, [scrollTarget, setScrollTarget, setTab]);

  useEffect(() => {
    void refresh().then(() => refreshPackages());
  }, [refresh, refreshPackages]);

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
    <Tabs
      value={tab}
      onValueChange={setTab}
      className="flex flex-col gap-5"
    >
      <TabsList scrollable aria-label={t(($) => $.settings.engine.sectionName)} className="self-start">
        <TabsTrigger value="latex" data-testid="engines-tab-latex">LaTeX</TabsTrigger>
        <TabsTrigger value="markdown" data-testid="engines-tab-markdown">Markdown</TabsTrigger>
        <TabsTrigger value="quarto" data-testid="engines-tab-quarto">{NOTEBOOK_TOOL_LABELS.quarto}</TabsTrigger>
        <TabsTrigger value="calepin" data-testid="engines-tab-calepin">{NOTEBOOK_TOOL_LABELS.calepin}</TabsTrigger>
      </TabsList>

      <TabsContent value="markdown" className="flex flex-col gap-5">
        <MarkdownEngineTab />
      </TabsContent>

      <TabsContent value="quarto" className="flex flex-col gap-5">
        <NotebookEngineTab tool="quarto" />
      </TabsContent>

      <TabsContent value="calepin" className="flex flex-col gap-5">
        <NotebookEngineTab tool="calepin" />
      </TabsContent>

      <TabsContent value="latex" className="flex flex-col gap-5">
      <div className="flex items-center gap-1.5">
        <SectionHeading>
          {t(($) => $.settings.engine.defaultEngine.heading)}
        </SectionHeading>
        <Tooltip
          wide
          side="right"
          label={t(($) => $.settings.engine.defaultEngine.tooltip)}
        >
          <Info className="size-3.5 cursor-help text-muted-foreground/60 hover:text-muted-foreground" />
        </Tooltip>
      </div>

      <div className="flex flex-col gap-2">
        {ENGINE_CHOICES.map((choiceId) => {
          const selected = defaultLatexEngine === choiceId;
          const missing = choiceId === "latexmk" && !info?.latexmk && !info?.phitex;
          const needsPerl =
            choiceId === "latexmk" && info?.latexmk_blocker?.code === "tex.latexmk_needs_perl";
          return (
            <button
              key={choiceId}
              type="button"
              onClick={() => setDefaultLatexEngine(choiceId)}
              className={cn(
                "rounded-lg border p-3 text-left transition-colors hover:bg-accent/50",
                selected && "border-primary",
              )}
            >
              <div className="flex items-center gap-2">
                <Cpu className="size-4 text-muted-foreground" />
                <span className="text-sm">{t(($) => $.settings.engine.choices[choiceId].name)}</span>
                {selected && <CheckBadge />}
                {(missing || needsPerl) && (
                  <Badge variant="warning" size="sm" className="ml-auto gap-1">
                    <AlertTriangle className="size-2.5" />{" "}
                    {needsPerl
                      ? t(($) => $.settings.engine.latexmkNeedsPerl)
                      : t(($) => $.settings.engine.latexmkMissing)}
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                {t(($) => $.settings.engine.choices[choiceId].detail)}
              </p>
              {choiceId === "latexmk" && info?.latexmk && (
                <p className="mt-1 truncate font-mono text-[0.625rem] text-muted-foreground/70"><SettingsPath focusable={false} path={info.latexmk} /></p>
              )}
            </button>
          );
        })}
      </div>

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
                {distro.kind === "oleafly-tinytex" && info?.tinytex_outdated && (
                  <button
                    type="button"
                    onClick={() => void install()}
                    disabled={installing}
                    className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-[0.6875rem] hover:bg-accent disabled:opacity-60"
                  >
                    <Download className="size-3" /> {t(($) => $.settings.engine.tinytex.update)}
                  </button>
                )}
                {distro.kind === "oleafly-tinytex" && canCancelInstall && cancelInstallButton()}
                {distro.kind === "oleafly-tinytex" && (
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
        {!distros.some((d) => d.kind === "oleafly-tinytex") && (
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
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs text-white hover:opacity-90 disabled:opacity-60"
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

      <TexPackagesSection />
      </TabsContent>
      <ResetToDefaults
        sectionName={t(($) => $.settings.engine.sectionName)}
        onReset={resetEnginePreferences}
        changed={engineChanged}
      />
    </Tabs>
  );
}
