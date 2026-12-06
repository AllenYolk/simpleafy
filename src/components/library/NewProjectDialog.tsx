import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  NewProjectDialog as NewProjectDialogCore,
  type TemplatesKit,
} from "@oleafly/templates";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import { ProjectImportDialog } from "@/components/library/ProjectImportDialog";
import { ProjectKindChooser, type ProjectKind } from "@/components/library/ProjectKindChooser";
import { BOOK_COLOR_OPTIONS, DEFAULT_BOOK_COLOR, randomBookColor } from "@/components/library/Book";

const FOCUS_RESTORE_FRAMES = 12;

export function NewProjectDialog(props: Readonly<{
  open: boolean;
  busy?: boolean;
  onClose: () => void;
  onCreate: (name: string, color: string) => void | Promise<void>;
  /** A project has been created and opened: the flow is over. */
  onProjectOpened?: () => void;
  allowEnterSubmit?: boolean;
  allowClose?: boolean;
}>) {
  const { t } = useTranslation(["templates"]);
  const kit = useMemo<TemplatesKit>(
    () => ({
      Button,
      Input,
      Tooltip,
      t: (key, params) =>
        (t as unknown as (k: string, p?: Record<string, unknown>) => string)(
          `templates:package.${key}`,
          params,
        ),
    }),
    [t],
  );
  const [kind, setKind] = useState<ProjectKind | null>(null);
  const [armed, setArmed] = useState(!props.open);
  useEffect(() => {
    if (!props.open) setArmed(true);
  }, [props.open]);
  const flowOpen = props.open && armed;
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (flowOpen) {
      openerRef.current = document.activeElement as HTMLElement | null;
      return;
    }
    setKind(null);
    const opener = openerRef.current;
    openerRef.current = null;
    if (!opener?.isConnected) return;
    let frame = 0;
    let attempts = 0;
    const restore = () => {
      if (!opener.isConnected) return;
      const active = document.activeElement;
      if (active !== null && active !== document.body && active !== opener) return;
      if (active !== opener) opener.focus();
      attempts += 1;
      if (attempts < FOCUS_RESTORE_FRAMES) frame = requestAnimationFrame(restore);
    };
    opener.focus();
    frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [flowOpen]);
  return (
    <>
      {/* Unmounted the moment a starting point is chosen: a dialog Radix is
          still animating out keeps a full-screen overlay over the workspace
          the user has just landed in. */}
      {kind === null && (
        <ProjectKindChooser
          open={flowOpen}
          allowClose={props.allowClose !== false}
          onClose={props.onClose}
          onChoose={setKind}
        />
      )}
      <NewProjectDialogCore
        open={flowOpen && kind === "blank"}
        busy={props.busy}
        onClose={props.onClose}
        onCreate={props.onCreate}
        kit={kit}
        colorOptions={BOOK_COLOR_OPTIONS}
        defaultColor={DEFAULT_BOOK_COLOR}
        pickColor={randomBookColor}
        allowEnterSubmit={props.allowEnterSubmit}
        allowClose={props.allowClose !== false}
      />
      <ProjectImportDialog
        open={flowOpen && kind === "import"}
        onClose={props.onClose}
        onImported={props.onProjectOpened}
      />
    </>
  );
}
