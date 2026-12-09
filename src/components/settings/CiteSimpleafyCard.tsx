import { Trans, useTranslation } from "react-i18next";
import { ExternalLink, GitFork, Quote } from "lucide-react";
import { open as openExternal } from "@tauri-apps/plugin-shell";
import {
  SIMPLEAFY_CITATION_KEY,
  SIMPLEAFY_CITATION_LICENSE,
  SIMPLEAFY_REPOSITORY_URL,
  UPSTREAM_REPOSITORY_URL,
  simpleafyBibtex,
  simpleafyBibtexTokens,
  type BibtexTokenKind,
} from "@/lib/cite-simpleafy";
import { CodeBlock } from "@/components/ui/code-block";
import { cn } from "@/lib/utils";

const TOKEN_CLASS: Record<BibtexTokenKind, string> = {
  entry: "text-rose-600 dark:text-rose-400",
  key: "text-violet-600 dark:text-violet-400",
  field: "text-sky-700 dark:text-sky-300",
  punctuation: "text-muted-foreground",
  value: "text-foreground",
};

export function CiteSimpleafyCard({ version }: { readonly version: string }) {
  const { t } = useTranslation(["common", "settings"]);
  const bibtex = simpleafyBibtex(version);
  return (
    <section
      aria-labelledby="cite-simpleafy-heading"
      data-testid="cite-simpleafy-card"
      className="space-y-3 rounded-lg border bg-card/40 p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <Quote aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="cite-simpleafy-heading" className="text-sm font-semibold">
                {t(($) => $.settings.cite.title)}
              </h3>
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
                {SIMPLEAFY_CITATION_KEY}
              </code>
            </div>
            <p className="mt-1 max-w-[42rem] text-xs leading-relaxed text-muted-foreground">
              <Trans
                ns="settings"
                i18nKey={($) => $.settings.cite.description}
                components={{ citeKey: <code className="font-mono text-foreground" /> }}
              />
            </p>
          </div>
        </div>
      </div>
      <CodeBlock code={bibtex} data-testid="cite-simpleafy-bibtex" preClassName="overflow-x-auto">
        {simpleafyBibtexTokens(version).map((line, lineIndex, lines) => (
          <span key={line.map((token) => token.text).join("")}>
            {line.map((token) => (
              <span key={`${token.kind}:${token.text}`} className={cn(TOKEN_CLASS[token.kind])}>
                {token.text}
              </span>
            ))}
            {lineIndex < lines.length - 1 ? "\n" : ""}
          </span>
        ))}
      </CodeBlock>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-2.5">
        <button
          type="button"
          onClick={() => void openExternal(SIMPLEAFY_REPOSITORY_URL)}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          {t(($) => $.settings.cite.apa)}
          <ExternalLink className="size-3" />
        </button>
      </div>
    </section>
  );
}

export function UpstreamAcknowledgmentCard() {
  const { t } = useTranslation(["settings"]);
  return (
    <section
      aria-labelledby="upstream-acknowledgment-heading"
      data-testid="upstream-acknowledgment"
      className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-4"
    >
      <div className="flex items-start gap-2.5">
        <GitFork aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="upstream-acknowledgment-heading" className="text-xs font-semibold text-foreground">
              {t(($) => $.settings.cite.acknowledgment.title)}
            </h3>
            <span className="rounded border border-border/70 bg-background/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
              {SIMPLEAFY_CITATION_LICENSE}
            </span>
          </div>
          <p className="max-w-[42rem] text-xs leading-relaxed text-muted-foreground">
            {t(($) => $.settings.cite.acknowledgment.description)}
          </p>
          <div className="pt-0.5">
            <button
              type="button"
              onClick={() => void openExternal(UPSTREAM_REPOSITORY_URL)}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              {t(($) => $.settings.cite.acknowledgment.link)}
              <ExternalLink className="size-3" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
