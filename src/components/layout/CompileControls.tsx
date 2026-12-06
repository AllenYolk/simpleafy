import { Trans, useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ChevronDown,
  Info,
  Play,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import type { TFunction } from "i18next";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { CompileOfferButton } from "@/components/preview/CompileOfferButton";
import { useCompileStore } from "@/store/compile";
import { engineSwitchToastKey, useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { usePreviewDetachedStore } from "@/store/preview-detached";
import { effectiveMainDocMissing, useCompileTarget, type CompileTarget } from "@/lib/tex-root";
import { PROJECT_ENGINE_LABEL } from "@/components/library/project-search";
import { changeMainDocument } from "@/store/main-document";
import { useCompileRootStore } from "@/store/compile-root";
import { folderIsRestricted, useFolderAccessStore } from "@/store/folder-access";
import type { TexFlavor } from "@/lib/tauri";
import { offerTexSetupAfterSwitch } from "@/lib/latex-compile-actions";
import { recompileWithPreview } from "@/lib/compile-preview";
import { cn } from "@/lib/utils";
import { ariaKeyShortcuts } from "@/lib/keyboard";
import { useShortcutKey } from "@/store/shortcuts";
import { compileSettingsForEngine } from "@/lib/document-engine";
import { E2E_HOOKS } from "@/lib/e2e-flags";
import { useCoauthorsChangedSince } from "@/lib/live-file-mirror";
import { logError } from "@/lib/log";
import { notifyError, toast } from "@/lib/toast";
import { decodeAppError, describeError } from "@/lib/app-error";
import { Spinner } from "@/components/ui/spinner";

function texRootTooltip(
  t: TFunction<["shell"]>,
  reason: CompileTarget["reason"],
  path: string,
  file: string,
): string {
  if (reason === "format") {
    return t(($) => $.shell.compile.texRootFormat, { path, format: PROJECT_ENGINE_LABEL });
  }
  if (reason === "document") return t(($) => $.shell.compile.texRootDocument, { path });
  if (reason === "standalone") return t(($) => $.shell.compile.texRootStandalone, { path });
  if (reason === "include") return t(($) => $.shell.compile.texRootInclude, { path, file });
  return t(($) => $.shell.compile.texRootOverride, { path, file });
}

function compileBlockedReason(t: TFunction<["shell"]>, noMainDocument: boolean): string | null {
  if (noMainDocument) return t(($) => $.shell.openedFolder.noMain);
  return null;
}

function useCompileTargetNote(t: TFunction<["shell"]>): string | null {
  const [mainDoc, overriddenBy, reason] = useCompileTarget(
    (target) => [target.mainDoc, target.overriddenBy, target.reason] as const,
  );
  return overriddenBy === null ? null : texRootTooltip(t, reason, mainDoc, overriddenBy);
}

function BrokenTexRootWarning() {
  const { t } = useTranslation(["shell"]);
  const [brokenIn, brokenTarget, brokenReason] = useCompileTarget(
    (target) =>
      [
        target.brokenRoot?.declaredIn ?? null,
        target.brokenRoot?.target ?? null,
        target.brokenRoot?.reason ?? null,
      ] as const,
  );
  if (brokenIn === null) return null;
  const details = { file: brokenIn, target: brokenTarget };
  return (
    <Tooltip
      label={
        brokenReason === "not_tex"
          ? t(($) => $.shell.compile.texRootNotTex, details)
          : t(($) => $.shell.compile.texRootBroken, details)
      }
    >
      <span
        data-testid="tex-root-broken"
        className="flex max-w-40 items-center gap-1 truncate text-xs text-amber-600 dark:text-amber-400"
      >
        <AlertTriangle className="size-3.5 shrink-0" />
        <span className="truncate">{t(($) => $.shell.compile.texRootLabel)}</span>
      </span>
    </Tooltip>
  );
}

export function CompileControls({ iconOnly = false }: Readonly<{ iconOnly?: boolean }> = {}) {
  const projectId = useFilesStore((s) => s.projectId);
  const detached = usePreviewDetachedStore((s) => projectId !== null && s.projectId === projectId);
  const engine = useFilesStore((s) => s.engine);
  const engineLoaded = useFilesStore((s) => s.engineLoaded);
  const setEngine = useFilesStore((s) => s.setEngine);
  const viewMode = useSettingsStore((s) => s.viewMode);
  const stopCompile = useCompileStore((s) => s.stopCompile);
  const autoCompile = useCompileStore((s) => s.autoCompile);
  const setAutoCompile = useCompileStore((s) => s.setAutoCompile);
  const compileMode = useCompileStore((s) => s.compileMode);
  const setCompileMode = useCompileStore((s) => s.setCompileMode);
  const checkSyntaxBeforeCompile = useCompileStore(
    (s) => s.checkSyntaxBeforeCompile,
  );
  const setCheckSyntaxBeforeCompile = useCompileStore(
    (s) => s.setCheckSyntaxBeforeCompile,
  );
  const stopOnFirstError = useCompileStore((s) => s.stopOnFirstError);
  const setStopOnFirstError = useCompileStore((s) => s.setStopOnFirstError);
  const status = useCompileStore((s) => s.status);
  const compileRevision = useCompileStore(
    (s) => s.lastCompileCheckpoint?.outputRevision ?? 0,
  );
  const { t } = useTranslation(["shell"]);
  const targetNote = useCompileTargetNote(t);
  const noMainDocument = useCompileTarget(effectiveMainDocMissing);
  const followOpenFile = useCompileRootStore((s) => s.followOpenFile);
  const setFollowOpenFile = useCompileRootStore((s) => s.setFollowOpenFile);
  const systemTexLocked = useFolderAccessStore((s) => folderIsRestricted(s, projectId));
  const grantTrust = useFolderAccessStore((s) => s.grant);
  const lastCompiledAt = useCompileStore((s) => s.lastCompiledAt);
  const coauthorsChanged = useCoauthorsChangedSince(projectId, lastCompiledAt);
  const successOffer = useCompileStore((s) => s.status === "success" && s.offer?.kind === "engine-gap");
  const switchEngine: typeof setEngine = async (...selection) => {
    await setEngine(...selection);
    if (selection[0] === "latexmk") await offerTexSetupAfterSwitch();
  };
  return <>
    <BrokenTexRootWarning />
    {(viewMode === "editor" || detached || successOffer) && <CompileOfferButton placement="toolbar" />}
    <CompileControlsView
      iconOnly={iconOnly}
      targetNote={targetNote}
      blockedReason={compileBlockedReason(t, noMainDocument)}
      systemTexLocked={systemTexLocked}
      coauthorsChanged={coauthorsChanged}
      onTrustForSystemTex={() => void grantTrust("folder")}
      engine={engine}
      engineLoaded={engineLoaded}
      setEngine={switchEngine}
      stopCompile={stopCompile}
      autoCompile={autoCompile}
      setAutoCompile={setAutoCompile}
      compileMode={compileMode}
      setCompileMode={setCompileMode}
      checkSyntaxBeforeCompile={checkSyntaxBeforeCompile}
      setCheckSyntaxBeforeCompile={setCheckSyntaxBeforeCompile}
      stopOnFirstError={stopOnFirstError}
      setStopOnFirstError={setStopOnFirstError}
      followOpenFile={followOpenFile}
      setFollowOpenFile={setFollowOpenFile}
      onChangeMainDocument={() =>
        void changeMainDocument().catch((error: unknown) => notifyError("list the documents", error))
      }
      status={status}
      compileRevision={compileRevision}
      recompile={recompileWithPreview}
    />
  </>;
}

type FileState = ReturnType<typeof useFilesStore.getState>;
type CompileState = ReturnType<typeof useCompileStore.getState>;
export type CompileControlsViewProps = Pick<FileState, "engine" | "engineLoaded" | "setEngine"> &
  Pick<CompileState, "status" | "autoCompile" | "setAutoCompile" | "compileMode" | "setCompileMode" |
    "checkSyntaxBeforeCompile" | "setCheckSyntaxBeforeCompile" | "stopOnFirstError" | "setStopOnFirstError" | "stopCompile"> & {
      compileRevision: number;
      iconOnly?: boolean;
      targetNote?: string | null;
      blockedReason?: string | null;
      systemTexLocked?: boolean;
      coauthorsChanged?: boolean;
      onTrustForSystemTex?: () => void;
      recompile: (options?: { fromScratch?: boolean }) => unknown;
      followOpenFile?: boolean;
      setFollowOpenFile?: (follow: boolean) => void;
      onChangeMainDocument?: () => void;
    };

function MenuGroupLabel({ title, help }: Readonly<{ title: string; help?: string }>) {
  if (!help) return <DropdownMenuLabel>{title}</DropdownMenuLabel>;
  return (
    <DropdownMenuLabel className="flex items-center gap-1.5">
      {title}
      <Tooltip wide side="right" label={help}>
        <Info className="size-3 cursor-help text-muted-foreground/60 hover:text-muted-foreground" />
      </Tooltip>
    </DropdownMenuLabel>
  );
}

function AutoCompileMenuGroup({
  autoCompile,
  setAutoCompile,
}: Readonly<{
  autoCompile: boolean;
  setAutoCompile: (value: boolean) => void;
}>) {
  const { t } = useTranslation(["shell"]);
  return (
    <>
      <MenuGroupLabel
        title={t(($) => $.shell.compile.autoCompile.title)}
        help={t(($) => $.shell.compile.autoCompile.help)}
      />
      <DropdownMenuRadioGroup
        value={autoCompile ? "on" : "off"}
        onValueChange={(value) => setAutoCompile(value === "on")}
      >
        <DropdownMenuRadioItem value="on">
          {t(($) => $.shell.compile.autoCompile.on)}
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="off">
          {t(($) => $.shell.compile.autoCompile.off)}
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </>
  );
}

export function CompileControlsView({
  engine, engineLoaded, setEngine, recompile, stopCompile, autoCompile, setAutoCompile, compileMode, setCompileMode, checkSyntaxBeforeCompile, setCheckSyntaxBeforeCompile, stopOnFirstError, setStopOnFirstError, status, compileRevision, iconOnly = false,
  targetNote = null, blockedReason = null, systemTexLocked = false, coauthorsChanged = false, onTrustForSystemTex,
  followOpenFile = true, setFollowOpenFile, onChangeMainDocument,
}: Readonly<CompileControlsViewProps>) {
  const { t } = useTranslation(["shell", "errors"]);
  const blocked = blockedReason !== null;
  const settings = compileSettingsForEngine(engine);
  const compiling = status === "compiling";
  const hasCompileResult = status === "success" || status === "error";
  const compileLabel = hasCompileResult
    ? t(($) => $.shell.compile.recompile)
    : t(($) => $.shell.compile.compile);
  const runTooltip = t(($) => $.shell.compile.runTooltip, {
    action: compileLabel,
    engine: engine.label,
  });
  const recompileKey = useShortcutKey("recompile");
  const renderCompileIcon = () => {
    if (compiling) return <Spinner size="sm" />;
    if (hasCompileResult) return <RefreshCw className="size-3.5" />;
    return <Play className="size-3.5" />;
  };

  return (
  <ButtonGroup data-tour="project-compile" className="shrink-0">
    <Tooltip
      keys={blocked ? undefined : recompileKey}
      label={
        blockedReason ??
        (coauthorsChanged || targetNote ? (
          <>
            {coauthorsChanged && <span className="block">{t(($) => $.shell.compile.coauthorsChanged)}</span>}
            {targetNote && <span className="block">{targetNote}</span>}
            <span className="block">{runTooltip}</span>
          </>
        ) : (
          runTooltip
        ))
      }
    >
      <Button
        data-testid="compile-button"
        {...(E2E_HOOKS
          ? {
              "data-e2e-compile-status": status,
              "data-e2e-compile-revision": compileRevision,
            }
          : {})}
        variant="ghost"
        size="sm"
        className={cn(
          "rounded-md bg-primary text-white shadow-sm hover:bg-primary hover:text-white",
          "relative h-7 gap-1.5 px-2.5",
          "rounded-r-none",
          blocked && "cursor-not-allowed opacity-50",
        )}
        disabled={!blocked && (compiling || !engineLoaded)}
        aria-disabled={blocked || undefined}
        aria-keyshortcuts={ariaKeyShortcuts(recompileKey)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (blocked) return;
          void recompile();
        }}
        aria-label={compileLabel}
      >
        {renderCompileIcon()}
        {coauthorsChanged ? (
          <span
            aria-hidden
            data-testid="compile-coauthors-dot"
            className="absolute right-1 top-1 size-1.5 rounded-full bg-primary-foreground"
          />
        ) : null}
        <span data-toolbar-part="compile-label" aria-hidden={iconOnly || undefined}
          className={cn("whitespace-nowrap text-xs font-medium", iconOnly && "invisible absolute")}>{compileLabel}</span>
      </Button>
    </Tooltip>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          data-testid="compile-options-button"
          variant="ghost"
          size="sm"
          className={cn(
            "rounded-md rounded-l-none bg-primary text-white shadow-sm hover:bg-primary hover:text-white data-[state=open]:text-white",
            "h-7 border-l border-white/25 px-1.5",
          )}
          disabled={!engineLoaded}
          aria-label={t(($) => $.shell.compile.options)}
        >
          <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <AutoCompileMenuGroup autoCompile={autoCompile} setAutoCompile={setAutoCompile} />

        {setFollowOpenFile && (
          <>
            <DropdownMenuSeparator />
            <MenuGroupLabel
              title={t(($) => $.shell.compile.target.title)}
              help={t(($) => $.shell.compile.target.help)}
            />
            <DropdownMenuRadioGroup
              value={followOpenFile ? "open" : "main"}
              onValueChange={(value) => setFollowOpenFile(value === "open")}
            >
              <DropdownMenuRadioItem value="open" data-testid="compile-target-open">
                {t(($) => $.shell.compile.target.open)}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="main" data-testid="compile-target-main">
                {t(($) => $.shell.compile.target.main)}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            {onChangeMainDocument && (
              <DropdownMenuItem
                disabled={!engineLoaded}
                onSelect={onChangeMainDocument}
                data-testid="compile-change-main"
              >
                {t(($) => $.shell.compile.target.change)}
              </DropdownMenuItem>
            )}
          </>
        )}

        {settings.draftMode && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t(($) => $.shell.compile.mode.title)}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={compileMode}
              onValueChange={(value) =>
                setCompileMode(value === "fast" ? "fast" : "normal")
              }
            >
              <DropdownMenuRadioItem value="normal">
                {t(($) => $.shell.compile.mode.normal)}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="fast">
                <Trans
                  ns="shell"
                  i18nKey={($) => $.shell.compile.mode.fast}
                  components={{ note: <span className="ml-1 text-muted-foreground" /> }}
                />
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </>
        )}

        {settings.syntaxCheck && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t(($) => $.shell.compile.syntax.title)}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={checkSyntaxBeforeCompile ? "check" : "skip"}
              onValueChange={(value) =>
                setCheckSyntaxBeforeCompile(value === "check")
              }
            >
              <DropdownMenuRadioItem value="check">
                {t(($) => $.shell.compile.syntax.check)}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="skip">
                {t(($) => $.shell.compile.syntax.skip)}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </>
        )}

        {engine.source_format === "latex" && (
          <>
            <DropdownMenuSeparator />
            <MenuGroupLabel
              title={t(($) => $.shell.compile.compiler.title)}
              help={t(($) => $.shell.compile.compiler.help)}
            />
            <DropdownMenuRadioGroup
              value={
                engine.id === "latexmk"
                  ? (engine.tex_flavor ?? "auto")
                  : "tectonic"
              }
              onValueChange={(value) => {
                const current =
                  engine.id === "latexmk"
                    ? (engine.tex_flavor ?? "auto")
                    : "tectonic";
                if (value === current) return;
                // "xetex" is the stored default for the bundled Tectonic
                // engine. Everything else runs through latexmk on a system
                // TeX: "auto" picks the compiler from the source, an explicit
                // choice pins it (Overleaf's Compiler setting).
                const flavor = value === "auto" ? null : (value as TexFlavor);
                const switched =
                  value === "tectonic"
                    ? setEngine("xetex")
                    : setEngine("latexmk", flavor);
                void switched.catch((error: unknown) => {
                  void logError("switch compile engine", error);
                  const projectId = useFilesStore.getState().projectId;
                  if (!projectId) return;
                  toast.errorUnique(
                    engineSwitchToastKey(projectId),
                    decodeAppError(error)
                      ? describeError(error)
                      : t(($) => $.shell.enginePicker.switchFailed),
                  );
                });
              }}
            >
              <DropdownMenuRadioItem value="tectonic" data-testid="compiler-tectonic">
                <Trans
                  ns="shell"
                  i18nKey={($) => $.shell.compile.compiler.tectonic}
                  components={{ note: <span className="ml-1 text-muted-foreground" /> }}
                />
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="auto" data-testid="compiler-auto" disabled={systemTexLocked}>
                <Trans
                  ns="shell"
                  i18nKey={($) => $.shell.compile.compiler.auto}
                  components={{ note: <span className="ml-1 text-muted-foreground" /> }}
                />
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="pdflatex" data-testid="compiler-pdflatex" disabled={systemTexLocked}>
                <Trans
                  ns="shell"
                  i18nKey={($) => $.shell.compile.compiler.pdflatex}
                  components={{ note: <span className="ml-1 text-muted-foreground" /> }}
                />
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="xelatex" data-testid="compiler-xelatex" disabled={systemTexLocked}>
                <Trans
                  ns="shell"
                  i18nKey={($) => $.shell.compile.compiler.xelatex}
                  components={{ note: <span className="ml-1 text-muted-foreground" /> }}
                />
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="lualatex" data-testid="compiler-lualatex" disabled={systemTexLocked}>
                <Trans
                  ns="shell"
                  i18nKey={($) => $.shell.compile.compiler.lualatex}
                  components={{ note: <span className="ml-1 text-muted-foreground" /> }}
                />
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="uplatex" data-testid="compiler-uplatex" disabled={systemTexLocked}>
                <Trans
                  ns="shell"
                  i18nKey={($) => $.shell.compile.compiler.uplatex}
                  components={{ note: <span className="ml-1 text-muted-foreground" /> }}
                />
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="platex" data-testid="compiler-platex" disabled={systemTexLocked}>
                <Trans
                  ns="shell"
                  i18nKey={($) => $.shell.compile.compiler.platex}
                  components={{ note: <span className="ml-1 text-muted-foreground" /> }}
                />
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            {systemTexLocked && (
              <DropdownMenuItem
                data-testid="compiler-trust"
                className="items-start gap-2 text-xs text-muted-foreground"
                onSelect={() => onTrustForSystemTex?.()}
              >
                <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="whitespace-normal">{t(($) => $.errors.trust.system_tex)}</span>
              </DropdownMenuItem>
            )}
          </>
        )}

        {settings.stopOnFirstError && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t(($) => $.shell.compile.errors.title)}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={stopOnFirstError ? "stop" : "continue"}
              onValueChange={(value) =>
                setStopOnFirstError(value === "stop")
              }
            >
              <DropdownMenuRadioItem value="stop">
                {t(($) => $.shell.compile.errors.stop)}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="continue">
                {t(($) => $.shell.compile.errors.continue)}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </>
        )}

        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={!compiling}
          onSelect={() => void stopCompile()}
        >
          {t(($) => $.shell.compile.stop)}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={blocked || compiling || !engineLoaded}
          onSelect={() => {
            void recompile({ fromScratch: true });
          }}
        >
          {t(($) => $.shell.compile.fromScratch)}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </ButtonGroup>
  );
}
