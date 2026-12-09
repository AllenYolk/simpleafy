import { bibliographyTargetForProject } from "@/features/citation";
import { isReadOnlyLink } from "@/lib/project-paths";
import { appVersion } from "@/lib/tauri";
import {
  findSimpleafyCitationKey,
  SIMPLEAFY_CITATION_KEY,
  simpleafyBibtex,
} from "@/lib/cite-simpleafy";
import { notifyError, toast } from "@/lib/toast";
import { i18n } from "@/i18n";
import { useCiteSimpleafyStore } from "@/store/cite-simpleafy";
import { useFilesStore } from "@/store/files";
import { projectFolderIsReadOnly, readOnlyFolderMessage } from "@/store/folder-access";

export type CiteSimpleafyOutcome =
  | { kind: "added"; path: string; key: string; undo: () => Promise<void> }
  | { kind: "present"; path: string; key: string }
  | { kind: "read-only"; path: string }
  | { kind: "read-only-folder" }
  | { kind: "no-bibliography" }
  | { kind: "no-project" };

let pendingRun: Promise<void> | null = null;

function linkedBibliographyMessage(path: string): string {
  return i18n.t(($) => $.core.citation.linkedBibliography, { path });
}

async function writeBibliography(projectId: string, path: string, content: string): Promise<void> {
  const files = useFilesStore.getState();
  if (files.projectId === projectId && files.files[path] !== undefined) {
    if (!files.setContent(path, content, { bumpVersion: files.activePath === path })) {
      throw new Error(linkedBibliographyMessage(path));
    }
    await useFilesStore.getState().saveFile(path);
    return;
  }
  await files.writeProjectFile(projectId, path, content);
}

function withSimpleafyEntry(content: string, version: string): string {
  const bibtex = simpleafyBibtex(version);
  const trimmed = content.trimEnd();
  return trimmed ? `${trimmed}\n\n${bibtex}\n` : `${bibtex}\n`;
}

function citationMarkup(key = SIMPLEAFY_CITATION_KEY): string {
  return String.raw`\cite{${key}}`;
}

export async function citeSimpleafy(options: { path?: string } = {}): Promise<CiteSimpleafyOutcome> {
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
  const existingKey = findSimpleafyCitationKey(content);
  if (existingKey) return { kind: "present", path, key: existingKey };
  if (projectFolderIsReadOnly(projectId)) return { kind: "read-only-folder" };
  if (readOnly) return { kind: "read-only", path };
  const version = await appVersion().catch(() => "");
  const next = withSimpleafyEntry(content, version);
  await writeBibliography(projectId, path, next);
  return {
    kind: "added",
    path,
    key: SIMPLEAFY_CITATION_KEY,
    undo: async () => {
      if (useFilesStore.getState().projectId !== projectId) return;
      await writeBibliography(projectId, path, content);
    },
  };
}

export function runCiteSimpleafyAction(options: { path?: string } = {}): Promise<void> {
  if (pendingRun) return pendingRun;
  const run = reportCiteSimpleafy(options).finally(() => {
    pendingRun = null;
  });
  pendingRun = run;
  return run;
}

async function reportCiteSimpleafy(options: { path?: string }): Promise<void> {
  try {
    const outcome = await citeSimpleafy(options);
    switch (outcome.kind) {
      case "added": {
        const markup = citationMarkup(outcome.key);
        toast.success(i18n.t(($) => $.core.citeSimpleafy.added, { path: outcome.path, markup }), {
          label: i18n.t(($) => $.core.citeSimpleafy.undo),
          onClick: () => {
            void outcome.undo().catch((error) => notifyError("undo Simpleafy citation", error));
          },
        });
        return;
      }
      case "present":
        toast.info(
          i18n.t(($) => $.core.citeSimpleafy.present, {
            path: outcome.path,
            markup: citationMarkup(outcome.key),
          }),
        );
        return;
      case "read-only":
        toast.error(linkedBibliographyMessage(outcome.path));
        return;
      case "read-only-folder":
        toast.error(readOnlyFolderMessage());
        return;
      case "no-bibliography":
      case "no-project":
        useCiteSimpleafyStore.getState().setOpen(true);
        return;
    }
  } catch (error) {
    notifyError("cite Simpleafy", error, i18n.t(($) => $.core.citeSimpleafy.failed));
  }
}
