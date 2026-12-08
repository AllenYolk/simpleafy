import { useId, useMemo, useState } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { nextDeadline, type Venue } from "@/lib/deadlines";
import {
  createCustomManuscriptDeadline,
  createVenueManuscriptDeadline,
  DEFAULT_CUSTOM_DEADLINE_TIMEZONE,
  type ManuscriptDeadline,
  type ResolvedManuscriptDeadline,
} from "@/lib/manuscript-meta";
import { cn } from "@/lib/utils";
import { useDeadlinesStore } from "@/store/deadlines";
import { useManuscriptMetaStore } from "@/store/manuscript-meta";

const TIMEZONE_OPTIONS = ["AoE", "UTC", "PST", "EST", "GMT"] as const;
export const MANUSCRIPT_UNSET_DASH = "\u2014";

export function formatDeadlineCellText(
  resolved: ResolvedManuscriptDeadline,
  t: ReturnType<typeof useTranslation<["common", "library"]>>["t"],
): string {
  switch (resolved.kind) {
    case "none":
      return MANUSCRIPT_UNSET_DASH;
    case "loading":
      return "…";
    case "passed":
      return t(($) => $.library.home.manuscript.deadline.passed);
    case "missing_venue":
      return t(($) => $.library.home.manuscript.deadline.unavailable);
    case "upcoming": {
      const remaining =
        resolved.daysLeft > 0
          ? t(($) => $.library.home.manuscript.deadline.daysShort, { count: resolved.daysLeft })
          : resolved.hoursLeft > 0
            ? t(($) => $.library.home.manuscript.deadline.hoursShort, { count: resolved.hoursLeft })
            : t(($) => $.library.home.manuscript.deadline.lessThanHour);
      return resolved.label ? `${remaining} · ${resolved.label}` : remaining;
    }
  }
}

export function ManuscriptDeadlinePopover({
  projectId,
  projectName,
  deadline,
  venues,
  resolved,
  now,
}: Readonly<{
  projectId: string;
  projectName: string;
  deadline: ManuscriptDeadline | undefined;
  venues: readonly Venue[] | null;
  resolved: ResolvedManuscriptDeadline;
  now: Date;
}>) {
  const { t } = useTranslation(["common", "library"]);
  const setDeadline = useManuscriptMetaStore((state) => state.setDeadline);
  const openDeadlinesCatalog = useDeadlinesStore((state) => state.openView);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"venue" | "custom">(() => (deadline?.kind === "custom" ? "custom" : "venue"));
  const [venueQuery, setVenueQuery] = useState("");
  const [customLabel, setCustomLabel] = useState(() => (deadline?.kind === "custom" ? deadline.label : ""));
  const [customDate, setCustomDate] = useState(() =>
    deadline?.kind === "custom" ? deadline.at.slice(0, 10) : "",
  );
  const [customTimezone, setCustomTimezone] = useState(() =>
    deadline?.kind === "custom" ? deadline.timezone : DEFAULT_CUSTOM_DEADLINE_TIMEZONE,
  );
  const formId = useId();

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setTab(deadline?.kind === "custom" ? "custom" : "venue");
      setCustomLabel(deadline?.kind === "custom" ? deadline.label : "");
      setCustomDate(deadline?.kind === "custom" ? deadline.at.slice(0, 10) : "");
      setCustomTimezone(deadline?.kind === "custom" ? deadline.timezone : DEFAULT_CUSTOM_DEADLINE_TIMEZONE);
      setVenueQuery("");
      if (venues === null) void openDeadlinesCatalog();
    }
  };

  const filteredVenues = useMemo(() => {
    if (!venues) return [];
    const q = venueQuery.trim().toLowerCase();
    const matching = q
      ? venues.filter(
          (v) => v.title.toLowerCase().includes(q) || v.full_name.toLowerCase().includes(q),
        )
      : venues;
    return matching
      .filter((v) => nextDeadline(v, now) !== null)
      .slice(0, 20);
  }, [now, venueQuery, venues]);

  const cellText = formatDeadlineCellText(resolved, t);
  const isCritical = resolved.kind === "upcoming" && resolved.urgency === "critical";

  const saveCustom = (event: React.FormEvent) => {
    event.preventDefault();
    if (!customDate.trim()) return;
    setDeadline(
      projectId,
      createCustomManuscriptDeadline({
        label: customLabel.trim() || t(($) => $.library.home.manuscript.deadline.customTab),
        at: customDate,
        timezone: customTimezone,
      }),
    );
    setOpen(false);
  };

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          data-testid={`manuscript-deadline-trigger-${projectId}`}
          aria-label={t(($) => $.library.home.manuscript.setDeadlineFor, { name: projectName })}
          onClick={(event) => event.stopPropagation()}
          className={cn(
            "inline-flex h-7 max-w-full items-center justify-end rounded-[4px] px-1.5 -mr-1.5 text-right text-xs tabular-nums transition-colors hover:bg-muted/70",
            isCritical
              ? "font-medium text-[var(--signal)]"
              : resolved.kind === "upcoming"
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span className="truncate">{cellText}</span>
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={4}
          onClick={(event) => event.stopPropagation()}
          className="z-50 w-72 rounded-sm border border-border bg-popover p-3 text-popover-foreground shadow-md"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              {t(($) => $.library.home.manuscript.deadline.title)}
            </span>
            <div className="flex items-center gap-0.5 rounded-[4px] border border-border p-0.5">
              <button
                type="button"
                onClick={() => setTab("venue")}
                className={cn(
                  "rounded-[3px] px-2 py-0.5 text-[0.6875rem] font-medium transition-colors",
                  tab === "venue" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(($) => $.library.home.manuscript.deadline.conferenceTab)}
              </button>
              <button
                type="button"
                onClick={() => setTab("custom")}
                className={cn(
                  "rounded-[3px] px-2 py-0.5 text-[0.6875rem] font-medium transition-colors",
                  tab === "custom" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(($) => $.library.home.manuscript.deadline.customTab)}
              </button>
            </div>
          </div>

          {tab === "venue" ? (
            <div className="space-y-2">
              <Input
                value={venueQuery}
                onChange={(event) => setVenueQuery(event.target.value)}
                placeholder={t(($) => $.library.home.manuscript.deadline.searchVenue)}
                className="h-8 rounded-[4px] text-xs"
              />
              <div className="max-h-44 overflow-auto">
                {venues === null ? (
                  <p className="py-3 text-center text-xs text-muted-foreground">
                    {t(($) => $.library.home.manuscript.deadline.loadingVenues)}
                  </p>
                ) : filteredVenues.length === 0 ? (
                  <p className="py-3 text-center text-xs text-muted-foreground">
                    {t(($) => $.library.home.manuscript.deadline.noVenues)}
                  </p>
                ) : (
                  <ul className="divide-y divide-border/50">
                    {filteredVenues.map((venue) => {
                      const upcoming = nextDeadline(venue, now);
                      return (
                        <li key={venue.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setDeadline(projectId, createVenueManuscriptDeadline(venue, now));
                              setOpen(false);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-[4px] px-1.5 py-1.5 text-left text-xs transition-colors hover:bg-muted/70"
                          >
                            <span className="min-w-0 truncate font-medium text-foreground">{venue.title}</span>
                            {upcoming ? (
                              <span className="shrink-0 tabular-nums text-[0.6875rem] text-muted-foreground">
                                {upcoming.when.toISOString().slice(0, 10)}
                              </span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={saveCustom} className="space-y-2">
              <label htmlFor={`${formId}-label`} className="block space-y-1">
                <span className="text-[0.6875rem] font-medium text-muted-foreground">
                  {t(($) => $.library.home.manuscript.deadline.customLabel)}
                </span>
                <Input
                  id={`${formId}-label`}
                  value={customLabel}
                  onChange={(event) => setCustomLabel(event.target.value)}
                  placeholder={t(($) => $.library.home.manuscript.deadline.customLabelPlaceholder)}
                  className="h-8 rounded-[4px] text-xs"
                />
              </label>
              <div className="grid grid-cols-[1fr_5.25rem] gap-2">
                <label htmlFor={`${formId}-date`} className="block space-y-1">
                  <span className="text-[0.6875rem] font-medium text-muted-foreground">
                    {t(($) => $.library.home.manuscript.deadline.customDate)}
                  </span>
                  <Input
                    id={`${formId}-date`}
                    type="date"
                    required
                    value={customDate}
                    onChange={(event) => setCustomDate(event.target.value)}
                    className="h-8 rounded-[4px] text-xs tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[0.6875rem] font-medium text-muted-foreground">
                    {t(($) => $.library.home.manuscript.deadline.customTimezone)}
                  </span>
                  <select
                    value={customTimezone}
                    onChange={(event) => setCustomTimezone(event.target.value)}
                    className="h-8 w-full rounded-[4px] border border-input bg-background px-1.5 text-xs text-foreground"
                  >
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex justify-end pt-1">
                <Button type="submit" size="xs" disabled={!customDate.trim()}>
                  {t(($) => $.library.home.manuscript.deadline.save)}
                </Button>
              </div>
            </form>
          )}

          {deadline ? (
            <div className="mt-2.5 border-t border-border pt-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="w-full justify-start text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setDeadline(projectId, undefined);
                  setOpen(false);
                }}
              >
                {t(($) => $.library.home.manuscript.deadline.clear)}
              </Button>
            </div>
          ) : null}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
