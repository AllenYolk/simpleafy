import { createContext, useContext, useMemo, type HTMLAttributes, type ReactNode } from "react";
import { PanelLeftClose, PanelRightClose } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { PANE_BAR_CLASS, PaneDragGrip, usePaneBar } from "@/components/layout/pane-reorder";
import { useSettingsStore } from "@/store/settings";
import { paneSide, usePaneLayoutStore } from "@/store/pane-layout";
import { cn } from "@/lib/utils";

interface AssistantShellValue {
  leading: ReactNode;
}

const AssistantShellContext = createContext<AssistantShellValue | null>(null);

export function AssistantShellProvider({
  leading,
  children,
}: Readonly<{
  leading: ReactNode;
  children: ReactNode;
}>) {
  const value = useMemo(() => ({ leading }), [leading]);
  return <AssistantShellContext.Provider value={value}>{children}</AssistantShellContext.Provider>;
}

export function useAssistantShellLeading(): ReactNode {
  return useContext(AssistantShellContext)?.leading ?? null;
}

export function AssistantShellHeader({
  leading,
  actions,
  children,
  className,
  ...rest
}: Readonly<HTMLAttributes<HTMLDivElement> & {
  leading?: ReactNode;
  actions?: ReactNode;
}>) {
  const { t } = useTranslation(["shell"]);
  const assistantOpen = useSettingsStore((state) => state.assistantOpen);
  const paneBar = usePaneBar();
  const HideIcon = usePaneLayoutStore((state) => paneSide(state.layout, "assistant")) === "left" ? PanelLeftClose : PanelRightClose;
  return (
    <div
      {...paneBar}
      className={cn(
        "flex h-[36px] shrink-0 items-center gap-[6px] border-b-[0.5px] border-[rgba(15,23,42,0.07)] bg-[var(--surface-card)] px-[10px] dark:border-[rgba(255,255,255,0.07)]",
        PANE_BAR_CLASS,
        className,
      )}
      {...rest}
    >
      <PaneDragGrip pane="assistant" />
      {leading}
      {children}
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        {actions}
        {assistantOpen && <Tooltip label={t(($) => $.shell.dock.assistant.hide)}>
          <button type="button" data-testid="assistant-hide" aria-label={t(($) => $.shell.dock.assistant.hide)}
            onClick={() => useSettingsStore.getState().setAssistantOpen(false)}
            className="flex size-[26px] items-center justify-center rounded-[6px] text-[#5F6572] transition-colors hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2] [&_svg]:size-[14px]">
            <HideIcon className="size-[14px]" />
          </button>
        </Tooltip>}
      </div>
    </div>
  );
}

