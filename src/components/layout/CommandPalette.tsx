import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
  const [selectedValue, setSelectedValue] = useState("");
  const projectId = useFilesStore((s) => s.projectId);
  const projectKind = useFilesStore((s) => s.projectKind);
  const engine = useFilesStore((s) => s.engine);
  const engineLoaded = useFilesStore((s) => s.engineLoaded);
  const activePath = useFilesStore((s) => s.activePath);
  const cloudRevision = useCloudStore(
    (s) => `${s.status}:${s.state?.enabled ?? ""}:${s.syncing}`,
  );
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

  // The AI commands read the switch inside `when`, so the list has to be
  // rebuilt when the switch moves, not only when the context does.
  const aiOn = useAiEnabled();

  const groups = useMemo(() => {
    if (!open) return [];
    const cmds = commandsFor("palette", ctx);
    const search = query.trim();
    const visibleCommands = search
      ? cmds
          .map((command) => {
            const label = commandLabel(command, ctx);
            const searchValue =
              `${label} ${commandKeywords(command, ctx)} ${commandAliasSearchText(command.slash)}`;
            return {
              command,
              score: defaultFilter(searchValue, search),
            };
          })
          .filter(({ score }) => score > 0)
          .sort((left, right) => right.score - left.score)
          .map(({ command }) => command)
      : cmds;
    const byGroup = new Map<string, typeof cmds>();
    for (const c of visibleCommands) {
      const g = commandGroup(c, ctx) ?? t(($) => $.shell.commandGroups.commands);
      const list = byGroup.get(g);
      if (list) list.push(c);
      else byGroup.set(g, [c]);
    }
    void cloudRevision;
    return [...byGroup.entries()];
  }, [aiOn, cloudRevision, ctx, open, query, t]);

  const bestMatchValue = useMemo(() => {
    const command =
      groups.flatMap(([, cmds]) => cmds).find((entry) => !commandDisabled(entry, ctx)) ??
      groups[0]?.[1][0];
    if (!command) return "";
    void cloudRevision;
    return `${commandLabel(command, ctx)} ${commandKeywords(command, ctx)} ${commandAliasSearchText(command.slash)}`;
  }, [cloudRevision, ctx, groups]);

  useEffect(() => {
    setSelectedValue(bestMatchValue);
  }, [bestMatchValue]);

  return (
    <CommandDialogShell
      open={open}
      onOpenChange={setPaletteOpen}
      onCloseAutoFocus={handleCloseAutoFocus}
      label={t(($) => $.shell.commandPalette.label)}
      shouldFilter={false}
      value={selectedValue}
      onValueChange={setSelectedValue}
      query={query}
      onQueryChange={setQuery}
      placeholder={t(($) => $.shell.commandPalette.placeholder)}
      listRef={listRef}
      listClassName="max-h-[min(64vh,420px)]"
    >
      <Command.Empty className="py-6 text-center text-sm text-muted-foreground">
        {t(($) => $.shell.commandPalette.empty)}
      </Command.Empty>

      {groups.map(([heading, cmds]) => (
        <Command.Group
          key={heading}
          heading={heading}
          className={COMMAND_GROUP}
        >
          {cmds.map((c) => {
            const disabledReason = commandDisabled(c, ctx) || undefined;
            return (
              <PaletteItem
                key={c.id}
                icon={c.icon?.(ctx)}
                label={commandLabel(c, ctx)}
                hint={commandHint(c, ctx)}
                disabledReason={disabledReason}
                keys={commandKeys(c, ctx)}
                searchValue={`${commandLabel(c, ctx)} ${commandKeywords(c, ctx)} ${commandAliasSearchText(c.slash)}`}
                onSelect={disabledReason ? undefined : run(() => c.run(ctx))}
              />
            );
          })}
        </Command.Group>
      ))}
    </CommandDialogShell>
  );
}

function PaletteItem({
  icon,
  label,
  hint,
  disabledReason,
  keys,
  searchValue,
  onSelect,
}: Readonly<{
  icon: ReactNode;
  label: string;
  hint?: string;
  disabledReason?: string;
  keys?: string;
  searchValue: string;
  onSelect?: () => void;
}>) {
  const disabled = Boolean(disabledReason);
  return (
    <Command.Item
      value={searchValue}
      disabled={disabled}
      onSelect={disabled ? undefined : onSelect}
      aria-keyshortcuts={ariaKeyShortcuts(keys)}
      className={COMMAND_ITEM}
    >
      <span className="shrink-0 text-muted-foreground">{icon}</span>
      <span className="min-w-0 truncate">{label}</span>
      {(disabledReason || keys || hint) && (
        <span className="ml-auto flex shrink-0 items-center gap-2.5 pl-3">
          {disabledReason ? (
            <span className="max-w-[220px] truncate text-[0.6875rem] text-muted-foreground">
              {disabledReason}
            </span>
          ) : (
            !keys && hint && <span className="text-xs text-muted-foreground">{hint}</span>
          )}
          {keys && <MenuKeys keys={keys} className="ml-0 pl-0" />}
        </span>
      )}
    </Command.Item>
  );
}
