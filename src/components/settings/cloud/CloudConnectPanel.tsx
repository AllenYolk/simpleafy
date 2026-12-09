import { open } from "@tauri-apps/plugin-shell";
import { AlertCircle, ChevronRight, ExternalLink } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CloudNotice } from "@/components/settings/cloud/CloudNotice";
import { Button } from "@/components/ui/button";
import { Input, LITERAL_INPUT } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { describeError } from "@/lib/app-error";
import { logError } from "@/lib/log";
import { cn } from "@/lib/utils";
import { useCloudProviderName, useCloudStore } from "@/store/cloud";

async function reopenSignIn(url: string) {
  try {
    await open(url);
  } catch (error) {
    void logError("cloud open sign-in", error);
  }
}

export function CloudConnectPanel() {
  const { t } = useTranslation(["common", "cloud"]);
  const flow = useCloudStore((s) => s.connectFlow);
  const kind = useCloudStore((s) => s.connectProvider);
  const pasteCode = useCloudStore(
    (s) => s.providers?.find((provider) => provider.kind === s.connectProvider)?.pasteCode ?? false,
  );
  const provider = useCloudProviderName();
  const connectBusy = useCloudStore((s) => s.connectBusy);
  const pasteBusy = useCloudStore((s) => s.pasteBusy);
  const connectError = useCloudStore((s) => s.connectError);
  const beginConnect = useCloudStore((s) => s.beginConnect);
  const submitPasteCode = useCloudStore((s) => s.submitPasteCode);
  const cancelConnect = useCloudStore((s) => s.cancelConnect);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [code, setCode] = useState("");

  if (!flow || !kind) return null;

  const pasteReady = flow.paste;
  const showPaste = pasteOpen || flow.paste;

  const togglePaste = () => {
    const next = !showPaste;
    setPasteOpen(next);
    if (next && !flow.paste && !connectBusy) void beginConnect(kind, true);
  };

  const submit = () => {
    if (!pasteReady || pasteBusy || !code.trim()) return;
    void submitPasteCode(code);
  };

  return (
    <div
      data-testid="cloud-connect-panel"
      className="space-y-3 pt-1"
    >
      <div>
        <p className="text-sm font-medium text-foreground">
          {t(($) => $.cloud.finishInBrowser)}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Spinner size="sm" />
          {t(($) => $.cloud.waiting, { provider })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void reopenSignIn(flow.authUrl)}
        >
          <ExternalLink aria-hidden strokeWidth={1.75} className="size-3.5" />
          {t(($) => $.cloud.browserDidntOpen)}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={cancelConnect}>
          {t(($) => $.common.actions.cancel)}
        </Button>
      </div>
      {pasteCode || flow.paste ? (
        <div className="border-t border-border/60 pt-3">
          <button
            type="button"
            aria-expanded={showPaste}
            data-testid="cloud-paste-toggle"
            onClick={togglePaste}
            className="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:bg-focus focus-visible:text-focus-foreground"
          >
            <ChevronRight
              aria-hidden
              strokeWidth={1.75}
              className={cn(
                "size-3.5 shrink-0 motion-safe:transition-transform",
                showPaste && "rotate-90",
              )}
            />
            {t(($) => $.cloud.pasteInstead)}
          </button>
          {showPaste ? (
            <div className="mt-2.5 space-y-2 pl-5">
              {pasteReady ? (
                <p className="text-xs text-muted-foreground">
                  {t(($) => $.cloud.pasteHint, { provider })}
                </p>
              ) : (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Spinner size="sm" />
                  {t(($) => $.cloud.pastePreparing)}
                </p>
              )}
              <label
                className="block text-xs font-medium text-foreground"
                htmlFor="cloud-paste-input"
              >
                {t(($) => $.cloud.codeLabel)}
              </label>
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  submit();
                }}
              >
                <Input
                  {...LITERAL_INPUT}
                  id="cloud-paste-input"
                  value={code}
                  disabled={!pasteReady}
                  onChange={(event) => setCode(event.target.value)}
                  autoComplete="off"
                  className="h-8 max-w-sm"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={!pasteReady || pasteBusy || !code.trim()}
                  data-testid="cloud-paste-submit"
                >
                  {pasteBusy ? <Spinner size="sm" /> : null}
                  {t(($) => $.cloud.connect)}
                </Button>
              </form>
            </div>
          ) : null}
        </div>
      ) : null}
      {connectError ? (
        <CloudNotice tone="danger" icon={AlertCircle} testId="cloud-connect-error">
          {describeError(connectError)}
        </CloudNotice>
      ) : null}
    </div>
  );
}
