import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, RefreshCw, X } from "lucide-react";
import { LATEX_PACKAGES } from "@/lib/latex-packages";
import { tlmgrSearch, type TexPackage } from "@/lib/tauri";
import { packageErrorMessage, useEngineStore } from "@/store/engine";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, SEARCH_INPUT } from "@/components/ui/input";
import { useScrollTopOnChange } from "@/hooks/use-scroll-top-on-change";
import { describeError } from "@/lib/app-error";
import { formatNumber } from "@/lib/intl";
import { Spinner } from "@/components/ui/spinner";
import { SectionHeading } from "@/components/ui/section-heading";

export function TexPackagesSection({ distribution }: Readonly<{ distribution?: string }>) {
  const { t } = useTranslation(["common", "settings"]);
  const {
    info, installed, userInstalled, systemInstalled, packageNotice, busyPkg,
    packageError, addPackage, removePackage, refreshPackages, installing, removing,
  } = useEngineStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TexPackage[] | null>(null);
  const [showInstalled, setShowInstalled] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const requestId = useRef(0);
  const manager = info?.system_package_manager;
  const available = !!info?.tlmgr && !manager;
  const [reading, setReading] = useState(available);
  const busy = !!busyPkg || installing || removing;
  const readFailed = packageError?.kind === "read";
  const normalized = query.toLowerCase().trim();
  const listRef = useScrollTopOnChange(showInstalled ? installed : results ?? query);

  useEffect(() => {
    if (!available) return;
    void refreshPackages().finally(() => setReading(false));
    return () => { requestId.current += 1; };
  }, [available, refreshPackages]);

  const search = async () => {
    if (!available || searching || busy || normalized.length < 2) return;
    const request = ++requestId.current;
    setShowInstalled(false);
    setSearching(true);
    setResults(null);
    setSearchError(null);
    try {
      const packages = await tlmgrSearch(query.trim());
      if (request === requestId.current) setResults(packages);
    } catch (error) {
      if (request === requestId.current) setSearchError(describeError(error));
    } finally {
      if (request === requestId.current) setSearching(false);
    }
  };

  const intro = (): string => {
    if (!info) return t(($) => $.settings.engine.checking);
    if (manager) return t(($) => $.settings.engine.packages.intro.systemManaged, { manager });
    if (available) return t(($) => $.settings.engine.packages.intro.available);
    return t(($) => $.settings.engine.packages.intro.unavailable);
  };

  if (info && !available && !manager && !distribution && !info.latexmk && !info.lualatex) {
    return (
      <section data-settings-row="" tabIndex={-1} className="space-y-2">
        <SectionHeading>{t(($) => $.settings.engine.packages.heading)}</SectionHeading>
        <p className="text-xs text-muted-foreground">{t(($) => $.settings.engine.packages.intro.noEnvironment)}</p>
      </section>
    );
  }

  const system = new Set(systemInstalled);
  const user = new Set(userInstalled);
  const rows: (TexPackage & { texLivePackage?: string })[] = showInstalled
    ? installed.map((name) => ({ name, description: "" }))
    : results ?? LATEX_PACKAGES.filter((p) => {
        const name = p.texLivePackage ?? p.name;
        if (!normalized) return !system.has(name) && !user.has(name);
        return p.name.includes(normalized) || name.includes(normalized) || p.description.toLowerCase().includes(normalized);
      });

  if (normalized && !showInstalled && !results) {
    const suggested = new Set(rows.map((row) => row.texLivePackage ?? row.name));
    for (const name of installed) {
      if (!suggested.has(name) && name.toLowerCase().includes(normalized)) rows.push({ name, description: "" });
    }
  }

  const resultsSummary = (): string => {
    if (searching) return t(($) => $.settings.engine.packages.searching);
    if (!results) {
      return normalized
        ? t(($) => $.settings.engine.packages.matches)
        : t(($) => $.settings.engine.packages.suggested);
    }
    if (results.length === 200) {
      return t(($) => $.settings.engine.packages.resultsCapped, { total: formatNumber(results.length) });
    }
    return t(($) => $.settings.engine.packages.results, { count: results.length });
  };

  return (
    <section data-settings-row="" aria-label={t(($) => $.settings.engine.packages.ariaLabel)} className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
      <div className="space-y-1">
        <SectionHeading>{t(($) => $.settings.engine.packages.heading)}</SectionHeading>
        {distribution && <p className="text-sm font-medium">{distribution}</p>}
        <p className="text-xs text-muted-foreground">{intro()}</p>
      </div>
      <form
        className="flex flex-col gap-2 @md:flex-row @md:items-center"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <Input
          {...SEARCH_INPUT}
          value={query}
          onChange={(event) => {
            requestId.current += 1;
            setQuery(event.target.value);
            setShowInstalled(false);
            setResults(null);
            setSearchError(null);
            setSearching(false);
          }}
          placeholder={t(($) => $.settings.engine.packages.filterPlaceholder)}
          aria-label={t(($) => $.settings.engine.packages.filterAriaLabel)}
          maxLength={128}
          className="min-w-0 @md:flex-1"
        />
        {available && (
          <Button type="submit" variant="outline" disabled={searching || busy || normalized.length < 2}>
            {t(($) => $.settings.engine.packages.search)}
          </Button>
        )}
      </form>
      {available && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="px-1"
            aria-expanded={showInstalled}
            disabled={reading || searching || (readFailed && !showInstalled)}
            onClick={() => setShowInstalled(!showInstalled)}
          >
            {showInstalled ? <ChevronDown /> : <ChevronRight />}
            {t(($) => $.settings.engine.packages.installed)}
            {!reading && !readFailed && <Badge variant="secondary">{formatNumber(installed.length)}</Badge>}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t(($) => $.settings.engine.packages.refreshInstalled)}
            title={t(($) => $.settings.engine.packages.refreshInstalled)}
            disabled={busy || searching || reading}
            onClick={() => {
              setReading(true);
              void refreshPackages().finally(() => setReading(false));
            }}
          >
            <RefreshCw />
          </Button>
        </div>
      )}
      {available && (searchError || packageError) && (
        <pre role="alert" className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md border border-destructive/30 p-2 font-sans text-xs">
          {[searchError, packageError && packageErrorMessage(packageError)].filter(Boolean).join("\n")}
        </pre>
      )}
      {available && packageNotice && <output className="block rounded-md border bg-muted/30 p-2 text-xs">{packageNotice}</output>}
      {available && busyPkg && (
        <output className="flex items-center gap-2 text-xs">
          <Spinner size="xs" /> {t(($) => $.settings.engine.packages.working, { name: busyPkg })}
        </output>
      )}
      {(!showInstalled || reading) && (
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {reading ? t(($) => $.settings.engine.packages.loading) : resultsSummary()}
        </p>
      )}
      {!searching && !reading && !(readFailed && showInstalled) && (
        <div
          ref={listRef}
          tabIndex={!available || readFailed ? 0 : undefined}
          className="max-h-80 overflow-auto rounded-lg border bg-background"
        >
          {rows.length === 0 && (
            <p className="p-3 text-xs text-muted-foreground">
              {showInstalled
                ? t(($) => $.settings.engine.packages.emptyInstalled)
                : !normalized
                  ? t(($) => $.settings.engine.packages.allSuggested)
                  : !available || results
                    ? t(($) => $.settings.engine.packages.emptySearch)
                    : t(($) => $.settings.engine.packages.emptySuggested)}
            </p>
          )}
          {rows.map((p) => {
            const name = p.texLivePackage ?? p.name;
            const inUser = user.has(name);
            const inSystem = system.has(name);
            const on = inUser || inSystem;
            return (
              <div key={p.name} className="flex items-center gap-2 border-b px-3 py-2 last:border-b-0">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-medium">{p.name}</span>
                    {on && (
                      <Badge variant="success" className="max-w-full whitespace-normal leading-snug">
                        {inUser && inSystem ? t(($) => $.settings.engine.packages.tree.both)
                          : inUser ? t(($) => $.settings.engine.packages.tree.user)
                          : t(($) => $.settings.engine.packages.tree.system)}
                      </Badge>
                    )}
                  </div>
                  {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
                  {name !== p.name && (
                    <p className="text-[0.6875rem] text-muted-foreground">
                      {on
                        ? t(($) => $.settings.engine.packages.includedIn, { package: name })
                        : t(($) => $.settings.engine.packages.owner, { package: name })}
                    </p>
                  )}
                </div>
                {available && !readFailed && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-description={name}
                    onClick={() => {
                      setSearchError(null);
                      void (on ? removePackage(name) : addPackage(name));
                    }}
                    disabled={busy}
                  >
                    {on && <X />}
                    {on ? t(($) => $.common.actions.remove) : t(($) => $.common.actions.add)}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
