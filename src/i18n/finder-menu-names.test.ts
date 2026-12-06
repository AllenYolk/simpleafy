import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const FINDER_MENUS: Record<string, { services: string; quickActions: string; customize: string }> = {
  en: { services: "Services", quickActions: "Quick Actions", customize: "Customize" },
};

const localesDir = fileURLToPath(new URL("./locales/", import.meta.url));

function catalog(locale: string, namespace: string) {
  return JSON.parse(readFileSync(`${localesDir}${locale}/${namespace}.json`, "utf8"));
}

describe("Finder menu names in the Quick Action copy", () => {
  it("covers every shipped locale", () => {
    expect(Object.keys(FINDER_MENUS).sort()).toEqual(readdirSync(localesDir).sort());
  });

  it.each(Object.entries(FINDER_MENUS))(
    "uses the names macOS shows for %s",
    (locale, { services, quickActions, customize }) => {
      const quickAction = catalog(locale, "settings").systemIntegration.quickAction;
      const offer = catalog(locale, "shell").quickActionOffer;
      const menuPath = new RegExp(`${quickActions}\\S*\\s?›\\s?\\S?${customize}(?!\\s?(?:[\\u2026\\u22ef]|\\.{3}))`);

      expect(quickAction.label).toContain(quickActions);
      expect(quickAction.description).toContain(services);
      expect(quickAction.description).not.toContain(quickActions);
      expect(quickAction.description).not.toContain(customize);
      expect(quickAction.menuHint).toMatch(menuPath);
      expect(quickAction.menuHint).toContain("{{title}}");
      expect(offer.body).toContain(services);
      expect(offer.body).toContain(quickActions);
      expect(offer.body).not.toContain(customize);
      expect(offer.added).toContain(services);
      expect(offer.added).toMatch(menuPath);
      expect(offer.addedInQuickActions).toContain(quickActions);
      expect(offer.addedInQuickActions).not.toContain(customize);
      for (const text of [
        quickAction.label,
        quickAction.description,
        quickAction.menuHint,
        offer.body,
        offer.added,
        offer.addedInQuickActions,
      ]) {
        expect(text).not.toMatch(/[\u2013\u2014]/);
      }
    },
  );
});
