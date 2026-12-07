import { fireEvent, screen, within } from "@testing-library/react";
import enPreview from "@/i18n/locales/en/preview.json" with { type: "json" };

export function previewMenuItem(label: string): HTMLElement {
  const trigger = screen.getByLabelText(enPreview.toolbar.more);
  if (trigger.getAttribute("aria-expanded") !== "true") {
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  }
  return within(screen.getByRole("menu", { name: enPreview.toolbar.more })).getByText(label, { exact: true });
}

export function previewZoomItem(label: string): HTMLElement {
  fireEvent.pointerDown(screen.getByRole("button", { name: /^Zoom \d+ percent$/ }), { button: 0, ctrlKey: false });
  return screen.getByRole("menuitem", { name: label });
}
