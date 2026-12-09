import { isTauri } from "@tauri-apps/api/core";
import {
  AlertCircle,
  ChevronRight,
  Cloud,
  FolderSync,
  HardDrive,
  HardDriveUpload,
  KeyRound,
  Lock,
  RefreshCw,
  Settings2,
  Unplug,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { CloudSettingsChoiceDialog } from "@/components/cloud/CloudSettingsChoiceDialog";
import { CloudConnectPanel } from "@/components/settings/cloud/CloudConnectPanel";
import { CloudNotice } from "@/components/settings/cloud/CloudNotice";
import { CloudProjectsLedger } from "@/components/settings/cloud/CloudProjectsLedger";
import { CloudSyncControls } from "@/components/settings/cloud/CloudSyncControls";
import { S3ConnectForm } from "@/components/settings/cloud/S3ConnectForm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { describeError } from "@/lib/app-error";
import {
  CLOUD_PROGRESS_EVENT,
  type CloudProgress,
  type CloudProviderInfo,
  type CloudProviderKind,
  type CloudSpace,
} from "@/lib/cloud";
import { cloudProviderName } from "@/lib/cloud-providers";
import { formatBytes } from "@/lib/format-bytes";
import { cn } from "@/lib/utils";
import { listenHere } from "@/lib/window-events";
import { cloudErrorCode, useCloudStore } from "@/store/cloud";

function ProviderIcon({
  kind,
  className,
}: Readonly<{ kind: CloudProviderKind | null; className?: string }>) {
  if (kind === "s3") {
    return <HardDrive aria-hidden strokeWidth={1.75} className={cn("size-4 shrink-0", className)} />;
  }
  return <Cloud aria-hidden strokeWidth={1.75} className={cn("size-4 shrink-0", className)} />;
}

function useProviderInfo(kind: CloudProviderKind): CloudProviderInfo | undefined {
  return useCloudStore((s) => s.providers?.find((provider) => provider.kind === kind));
}

function QuotaStrip({
  provider,
  space,
  quotaFull,
}: Readonly<{ provider: string; space: CloudSpace | null; quotaFull: boolean }>) {
  const { t } = useTranslation(["cloud"]);
  if (!space || space.allocated <= 0) return null;
  const pct = Math.min(100, (space.used / space.allocated) * 100);
  const free = Math.max(0, space.allocated - space.used);
  return (
    <div data-testid="cloud-storage-quota" className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs tabular-nums">
        <span className="text-muted-foreground">
          {t(($) => $.cloud.storage.label, { provider })}
        </span>
        <span className="text-foreground">
          {t(($) => $.cloud.storage.used, {
            used: formatBytes(space.used),
            total: formatBytes(space.allocated),
          })}{" "}
          <span className="text-muted-foreground">
            · {t(($) => $.cloud.storage.free, { free: formatBytes(free) })}
          </span>
        </span>
      </div>
      <Progress
        value={pct}
        label={t(($) => $.cloud.storage.label, { provider })}
        className="h-1 bg-muted"
        indicatorClassName={quotaFull ? "bg-destructive" : "bg-foreground/70"}
      />
    </div>
  );
}

function ProviderOption({
  provider,
  selected,
  onChoose,
}: Readonly<{
  provider: CloudProviderInfo;
  selected: boolean;
  onChoose: (provider: CloudProviderInfo) => void;
}>) {
  const { t } = useTranslation(["cloud"]);
  const id = useId();
  const connectBusy = useCloudStore((s) => s.connectBusy);
  const starting = useCloudStore((s) => s.connectBusy && s.connectProvider === provider.kind);
  return (
    <button
      type="button"
      data-testid={`cloud-provider-option-${provider.kind}`}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-hint`}
      aria-pressed={selected}
      disabled={!provider.available || connectBusy}
      onClick={() => onChoose(provider)}
      className={cn(
        "group relative flex min-w-0 flex-col items-start gap-1.5 px-3.5 py-3 text-left transition-colors",
        "focus-visible:bg-focus focus-visible:text-focus-foreground disabled:cursor-not-allowed disabled:opacity-55",
        selected
          ? "bg-muted/35"
          : "bg-transparent hover:bg-muted/25",
      )}
    >
      {selected ? (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-0.5 bg-[var(--signal)]"
        />
      ) : null}
      <div className="flex w-full items-center justify-between gap-2">
        <span
          id={`${id}-name`}
          className="flex items-center gap-2 text-[0.8125rem] font-medium text-foreground"
        >
          <ProviderIcon
            kind={provider.kind}
            className={selected ? "text-foreground" : "text-muted-foreground"}
          />
          {cloudProviderName(provider.kind)}
        </span>
        {starting ? (
          <Spinner size="sm" />
        ) : (
          <ChevronRight
            aria-hidden
            strokeWidth={1.75}
            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          />
        )}
      </div>
      <span id={`${id}-hint`} className="block text-xs leading-relaxed text-muted-foreground">
        {provider.available
          ? t(($) => $.cloud.providerHint[provider.kind])
          : t(($) => $.cloud.unavailable)}
      </span>
    </button>
  );
}

function ConnectView() {
  const { t } = useTranslation(["cloud"]);
  const titleId = useId();
  const state = useCloudStore((s) => s.state);
  const providers = useCloudStore((s) => s.providers);
  const connectFlow = useCloudStore((s) => s.connectFlow);
  const connectError = useCloudStore((s) => s.connectError);
  const beginConnect = useCloudStore((s) => s.beginConnect);
  const cancelConnect = useCloudStore((s) => s.cancelConnect);
  const [form, setForm] = useState<CloudProviderKind | null>(null);

  const orderedProviders = [...(providers ?? [])].sort((a, b) => {
    if (a.kind === b.kind) return 0;
    return a.kind === "s3" ? -1 : 1;
  });

  const choose = (provider: CloudProviderInfo) => {
    if (provider.auth === "credentials") {
      if (connectFlow || connectError) cancelConnect();
      setForm(provider.kind);
    } else {
      setForm(null);
      void beginConnect(provider.kind);
    }
  };

  const scopeItems = [
    { icon: FolderSync, text: t(($) => $.cloud.scope.projects) },
    { icon: KeyRound, text: t(($) => $.cloud.scope.keychain) },
    { icon: Lock, text: t(($) => $.cloud.scope.singleActive) },
  ];

  return (
    <section data-testid="cloud-chooser" aria-labelledby={titleId} className="space-y-5">
      <header className="space-y-1">
        <h3 id={titleId} className="text-sm font-semibold text-foreground">
          {t(($) => $.cloud.title)}
        </h3>
        <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
          {t(($) => $.cloud.subtitle)}
        </p>
      </header>

      <fieldset className="space-y-2">
        <legend className="text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground">
          {t(($) => $.cloud.choose)}
        </legend>
        <div className="grid divide-y divide-border/70 border-y border-border/70 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          {orderedProviders.map((provider) => (
            <ProviderOption
              key={provider.kind}
              provider={provider}
              selected={
                form === provider.kind || (connectFlow !== null && provider.auth === "oauth")
              }
              onChoose={choose}
            />
          ))}
        </div>
      </fieldset>

      {connectFlow ? <CloudConnectPanel /> : null}
      {!connectFlow && form === "s3" ? (
        <S3ConnectForm
          onCancel={() => {
            cancelConnect();
            setForm(null);
          }}
        />
      ) : null}
      {!connectFlow && form !== "s3" && connectError ? (
        <CloudNotice tone="danger" icon={AlertCircle} testId="cloud-connect-error">
          {describeError(connectError)}
        </CloudNotice>
      ) : null}

      <ul
        aria-label={t(($) => $.cloud.scope.heading)}
        className="space-y-1.5 border-l-2 border-l-[var(--scope-boundary-muted)] pl-3 text-[0.6875rem] leading-relaxed text-muted-foreground"
      >
        {scopeItems.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-start gap-2">
            <Icon aria-hidden strokeWidth={1.75} className="mt-0.5 size-3.5 shrink-0" />
            <span>{text}</span>
          </li>
        ))}
      </ul>

      {state?.lastEmail ? (
        <p
          data-testid="cloud-last-connection"
          className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3 text-[0.6875rem] text-muted-foreground"
        >
          <span>{t(($) => $.cloud.lastConnection)}:</span>
          {state.lastProvider ? (
            <span className="font-medium text-foreground">
              {cloudProviderName(state.lastProvider)}
            </span>
          ) : null}
          {state.lastProvider ? <span aria-hidden>·</span> : null}
          <Tooltip label={state.lastEmail} className="min-w-0">
            <span className="truncate font-mono">{state.lastEmail}</span>
          </Tooltip>
        </p>
      ) : null}
    </section>
  );
}

function RevokedNotice({ kind }: Readonly<{ kind: CloudProviderKind }>) {
  const { t } = useTranslation(["cloud"]);
  const connectFlow = useCloudStore((s) => s.connectFlow);
  const connectBusy = useCloudStore((s) => s.connectBusy);
  const connectError = useCloudStore((s) => s.connectError);
  const beginConnect = useCloudStore((s) => s.beginConnect);
  const cancelConnect = useCloudStore((s) => s.cancelConnect);
  const credentials = useProviderInfo(kind)?.auth === "credentials";
  const [formOpen, setFormOpen] = useState(false);
  const provider = cloudProviderName(kind);

  let actions: ReactNode = null;
  if (credentials && !formOpen) {
    actions = (
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-testid="cloud-reconnect"
        onClick={() => setFormOpen(true)}
      >
        {t(($) => $.cloud.connectAgain)}
      </Button>
    );
  } else if (!credentials && !connectFlow) {
    actions = (
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-testid="cloud-reconnect"
        disabled={connectBusy}
        onClick={() => void beginConnect(kind)}
      >
        {connectBusy ? <Spinner size="sm" /> : null}
        {t(($) => $.cloud.connectAgain)}
      </Button>
    );
  }

  return (
    <div className="space-y-3">
      <CloudNotice tone="danger" icon={AlertCircle} testId="cloud-revoked" actions={actions}>
        {t(($) => $.cloud.revoked, { provider })}
      </CloudNotice>
      {connectFlow ? <CloudConnectPanel /> : null}
      {!connectFlow && formOpen && credentials ? (
        <S3ConnectForm
          onCancel={() => {
            cancelConnect();
            setFormOpen(false);
          }}
        />
      ) : null}
      {!connectFlow && !formOpen && connectError ? (
        <CloudNotice tone="danger" icon={AlertCircle} testId="cloud-connect-error">
          {describeError(connectError)}
        </CloudNotice>
      ) : null}
    </div>
  );
}

function SettingsSyncNotice({ provider }: Readonly<{ provider: string }>) {
  const { t } = useTranslation(["cloud"]);
  const choice = useCloudStore((s) => s.settingsChoice);
  const busy = useCloudStore((s) => s.settingsChoiceBusy);
  const error = useCloudStore((s) => s.settingsChoiceError);
  const problem = useCloudStore((s) => s.settingsProblem);
  const chooseSettings = useCloudStore((s) => s.chooseSettings);

  const failure = error ? (
    <CloudNotice tone="danger" icon={AlertCircle}>
      {describeError(error)}
    </CloudNotice>
  ) : null;

  if (choice?.deferred) {
    return (
      <div className="space-y-2">
        <CloudNotice
          tone="signal"
          icon={Settings2}
          testId="cloud-settings-waiting"
          actions={
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                data-testid="cloud-settings-waiting-local"
                onClick={() => void chooseSettings("local")}
              >
                {t(($) => $.cloud.choice.keepLocal)}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                data-testid="cloud-settings-waiting-cloud"
                onClick={() => void chooseSettings("cloud")}
              >
                {busy ? <Spinner size="sm" /> : null}
                {t(($) => $.cloud.choice.useCloud, { provider })}
              </Button>
            </>
          }
        >
          <span className="block font-medium text-foreground">
            {t(($) => $.cloud.choice.title, { provider })}
          </span>
          <span className="block text-muted-foreground">
            {t(($) => $.cloud.choice.description, { provider })}
          </span>
        </CloudNotice>
        {failure}
      </div>
    );
  }

  if (!problem) return null;
  const unreadable = cloudErrorCode(problem) === "cloud.remote_unreadable";
  return (
    <div className="space-y-2">
      <CloudNotice
        tone="danger"
        icon={Settings2}
        testId="cloud-settings-problem"
        actions={
          unreadable ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              data-testid="cloud-settings-use-local"
              onClick={() => void chooseSettings("local")}
            >
              {busy ? <Spinner size="sm" /> : null}
              {t(($) => $.cloud.useLocalSettings)}
            </Button>
          ) : null
        }
      >
        {unreadable ? t(($) => $.cloud.settingsUnreadable, { provider }) : describeError(problem)}
      </CloudNotice>
      {failure}
    </div>
  );
}

function ConnectedView({ kind }: Readonly<{ kind: CloudProviderKind }>) {
  const { t } = useTranslation(["cloud"]);
  const titleId = useId();
  const state = useCloudStore((s) => s.state);
  const status = useCloudStore((s) => s.status);
  const space = useCloudStore((s) => s.space);
  const syncing = useCloudStore((s) => s.syncing);
  const disconnecting = useCloudStore((s) => s.disconnecting);
  const syncNow = useCloudStore((s) => s.syncNow);
  const disconnect = useCloudStore((s) => s.disconnect);
  const watchDetails = useCloudStore((s) => s.watchDetails);
  const quotaSupported = useProviderInfo(kind)?.quota ?? false;
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const isConnected = status === "connected";
  useEffect(() => {
    if (!isConnected) return;
    return watchDetails();
  }, [isConnected, watchDetails]);

  if (!state) return null;
  const provider = cloudProviderName(kind);
  const revoked = status === "revoked";
  const quotaFull = quotaSupported && !revoked && state.quotaFull;
  const accountLabel = state.email ?? state.displayName ?? state.lastEmail;

  return (
    <section
      data-testid={`cloud-provider-${kind}`}
      aria-labelledby={titleId}
      className="space-y-5"
    >
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <ProviderIcon kind={kind} className="mt-0.5 text-foreground" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 id={titleId} className="text-sm font-semibold text-foreground">
                  {provider}
                </h3>
                {revoked ? (
                  <Badge variant="destructive" size="sm">
                    {t(($) => $.cloud.badge.revoked)}
                  </Badge>
                ) : quotaFull ? (
                  <Badge variant="destructive" size="sm">
                    {t(($) => $.cloud.badge.full, { provider })}
                  </Badge>
                ) : (
                  <Badge variant="quiet" size="sm">
                    {t(($) => $.cloud.badge.connected)}
                  </Badge>
                )}
              </div>
              {accountLabel ? (
                <p
                  data-testid="cloud-account-email"
                  className="mt-0.5 truncate font-mono text-xs text-muted-foreground"
                >
                  <Tooltip label={accountLabel} className="inline">
                    {accountLabel}
                  </Tooltip>
                </p>
              ) : null}
              <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                {t(($) => $.cloud.singleActiveHint)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              data-testid="cloud-sync-now"
              disabled={syncing || !state.enabled || !isConnected}
              onClick={() => void syncNow(true)}
            >
              {syncing ? (
                <Spinner size="sm" />
              ) : (
                <RefreshCw aria-hidden strokeWidth={1.75} className="size-3.5" />
              )}
              {t(($) => $.cloud.projects.syncNow)}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="cloud-disconnect"
              disabled={disconnecting}
              onClick={() => setConfirmDisconnect(true)}
              className="hover:border-destructive/40 hover:bg-destructive/5 hover:text-destructive focus-visible:bg-focus focus-visible:text-focus-foreground"
            >
              {disconnecting ? (
                <Spinner size="sm" />
              ) : (
                <Unplug aria-hidden strokeWidth={1.75} className="size-3.5" />
              )}
              {t(($) => $.cloud.disconnect)}
            </Button>
          </div>
        </div>

        {isConnected && quotaSupported ? (
          <QuotaStrip provider={provider} space={space} quotaFull={quotaFull} />
        ) : null}
      </header>

      {revoked ? <RevokedNotice kind={kind} /> : null}
      {quotaFull ? (
        <CloudNotice tone="danger" icon={HardDriveUpload} testId="cloud-quota-full">
          {t(($) => $.cloud.quotaFull, { provider })}
        </CloudNotice>
      ) : null}
      {revoked ? null : <SettingsSyncNotice provider={provider} />}

      <CloudSyncControls />
      <CloudProjectsLedger />

      <ConfirmationDialog
        open={confirmDisconnect}
        destructive
        title={t(($) => $.cloud.confirm.disconnectTitle, { provider })}
        description={t(($) => $.cloud.confirm.disconnectDescription, { provider })}
        confirmLabel={t(($) => $.cloud.confirm.disconnectAction)}
        onConfirm={() => {
          setConfirmDisconnect(false);
          void disconnect();
        }}
        onCancel={() => setConfirmDisconnect(false)}
      />
    </section>
  );
}

export function CloudSyncSection() {
  const { t } = useTranslation(["cloud"]);
  const status = useCloudStore((s) => s.status);
  const state = useCloudStore((s) => s.state);
  const loadError = useCloudStore((s) => s.loadError);
  const providers = useCloudStore((s) => s.providers);
  const providersError = useCloudStore((s) => s.providersError);
  const refresh = useCloudStore((s) => s.refresh);
  const loadProviders = useCloudStore((s) => s.loadProviders);
  const noteProgress = useCloudStore((s) => s.noteProgress);

  useEffect(() => {
    void refresh();
    void loadProviders();
  }, [refresh, loadProviders]);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void listenHere<CloudProgress>(CLOUD_PROGRESS_EVENT, (event) => {
      if (active) noteProgress(event.payload);
    }).then((stop) => {
      if (active) unlisten = stop;
      else stop();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [noteProgress]);

  if (!state || !providers) {
    if (loadError || providersError) {
      return (
        <div data-testid="cloud-load-error" className="space-y-3 py-2">
          <CloudNotice tone="danger" icon={AlertCircle}>
            {t(($) => $.cloud.loadFailed)}
          </CloudNotice>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void refresh();
              void loadProviders();
            }}
          >
            {t(($) => $.cloud.tryAgain)}
          </Button>
        </div>
      );
    }
    return (
      <div
        data-testid="cloud-loading"
        className="flex items-center gap-2 py-4 text-xs text-muted-foreground"
      >
        <Spinner size="sm" />
        {t(($) => $.cloud.loading)}
      </div>
    );
  }

  return (
    <div data-testid="cloud-sync-section">
      {status === "connected" || status === "revoked" ? (
        <ConnectedView kind={state.provider ?? "dropbox"} />
      ) : (
        <ConnectView />
      )}
      <CloudSettingsChoiceDialog />
    </div>
  );
}
