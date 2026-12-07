import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { GitBranch, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, LITERAL_INPUT } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import {
  gitPreparePublish,
  gitPublishPreflight,
  gitPush,
  gitSetRemote,
  type GitPublishPreflight,
} from "@/lib/tauri";
import { hasRemotePassword, hostLabel, isAllowedRemoteUrl } from "@/lib/forge";
import { describeError } from "@/lib/app-error";
import { formatNameList, formatNumber } from "@/lib/intl";
import { cn } from "@/lib/utils";
import { ModalShell } from "@/components/ui/modal-shell";
import { toast } from "@/lib/toast";
import { Spinner } from "@/components/ui/spinner";

type PublishActionToken = {
  projectId: string;
  session: number;
  request: number;
};

type SecretsPrompt = {
  replace: boolean;
  remoteUrl: string | null;
  host: string;
  files: string[];
};

function needsApproval(preflight: GitPublishPreflight, approved: string[]): boolean {
  return preflight.trackedSecretFiles.some((file) => !approved.includes(file));
}

function linkRemote(projectId: string, url: string) {
  return gitSetRemote(projectId, url);
}

function replaceRemote(projectId: string, url: string) {
  return gitSetRemote(projectId, url, { replace: true });
}

export function PublishDialog({
  open,
  onClose,
  projectId,
  currentRemote = null,
  onPublished,
}: Readonly<{
  open: boolean;
  onClose: () => void;
  projectId: string | null;
  currentRemote?: string | null;
  onPublished: (remoteUrl: string) => void;
}>) {
  const { t } = useTranslation(["common", "library", "errors"]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [urlInput, setUrlInput] = useState("");
  const [replaceRemotePrompt, setReplaceRemotePrompt] = useState(false);
  const [secretsPrompt, setSecretsPrompt] = useState<SecretsPrompt | null>(null);
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const sessionRequest = useRef(0);
  const actionRequest = useRef(0);
  const closeTimer = useRef<number | null>(null);
  const renderedIdentity = useRef({ open, projectId });
  const renderIdentityChanged =
    renderedIdentity.current.open !== open ||
    renderedIdentity.current.projectId !== projectId;

  const isCurrentSession = useCallback(
    (targetProjectId: string, session: number) =>
      session === sessionRequest.current &&
      renderedIdentity.current.open &&
      renderedIdentity.current.projectId === targetProjectId,
    [],
  );

  const beginAction = useCallback(
    (targetProjectId: string): PublishActionToken | null => {
      if (renderIdentityChanged) return null;
      return {
        projectId: targetProjectId,
        session: sessionRequest.current,
        request: ++actionRequest.current,
      };
    },
    [renderIdentityChanged],
  );

  const isCurrentAction = useCallback(
    (token: PublishActionToken) =>
      token.request === actionRequest.current &&
      isCurrentSession(token.projectId, token.session),
    [isCurrentSession],
  );

  useLayoutEffect(() => {
    renderedIdentity.current = { open, projectId };
    sessionRequest.current += 1;
    actionRequest.current += 1;
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setBusy(false);
    setMsg(null);
    setUrlInput("");
    setReplaceRemotePrompt(false);
    setSecretsPrompt(null);
    setLeftOut([]);
    return () => {
      sessionRequest.current += 1;
      actionRequest.current += 1;
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
    };
  }, [open, projectId]);

  if (!open) return null;

  const isSameProject = (token: PublishActionToken) => renderedIdentity.current.projectId === token.projectId;

  const note = (token: PublishActionToken, ok: boolean, text: string) => {
    if (isCurrentAction(token)) setMsg({ ok, text });
    else if (isSameProject(token)) (ok ? toast.success : toast.error)(text);
  };

  const reportLinked = (token: PublishActionToken, remoteUrl: string | null) => {
    if (remoteUrl && isSameProject(token)) onPublished(remoteUrl);
  };

  const scheduleClose = (token: PublishActionToken) => {
    if (!isCurrentAction(token)) return;
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      if (isCurrentAction(token)) onClose();
    }, 900);
  };

  const fileList = (files: string[]) =>
    formatNameList(files, (shown, rest) =>
      t(($) => $.library.github.moreFiles, {
        files: shown,
        more: formatNumber(rest),
        count: rest,
      }),
    );

  const stopsForSecrets = async (
    token: PublishActionToken,
    prompt: Omit<SecretsPrompt, "files">,
    approved: string[],
  ) => {
    const preflight = await gitPublishPreflight(token.projectId);
    if (!isCurrentAction(token)) return true;
    if (!needsApproval(preflight, approved)) return false;
    setMsg(null);
    setSecretsPrompt({ ...prompt, files: preflight.trackedSecretFiles });
    return true;
  };

  const commitAndLink = async (
    token: PublishActionToken,
    remoteUrl: string,
    replace: boolean,
    approved: string[],
    onLinked: (remoteUrl: string) => void,
  ) => {
    const prepared = await gitPreparePublish(token.projectId, "Initial commit", {
      allowTrackedSecrets: approved,
    });
    if (isCurrentAction(token)) setLeftOut(prepared.leftOut);
    await (replace ? replaceRemote : linkRemote)(token.projectId, remoteUrl);
    onLinked(remoteUrl);
    if (prepared.hasCommit) return prepared.leftOut;
    note(token, false, t(($) => $.library.github.nothingToPublish));
    return null;
  };

  const finishPublish = (token: PublishActionToken, text: string, skipped: string[]) => {
    note(token, true, text);
    if (isCurrentAction(token) && skipped.length === 0) scheduleClose(token);
  };

  const linkAndPush = async (
    remoteUrl: string,
    replace = false,
    approved: string[] = [],
  ) => {
    if (!projectId || !remoteUrl) return;
    if (currentRemote && currentRemote !== remoteUrl && !replace) {
      setMsg(null);
      setReplaceRemotePrompt(true);
      return;
    }
    setReplaceRemotePrompt(false);
    const action = beginAction(projectId);
    if (!action || !isCurrentAction(action)) return;
    setSecretsPrompt(null);
    setLeftOut([]);
    let linked: string | null = null;
    setBusy(true);
    try {
      const prompt = { replace, remoteUrl, host: hostLabel(remoteUrl) };
      if (await stopsForSecrets(action, prompt, approved)) return;
      const skipped = await commitAndLink(action, remoteUrl, replace, approved, (url) => {
        linked = url;
      });
      if (!skipped) return;
      try {
        await gitPush(action.projectId);
      } catch (error) {
        note(
          action,
          false,
          t(($) => $.library.github.pushNeedsPull, {
            remote: remoteUrl,
            detail: describeError(error),
          }),
        );
        return;
      }
      finishPublish(action, t(($) => $.library.github.linked, { remote: remoteUrl }), skipped);
    } catch (error) {
      note(action, false, describeError(error));
    } finally {
      if (isCurrentAction(action)) setBusy(false);
      reportLinked(action, linked);
    }
  };

  const visibleBusy = renderIdentityChanged ? false : busy;
  const visibleMessage = renderIdentityChanged ? null : msg;
  const visibleSecretsPrompt = renderIdentityChanged ? null : secretsPrompt;
  const visibleLeftOut = renderIdentityChanged ? [] : leftOut;
  const typedUrl = urlInput.trim();
  const typedPassword = hasRemotePassword(typedUrl);

  return (
    <ModalShell
      open
      onClose={onClose}
      closeLabel={t(($) => $.library.github.closeDialog)}
      portal
      labelledBy="publish-dialog-title"
      className="flex h-[min(560px,88vh)] w-[min(620px,94vw)] flex-col overflow-hidden"
    >
      <div className="flex h-12 shrink-0 items-center justify-between px-4">
        <div className="flex min-w-0 items-center gap-2">
          <GitBranch className="size-4" />
          <h2 id="publish-dialog-title" className="truncate text-sm font-semibold">
            {t(($) => $.library.github.titleAny)}
          </h2>
        </div>
        <Tooltip label={t(($) => $.common.actions.close)}>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label={t(($) => $.common.actions.close)}
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-4 pt-1 pb-4 text-sm">
        <div className="flex h-full flex-col gap-2">
          <label htmlFor="publish-url-input" className="block space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t(($) => $.library.github.urlLabel)}</span>
            <Input
              {...LITERAL_INPUT}
              id="publish-url-input"
              data-testid="publish-url-input"
              data-modal-initial-focus
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={t(($) => $.library.import.clonePlaceholder)}
              autoComplete="off"
              className="w-full font-mono text-xs"
            />
          </label>
          {typedPassword ? (
            <p role="alert" className="text-xs text-destructive">
              {t(($) => $.errors.git.remote_has_password)}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{t(($) => $.library.github.urlHint)}</p>
          )}
          <div className="mt-auto">
            <Tooltip label={t(($) => $.library.github.linkHint)}>
              <Button
                className="w-full"
                data-testid="publish-url-submit"
                disabled={visibleBusy || typedPassword || !isAllowedRemoteUrl(typedUrl)}
                onClick={() => void linkAndPush(typedUrl)}
              >
                {visibleBusy ? <Spinner /> : <GitBranch className="size-4" />}
                {t(($) => $.library.github.linkAndPush)}
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>

      {replaceRemotePrompt && currentRemote && !renderIdentityChanged ? (
        <div className="shrink-0 border-t p-3 text-xs">
          <p>{t(($) => $.library.github.replaceRemotePrompt, { remote: currentRemote })}</p>
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setReplaceRemotePrompt(false)}>
              {t(($) => $.common.actions.cancel)}
            </Button>
            <Button
              size="sm"
              onClick={() => void linkAndPush(typedUrl, true)}
            >
              {t(($) => $.library.github.replaceRemote)}
            </Button>
          </div>
        </div>
      ) : null}
      {visibleSecretsPrompt ? (
        <div className="shrink-0 border-t p-3 text-xs">
          <p className="break-words">
            {t(($) => $.library.github.trackedSecretsPromptHost, {
              count: visibleSecretsPrompt.files.length,
              files: fileList(visibleSecretsPrompt.files),
              host: visibleSecretsPrompt.host,
            })}
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSecretsPrompt(null)}>
              {t(($) => $.common.actions.cancel)}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                const prompt = visibleSecretsPrompt;
                void linkAndPush(prompt.remoteUrl ?? "", prompt.replace, prompt.files);
              }}
            >
              {t(($) => $.library.github.publishAnyway)}
            </Button>
          </div>
        </div>
      ) : null}
      {visibleMessage && (
        <div
          className={cn(
            "shrink-0 select-text border-t p-3 text-xs",
            visibleMessage.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : "border-destructive/30 bg-destructive/10 text-destructive",
          )}
        >
          {visibleMessage.text}
        </div>
      )}
      {visibleLeftOut.length > 0 && (
        <output className="block shrink-0 border-t p-3 text-xs text-muted-foreground break-words">
          {t(($) => $.library.github.leftOutSecrets, {
            count: visibleLeftOut.length,
            files: fileList(visibleLeftOut),
          })}
        </output>
      )}
    </ModalShell>
  );
}
