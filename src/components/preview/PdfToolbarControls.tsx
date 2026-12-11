import { Fragment, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Columns2,
  Contrast,
  Download,
  EyeOff,
  FileText,
  ListTree,
  Maximize,
  Minimize,
  MoreHorizontal,
  PanelTopClose,
  PanelTopOpen,
  PencilLine,
  RectangleVertical,
  RotateCw,
  Search,
  SquareArrowOutUpRight,
  SquareDashedMousePointer,
  ZoomIn,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuPortal,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DIVIDER_WIDTH, ICON_BUTTON_WIDTH, fitCount, useAvailableWidth, type ToolbarControl } from "@/components/ui/toolbar-overflow";
import type { PdfLayout, PdfRotation, PdfViewerHandle } from "@/components/pdf/PdfViewer";
import { i18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { MAX_PREVIEW_SCALE, MIN_PREVIEW_SCALE } from "./preview-zoom";
import type { PdfAnnotationsToolbar } from "./use-pdf-annotations";
import { Spinner } from "@/components/ui/spinner";

type Setter<T> = Dispatch<SetStateAction<T>>;
export interface PdfToolbarControlsProps {
  isImage: boolean;
  hasDocument: boolean;
  numPages: number;
  page: number;
  pageInput: string;
  setPageInput: Setter<string>;
  jumpToPage: () => void;
  pdfRef: RefObject<PdfViewerHandle | null>;
  layout: PdfLayout;
  setLayout: Setter<PdfLayout>;
  outlineOpen: boolean;
  setOutlineOpen: Setter<boolean>;
  searchOpen: boolean;
  setSearchOpen: Setter<boolean>;
  searchInputRef: RefObject<HTMLInputElement | null>;
  setSearchInput: Setter<string>;
  scale: number;
  setScale: Setter<number>;
  setClampedScale: (scale: number) => void;
  userZoom: (mutate: () => void) => void;
  fitPreview: (mode: "width" | "height") => void;
  exporting?: boolean;
  exportDisplayedPreview?: () => void;
  downloadActionLabel?: () => string;
  inverted: boolean;
  setInverted: (value: boolean) => void;
  rotation: PdfRotation;
  rotationPending: boolean;
  onRotate: () => void;
  isFs: boolean;
  setFsToolbarHidden: Setter<boolean>;
  toggleFullscreen: () => void;
  detached?: boolean;
  onWindow?: () => void;
  onCopyPath?: () => void;
  annotations?: PdfAnnotationsToolbar | null;
}

const ZOOM_PRESETS = [0.25, 0.5, 0.75, 1, 1.5, 2, 4];

const PAGE_LAYOUTS: readonly {
  value: PdfLayout;
  label: () => string;
  icon: typeof RectangleVertical;
}[] = [
  {
    value: "single",
    label: () => i18n.t(($) => $.preview.pageLayout.single),
    icon: RectangleVertical,
  },
  {
    value: "double",
    label: () => i18n.t(($) => $.preview.pageLayout.double),
    icon: Columns2,
  },
];

export function PdfToolbarControls({
  isImage, hasDocument, numPages, page, pageInput, setPageInput, jumpToPage, pdfRef, layout, setLayout, outlineOpen, setOutlineOpen, searchOpen, setSearchOpen, searchInputRef, setSearchInput, scale, setScale, setClampedScale, userZoom, fitPreview, exporting = false, exportDisplayedPreview, downloadActionLabel, inverted, setInverted, rotation, rotationPending, onRotate, isFs, setFsToolbarHidden, toggleFullscreen, detached = false, onWindow, onCopyPath, annotations = null
}: Readonly<PdfToolbarControlsProps>) {
  const pdfShown = hasDocument;
  const { t } = useTranslation(["preview", "ai", "annotations"]);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const { containerRef: pdfToolbarRef, availableWidth: pdfToolbarWidth } =
    useAvailableWidth();
  const iconControl = (
    id: string,
    Icon: typeof ZoomIn,
    label: string,
    onClick: () => void,
    options: {
      disabled?: boolean;
      active?: boolean;
      tooltip?: string;
      busy?: boolean;
    } = {},
  ): ToolbarControl => ({
    id,
    width: ICON_BUTTON_WIDTH,
    render: () => (
      <Tooltip label={options.tooltip ?? label}>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "size-[26px] rounded-[6px] text-[#5F6572] hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2] [&_svg]:size-[14px]",
            options.active && "bg-[var(--nav-track)] text-[#18191D] dark:text-[#ECEEF2]",
          )}
          disabled={options.disabled || options.busy}
          onClick={onClick}
          aria-label={label}
          {...(options.busy ? { "aria-busy": true } : {})}
          {...(options.active === undefined ? {} : { "aria-pressed": options.active })}
        >
          {options.busy ? (
            <Spinner size="sm" />
          ) : (
            <Icon className="size-[14px]" />
          )}
        </Button>
      </Tooltip>
    ),
    renderMenu: () => (
      <DropdownMenuItem
        key={id}
        aria-label={label}
        role={options.active === undefined ? "menuitem" : "menuitemcheckbox"}
        aria-checked={options.active}
        className={cn(options.active && "bg-accent text-foreground")}
        disabled={options.disabled || options.busy}
        onSelect={onClick}
      >
        <Icon className="size-4" />
        {label}
      </DropdownMenuItem>
    ),
  });

  const pdfDivider = (id: string): ToolbarControl => ({
    id,
    width: DIVIDER_WIDTH,
    render: () => <div className="mx-[2px] h-[14px] w-px shrink-0 bg-[rgba(15,23,42,0.07)] dark:bg-[rgba(255,255,255,0.07)]" />,
    renderMenu: () => <DropdownMenuSeparator key={id} />,
  });

  const zoomOut = () =>
    userZoom(() => setScale((s) => Math.max(MIN_PREVIEW_SCALE, s - 0.2)));
  const zoomIn = () =>
    userZoom(() => setScale((s) => Math.min(MAX_PREVIEW_SCALE, s + 0.2)));
  const zoomMenuItems = () => (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem disabled={scale >= MAX_PREVIEW_SCALE} onSelect={zoomIn}>
          {t(($) => $.preview.zoom.in)}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={scale <= MIN_PREVIEW_SCALE} onSelect={zoomOut}>
          {t(($) => $.preview.zoom.out)}
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onSelect={() => userZoom(() => fitPreview("width"))}>
          {t(($) => $.preview.zoom.fitToWidth)}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => userZoom(() => fitPreview("height"))}>
          {t(($) => $.preview.zoom.fitToHeight)}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => userZoom(() => setScale(1))}>
          {t(($) => $.preview.zoom.reset)}
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        {ZOOM_PRESETS.map((preset) => (
          <DropdownMenuItem
            key={preset}
            onSelect={() => userZoom(() => setClampedScale(preset))}
          >
            {t(($) => $.preview.zoom.percent, { percent: Math.round(preset * 100) })}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </>
  );

  const buildPreviewToolbarGroups = () => {
    const layoutGroup: ToolbarControl[] = [];
    const pageGroup: ToolbarControl[] = [];
    const findGroup: ToolbarControl[] = [];
    const annotationGroup: ToolbarControl[] = [];
    const viewGroup: ToolbarControl[] = [];
    const zoomGroup: ToolbarControl[] = [];
    const inkGroup: ToolbarControl[] = [];
    const fileGroup: ToolbarControl[] = [];
    const windowGroup: ToolbarControl[] = [];
    if (numPages > 0 && !isImage) {
      if (numPages > 1) {
        layoutGroup.push(
          {
            id: "layout",
            width: 62,
            render: () => (
              <div
                role="radiogroup"
                aria-label={t(($) => $.preview.pageLayout.group)}
                className="flex shrink-0 items-center gap-0.5 rounded-md bg-muted/70 p-0.5"
              >
                {PAGE_LAYOUTS.map(({ value, label, icon: Icon }) => (
                  <Tooltip key={value} label={label()}>
                    <Button
                      variant="ghost"
                      size="icon"
                      role="radio"
                      className={cn(
                        "size-6 rounded-[4px]",
                        layout === value &&
                          "bg-background text-foreground shadow-[0_1px_2px_oklch(0_0_0/0.08)]",
                      )}
                      onClick={() => setLayout(value)}
                      aria-label={label()}
                      aria-checked={layout === value}
                    >
                      <Icon className="size-3.5" />
                    </Button>
                  </Tooltip>
                ))}
              </div>
            ),
            renderMenu: () => (
              <DropdownMenuRadioGroup
                key="layout"
                aria-label={t(($) => $.preview.pageLayout.group)}
                value={layout}
                onValueChange={(value) =>
                  setLayout(value === "double" ? "double" : "single")
                }
              >
                {PAGE_LAYOUTS.map(({ value, label, icon: Icon }) => (
                  <DropdownMenuRadioItem key={value} value={value}>
                    <Icon className="size-4" />
                    {label()}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            ),
          },
        );
      }
      pageGroup.push(
        {
          id: "page-nav",
          width: numPages > 1 ? 140 : 80,
          render: () => (
            <>
              {numPages > 1 && (
              <Tooltip label={t(($) => $.preview.pages.previous)}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-[26px] rounded-[6px] text-[#5F6572] hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2] [&_svg]:size-[14px]"
                  disabled={page <= 1}
                  onClick={() => pdfRef.current?.gotoPage(page - (layout === "double" ? 2 : 1))}
                  aria-label={t(($) => $.preview.pages.previous)}
                >
                  <ChevronUp className="size-[14px]" />
                </Button>
              </Tooltip>
              )}
              <div className="inline-flex h-[24px] shrink-0 items-center gap-[3px] rounded-[6px] border-[1px] border-transparent bg-[rgba(15,23,42,0.045)] px-[7px] text-[0.71875rem] tabular-nums whitespace-nowrap text-[#18191D] transition-colors focus-within:border-[var(--signal)] focus-within:ring-2 focus-within:ring-[var(--signal)]/15 dark:bg-[rgba(255,255,255,0.055)] dark:text-[#ECEEF2]">
                <Input
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      // Commit through onBlur only. Jumping here as well sends
                      // two scroll commands before the viewer can settle; the
                      // handled Enter must not reach native/default actions
                      // after the input has relinquished focus.
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={jumpToPage}
                  onFocus={(e) => e.target.select()}
                  aria-label={t(($) => $.preview.pages.number)}
                  className="h-[18px] w-6 rounded border-0 bg-transparent px-0 py-0 text-center text-[0.71875rem] leading-none text-[#18191D] shadow-none outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:border-transparent focus-visible:bg-[var(--surface-card)] focus-visible:outline-none focus-visible:ring-0 dark:text-[#ECEEF2]"
                />
                <span className="text-[#5F6572] dark:text-[#9DA3B0]">{t(($) => $.preview.pages.ofTotal, { total: numPages })}</span>
              </div>
              {numPages > 1 && (
              <Tooltip label={t(($) => $.preview.pages.next)}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-[26px] rounded-[6px] text-[#5F6572] hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2] [&_svg]:size-[14px]"
                  disabled={page >= numPages}
                  onClick={() => pdfRef.current?.gotoPage(page + (layout === "double" ? 2 : 1))}
                  aria-label={t(($) => $.preview.pages.next)}
                >
                  <ChevronDown className="size-[14px]" />
                </Button>
              </Tooltip>
              )}
            </>
          ),
          renderMenu: () => numPages === 1 ? (
            <DropdownMenuItem key="page-nav" disabled>
              {t(($) => $.preview.pages.pageOfTotal, { page, total: numPages })}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuSub key="page-nav">
              <DropdownMenuSubTrigger>
                <FileText className="size-4" />
                {t(($) => $.preview.pages.pageOfTotal, {
                  page,
                  total: numPages,
                })}
              </DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent className="min-w-44">
                  <DropdownMenuItem
                    disabled={page <= 1}
                    onSelect={() => pdfRef.current?.gotoPage(page - (layout === "double" ? 2 : 1))}
                  >
                    <ChevronUp className="size-4" />
                    {t(($) => $.preview.pages.previous)}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={page >= numPages}
                    onSelect={() => pdfRef.current?.gotoPage(page + (layout === "double" ? 2 : 1))}
                  >
                    <ChevronDown className="size-4" />
                    {t(($) => $.preview.pages.next)}
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
          ),
        },
      );
    }
    if (pdfShown && !isImage) {
      findGroup.push(
        iconControl(
          "outline",
          ListTree,
          t(($) => $.preview.outline.open),
          () => setOutlineOpen((open) => !open),
          { active: outlineOpen },
        ),
        iconControl("search", Search, t(($) => $.preview.search.open), () => {
          setSearchOpen((open) => {
            const next = !open;
            if (next) {
              requestAnimationFrame(() =>
                searchInputRef.current?.focus({ preventScroll: true }),
              );
            } else {
              setSearchInput("");
            }
            return next;
          });
        }, { active: searchOpen }),
      );
      if (annotations) {
        annotationGroup.push(
          iconControl(
            "annotate-region",
            SquareDashedMousePointer,
            t(($) => $.annotations.toolbar.region),
            annotations.toggleRegionMode,
            { active: annotations.regionMode },
          ),
          iconControl(
            "annotations",
            PencilLine,
            t(($) => $.annotations.toolbar.list, { n: annotations.count }),
            annotations.togglePanel,
            { active: annotations.panelOpen },
          ),
          iconControl("annotation-marks", EyeOff, t(($) => $.annotations.toolbar.hide), annotations.toggleMarks, {
            active: !annotations.marksShown,
          }),
        );
      }
    }
    zoomGroup.push({
      id: "zoom",
      width: 68,
      render: () => (
          <DropdownMenu open={zoomMenuOpen} onOpenChange={setZoomMenuOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-[24px] min-w-0 gap-[3px] rounded-[6px] bg-[rgba(15,23,42,0.045)] px-[7px] text-[0.71875rem] tabular-nums whitespace-nowrap text-[#18191D] hover:bg-[rgba(15,23,42,0.08)] dark:bg-[rgba(255,255,255,0.055)] dark:text-[#ECEEF2] dark:hover:bg-[rgba(255,255,255,0.1)] [&_svg]:size-[12px] [&_svg]:text-[#5F6572] dark:[&_svg]:text-[#9DA3B0]"
                data-testid={detached ? "detached-preview-zoom" : undefined}
                aria-label={t(($) => $.preview.zoom.percentLabel, {
                  percent: Math.round(scale * 100),
                })}
                disabled={!hasDocument}
              >
                {t(($) => $.preview.zoom.percent, { percent: Math.round(scale * 100) })}
                <ChevronDown data-icon="inline-end" className="size-[12px]" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="min-w-40">
              {zoomMenuItems()}
            </DropdownMenuContent>
          </DropdownMenu>
      ),
      renderMenu: () => (
        <DropdownMenuSub key="zoom">
          <DropdownMenuSubTrigger>
            <ZoomIn className="size-4" />
            {t(($) => $.preview.zoom.menuLabel, {
              percent: Math.round(scale * 100),
            })}
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent className="min-w-40">
              {zoomMenuItems()}
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      ),
    });
    const invertLabel = t(($) => $.preview.actions.invert);
    const downloadTooltip = isImage
      ? t(($) => $.preview.actions.downloadImage)
      : t(($) => $.preview.actions.downloadDisplayedPdf);
    const downloadMenuLabel = isImage
      ? t(($) => $.preview.actions.downloadImage)
      : t(($) => $.preview.actions.downloadPdf);
    if (exportDisplayedPreview) {
      const download = exportDisplayedPreview;
      fileGroup.push(
      {
        id: "download",
        width: ICON_BUTTON_WIDTH,
        render: () => (
          <Tooltip label={downloadTooltip}>
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              disabled={!hasDocument || exporting}
              onClick={() => void download()}
              aria-label={downloadActionLabel?.() ?? downloadMenuLabel}
            >
              {exporting ? (
                <Spinner size="sm" />
              ) : (
                <Download className="size-3.5" />
              )}
            </Button>
          </Tooltip>
        ),
        renderMenu: () => (
          <DropdownMenuItem
            key="download"
            aria-label={downloadActionLabel?.() ?? downloadMenuLabel}
            disabled={!hasDocument || exporting}
            onSelect={() => void download()}
          >
            <Download className="size-4" />
            {downloadActionLabel?.() ?? downloadMenuLabel}
          </DropdownMenuItem>
        ),
      },
      );
    }
    if (onCopyPath) {
      fileGroup.push(
        iconControl("copy-path", ClipboardCopy, t(($) => $.preview.actions.copyPath), onCopyPath, {
          disabled: !hasDocument,
        }),
      );
    }
    inkGroup.push(
      iconControl(
        "invert",
        Contrast,
        invertLabel,
        () => setInverted(!inverted),
        {
          disabled: !hasDocument,
          active: inverted,
          tooltip: inverted ? t(($) => $.preview.actions.restoreColors) : invertLabel,
        },
      ),
    );
    if (!isImage) {
      inkGroup.push(
        iconControl(
          "rotate",
          RotateCw,
          t(($) => $.preview.actions.rotate),
          onRotate,
          {
            disabled: !hasDocument,
            busy: rotationPending,
            tooltip: t(($) => $.preview.actions.rotateTooltip, {
              degrees: rotation,
            }),
          },
        ),
      );
    }
    const pushPreviewWindowControls = () => {
      if (!isFs && onWindow) {
        windowGroup.push(
          iconControl(
            "open-window",
            detached ? PanelTopClose : SquareArrowOutUpRight,
            detached ? t(($) => $.ai.shell.dockBack) : t(($) => $.preview.actions.openWindow),
            onWindow,
            { disabled: !hasDocument },
          ),
        );
      } else if (isFs) {
        windowGroup.push(
          iconControl(
            "hide-toolbar",
            PanelTopClose,
            t(($) => $.preview.actions.hideToolbar),
            () =>
              setFsToolbarHidden(true),
          ),
        );
      }
    };
    pushPreviewWindowControls();
    viewGroup.push(
      iconControl(
        "fullscreen",
        isFs ? Minimize : Maximize,
        isFs
          ? t(($) => $.preview.actions.exitFullscreen)
          : t(($) => $.preview.actions.fullscreen),
        toggleFullscreen,
        { disabled: !hasDocument },
      ),
    );
    return { layoutGroup, pageGroup, findGroup, annotationGroup, viewGroup, zoomGroup, inkGroup, fileGroup, windowGroup };
  };
  const { layoutGroup, pageGroup, findGroup, annotationGroup, viewGroup, zoomGroup, inkGroup, fileGroup, windowGroup } =
    buildPreviewToolbarGroups();

  const primaryControls = [
    ...findGroup.filter((control) => control.id === "search"),
    ...zoomGroup,
    ...pageGroup,
  ];
  const pdfControls: ToolbarControl[] = [...primaryControls, ...[
    findGroup.filter((control) => control.id !== "search"),
    annotationGroup,
    viewGroup,
    layoutGroup,
    inkGroup,
    fileGroup,
    windowGroup,
  ]
    .filter((group) => group.length > 0)
    .flatMap((group, index) =>
      index === 0 ? group : [pdfDivider(`divider-${index}`), ...group],
    )];

  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const pdfVisibleCount = Math.min(primaryControls.length, fitCount(pdfControls, pdfToolbarWidth * 16 / rem));
  const pdfVisibleControls = pdfControls.slice(0, pdfVisibleCount);
  const pdfOverflowControls = pdfControls.slice(pdfVisibleCount);

  return (
        <div
          data-tour="project-preview-zoom"
          ref={pdfToolbarRef}
          className="ml-auto flex min-w-7 flex-1 items-center justify-end gap-0.5 overflow-hidden"
        >
          {pdfVisibleControls.map((control) => (
            <Fragment key={control.id}>{control.render()}</Fragment>
          ))}
          {pdfOverflowControls.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-[26px] rounded-[6px] text-[#5F6572] hover:bg-[var(--nav-track)] hover:text-[#18191D] dark:text-[#9DA3B0] dark:hover:text-[#ECEEF2] [&_svg]:size-[14px]"
                  aria-label={t(($) => $.preview.toolbar.more)}
                >
                  <MoreHorizontal className="size-[14px]" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                {pdfOverflowControls.map((control) => control.renderMenu())}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
  );
}

export function PdfShowToolbarButton({ onShow }: Readonly<{ onShow: () => void }>) {
  const { t } = useTranslation(["preview"]);
  return (
    <Tooltip label={t(($) => $.preview.actions.showToolbar)}>
      <button
        type="button"
        onClick={onShow}
        aria-label={t(($) => $.preview.actions.showToolbar)}
        className="absolute right-3 top-3 z-20 flex size-8 items-center justify-center rounded-full bg-black/40 text-white/80 backdrop-blur transition-colors hover:bg-black/60 hover:text-white"
      >
        <PanelTopOpen className="size-4" />
      </button>
    </Tooltip>
  );
}
