import { useWindowEvent } from "@/hooks/use-tauri-event";
import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useFilesStore } from "@/store/files";
import { notifyError, toast } from "@/lib/toast";
import {
  addSharedEntry, loadSharedBibliography, saveSharedBibliography,
  sharedBibliographyHits, useSharedBibliographyStore,
} from "@/features/shared-bibliography";

export function SharedBibliographyDialog() {
  const { t } = useTranslation(["references", "common"]);
  const { open, data, error } = useSharedBibliographyStore();
  const projectId = useFilesStore(s => s.projectId);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<{ content: string; hash: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Refresh on project changes and every opening so external edits become visible.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these events invalidate the shared file snapshot
  useEffect(() => {
    if (!isTauri()) return;
    const refresh = () => { void loadSharedBibliography().catch(() => {}); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [projectId, open]);
  useWindowEvent("shared-bibliography-changed", () => { void loadSharedBibliography().catch(() => {}); }, isTauri());
  const hits = sharedBibliographyHits(query, data?.entries);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { await work(); } catch (error) { notifyError("shared bibliography", error); }
    finally { setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={open => { useSharedBibliographyStore.setState({ open }); setDraft(null); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{t(($) => $.references.shared.title)}</DialogTitle></DialogHeader>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {data && !data.exists && <p className="text-xs text-muted-foreground">{t(($) => $.references.shared.missing)}</p>}
      {draft ? <>
        <Textarea aria-label={t(($) => $.references.shared.edit)} value={draft.content}
          onChange={event => setDraft({ ...draft, content: event.target.value })} className="h-72 font-mono text-xs" />
        <Button disabled={busy} onClick={() => void run(async () => {
          await saveSharedBibliography(draft.content, draft.hash); setDraft(null);
        })}>{t(($) => $.common.actions.save)}</Button>
      </> : <>
        <Input aria-label={t(($) => $.references.shared.search)} placeholder={t(($) => $.references.shared.search)}
          value={query} onChange={event => setQuery(event.target.value)} />
        <div className="max-h-72 overflow-auto">
          {hits.slice(0, 80).map(({ entry }) => <Button key={entry.key} variant="ghost" aria-label={`${entry.key} ${entry.title}`}
            disabled={busy || !projectId} className="flex h-auto w-full flex-col items-start py-2"
            onClick={() => void run(async () => {
              const key = await addSharedEntry(entry);
              toast.success(t(($) => $.references.shared.added, { key }));
            })}>
            <span className="font-mono text-xs">{entry.key}</span><span className="text-xs">{entry.title}</span>
          </Button>)}
        </div>
        <Button variant="outline" disabled={!data || busy} onClick={() => {
          if (data) setDraft({ content: data.content, hash: data.contentHash });
        }}>{t(($) => $.references.shared.edit)}</Button>
      </>}
    </DialogContent>
  </Dialog>;
}
