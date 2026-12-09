import { useState, type Dispatch, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { AiToolsTable } from "@/components/ai/AiToolsList";
import { describeError } from "@/lib/app-error";
import type { AppConfig } from "@/lib/tauri";

export interface McpToolsSettingsProps {
  cfg: AppConfig;
  configLoaded: boolean;
  persist: (next: AppConfig) => Promise<void>;
  setMsg: Dispatch<SetStateAction<{ ok: boolean; text: string } | null>>;
}

export function McpToolsSettings({ cfg, configLoaded, persist, setMsg }: Readonly<McpToolsSettingsProps>) {
  const { t } = useTranslation(["settings"]);
  const [toolsOpen, setToolsOpen] = useState(false);
  return (
    <div id="ai-tools" className="space-y-4">
      <div className="space-y-2 border-t pt-4">
        <p className="font-medium">{t(($) => $.settings.ai.cliAgents.capabilities.title)}</p>
        <label htmlFor="ai-pdf-capture" className="flex cursor-pointer items-start gap-2.5 text-xs">
          <Checkbox
            id="ai-pdf-capture"
            className="mt-0.5"
            checked={cfg.ai_pdf_capture !== false}
            disabled={!configLoaded}
            onCheckedChange={(checked) => {
              const on = checked === true;
              void persist({ ...cfg, ai_pdf_capture: on })
                .then(() => {
                  try {
                    localStorage.setItem("simpleafy:ai_pdf_capture", on ? "1" : "0");
                  } catch {
                    /* ignore */
                  }
                })
                .catch((err) => setMsg({ ok: false, text: describeError(err) }));
            }}
          />
          <span>
            <span className="font-medium text-foreground">
              {t(($) => $.settings.ai.cliAgents.pdfCapture.label)}
            </span>
            <span className="mt-0.5 block text-muted-foreground">
              {t(($) => $.settings.ai.cliAgents.pdfCapture.description)}
            </span>
          </span>
        </label>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <button
          type="button"
          onClick={() => setToolsOpen((v) => !v)}
          className="flex w-full items-center gap-1.5 p-3 text-left text-xs font-semibold hover:bg-accent/40"
          aria-expanded={toolsOpen}
        >
          <Sparkles className="size-3.5 text-primary" />
          {t(($) => $.settings.ai.cliAgents.tools.title)}
          {toolsOpen ? (
            <ChevronDown className="ml-auto size-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="ml-auto size-3.5 text-muted-foreground" />
          )}
        </button>
        {toolsOpen && (
          <div className="border-t px-3 pb-3 pt-2">
            <p className="mb-2 text-[0.6875rem] text-muted-foreground">
              {t(($) => $.settings.ai.cliAgents.tools.description)}
            </p>
            <AiToolsTable />
          </div>
        )}
      </div>
    </div>
  );
}
