import { getEditorView } from "@/components/editor/cm/controller";
import { familyNames, prepareCitation, scorePrepared } from "@/lib/zotero/ranking";
import { normalizeDoi } from "@/lib/zotero/bib-text";
import { projectBibliography } from "@/features/zotero-cite";
import { addSharedEntry, loadSharedBibliography, sharedBibliographyHits, useSharedBibliographyStore } from "@/features/shared-bibliography";
import { notifyError } from "@/lib/toast";
import {
  AtSign,
  Search,
  TriangleAlert,
} from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverItem } from "@/components/ui/popover";
import { Input, SEARCH_INPUT } from "@/components/ui/input";
import { useScrollTopOnChange } from "@/hooks/use-scroll-top-on-change";
import { currentProjectIntelligence } from "@/lib/project-intelligence/current";
import { citationCompletions } from "@/lib/project-intelligence/selectors";
import type { CitationCompletion } from "@/lib/project-intelligence/types";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { projectIntelligenceFailureText } from "@/lib/project-intelligence/reason";
import { LoadingState } from "@/components/ui/empty";
import { ZoteroHintBanner } from "@/components/zotero/ZoteroHintBanner";
import { useFreshZoteroHits, ZoteroHitRow } from "@/components/zotero/fresh-hits";
import { insertCitationKey } from "@/features/cite-insert";
import { insertZoteroCitation } from "@/features/zotero-actions";

function CitationRow({
  completion,
  onInsert,
}: Readonly<{
  completion: CitationCompletion;
  onInsert: () => void;
}>) {
  const { t } = useTranslation(["common", "editor", "references"]);
  return (
    <PopoverItem onClick={onInsert}>
      <span
        className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 py-0.5"
        style={{ contentVisibility: "auto", containIntrinsicSize: "36px" }}
      >
        <span className="truncate font-mono text-xs">
          {completion.key}
        </span>
        {completion.duplicate && (
          <span className="text-[0.5625rem] font-medium text-amber-700 dark:text-amber-300">
            {t(($) => $.editor.citations.duplicate, {
              index: completion.duplicateIndex + 1,
              total: completion.duplicateCount,
            })}
          </span>
        )}
        <span className="col-span-2 truncate text-[0.625rem] text-muted-foreground">
          {t(($) => $.editor.citations.entryLocation, {
            detail: completion.detail,
            file: completion.location.file,
            line: completion.location.range.startLine,
          })}
        </span>
      </span>
    </PopoverItem>
  );
}

export function ProjectCitationPicker({
  variant,
}: Readonly<{
  variant: "bar" | "menu";
}>) {
  const { t } = useTranslation(["common", "editor", "references"]);
  const [query, setQuery] = useState("");

  return (
    <Popover
      ariaLabel={t(($) => $.editor.citations.trigger)}
      closeOnClick={false}
      className="w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden p-0"
      triggerClassName={
        variant === "menu"
          ? "w-full justify-start gap-2 px-2 font-normal"
          : undefined
      }
      trigger={
        variant === "bar" ? (
          <AtSign className="size-4" />
        ) : (
          <>
            <AtSign className="size-4" />
            <span className="flex-1 text-left">{t(($) => $.editor.citations.trigger)}</span>
          </>
        )
      }
    >
      <CitationPickerContent query={query} onQueryChange={setQuery} />
    </Popover>
  );
}

function CitationPickerContent({
  query,
  onQueryChange,
}: Readonly<{
  query: string;
  onQueryChange: (query: string) => void;
}>) {
  const { t } = useTranslation(["common", "editor", "references"]);
  const deferredQuery = useDeferredValue(query);
  const listRef = useScrollTopOnChange(deferredQuery);
  const activePath = useFilesStore((state) => state.activePath);
  const activeContent = useFilesStore((state) =>
    state.activePath
      ? state.files[state.activePath]?.content ?? ""
      : "",
  );
  const intelligenceState = useIndexStore(
    (state) => state.intelligenceState,
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: activePath and analysis state are imperative store inputs to currentProjectIntelligence and must invalidate identical-text file switches/new snapshots.
  const current = useMemo(
    () => currentProjectIntelligence(activeContent),
    [
      activeContent,
      activePath,
      intelligenceState,
    ],
  );
  const completions = useMemo(
    () =>
      current
        ? citationCompletions(current.snapshot, deferredQuery, 80)
        : [],
    [current, deferredQuery],
  );

  const shared = useSharedBibliographyStore(state => state.data);
  const sharedError = useSharedBibliographyStore(state => state.error);
  useEffect(() => { void loadSharedBibliography().catch(() => {}); }, []);
  const projectBib = projectBibliography();
  const sharedHits = sharedBibliographyHits(deferredQuery, shared?.entries)
    .filter(hit => {
      const doi = normalizeDoi(hit.entry.doi);
      return !projectBib.keys.has(hit.entry.key) && !(doi && projectBib.doiToKey.has(doi))
        && !completions.some(entry => entry.key === hit.entry.key);
    }).slice(0, 20);
  const listedKeys = useMemo(() => completions.map((completion) => completion.key), [completions]);
  const { hits: zoteroHits } = useFreshZoteroHits(deferredQuery, listedKeys, 20);

  const ranked = [
    ...completions.map(entry => ({ kind: "project" as const, entry, score: (scorePrepared(prepareCitation({
      key: entry.key, title: entry.title ?? "", authors: familyNames(entry.author), year: entry.year,
    }), deferredQuery) ?? 0) + 25 })),
    ...sharedHits.map(hit => ({ ...hit, kind: "shared" as const })),
    ...zoteroHits.map(entry => ({ kind: "zotero" as const, entry, score: entry.score })),
  ].sort((a, b) => b.score - a.score);
  const insert = (completion: CitationCompletion) => {
    const files = useFilesStore.getState();
    const accepted = currentProjectIntelligence(
      files.activePath
        ? files.files[files.activePath]?.content
        : undefined,
    );
    const known = accepted?.snapshot.bibliography.entries.some(
      (candidate) => candidate.key === completion.key,
    );
    if (!known) return;
    insertCitationKey(completion.key);
  };

  let status: "pending" | "error" | "ready";
  if (
    intelligenceState.status === "running" ||
    intelligenceState.status === "not_run" ||
    intelligenceState.stale
  ) {
    status = "pending";
  } else if (
    intelligenceState.status === "error" ||
    intelligenceState.status === "unavailable"
  ) {
    status = "error";
  } else {
    status = current ? "ready" : "pending";
  }

  return (
    <>
      <div className="border-b px-2.5 py-2">
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            {...SEARCH_INPUT}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t(($) => $.editor.citations.filterPlaceholder)}
            aria-label={t(($) => $.editor.citations.filterLabel)}
            className="h-7 pl-8 pr-2.5 text-xs"
          />
        </div>
      </div>

      {intelligenceState.status === "partial" ||
      current?.snapshot.status === "partial" ? (
        <output className="block border-b border-amber-500/20 bg-amber-500/8 px-2.5 py-1.5 text-[0.625rem] text-amber-800 dark:text-amber-200">
          {t(($) => $.editor.citations.partialCatalog)}
        </output>
      ) : null}

      <ZoteroHintBanner />
      {shared && !shared.exists && <p className="px-2.5 py-1 text-xs text-muted-foreground">{t(($) => $.references.shared.missing)}</p>}
      {sharedError && <p role="alert" className="px-2.5 py-1 text-xs text-destructive">{sharedError}</p>}

      <div ref={listRef} className="max-h-72 overflow-y-auto p-1">
        {status === "pending" && (
          <LoadingState
            size="compact"
            className="px-2 py-4"
            label={t(($) => $.editor.citations.updatingList)}
          />
        )}
        {status === "error" && (
          <div
            role="alert"
            className="flex select-text items-start gap-2 px-2 py-4 text-xs text-destructive"
          >
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {projectIntelligenceFailureText(intelligenceState) ??
                t(($) => $.editor.citations.unavailable)}
            </span>
          </div>
        )}
        {status === "ready" && completions.length === 0 && zoteroHits.length === 0 && sharedHits.length === 0 && (
          <div className="px-2 py-4 text-center text-xs text-muted-foreground">
            {deferredQuery
              ? t(($) => $.editor.citations.noMatches)
              : t(($) => $.editor.citations.noEntries)}
          </div>
        )}
        {ranked.map(candidate => {
          if (candidate.kind === "project") {
            return status === "ready" && <CitationRow key={candidate.entry.id} completion={candidate.entry} onInsert={() => insert(candidate.entry)} />;
          }
          if (candidate.kind === "zotero") {
            const hit = candidate.entry;
            return <PopoverItem key={`zotero:${hit.library}:${hit.itemKey}`} onClick={() => insertZoteroCitation(hit)}><ZoteroHitRow hit={hit} /></PopoverItem>;
          }
          const entry = candidate.entry;
          return <PopoverItem key={`shared:${entry.key}`} onClick={() => {
            const view = getEditorView();
            const before = view?.state;
            const path = useFilesStore.getState().activePath;
            void addSharedEntry(entry).then(key => {
              if (view && before && getEditorView() === view && path === useFilesStore.getState().activePath
                && view.state.doc.eq(before.doc) && view.state.selection.eq(before.selection)) {
                insertCitationKey(key);
              }
            }).catch(error => notifyError("insert shared citation", error));
          }}>
            <span className="flex min-w-0 flex-col text-xs"><span className="font-mono">{entry.key}</span>
              <span className="truncate">{entry.title} · {t(($) => $.references.shared.title)}</span></span>
          </PopoverItem>;
        })}

      </div>
    </>
  );
}
