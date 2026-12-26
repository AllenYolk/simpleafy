import { test, expect } from "../fixtures";
import {
  openProject,
  openRailTab,
} from "../helpers";

test("the Citations panel opens directly on the bibliography", async ({ tauriPage }) => {
  await openProject(tauriPage, "E2E Doc");
  await expect(tauriPage.locator(".cm-content")).toBeVisible({ timeout: 20_000 });
  await openRailTab(tauriPage, "Citations");
  await expect(tauriPage.locator('[aria-label="Import references"]')).toBeVisible({ timeout: 10_000 });
});
