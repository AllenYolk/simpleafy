import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FileText, Heading } from "lucide-react";
import { Command, defaultFilter } from "cmdk";
import { useTranslation } from "react-i18next";
import {
  commandDisabled,
  commandGroup,
  commandHint,
  commandKeys,
  commandKeywords,
  commandLabel,
  commandsFor,
  type AppContext,
} from "@simpleafy/registry";
import { useCloudStore } from "@/store/cloud";
import { useSettingsStore } from "@/store/settings";
import { useAiEnabled } from "@/store/ai-gate";
import { useFilesStore } from "@/store/files";
import { useIndexStore } from "@/store/project-index";
import { basename } from "@/lib/path-utils";
import type { OutlineItem } from "@/lib/index/outline";
import { acceptedProjectSnapshot } from "@/lib/project-intelligence/current";
import { jumpToOutlineItem, useDocumentOutline } from "./use-document-outline";
import { useTheme } from "@/lib/theme";
import { commandAliasSearchText } from "@/lib/command-search";
import { matchesShortcut, useShortcutStore } from "@/store/shortcuts";
import { useTourStore } from "@/store/tours";
import { E2E_HOOKS } from "@/lib/e2e-flags";
import { useModalLayer } from "@/components/ui/use-modal-accessibility";
import { useScrollTopOnChange } from "@/hooks/use-scroll-top-on-change";
import { COMMAND_GROUP, COMMAND_ITEM, CommandDialogShell } from "@/components/ui/command-dialog";
import { MenuKeys } from "@/components/ui/kbd";
import { ariaKeyShortcuts } from "@/lib/keyboard";

export function CommandPalette() {
  const open = useSettingsStore((s) => s.paletteOpen);
  useModalLayer(open);
  const setPaletteOpen = useSettingsStore((s) => s.setPaletteOpen);
  const [query, setQuery] = useState("");
  const listRef = useScrollTopOnChange(query);
  const projectId = useFilesStore((s) => s.projectId);
  const projectKind = useFilesStore((s) => s.projectKind);
  const engine = useFilesStore((s) => s.engine);
  const engineLoaded = useFilesStore((s) => s.engineLoaded);
  const activePath = useFilesStore((s) => s.activePath);
  const { theme } = useTheme();
  const { t } = useTranslation(["common", "shell"]);

  const pendingRunRef = useRef<(() => void) | null>(null);
  const closingFromCommandRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  const flushPendingRun = useCallback(() => {
    const fn = pendingRunRef.current;
    pendingRunRef.current = null;
    closingFromCommandRef.current = false;
    if (!fn) return;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      fn();
    });
  }, []);

  const close = useCallback(() => setPaletteOpen(false), [setPaletteOpen]);
  const run = useCallback(
    (fn: () => void) => () => {
      pendingRunRef.current = fn;
      closingFromCommandRef.current = true;
      close();
    },
    [close],
  );

  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      if (!closingFromCommandRef.current) return;
      event.preventDefault();
      flushPendingRun();
    },
    [flushPendingRun],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useTourStore.getState().activeTourId) return;
      if (matchesShortcut(e, useShortcutStore.getState().bindings.commandPalette)) {
        e.preventDefault();
        setPaletteOpen(!useSettingsStore.getState().paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPaletteOpen]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      if (pendingRunRef.current) flushPendingRun();
    }
  }, [flushPendingRun, open]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!E2E_HOOKS || !open) return;
    const setE2eQuery = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== "string") {
        return;
      }
      setQuery(event.detail);
    };
    window.addEventListener("simpleafy:e2e-command-query", setE2eQuery);
    return () =>
      window.removeEventListener("simpleafy:e2e-command-query", setE2eQuery);
  }, [open]);

  const ctx = useMemo<AppContext>(
    () => ({
      projectId,
      projectKind,
      theme,
      documentEngineId: engine.id,
      documentEngineLoaded: engineLoaded,
      activeDocumentPath: activePath,
    }),
    [
      activePath,
      engine.id,
      engineLoaded,
      projectId,
      projectKind,
      theme,
    ],
  );

  return (
    <CommandDialogShell
      open={open}
      onOpenChange={setPaletteOpen}
      onCloseAutoFocus={handleCloseAutoFocus}
      label={t(($) => $.shell.commandPalette.label)}
      shouldFilter={false}
      query={query}
      onQueryChange={setQuery}
      placeholder={t(($) => $.shell.commandPalette.placeholder)}
      listRef={listRef}
      listClassName="max-h-[min(64vh,420px)]"
    >
      <Command.Empty className="py-6 text-center text-sm text-muted-foreground">
        {t(($) => $.shell.commandPalette.empty)}
      </Command.Empty>

      <PaletteResults ctx={ctx} search={query.trim()} run={run} />
    </CommandDialogShell>
  );
}

function PaletteResults({ ctx, search, run }: {
  ctx: AppContext;
  search: string;
  run: (fn: () => void) => () => void;
}) {
  const { t } = useTranslation(["common", "shell"]);
  // Command visibility and labels also depend on these switches.
  useAiEnabled();
  useCloudStore((s) => `${s.status}:${s.state?.enabled ?? ""}:${s.syncing}`);
  const tree = useFilesStore((s) => s.tree);
  const { items, title } = useDocumentOutline("document", false);
  const snapshot = useIndexStore((s) => acceptedProjectSnapshot(s.intelligenceState, ctx.projectId));
  const paths = useMemo(
    () => new Set(tree.filter((f) => !f.is_dir && !f.unreadable).map((f) => f.path)),
    [tree],
  );
  const headings = useMemo(
    () => snapshot ? items.map((item) => ({ item, label: title(item) })) : [],
    [items, snapshot, title],
  );
  const matches: Array<{ group: string; score: number; row: ReactNode }> = [];

  for (const c of commandsFor("palette", ctx)) {
    const label = commandLabel(c, ctx);
    const score = search
      ? defaultFilter(`${label} ${commandKeywords(c, ctx)} ${commandAliasSearchText(c.slash)}`, search)
      : 1;
    if (!score) continue;
    const disabledReason = commandDisabled(c, ctx) || undefined;
    matches.push({
      group: commandGroup(c, ctx) ?? t(($) => $.shell.commandGroups.commands),
      score,
      row: (
        <PaletteItem
          key={c.id}
          icon={c.icon?.(ctx)}
          label={label}
          hint={commandHint(c, ctx)}
          disabledReason={disabledReason}
          keys={commandKeys(c, ctx)}
          value={c.id}
          onSelect={disabledReason ? undefined : run(() => c.run(ctx))}
        />
      ),
    });
  }

  if (search && ctx.projectId) {
    const needle = search.toLowerCase();
    const addTarget = (path: string, label: string, section?: OutlineItem) => {
      const target = section ? label : path;
      if (!target.toLowerCase().includes(needle)) return;
      const group = section ? t(($) => $.shell.commandPalette.sections) : t(($) => $.shell.commandPalette.files);
      const value = section ? `section:${path}:${section.from}` : `file:${path}`;
      const hint = section ? `${path}:${section.line}` : path === label ? undefined : path;
      const openTarget = () => {
        const files = useFilesStore.getState();
        if (files.projectId !== ctx.projectId) return;
        if (!files.tree.some((f) => f.path === path && !f.is_dir && !f.unreadable)) return;
        if (section) {
          const { intelligenceState } = useIndexStore.getState();
          if (snapshot === acceptedProjectSnapshot(intelligenceState, files.projectId)) jumpToOutlineItem(section);
          return;
        }
        useSettingsStore.getState().revealEditor();
        void files.openFile(path);
      };
      matches.push({
        group,
        score: defaultFilter(label, search) || defaultFilter(target, search),
        row: (
          <PaletteItem
            key={value}
            value={value}
            icon={section ? <Heading className="size-4" /> : <FileText className="size-4" />}
            label={label}
            hint={hint}
            ariaLabel={[group, label, hint].filter(Boolean).join(", ")}
            onSelect={run(openTarget)}
          />
        ),
      });
    };
    for (const path of paths) addTarget(path, basename(path));
    for (const { item, label } of headings) {
      if (paths.has(item.file)) addTarget(item.file, label, item);
    }
  }

  const groups = new Map<string, ReactNode[]>();
  for (const { group, row } of matches.sort((a, b) => b.score - a.score)) {
    const rows = groups.get(group);
    if (rows) rows.push(row);
    else groups.set(group, [row]);
  }
  return Array.from(groups, ([heading, rows]) => (
    <Command.Group key={heading} heading={heading} className={COMMAND_GROUP}>
      {rows}
    </Command.Group>
  ));
}

function PaletteItem({
  icon,
  label,
  hint,
  disabledReason,
  keys,
  ariaLabel,
  value,
  onSelect,
}: Readonly<{
  icon: ReactNode;
  label: string;
  hint?: string;
  disabledReason?: string;
  keys?: string;
  ariaLabel?: string;
  value: string;
  onSelect?: () => void;
}>) {
  const disabled = Boolean(disabledReason);
  return (
    <Command.Item
      value={value}
      aria-label={ariaLabel}
      disabled={disabled}
      onSelect={disabled ? undefined : onSelect}
      aria-keyshortcuts={ariaKeyShortcuts(keys)}
      className={COMMAND_ITEM}
    >
      <span className="shrink-0 text-muted-foreground">{icon}</span>
      <span className="min-w-0 truncate">{label}</span>
      {(disabledReason || keys || hint) && (
        <span className="ml-auto flex max-w-[60%] shrink-0 items-center gap-2.5 pl-3">
          {disabledReason ? (
            <span className="max-w-[220px] truncate text-[0.6875rem] text-muted-foreground">
              {disabledReason}
            </span>
          ) : (
            !keys && hint && <span className="break-all text-right text-xs text-muted-foreground">{hint}</span>
          )}
          {keys && <MenuKeys keys={keys} className="ml-0 pl-0" />}
        </span>
      )}
    </Command.Item>
  );
}
