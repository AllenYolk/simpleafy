// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, type RefObject } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const width = vi.hoisted(() => ({ value: 0 }));

vi.mock("@/components/ui/toolbar-overflow", async (original) => ({
  ...(await original<typeof import("@/components/ui/toolbar-overflow")>()),
  useAvailableWidth: () => ({ containerRef: () => {}, availableWidth: width.value }),
}));

import enPreview from "@/i18n/locales/en/preview.json" with { type: "json" };
import enAnnotations from "@/i18n/locales/en/annotations.json" with { type: "json" };
import { i18n } from "@/i18n";
import { PdfToolbarControls, type PdfToolbarControlsProps } from "./PdfToolbarControls";

const copy = enPreview;

beforeAll(() => {
  i18n.addResourceBundle("en", "annotations", enAnnotations);
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.releasePointerCapture = () => {};
    Element.prototype.scrollIntoView = () => {};
  }
});

beforeEach(() => {
  width.value = 0;
});

function viewer() {
  const gotoPage = vi.fn();
  const ref = { current: { gotoPage } } as unknown as RefObject<never>;
  return { gotoPage, ref };
}

function props(overrides: Partial<PdfToolbarControlsProps> = {}): PdfToolbarControlsProps {
  const noop = () => {};
  return {
    isImage: false,
    hasDocument: true,
    numPages: 12,
    page: 4,
    pageInput: "4",
    setPageInput: noop,
    jumpToPage: noop,
    pdfRef: createRef(),
    layout: "single",
    setLayout: noop,
    outlineOpen: false,
    setOutlineOpen: noop,
    searchOpen: false,
    setSearchOpen: noop,
    searchInputRef: createRef(),
    setSearchInput: noop,
    scale: 1,
    setScale: noop,
    setClampedScale: noop,
    userZoom: (action: () => void) => action(),
    fitPreview: noop,
    exporting: false,
    exportDisplayedPreview: noop,
    onSave: noop,
    inverted: false,
    setInverted: noop,
    screenReaderMode: false,
    setScreenReaderMode: noop,
    rotation: 0,
    rotationPending: false,
    onRotate: noop,
    isFs: false,
    setFsToolbarHidden: noop,
    toggleFullscreen: noop,
    onWindow: noop,
    ...overrides,
  } as PdfToolbarControlsProps;
}

async function openMore(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: copy.toolbar.more }));
}

describe("PDF toolbar primary controls", () => {
  it.each([1, 12])("keeps search, zoom and page navigation visible for %i pages", (numPages) => {
    width.value = 10_000;
    render(<PdfToolbarControls {...props({ numPages, page: 1, pageInput: "1" })} />);
    const labels = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
    expect(labels).toEqual([
      copy.search.open, copy.zoom.percentLabel.replace("{{percent}}", "100"),
      ...(numPages > 1 ? [copy.pages.previous, copy.pages.next] : []), copy.toolbar.more,
    ]);
    expect(screen.getByRole("textbox", { name: copy.pages.number })).toHaveValue("1");
    fireEvent.pointerDown(screen.getByRole("button", { name: copy.toolbar.more }), { button: 0, ctrlKey: false });
    for (const label of [copy.actions.rotate, copy.actions.fullscreen, copy.actions.openWindow, copy.actions.downloadPdf, copy.actions.savePdf]) {
      expect(screen.getByRole("menuitem", { name: label })).toBeInTheDocument();
    }
    for (const label of [copy.outline.open, copy.actions.invert, copy.actions.readerView]) {
      expect(screen.getByRole("menuitemcheckbox", { name: label })).toHaveAttribute("aria-checked", "false");
    }
    expect(screen.queryByRole("menuitem", { name: copy.actions.settings })).toBeNull();
  });

  it("steps a multi-page document from the primary bar", () => {
    width.value = 10_000;
    const { gotoPage, ref } = viewer();
    render(<PdfToolbarControls {...props({ pdfRef: ref })} />);
    fireEvent.click(screen.getByRole("button", { name: copy.pages.previous }));
    expect(gotoPage).toHaveBeenLastCalledWith(3);
    fireEvent.click(screen.getByRole("button", { name: copy.pages.next }));
    expect(gotoPage).toHaveBeenLastCalledWith(5);
  });

  it("keeps reader view, annotations, window and file actions operable in More", async () => {
    width.value = 10_000;
    const setScreenReaderMode = vi.fn();
    const togglePanel = vi.fn();
    const toggleRegionMode = vi.fn();
    const toggleMarks = vi.fn();
    const onWindow = vi.fn();
    const onCopyPath = vi.fn();
    const onOpenInBrowser = vi.fn();
    render(<PdfToolbarControls {...props({ setScreenReaderMode, onWindow, onCopyPath, onOpenInBrowser,
      annotations: { count: 2, panelOpen: false, togglePanel, regionMode: false, toggleRegionMode, marksShown: true, toggleMarks },
    })} />);
    const user = userEvent.setup();
    for (const [label, action] of [
      [copy.actions.readerView, setScreenReaderMode], [copy.actions.openWindow, onWindow],
      [copy.actions.copyPath, onCopyPath], [copy.html.open, onOpenInBrowser],
    ] as const) {
      await openMore(user);
      await user.click(screen.getByLabelText(label));
      expect(action).toHaveBeenCalledOnce();
    }
    expect(setScreenReaderMode).toHaveBeenCalledWith(true);
    await openMore(user);
    for (const label of [enAnnotations.toolbar.region, enAnnotations.toolbar.list.replace("{{n}}", "2"), enAnnotations.toolbar.hide]) {
      await user.click(screen.getByLabelText(label));
      await openMore(user);
    }
    for (const action of [togglePanel, toggleRegionMode, toggleMarks]) expect(action).toHaveBeenCalledOnce();
  });

  it("keeps a pending rotation disabled in More", async () => {
    const onRotate = vi.fn();
    render(<PdfToolbarControls {...props({ rotationPending: true, onRotate })} />);
    const user = userEvent.setup();
    await openMore(user);
    const rotate = screen.getByRole("menuitem", { name: copy.actions.rotate });
    expect(rotate).toHaveAttribute("aria-disabled", "true");
    await user.click(rotate);
    expect(onRotate).not.toHaveBeenCalled();
  });
});

describe("PDF page number input", () => {
  it("consumes Enter and commits once when the focused input blurs", async () => {
    width.value = 10_000;
    const jumpToPage = vi.fn();
    const onKeyDown = vi.fn();
    render(
      <div role="toolbar" aria-label={copy.toolbar.more} onKeyDown={onKeyDown}>
        <PdfToolbarControls {...props({ jumpToPage })} />
      </div>,
    );
    const input = screen.getByRole("textbox", { name: copy.pages.number });
    await userEvent.click(input);
    expect(input).toHaveFocus();

    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    fireEvent(input, enter);

    expect(jumpToPage).toHaveBeenCalledTimes(1);
    expect(input).not.toHaveFocus();
    expect(enter.defaultPrevented).toBe(true);
    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it("also commits once when Tab leaves the input", async () => {
    width.value = 10_000;
    const jumpToPage = vi.fn();
    render(<PdfToolbarControls {...props({ jumpToPage })} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("textbox", { name: copy.pages.number }));
    await user.tab();
    expect(jumpToPage).toHaveBeenCalledTimes(1);
  });
});

describe("PdfToolbarControls collapsed into the overflow menu", () => {
  it("turns pages two at a time in the two-page view", async () => {
    const { gotoPage, ref } = viewer();
    render(<PdfToolbarControls {...props({ pdfRef: ref, layout: "double" })} />);
    const user = userEvent.setup();

    await openMore(user);
    await user.click(await screen.findByRole("menuitem", { name: "Page 4 of 12" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: copy.pages.next }));
    expect(gotoPage).toHaveBeenLastCalledWith(6);

    await openMore(user);
    await user.click(await screen.findByRole("menuitem", { name: "Page 4 of 12" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: copy.pages.previous }));
    expect(gotoPage).toHaveBeenLastCalledWith(2);
  });

  it("turns one page at a time in the single-page view", async () => {
    const { gotoPage, ref } = viewer();
    render(<PdfToolbarControls {...props({ pdfRef: ref })} />);
    const user = userEvent.setup();

    await openMore(user);
    await user.click(await screen.findByRole("menuitem", { name: "Page 4 of 12" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: copy.pages.previous }));

    expect(gotoPage).toHaveBeenCalledWith(3);
  });

  it("switches the page layout from the menu", async () => {
    const setLayout = vi.fn();
    render(<PdfToolbarControls {...props({ setLayout })} />);
    const user = userEvent.setup();

    await openMore(user);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: copy.pageLayout.double }));
    expect(setLayout).toHaveBeenLastCalledWith("double");
  });

  it("goes back to one page from the two-page view", async () => {
    const setLayout = vi.fn();
    render(<PdfToolbarControls {...props({ setLayout, layout: "double" })} />);
    const user = userEvent.setup();

    await openMore(user);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: copy.pageLayout.single }));
    expect(setLayout).toHaveBeenLastCalledWith("single");
  });

  it("zooms to a preset percentage", async () => {
    const setClampedScale = vi.fn();
    render(<PdfToolbarControls {...props({ setClampedScale })} />);
    const user = userEvent.setup();

    await openMore(user);
    await user.click(await screen.findByRole("menuitem", { name: "Zoom · 100%" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "50%" }));

    expect(setClampedScale).toHaveBeenCalledWith(0.5);
  });

  it.each([
    [false, copy.actions.downloadPdf],
    [true, copy.actions.downloadImage],
  ])("downloads the displayed preview (image: %s)", async (isImage, label) => {
    const exportDisplayedPreview = vi.fn();
    render(<PdfToolbarControls {...props({ isImage, exportDisplayedPreview })} />);
    const user = userEvent.setup();

    await openMore(user);
    await user.click(await screen.findByRole("menuitem", { name: label }));

    expect(exportDisplayedPreview).toHaveBeenCalledOnce();
  });
});

describe("PdfToolbarControls search toggle", () => {
  it("clears the search when the search bar closes", async () => {
    width.value = 4000;
    let open = true;
    const setSearchOpen = vi.fn((update: (value: boolean) => boolean) => {
      open = update(open);
    });
    const setSearchInput = vi.fn();
    render(<PdfToolbarControls {...props({ searchOpen: true, setSearchOpen: setSearchOpen as never, setSearchInput })} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: copy.search.open }));

    expect(open).toBe(false);
    expect(setSearchInput).toHaveBeenCalledWith("");
  });
});
