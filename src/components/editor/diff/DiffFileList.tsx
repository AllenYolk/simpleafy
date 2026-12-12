import { useTranslation } from "react-i18next";
import { FileIcon } from "@/components/files/fileIcon";
import type { DiffFileItem, DiffFileStatus } from "@/store/diff";
import { basename, dirname } from "@/lib/path-utils";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<DiffFileStatus, string> = {
  A: "text-emerald-600 dark:text-emerald-400",
  M: "text-amber-600 dark:text-amber-400",
  D: "text-destructive",
  R: "text-sky-600 dark:text-sky-400",
  U: "text-muted-foreground",
};

interface DiffFileListProps {
  files: readonly DiffFileItem[];
  selectedPath: string;
  loading: boolean;
  onSelect: (path: string) => void;
}

export function DiffFileList({
  files,
  selectedPath,
  loading,
  onSelect,
}: Readonly<DiffFileListProps>) {
  const { t } = useTranslation(["editor"]);

  return (
    <aside
      data-testid="diff-file-list"
      aria-label={t(($) => $.editor.diff.changedFiles)}
      className="flex w-56 shrink-0 flex-col border-r border-border bg-sidebar/40"
    >
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-border/70 px-2.5 text-[0.6875rem] font-medium text-muted-foreground">
        <span>{t(($) => $.editor.diff.changedFiles)}</span>
        <span className="tabular-nums">{files.length}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {loading && files.length === 0 ? (
          <p className="px-2 py-3 text-[0.6875rem] text-muted-foreground">
            {t(($) => $.editor.diff.loadingFiles)}
          </p>
        ) : files.length === 0 ? (
          <p className="px-2 py-3 text-[0.6875rem] text-muted-foreground">
            {t(($) => $.editor.diff.noChangedFiles)}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {files.map((file) => {
              const selected = file.path === selectedPath;
              const name = basename(file.path);
              const dir = dirname(file.path);
              const hasStats =
                !file.unstored &&
                !file.binary &&
                ((file.insertions ?? 0) > 0 || (file.deletions ?? 0) > 0);
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    data-testid={`diff-file-item-${file.path}`}
                    aria-current={selected ? "true" : undefined}
                    onClick={() => onSelect(file.path)}
                    className={cn(
                      "flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[0.75rem] transition-colors",
                      selected
                        ? "bg-accent font-medium text-foreground"
                        : "text-foreground/85 hover:bg-accent/60",
                    )}
                  >
                    <FileIcon name={name} className="size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{name}</span>
                      {dir ? (
                        <span className="block truncate text-[0.625rem] text-muted-foreground">
                          {dir}
                        </span>
                      ) : null}
                      {file.unstored ? (
                        <span className="block truncate text-[0.625rem] text-muted-foreground">
                          {t(($) => $.editor.diff.unstoredShort)}
                        </span>
                      ) : null}
                    </span>
                    {hasStats ? (
                      <span className="shrink-0 font-mono text-[0.625rem] tabular-nums">
                        {(file.insertions ?? 0) > 0 ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {`+${file.insertions}`}
                          </span>
                        ) : null}
                        {(file.deletions ?? 0) > 0 ? (
                          <span className="ml-1 text-destructive">
                            {`−${file.deletions}`}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                    <span
                      aria-hidden="true"
                      className={cn(
                        "w-3 shrink-0 text-center font-mono text-[0.625rem] font-semibold",
                        STATUS_STYLE[file.status],
                      )}
                    >
                      {file.unstored ? "—" : file.status}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
