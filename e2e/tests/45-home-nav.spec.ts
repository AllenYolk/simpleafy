import { test, expect } from "../fixtures";
import { chooseDiagramComposer, createBlankProject } from "../helpers";

test("dock opens the Diagram Composer as a standalone page and back returns to Library", async ({
  tauriPage,
}) => {
  await expect(tauriPage.getByTestId("library")).toBeVisible();
  await tauriPage.click('[data-testid="open-diagram-composer"]');
  await chooseDiagramComposer(tauriPage, "tikz");
  await expect(
    tauriPage.locator('[role="dialog"][data-tour="diagram-composer"]'),
  ).toBeVisible({ timeout: 20_000 });
  await expect(tauriPage.getByTestId("library")).toBeHidden();

  await tauriPage.click('[role="dialog"][data-tour="diagram-composer"] [aria-label="Home"]');
  await expect(tauriPage.getByTestId("library")).toBeVisible();
  await expect(
    tauriPage.locator('[role="dialog"][data-tour="diagram-composer"]'),
  ).toBeHidden();

  await tauriPage.click('[data-testid="open-diagram-composer"]');
  await chooseDiagramComposer(tauriPage, "tikz");
  await expect(
    tauriPage.locator('[role="dialog"][data-tour="diagram-composer"]'),
  ).toBeVisible({ timeout: 20_000 });
  await tauriPage.click('[role="dialog"][data-tour="diagram-composer"] [aria-label="Home"]');
});

test("dock's Search button is gated on having at least one project", async ({ tauriPage }) => {
  await expect(tauriPage.getByTestId("library")).toBeVisible();
  const hasProjects = await tauriPage.evaluate<boolean>(
    `!document.querySelector('[data-testid="create-first-project"]')`,
  );
  if (!hasProjects) {
    await expect(tauriPage.locator('[data-testid="open-search"]')).toBeHidden();
    await createBlankProject(tauriPage, `E2E Home Nav ${Date.now().toString(36)}`);
    await tauriPage.evaluate(`(() => { const b = document.querySelector('[data-toolbar-part="home"][aria-label="Home"]'); if (b) b.click(); return true; })()`);
    await expect(tauriPage.getByTestId("library")).toBeVisible();
  }
  await expect(tauriPage.locator('[data-testid="open-search"]')).toBeVisible();
  await tauriPage.click('[data-testid="open-search"]');
  await expect(
    tauriPage.locator('input[placeholder^="Search projects, documents"]'),
  ).toBeVisible({ timeout: 10_000 });
});
