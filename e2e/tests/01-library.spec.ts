import { test, expect } from "../fixtures";
import { openBlankProject } from "../helpers";

test("app launches to the library", async ({ tauriPage }) => {
  await expect(tauriPage.getByTestId("library")).toBeVisible();
});

test("the new project chooser offers only a blank project and an import", async ({ tauriPage }) => {
  await openBlankProject(tauriPage);
  await expect(tauriPage.getByTestId("new-project-dialog")).toBeVisible();
  await expect(tauriPage.getByTestId("project-kind-blank")).toBeVisible();
  await expect(tauriPage.getByTestId("project-kind-import")).toBeVisible();
  await expect(tauriPage.getByTestId("project-kind-template")).toHaveCount(0);
  await tauriPage.click('[data-testid="new-project-dialog"] [aria-label="Close"]');
  await expect(tauriPage.getByTestId("new-project-dialog")).toBeHidden();
});
