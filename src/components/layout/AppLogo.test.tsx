// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { APP_ICONS, useSettingsStore } from "@/store/settings";
import { AppLogo } from "./AppLogo";

beforeEach(() => {
  localStorage.clear();
  useSettingsStore.getState().resetAppearancePreferences();
});

/** The gradients that paint a tile, as opposed to the page's own sheet gradient. */
function tileGradients(root: ParentNode) {
  return [...root.querySelectorAll("linearGradient")].filter(
    (gradient) => !gradient.id.endsWith("-sheet"),
  );
}

function tileStops(root: ParentNode) {
  return tileGradients(root)
    .flatMap((gradient) => [...gradient.querySelectorAll("stop")])
    .map((stop) => [stop.getAttribute("offset"), stop.getAttribute("stop-color")]);
}

/** The first logo in the container. */
function mark(container: HTMLElement) {
  const svg = container.querySelector("svg");
  if (!svg) throw new Error("the logo has no svg");
  const role = (name: string) => svg.querySelector(`[data-role="${name}"]`);
  const tile = role("tile");
  const leaf = role("leaf");
  if (!tile || !leaf) throw new Error("the logo has no tile and leaf");
  const inks = [...svg.querySelectorAll('[data-role^="ink"]')];
  if (inks.length !== 6) throw new Error("the logo has no glasses and page lines");
  return {
    tile,
    leaf,
    page: role("page"),
    bar: role("bar"),
    inks,
    inksColour: inks.map((element) =>
      element.getAttribute("fill") === "none"
        ? element.getAttribute("stroke")
        : element.getAttribute("fill"),
    ),
    tileGradients: tileGradients(svg),
  };
}

describe("AppLogo", () => {
  it("draws the classic mark by default", () => {
    const { container } = render(<AppLogo />);
    const { tile, leaf, page, bar, inksColour, tileGradients } = mark(container);
    expect(tileGradients).toHaveLength(1);
    const uid = tileGradients[0]?.id.replace(/-tile$/, "");
    expect(tile).toHaveAttribute("fill", `url(#${uid}-tile)`);
    expect(page).toHaveAttribute("fill", `url(#${uid}-sheet)`);
    expect(leaf).toHaveAttribute("fill", "#43A047");
    expect(bar).toHaveAttribute("fill", "#E4503A");
    expect(inksColour).toEqual(Array(6).fill("#14292B"));
    expect(tileStops(container)).toEqual([
      ["0", "#EDF3F0"],
      ["1", "#DCE9E3"],
    ]);
  });

  it("draws the mark in the chosen icon's accent gradient and ink", () => {
    act(() => useSettingsStore.getState().setAppIcon("pastel"));
    const { container } = render(<AppLogo />);
    const { tile, inksColour, tileGradients } = mark(container);
    expect(tile).toHaveAttribute("fill", `url(#${tileGradients[0]?.id})`);
    expect(inksColour).toEqual(Array(6).fill("#3F3D8F"));
    expect(tileStops(container)).toEqual([
      ["0", "#DDF2F1"],
      ["0.3333333333333333", "#E0E4ED"],
      ["0.6666666666666666", "#E4DEE1"],
      ["1", "#E0E4CC"],
    ]);
  });

  it("follows a change of icon while it is on screen", () => {
    const { container } = render(<AppLogo />);
    act(() => useSettingsStore.getState().setAppIcon("ocean"));
    expect(tileStops(container)).toHaveLength(3);
    expect(mark(container).inksColour).toEqual(Array(6).fill("#0B1F4B"));
    act(() => useSettingsStore.getState().setAppIcon("classic"));
    expect(tileStops(container)).toHaveLength(2);
    expect(mark(container).inksColour).toEqual(Array(6).fill("#14292B"));
  });

  it("gives two logos on one screen their own gradient", () => {
    act(() => useSettingsStore.getState().setAppIcon("sunset"));
    const { container } = render(
      <>
        <AppLogo />
        <AppLogo />
      </>,
    );
    const ids = tileGradients(container).map((gradient) => gradient.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("renders a monochrome currentColor mark without gradient when monochrome is enabled", () => {
    act(() => useSettingsStore.getState().setAppIcon("pastel"));
    const { container } = render(<AppLogo monochrome />);
    const { tile, leaf, inksColour } = mark(container);
    expect(container.querySelector("linearGradient")).toBeNull();
    expect(container.querySelector("filter")).toBeNull();
    expect(tile).toHaveAttribute("fill", "currentColor");
    expect(leaf).toHaveAttribute("fill", "currentColor");
    expect(inksColour).toEqual(Array(6).fill("currentColor"));
  });

  it("has an accent gradient and an ink for every icon", () => {
    for (const icon of APP_ICONS) {
      expect(icon.accent.length, icon.id).toBeGreaterThan(0);
      for (const colour of icon.accent) expect(colour, icon.id).toMatch(/^#[0-9A-F]{6}$/);
      expect(icon.ink, icon.id).toMatch(/^#[0-9A-F]{6}$/);
    }
  });
});
