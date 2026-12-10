import { useTranslation } from "react-i18next";
import { ExternalLink, GitFork } from "lucide-react";
import { open as openExternal } from "@tauri-apps/plugin-shell";
import { SIMPLEAFY_LICENSE, UPSTREAM_REPOSITORY_URL } from "@/lib/upstream";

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
              {SIMPLEAFY_LICENSE}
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
