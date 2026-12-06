import { useEffect, useState } from "react";
import { open as openExternal } from "@tauri-apps/plugin-shell";
import { ExternalLink } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { logError } from "@/lib/log";
import { serverHost } from "@/lib/overleaf";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  IntegrationCard,
  IntegrationConnected,
  IntegrationError,
} from "@/components/settings/IntegrationCard";
import type { OverleafAccount, OverleafStatus } from "@/lib/overleaf";
import { accountsOf, useOverleafImportStore } from "@/store/overleaf-import";
import { SignInOptions } from "@/components/settings/browser-sign-in/SignInOptions";
import { SettingsRow } from "@/components/settings/SettingsRow";
import { OverleafServerField } from "@/components/library/overleaf/OverleafServerField";
import { OverleafSignOutQuestion } from "@/components/library/overleaf/OverleafSignOutQuestion";

export function OverleafSection() {
  const { t } = useTranslation(["settings", "common"]);
  const status = useOverleafImportStore((state) => state.status);
  const server = useOverleafImportStore((state) => state.server);
  const refreshStatus = useOverleafImportStore((state) => state.refreshStatus);
  const signing = useOverleafImportStore((state) => state.phase === "signing-in");
  const [adding, setAdding] = useState(false);
  const accountsKey = accountsOf(status);
  const ended = useOverleafSignedOut();
  const [signedInAgain, setSignedInAgain] = useState(false);
  const endedHere =
    !signedInAgain &&
    status?.signedIn === true &&
    ended.userId !== null &&
    ended.server !== null &&
    status.userId === ended.userId &&
    serverHost(status.server) === serverHost(ended.server);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(
    () =>
      useOverleafSignedOut.subscribe((now, before) => {
        if (now.userId === before.userId) return;
        setSignedInAgain(false);
        void refreshStatus();
      }),
    [refreshStatus],
  );

  useEffect(() => {
    if (signing) setSignedInAgain(true);
  }, [signing]);

  const signedInHere = () => {
    setSignedInAgain(true);
    void refreshStatus();
  };

  useEffect(() => {
    if (endedHere && status) useOverleafImportStore.setState({ status: { ...status, signedIn: false } });
  }, [endedHere, status]);

  useEffect(() => {
    if (accountsKey) setAdding(false);
  }, [accountsKey]);

  const signedIn = status?.signedIn === true;
  const current = status?.server ?? server;
  const host = serverHost(current);
  const accounts = accountsIn(status);
  const tokenAccount = signedIn ? (status?.userId ?? null) : null;

  return (
    <IntegrationCard
      testId="overleaf-section"
      title={"Overleaf"}
      description={t(($) => $.settings.integrations.overleaf.description)}
      actions={
        signedIn && !adding ? (
          <Button
            variant="outline"
            size="sm"
            data-testid="overleaf-add-account"
            disabled={signing}
            onClick={() => setAdding(true)}
          >
            {t(($) => $.settings.integrations.overleaf.addAccount)}
          </Button>
        ) : null
      }
    >
      {accounts.map((account) => (
        <AccountRow key={account.userId || "current"} account={account} host={host} />
      ))}
      {accounts.length > 1 ? <AccountPicker accounts={accounts} current={status?.userId ?? null} /> : null}
      {signedIn && adding ? (
        <div data-testid="overleaf-add-account-options" className="mt-3 space-y-4">
          <p className="text-xs text-muted-foreground">{t(($) => $.settings.integrations.overleaf.addAccountHint)}</p>
          <SignInOptions server={current} onSignedIn={signedInHere} />
          <Button variant="outline" size="sm" onClick={() => setAdding(false)}>
            {t(($) => $.common.actions.cancel)}
          </Button>
        </div>
      ) : null}
      {signedIn ? null : (
        <div className="mt-1 space-y-4">
          <OverleafServerField disabled={signing} onChanged={() => void refreshStatus()} />
          <SignInOptions server={current} onSignedIn={signedInHere} />
        </div>
      )}
      <OverleafSignOutQuestion />
    </IntegrationCard>
  );
}

function accountsIn(status: OverleafStatus | null): OverleafAccount[] {
  if (!status?.signedIn) return [];
  if (status.accounts && status.accounts.length > 0) return status.accounts;
  return [{ userId: status.userId ?? "", email: status.email }];
}

function AccountRow({ account, host }: Readonly<{ account: OverleafAccount; host: string }>) {
  const { t } = useTranslation("settings");
  const signOut = useOverleafImportStore((state) => state.signOut);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div data-testid="overleaf-account" className="flex flex-wrap items-center justify-between gap-2 py-1">
      <IntegrationConnected testId="overleaf-connected">
        {account.email
          ? t(($) => $.settings.integrations.overleaf.signedInAs, { email: account.email, server: host })
          : t(($) => $.settings.integrations.overleaf.signedIn, { server: host })}
      </IntegrationConnected>
      <Button
        size="sm"
        data-testid="overleaf-settings-sign-out"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setFailed(false);
          const done = await signOut(false, account.userId || null);
          setFailed(!done);
          setBusy(false);
        }}
      >
        {t(($) => $.settings.integrations.overleaf.signOut)}
      </Button>
      {failed ? (
        <div className="basis-full">
          <IntegrationError>{t(($) => $.settings.integrations.overleaf.signOutFailed)}</IntegrationError>
        </div>
      ) : null}
    </div>
  );
}

function AccountPicker({ accounts, current }: Readonly<{ accounts: OverleafAccount[]; current: string | null }>) {
  const { t } = useTranslation("settings");
  const chooseAccount = useOverleafImportStore((state) => state.chooseAccount);
  const importing = useOverleafImportStore((state) => state.importing);
  const label = t(($) => $.settings.integrations.overleaf.accountPick);
  return (
    <SettingsRow
      testId="overleaf-account-picker"
      className="mt-3 flex-wrap gap-y-2"
      label={label}
      description={t(($) => $.settings.integrations.overleaf.accountPickDescription)}
      control={
        <Select value={current ?? undefined} onValueChange={(value) => void chooseAccount(value)} disabled={importing}>
          <SelectTrigger className="w-[220px]" aria-label={label} data-testid="overleaf-account-picker-trigger">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="z-[100]">
            {accounts.map((account) => (
              <SelectItem key={account.userId} value={account.userId}>
                {account.email ?? account.userId}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    />
  );
}

