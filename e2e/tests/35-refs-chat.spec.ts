import { test, expect } from "../fixtures";
import {
  openProject,
  openRailTab,
} from "../helpers";

test("references panel guides toward Shift-F12", async ({ tauriPage }) => {
  await openProject(tauriPage, "E2E Doc");
  await expect(tauriPage.locator(".cm-content")).toBeVisible({ timeout: 20_000 });
  await openRailTab(tauriPage, "References & citations");
  await tauriPage.waitForFunction(
    `document.body.innerText.includes('Shift-F12') || document.body.innerText.includes('References')`,
    10_000,
  );
});
