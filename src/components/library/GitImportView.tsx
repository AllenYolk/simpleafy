import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input, LITERAL_INPUT } from "@/components/ui/input";
import { hasRemotePassword, isAllowedRemoteUrl } from "@/lib/forge";

export function GitImportView({
  busy,
  onClone,
}: Readonly<{
  busy: boolean;
  onClone: (url: string) => void;
}>) {
  const { t } = useTranslation(["library", "errors"]);
  const [url, setUrl] = useState("");
  const urlId = useId();

  const typed = url.trim();
  const password = hasRemotePassword(typed);
  const canClone = !busy && !password && isAllowedRemoteUrl(typed);

  return (
    <div className="space-y-4">
      <section className="space-y-1.5">
        <label htmlFor={urlId} className="block text-xs font-medium text-muted-foreground">
          {t(($) => $.library.import.cloneLabel)}
        </label>
        <div className="flex items-center gap-2">
          <Input
            {...LITERAL_INPUT}
            id={urlId}
            data-testid="project-import-clone-url"
            value={url}
            disabled={busy}
            autoComplete="off"
            placeholder={t(($) => $.library.import.clonePlaceholder)}
            onChange={(event) => setUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && canClone) onClone(typed);
            }}
            className="font-mono text-xs"
          />
          <Button
            type="button"
            size="sm"
            data-testid="project-import-clone"
            disabled={!canClone}
            onClick={() => onClone(typed)}
          >
            {t(($) => $.library.import.cloneAction)}
          </Button>
        </div>
        {password ? (
          <p role="alert" className="text-xs text-destructive">
            {t(($) => $.errors.git.remote_has_password)}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{t(($) => $.library.import.cloneHint)}</p>
        )}
      </section>
    </div>
  );
}
