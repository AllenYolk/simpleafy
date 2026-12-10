// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { APP_ICONS, useSettingsStore } from "@/store/settings";
import { AppLogo } from "./AppLogo";

beforeEach(() => {
  localStorage.clear();
  useSettingsStore.getState().resetAppearancePreferences();
});

function mark(container: HTMLElement) {
  const paths = container.querySelectorAll("path");
  if (paths.length !== 2) throw new Error("the logo has no braces and glyph");
  return { braces: paths[0], glyph: paths[1] };
}

describe("AppLogo", () => {
  it("draws the classic mark by default", () => {
    const { container } = render(<AppLogo />);
    const { braces, glyph } = mark(container);
    const gradient = container.querySelector("linearGradient");
    expect(gradient).not.toBeNull();
    expect(braces).toHaveAttribute("fill", `url(#${gradient?.id})`);
    expect(glyph).toHaveAttribute("fill", "#01325D");
    expect(
      [...container.querySelectorAll("stop")].map((stop) => [
        stop.getAttribute("offset"),
        stop.getAttribute("stop-color"),
      ]),
    ).toEqual([
      ["0", "#63AAEA"],
      ["1", "#94CBC5"],
    ]);
  });

  it("draws the mark in the chosen icon's accent gradient and ink", () => {
    act(() => useSettingsStore.getState().setAppIcon("pastel"));
    const { container } = render(<AppLogo />);
    const { braces, glyph } = mark(container);
    const gradient = container.querySelector("linearGradient");
    expect(gradient).not.toBeNull();
    expect(braces).toHaveAttribute("fill", `url(#${gradient?.id})`);
    expect(glyph).toHaveAttribute("fill", "#3F3D8F");
    expect(
      [...container.querySelectorAll("stop")].map((stop) => [
        stop.getAttribute("offset"),
        stop.getAttribute("stop-color"),
      ]),
    ).toEqual([
      ["0", "#67E8F9"],
      ["0.3333333333333333", "#A78BFA"],
      ["0.6666666666666666", "#F472B6"],
      ["1", "#FBBF24"],
    ]);
  });

  it("follows a change of icon while it is on screen", () => {
    const { container } = render(<AppLogo />);
    act(() => useSettingsStore.getState().setAppIcon("ocean"));
    expect(container.querySelectorAll("stop")).toHaveLength(3);
    expect(mark(container).glyph).toHaveAttribute("fill", "#0B1F4B");
    act(() => useSettingsStore.getState().setAppIcon("classic"));
    expect(container.querySelectorAll("stop")).toHaveLength(2);
    expect(mark(container).glyph).toHaveAttribute("fill", "#01325D");
  });

  it("gives two logos on one screen their own gradient", () => {
    act(() => useSettingsStore.getState().setAppIcon("sunset"));
    const { container } = render(
      <>
        <AppLogo />
        <AppLogo />
      </>,
    );
    const ids = [...container.querySelectorAll("linearGradient")].map((gradient) => gradient.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("renders a monochrome currentColor mark without gradient when monochrome is enabled", () => {
    act(() => useSettingsStore.getState().setAppIcon("pastel"));
    const { container } = render(<AppLogo monochrome />);
    const { braces, glyph } = mark(container);
    expect(braces).toHaveAttribute("fill", "currentColor");
    expect(glyph).toHaveAttribute("fill", "currentColor");
    expect(container.querySelector("linearGradient")).toBeNull();
  });

  it("has an accent gradient and an ink for every icon", () => {
    for (const icon of APP_ICONS) {
      expect(icon.accent.length, icon.id).toBeGreaterThan(0);
      for (const colour of icon.accent) expect(colour, icon.id).toMatch(/^#[0-9A-F]{6}$/);
      expect(icon.ink, icon.id).toMatch(/^#[0-9A-F]{6}$/);
    }
  });
});
