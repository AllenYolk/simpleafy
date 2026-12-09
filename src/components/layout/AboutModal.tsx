import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, ExternalLink, Github, Scale, Star, X } from "lucide-react";
import { open } from "@tauri-apps/plugin-shell";
import { Button } from "@/components/ui/button";
import { LeafLogo } from "@/components/layout/LeafLogo";
import { UPSTREAM_REPOSITORY_URL } from "@/lib/cite-simpleafy";
import { appVersion } from "@/lib/tauri";
import { ModalShell } from "@/components/ui/modal-shell";
import { i18n } from "@/i18n";

const REPO = "https://github.com/AllenYolk/simpleafy";
const DOCS = "https://github.com/AllenYolk/simpleafy";
const LICENSE = `${REPO}/blob/main/LICENSE`;

const RESOURCE_LINKS = [
  {
    label: () => i18n.t(($) => $.shell.about.links.docs.label),
    description: () => i18n.t(($) => $.shell.about.links.docs.description),
    url: DOCS,
    icon: BookOpen,
  },
  {
    label: () => i18n.t(($) => $.shell.about.links.license.label),
    description: () => i18n.t(($) => $.shell.about.links.license.description),
    url: LICENSE,
    icon: Scale,
  },
] as const;

export function AboutModal({ open: isOpen, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const { t } = useTranslation(["shell", "settings"]);
  const [version, setVersion] = useState("");

  useEffect(() => {
    if (isOpen) void appVersion().then(setVersion).catch(() => setVersion(""));
  }, [isOpen]);

  if (!isOpen) return null;

  const ext = (url: string) => () => void open(url);

  return (
    <ModalShell
      open
      onClose={onClose}
      closeLabel={t(($) => $.shell.about.closeBackdrop)}
      layer="raised"
      width="lg"
      labelledBy="about-title"
      className="max-h-[calc(100vh-2rem)] overflow-y-auto"
    >
      <button
        type="button"
        data-modal-initial-focus
        onClick={onClose}
        className="absolute right-4 top-4 z-10 flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        aria-label={t(($) => $.shell.about.close)}
      >
        <X className="size-4" />
      </button>

      <section className="relative overflow-hidden px-6 pb-5 pt-6">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-[radial-gradient(circle_at_top_left,color-mix(in_srgb,var(--primary)_15%,transparent),transparent_68%)]"
        />
        <div className="relative flex items-start gap-4 pr-8">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl border bg-primary/10 shadow-sm">
            <LeafLogo className="size-9" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h2 id="about-title" className="text-xl font-semibold">Simpleafy</h2>
              {version && (
                <span className="select-text text-xs text-muted-foreground">{t(($) => $.shell.about.version, { version })}</span>
              )}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              {t(($) => $.shell.about.tagline)}
            </p>
          </div>
        </div>
        <div className="relative mt-4 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={ext(REPO)}>
            <Star className="size-4" /> {t(($) => $.shell.about.star)}
          </Button>
          <Button variant="secondary" size="sm" onClick={ext(REPO)}>
            <Github className="size-4" /> {t(($) => $.shell.about.viewSource)}
          </Button>
        </div>
      </section>

      <section className="border-t px-4 py-4">
        <p className="px-2 pb-2 text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {t(($) => $.shell.about.linksTitle)}
        </p>
        <div className="grid gap-1 sm:grid-cols-2">
          {RESOURCE_LINKS.map(({ label, description, url, icon: Icon }) => (
            <button
              key={url}
              type="button"
              onClick={ext(url)}
              className="group flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-accent"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background/50 text-muted-foreground group-hover:text-foreground">
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{label()}</span>
                <span className="block truncate text-[0.6875rem] text-muted-foreground">
                  {description()}
                </span>
              </span>
              <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          ))}
        </div>
      </section>

      <section
        data-testid="about-upstream-acknowledgment"
        className="space-y-1.5 border-t px-6 py-4"
      >
        <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {t(($) => $.settings.cite.acknowledgment.title)}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t(($) => $.settings.cite.acknowledgment.description)}
        </p>
        <button
          type="button"
          onClick={ext(UPSTREAM_REPOSITORY_URL)}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          {t(($) => $.settings.cite.acknowledgment.link)}
          <ExternalLink className="size-3" />
        </button>
      </section>
    </ModalShell>
  );
}
