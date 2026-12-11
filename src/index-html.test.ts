// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_ICONS } from "@/store/settings";

const html = readFileSync(join(process.cwd(), "index.html"), "utf8");

function splashMark(saved: string | null) {
  localStorage.clear();
  if (saved !== null) localStorage.setItem("simpleafy.appIcon", saved);
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const splash = parsed.getElementById("simpleafy-splash");
  const script = [...parsed.scripts].find((element) => element.textContent?.includes("simpleafy.appIcon"));
  if (!splash || !script) throw new Error("index.html has no splash mark script");
  document.body.replaceChildren(document.importNode(splash, true));
  const run = document.createElement("script");
  run.textContent = script.textContent;
  document.body.append(run);
  return {
    tile: document.querySelector('.simpleafy-splash-fill [data-role="tile"]')?.getAttribute("fill"),
    inks: [...document.querySelectorAll('.simpleafy-splash-fill [data-role^="ink"]')].map((element) =>
      element.getAttribute("fill") === "none"
        ? element.getAttribute("stroke")
        : element.getAttribute("fill"),
    ),
    stops: [...document.querySelectorAll("#simpleafy-splash-mark stop")].map((stop) => [
      stop.getAttribute("offset"),
      stop.getAttribute("stop-color"),
    ]),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.replaceChildren();
});

function elementsAfterRoot(source: string): Element[] {
  const parsed = new DOMParser().parseFromString(source, "text/html");
  const root = parsed.getElementById("root");
  const after: Element[] = [];
  for (let node = root?.nextElementSibling ?? null; node; node = node.nextElementSibling) {
    after.push(node);
  }
  return after;
}

describe("index.html body", () => {
  it("keeps a non-script element after the app root, so overlays appended to body never make the root the last child", () => {
    const after = elementsAfterRoot(html).filter((element) => element.tagName !== "SCRIPT");
    expect(after.length).toBeGreaterThan(0);
    expect(after[0]?.hasAttribute("hidden")).toBe(true);
  });

  it("still has a non-script element after the root once the build moves the entry script into head", () => {
    const built = html.replace(/<script type="module"[^>]*><\/script>/, "");
    expect(elementsAfterRoot(built).some((element) => element.tagName !== "SCRIPT")).toBe(true);
  });
});

describe("index.html splash mark", () => {
  it("draws the mark in the colours of every app icon", () => {
    for (const icon of APP_ICONS) {
      const mark = splashMark(icon.id);
      expect(mark.tile, icon.id).toBe("url(#simpleafy-splash-mark)");
      expect(mark.inks, icon.id).toEqual(Array(6).fill(icon.ink));
      expect(mark.stops, icon.id).toEqual(
        icon.accent.map((colour, index) => [String(index / (icon.accent.length - 1)), colour]),
      );
    }
  });

  it("keeps the classic mark when no icon is saved or the saved one is unknown", () => {
    for (const saved of [null, "Classic", "constructor", ""]) {
      expect(splashMark(saved), String(saved)).toEqual({
        tile: "url(#simpleafy-splash-mark)",
        inks: Array(6).fill("#14292B"),
        stops: [
          ["0", "#EDF3F0"],
          ["1", "#DCE9E3"],
        ],
      });
    }
  });

  it("keeps the classic mark when storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    expect(splashMark(null)).toEqual({
      tile: "url(#simpleafy-splash-mark)",
      inks: Array(6).fill("#14292B"),
      stops: [
        ["0", "#EDF3F0"],
        ["1", "#DCE9E3"],
      ],
    });
  });
});
