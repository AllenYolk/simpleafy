import { useTranslation } from "react-i18next";
import { Home } from "lucide-react";
import { AppLogo } from "@/components/layout/AppLogo";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function HomeBrandButton({
  onClick,
  className,
  compact = false,
  label,
  brand = "Simpleafy",
}: Readonly<{
  onClick: () => void;
  className?: string;
  compact?: boolean;
  label?: string;
  brand?: string;
}>) {
  const { t } = useTranslation(["shell"]);
  return (
    <Tooltip
      label={label ?? t(($) => $.shell.home.tooltip)}
      side="bottom"
      className={className}
    >
      <button
        type="button"
        data-toolbar-part="home"
        onClick={onClick}
        aria-label={label ?? t(($) => $.shell.home.ariaLabel)}
        className="group grid place-items-center rounded-[6px] px-1.5 py-1 text-[0.78125rem] font-medium tracking-tight text-[#5F6572] transition-colors hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2]"
      >
        <span data-toolbar-part="brand" className="col-start-1 row-start-1 flex items-center gap-1.5 group-hover:invisible">
          <AppLogo className="size-[18px] shrink-0 rounded-[4px]" />
          <span data-brand-label className={cn(compact && "invisible absolute")}>{brand}</span>
        </span>
        <span className="invisible col-start-1 row-start-1 flex items-center gap-1.5 group-hover:visible">
          <Home className="size-[18px] shrink-0" />
          <span data-brand-label className={cn(compact && "invisible absolute")}>{t(($) => $.shell.home.label)}</span>
        </span>
      </button>
    </Tooltip>
  );
}
