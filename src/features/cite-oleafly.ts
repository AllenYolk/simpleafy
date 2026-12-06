import { bibliographyTargetForProject } from "@/features/citation";
import { isReadOnlyLink } from "@/lib/project-paths";
import { appVersion } from "@/lib/tauri";
import { bibtexHasOleaflyEntry, OLEAFLY_CITATION_KEY, oleaflyBibtex } from "@/lib/cite-oleafly";
import { notifyError, toast } from "@/lib/toast";
import { i18n } from "@/i18n";
import { useCiteOleaflyStore } from "@/store/cite-oleafly";
import { useFilesStore } from "@/store/files";
import { SharedReadOnlyError, sharedBaseOption, sharedViewOnly, sharedWriteRefusal } from "@/lib/shared-document-writes";
import { projectFolderIsReadOnly, readOnlyFolderMessage } from "@/store/folder-access";

export type CiteOleaflyOutcome =
  | { kind: "added"; path: string; undo: () => Promise<void> }
  | { kind: "present"; path: string }
  | { kind: "read-only"; path: string }
  | { kind: "read-only-folder" }
  | { kind: "refused"; message: string }
  | { kind: "no-bibliography" }
  | { kind: "no-project" };

let pendingRun: Promise<void> | null = null;

function linkedBibliographyMessage(path: string): string {
  const projectId = useFilesStore.getState().projectId;
  if (sharedViewOnly(projectId)) return new SharedReadOnlyError().message;
  return i18n.t(($) => $.core.citation.linkedBibliography, { path });
}

async function writeBibliography(projectId: string, path: string, content: string, base: string): Promise<void> {
  const refusal = sharedWriteRefusal(projectId);
  if (refusal) throw refusal;
  const files = useFilesStore.getState();
  if (files.projectId === projectId && files.files[path] !== undefined) {
    if (!files.setContent(path, content, { bumpVersion: files.activePath === path })) {
      throw new Error(linkedBibliographyMessage(path));
    }
    await useFilesStore.getState().saveFile(path);
    return;
  }
  await files.writeProjectFile(projectId, path, content, ...sharedBaseOption(projectId, base));
}

function hasOleaflyEntry(content: string): boolean {
  return bibtexHasOleaflyEntry(content);
}

function withOleaflyEntry(content: string, version: string): string {
  const bibtex = oleaflyBibtex(version);
  const trimmed = content.trimEnd();
  return trimmed ? `${trimmed}\n\n${bibtex}\n` : `${bibtex}\n`;
}

function citationMarkup(): string {
  return String.raw`\cite{${OLEAFLY_CITATION_KEY}}`;
}

export async function citeOleafly(options: { path?: string } = {}): Promise<CiteOleaflyOutcome> {
  const files = useFilesStore.getState();
  const projectId = files.projectId;
  if (!projectId) return { kind: "no-project" };
  let path: string;
  let content: string;
  let readOnly: boolean;
  if (options.path) {
    path = options.path;
    content = files.files[path]?.content ?? (await bibliographyTargetForProject())?.content ?? "";
    readOnly = isReadOnlyLink(path, files.tree);
  } else {
    const target = await bibliographyTargetForProject();
    if (!target?.exists) return { kind: "no-bibliography" };
    path = target.path;
    content = target.content;
    readOnly = target.readOnly;
  }
  if (hasOleaflyEntry(content)) return { kind: "present", path };
  if (projectFolderIsReadOnly(projectId)) return { kind: "read-only-folder" };
  if (readOnly) return { kind: "read-only", path };
  const refusal = sharedWriteRefusal(projectId);
  if (refusal) return { kind: "refused", message: refusal.message };
  const version = await appVersion().catch(() => "");
  const next = withOleaflyEntry(content, version);
  await writeBibliography(projectId, path, next, content);
  return {
    kind: "added",
    path,
    undo: async () => {
      if (useFilesStore.getState().projectId !== projectId) return;
      await writeBibliography(projectId, path, content, next);
    },
  };
}

export function runCiteOleaflyAction(options: { path?: string } = {}): Promise<void> {
  if (pendingRun) return pendingRun;
  const run = reportCiteOleafly(options).finally(() => {
    pendingRun = null;
  });
  pendingRun = run;
  return run;
}

async function reportCiteOleafly(options: { path?: string }): Promise<void> {
  try {
    const outcome = await citeOleafly(options);
    switch (outcome.kind) {
      case "added": {
        const markup = citationMarkup();
        toast.success(i18n.t(($) => $.core.citeOleafly.added, { path: outcome.path, markup }), {
          label: i18n.t(($) => $.core.citeOleafly.undo),
          onClick: () => {
            void outcome.undo().catch((error) => notifyError("undo Oleafly citation", error));
          },
        });
        return;
      }
      case "present":
        toast.info(
          i18n.t(($) => $.core.citeOleafly.present, {
            path: outcome.path,
            markup: citationMarkup(),
          }),
        );
        return;
      case "read-only":
        toast.error(linkedBibliographyMessage(outcome.path));
        return;
      case "read-only-folder":
        toast.error(readOnlyFolderMessage());
        return;
      case "refused":
        toast.error(outcome.message);
        return;
      case "no-bibliography":
      case "no-project":
        useCiteOleaflyStore.getState().setOpen(true);
        return;
    }
  } catch (error) {
    notifyError("cite Oleafly", error, i18n.t(($) => $.core.citeOleafly.failed));
  }
}
