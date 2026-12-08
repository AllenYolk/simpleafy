import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, X } from "lucide-react";
import { cn } from "./cn";
import { modalCoordinator, visibleFocusable } from "./modal-coordinator";
import type { TemplatesKit } from "./types";

export function wrappedModalFocus(
  active: unknown,
  first: unknown,
  last: unknown,
  shift: boolean,
): "first" | "last" | null {
  if (shift && active === first) return "last";
  if (!shift && active === last) return "first";
  return null;
}

function trapDialogTab(event: KeyboardEvent, elements: HTMLElement[]): void {
  if (!elements.length) return;
  const first = elements[0];
  const last = elements.at(-1)!;
  const wrap = wrappedModalFocus(document.activeElement, first, last, event.shiftKey);
  if (!wrap) return;
  event.preventDefault();
  (wrap === "first" ? first : last).focus({ preventScroll: true });
}

/**
 * The blank-project form: a name and a cover colour. Every other way of
 * starting a piece of work (templates, the gallery, the packs) is gone, so
 * this dialog no longer carries a template picker.
 */
export function NewProjectDialog({
  open,
  busy = false,
  onClose,
  onCreate,
  kit,
  colorOptions,
  defaultColor,
  pickColor,
  allowEnterSubmit = true,
  allowClose = true,
}: Readonly<{
  open: boolean;
  busy?: boolean;
  onClose: () => void;
  onCreate: (name: string, color: string) => void | Promise<void>;
  kit: TemplatesKit;
  colorOptions: { name: string; hex: string }[];
  defaultColor: string;
  pickColor?: () => string;
  allowEnterSubmit?: boolean;
  allowClose?: boolean;
}>) {
  const { Button, Input, Tooltip, t } = kit;
  const [name, setName] = useState("");
  const [color, setColor] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const modalIdRef = useRef<symbol | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const allowCloseRef = useRef(allowClose);
  allowCloseRef.current = allowClose;

  const createChordRef = useRef<{ enabled: boolean; submit: () => Promise<void> }>({
    enabled: false,
    submit: async () => {},
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key !== "Enter") return;
      if (!createChordRef.current.enabled) return;
      event.preventDefault();
      void createChordRef.current.submit();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    setName("");
    setColor(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement as HTMLElement | null;
    const registeredId = modalCoordinator.add(openerRef.current);
    modalIdRef.current = registeredId;
    const isTopmost = () => modalCoordinator.isTop(registeredId);
    const focusable = () =>
      visibleFocusable(
        Array.from(
          dialogRef.current?.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ) ?? [],
        ),
      );
    const onKey = (event: KeyboardEvent) => {
      if (!isTopmost()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (allowCloseRef.current) onCloseRef.current();
      }
      if (event.key === "Tab") trapDialogTab(event, focusable());
    };
    const onFocus = (event: FocusEvent) => {
      if (!isTopmost() || dialogRef.current?.contains(event.target as Node)) return;
      focusable()[0]?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
      const restore = modalCoordinator.remove(registeredId);
      if (restore) restore.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    nameRef.current?.focus({ preventScroll: true });
  }, [open]);

  if (!open) {
    createChordRef.current.enabled = false;
    return null;
  }

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    await onCreate(trimmed, color ?? pickColor?.() ?? defaultColor);
  };

  const working = busy;
  const createLabel = busy ? t("dialog.creating") : t("dialog.create");
  createChordRef.current = {
    enabled: !working && Boolean(name.trim()),
    submit,
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        const modalId = modalIdRef.current;
        if (
          allowClose &&
          modalId &&
          modalCoordinator.isTop(modalId) &&
          event.target === event.currentTarget
        ) {
          onClose();
        }
      }}
    >
      <div // NOSONAR - the only handler is a stopPropagation guard, and Escape is the modal's keyboard path
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-project-title"
        data-testid="new-project-dialog"
        data-modal-surface=""
        data-tour="new-project-form"
        data-tour-name-valid={name.trim() ? "true" : "false"}
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-5 py-3">
          <h2 id="new-project-title" className="text-base font-semibold">
            {t("dialog.nameProject")}
          </h2>
          {allowClose ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              onClick={onClose}
              aria-label={t("dialog.close")}
            >
              <X className="size-4" />
            </Button>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 flex-col p-6">
          <label
            htmlFor="new-project-name"
            className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {t("dialog.projectName")}
          </label>
          <Input
            id="new-project-name"
            data-tour="project-name"
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (allowEnterSubmit && e.key === "Enter" && name.trim() && !working) {
                void submit();
              }
            }}
            placeholder={t("nameHint.blank")}
            className="rounded-md border border-input bg-background px-3 py-2 text-sm focus:border-ring"
          />

          {colorOptions.length > 0 && (
            <>
              <p className="mb-1.5 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("dialog.coverColor")}
              </p>
              <div className="flex flex-wrap items-center gap-2" data-tour="project-cover-color">
                {colorOptions.map((c) => {
                  const active = color === c.hex;
                  return (
                    <Tooltip key={c.hex} label={c.name}>
                      <button
                        type="button"
                        onClick={() => setColor(c.hex)}
                        aria-label={c.name}
                        aria-pressed={active}
                        className={cn(
                          "flex size-7 items-center justify-center rounded-full border-2 border-transparent transition-transform hover:scale-110 focus-visible:border-foreground/50",
                          active && "scale-110 border-background",
                        )}
                        style={{ background: c.hex }}
                      >
                        {active && (
                          <span className="flex size-4 items-center justify-center rounded-full bg-black/65 text-white shadow-sm">
                            <Check className="size-3 stroke-[3]" />
                          </span>
                        )}
                      </button>
                    </Tooltip>
                  );
                })}
              </div>
            </>
          )}

          <div className="mt-auto flex items-center justify-end gap-2 pt-6">
            <Button
              data-testid="create-project"
              data-tour="create-project"
              className="bg-primary text-primary-foreground hover:bg-primary"
              onClick={() => void submit()}
              disabled={working || !name.trim()}
            >
              {createLabel}
              {!working && <ArrowRight className="size-4" />}
              {!working && (
                <span className="inline-flex items-center gap-1">
                  <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded-[4px] bg-primary-foreground/20 px-1 font-sans text-[0.6875rem] font-medium text-primary-foreground">
                    {/Mac|iPhone|iPad/.test(navigator.platform) ? "\u2318" : "Ctrl"}
                  </kbd>
                  <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded-[4px] bg-primary-foreground/20 px-1 font-sans text-[0.6875rem] font-medium text-primary-foreground">
                    {"\u21B5"}
                  </kbd>
                </span>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
