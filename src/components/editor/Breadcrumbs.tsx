import { Fragment, memo, useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { FileText } from "lucide-react";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Tooltip } from "@/components/ui/tooltip";
import { sectionCrumbsForState, type SectionCrumb } from "./breadcrumbs-source";
import {
  editorCursorRevision,
  noteEditorDocument,
  subscribeEditorCursor,
} from "./cm/cursor-signal";
import { getEditorView, gotoRange } from "./cm/controller";
import { useFilesStore } from "@/store/files";
import { basename, dirname } from "@/lib/path-utils";

export interface BreadcrumbsProps {
  /** Render compactly inside the single-row editor toolbar instead of a standalone bar. */
  inline?: boolean;
  /** Include the file name item (defaults to false when inline because the tab strip already shows it). */
  showFileName?: boolean;
}

function parentDirectory(path: string): string {
  const dir = dirname(path).replaceAll("\\", "/");
  return dir === "." ? "" : dir;
}

function currentCrumbs(): SectionCrumb[] {
  const view = getEditorView();
  if (!view?.state) return [];
  return sectionCrumbsForState(view.state);
}

function BreadcrumbsBar({ inline = false, showFileName = !inline }: Readonly<BreadcrumbsProps>) {
  const { t } = useTranslation(["common", "editor"]);
  const activePath = useFilesStore((s) => s.activePath);
  const docVersion = useFilesStore((s) => s.docVersion);
  useSyncExternalStore(
    subscribeEditorCursor,
    editorCursorRevision,
    editorCursorRevision,
  );
  useEffect(() => {
    noteEditorDocument(activePath, docVersion);
  }, [activePath, docVersion]);
  if (!activePath) return null;

  const parentDir = parentDirectory(activePath);
  const crumbs = currentCrumbs();
  const hasLeadingItem = showFileName || parentDir !== "";
  if (!hasLeadingItem && crumbs.length === 0) return null;

  const fileDisplay = parentDir ? `${parentDir}/${basename(activePath)}` : basename(activePath);

  const nav = (
    <Breadcrumb
      data-testid="editor-breadcrumbs"
      aria-label={t(($) => $.editor.breadcrumbs.label)}
      className={
        inline
          ? "flex h-7 min-w-0 items-center overflow-x-auto px-1 no-scrollbar"
          : "flex h-7 shrink-0 items-center overflow-x-auto border-b px-3 no-scrollbar"
      }
    >
      <BreadcrumbList className="shrink-0 whitespace-nowrap text-xs">
        {showFileName ? (
          <BreadcrumbItem className="gap-1">
            <FileText className="size-3.5 shrink-0" aria-hidden />
            {fileDisplay}
          </BreadcrumbItem>
        ) : parentDir ? (
          <BreadcrumbItem>
            <Tooltip label={activePath} side="bottom">
              <span className="px-1 text-muted-foreground/80">{`${parentDir}/`}</span>
            </Tooltip>
          </BreadcrumbItem>
        ) : null}
        {crumbs.map((crumb, index) => {
          const title = crumb.title === "" ? t(($) => $.editor.breadcrumbs.untitled) : crumb.title;
          return (
            <Fragment key={`${crumb.line}:${crumb.pos}`}>
              {(hasLeadingItem || index > 0) && (
                <BreadcrumbSeparator className="opacity-60 [&>svg]:size-3" />
              )}
              <BreadcrumbItem>
                <Tooltip label={t(($) => $.editor.breadcrumbs.goTo, { title })} side="bottom">
                  <BreadcrumbLink asChild>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => gotoRange(crumb.pos, crumb.pos)}
                    >
                      {title}
                    </button>
                  </BreadcrumbLink>
                </Tooltip>
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );

  if (inline) {
    return (
      <div className="flex min-w-0 flex-[0_999_auto] items-center overflow-hidden">
        <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
        {nav}
      </div>
    );
  }

  return nav;
}

export const Breadcrumbs = memo(BreadcrumbsBar);
