import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/tauri", () => ({ setProjectColor: vi.fn(() => Promise.resolve()) }));

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

describe("stores that persist to localStorage", () => {
  it("reloads favorites and project colors written by earlier versions", async () => {
    localStorage.setItem("simpleafy.favorites", JSON.stringify(["p1"]));
    localStorage.setItem("simpleafy.projectColors", JSON.stringify({ p1: "#123456" }));
    const { useFavoritesStore } = await import("./favorites");
    const { useProjectColorsStore } = await import("./project-colors");
    expect(useFavoritesStore.getState().favs).toEqual(["p1"]);
    expect(useProjectColorsStore.getState().get("p1")).toBe("#123456");

    useFavoritesStore.getState().toggle("p2");
    useProjectColorsStore.getState().setColor("p2", "#abcdef");
    expect(JSON.parse(localStorage.getItem("simpleafy.favorites") ?? "null")).toEqual(["p1", "p2"]);
    expect(JSON.parse(localStorage.getItem("simpleafy.projectColors") ?? "null")).toEqual({
      p1: "#123456",
      p2: "#abcdef",
    });
  });

  it("falls back to empty favorites and colors when storage holds garbage", async () => {
    localStorage.setItem("simpleafy.favorites", "{broken");
    localStorage.setItem("simpleafy.projectColors", "");
    const { useFavoritesStore } = await import("./favorites");
    const { useProjectColorsStore } = await import("./project-colors");
    expect(useFavoritesStore.getState().favs).toEqual([]);
    expect(useProjectColorsStore.getState().colors).toEqual({});
  });

  it("remembers the diff layout and the detached preview", async () => {
    localStorage.setItem("simpleafy.diffMode", "unified");
    const { useDiffStore } = await import("./diff");
    const { setPreviewDetached, wantsDetachedPreview } = await import("./preview-detached");
    expect(useDiffStore.getState().mode).toBe("unified");

    useDiffStore.getState().setMode("split");
    expect(localStorage.getItem("simpleafy.diffMode")).toBe("split");

    expect(wantsDetachedPreview("p1")).toBe(false);
    setPreviewDetached("p1", true);
    expect(wantsDetachedPreview("p1")).toBe(true);
    expect(localStorage.getItem("simpleafy.preview.detached.p1")).toBe("true");
  });
});
