import { Check, Pencil, X } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsSwitchIndicator } from "@/components/settings/SettingsToggleRow";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { useDismiss } from "@/components/ui/use-dismiss";
import { useInitialFocus } from "@/components/ui/use-initial-focus";
import { describeError } from "@/lib/app-error";
import { cn } from "@/lib/utils";
import { useCloudProviderName, useCloudStore } from "@/store/cloud";

function LedgerToggleRow({
  label,
  description,
  checked,
  disabled = false,
  testId,
  onChange,
}: Readonly<{
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  testId: string;
  onChange: (value: boolean) => void;
}>) {
  return (
    <div
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      aria-label={label}
      tabIndex={disabled ? -1 : 0}
      data-testid={testId}
      onClick={disabled ? undefined : () => onChange(!checked)}
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (!event.repeat) onChange(!checked);
        }
      }}
      className={cn(
        "-mx-2 flex items-center justify-between gap-4 rounded-sm px-2 py-2.5 transition-colors",
        disabled
          ? "cursor-not-allowed opacity-55"
          : "cursor-pointer hover:bg-muted/35 focus-visible:bg-focus focus-visible:text-focus-foreground",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="text-[0.8125rem] font-medium text-foreground">{label}</div>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <SettingsSwitchIndicator checked={checked} />
    </div>
  );
}

function ComputerNameRow({ deviceName }: Readonly<{ deviceName: string }>) {
  const { t } = useTranslation(["common", "cloud"]);
  const setDeviceName = useCloudStore((s) => s.setDeviceName);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const editRef = useRef<HTMLSpanElement>(null);
  const inputRef = useInitialFocus<HTMLInputElement>(editing);

  const cancel = () => {
    setEditing(false);
    setError(null);
  };

  useDismiss(editing && !saving, [editRef], cancel, { pointerEvent: "mousedown" });

  const save = async () => {
    if (saving) return;
    const next = draft.trim();
    if (next === deviceName) {
      cancel();
      return;
    }
    setSaving(true);
    const failure = await setDeviceName(next);
    setSaving(false);
    if (failure) {
      setError(failure);
      return;
    }
    setEditing(false);
  };

  return (
    <div
      data-testid="cloud-computer-name"
      className="flex flex-wrap items-center justify-between gap-4 py-2.5"
    >
      <div className="min-w-0 flex-1">
        <div className="text-[0.8125rem] font-medium text-foreground">
          {t(($) => $.cloud.computer.label)}
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          {t(($) => $.cloud.computer.description)}
        </p>
        {error ? (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {describeError(error)}
          </p>
        ) : null}
      </div>
      {editing ? (
        <span ref={editRef} data-modal-escape-inner className="flex shrink-0 items-center gap-1">
          <Input
            ref={inputRef}
            aria-label={t(($) => $.cloud.computer.inputLabel)}
            value={draft}
            maxLength={32}
            autoComplete="off"
            spellCheck={false}
            disabled={saving}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void save();
              } else if (event.key === "Escape") {
                event.preventDefault();
                cancel();
              }
            }}
            className="h-7 w-44 px-2 text-xs"
          />
          <Tooltip label={t(($) => $.common.actions.save)}>
            <button
              type="button"
              data-testid="cloud-computer-save"
              aria-label={t(($) => $.common.actions.save)}
              disabled={saving}
              onClick={() => void save()}
              className="flex size-7 items-center justify-center rounded-sm text-foreground hover:bg-accent focus-visible:bg-focus focus-visible:text-focus-foreground"
            >
              {saving ? (
                <Spinner size="sm" />
              ) : (
                <Check aria-hidden strokeWidth={1.75} className="size-3.5" />
              )}
            </button>
          </Tooltip>
          <Tooltip label={t(($) => $.common.actions.cancel)}>
            <button
              type="button"
              aria-label={t(($) => $.common.actions.cancel)}
              disabled={saving}
              onClick={cancel}
              className="flex size-7 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
            >
              <X aria-hidden strokeWidth={1.75} className="size-3.5" />
            </button>
          </Tooltip>
        </span>
      ) : (
        <Tooltip label={t(($) => $.common.actions.rename)}>
          <button
            type="button"
            data-testid="cloud-computer-rename"
            aria-label={`${t(($) => $.common.actions.rename)}: ${deviceName}`}
            onClick={() => {
              setDraft(deviceName);
              setError(null);
              setEditing(true);
            }}
            className="inline-flex min-w-0 max-w-52 shrink-0 items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 focus-visible:bg-focus focus-visible:text-focus-foreground"
          >
            <span className="min-w-0 truncate font-mono">{deviceName}</span>
            <Pencil aria-hidden strokeWidth={1.75} className="size-3 shrink-0 text-muted-foreground" />
          </button>
        </Tooltip>
      )}
    </div>
  );
}

export function CloudSyncControls() {
  const { t } = useTranslation(["cloud"]);
  const state = useCloudStore((s) => s.state);
  const setEnabled = useCloudStore((s) => s.setEnabled);
  const autoSync = useCloudStore((s) => s.autoSync);
  const setAutoSync = useCloudStore((s) => s.setAutoSync);
  const provider = useCloudProviderName();

  if (!state) return null;

  return (
    <section aria-label={t(($) => $.cloud.controls.heading)} className="divide-y divide-border/60 border-y border-border/70">
      <LedgerToggleRow
        testId="cloud-sync-enabled"
        label={t(($) => $.cloud.syncOnThisComputer)}
        description={t(($) => $.cloud.syncOnHelp, { provider })}
        checked={state.enabled}
        onChange={(on) => void setEnabled(on)}
      />
      <LedgerToggleRow
        testId="cloud-sync-auto"
        label={t(($) => $.cloud.auto.label)}
        description={t(($) => $.cloud.auto.description)}
        checked={autoSync}
        disabled={!state.enabled}
        onChange={setAutoSync}
      />
      <ComputerNameRow deviceName={state.deviceName} />
    </section>
  );
}
