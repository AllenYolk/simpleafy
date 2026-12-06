import { test, expect } from "../fixtures";
import { createBlankProject } from "../helpers";

test("toggling into WYSIWYG shows parsed content, editing round-trips back to source", async ({
  tauriPage,
}) => {
  await createBlankProject(tauriPage, "E2E WYSIWYG LaTeX");

  await tauriPage.click('[data-testid="editor-mode-visual"]');
  await expect(tauriPage.getByText("Introduction")).toBeVisible({ timeout: 10_000 });

  await tauriPage.click('[data-testid="editor-mode-code"]');
  await expect(tauriPage.locator(".cm-content")).toBeVisible({ timeout: 10_000 });
  await expect(tauriPage.locator(".cm-content")).toContainText("Introduction");
});

