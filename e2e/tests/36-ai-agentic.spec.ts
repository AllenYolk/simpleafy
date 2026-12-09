import { test, expect } from "../fixtures";
import {
  openSimpleafyMcpSettings,
  openProject,
  openRailTab,
  openSettings,
} from "../helpers";

test("AI settings shows the agent tool catalog and PDF capture toggle", async ({ tauriPage }) => {
  // Assert plain-text anchors, NOT the per-tool <code> chips: the
  // tauri-playwright bridge resolves those flakily.
  await openProject(tauriPage, "E2E Doc");
  await expect(tauriPage.locator(".cm-content")).toBeVisible({ timeout: 20_000 });
  await openSettings(tauriPage, "ai");
  const instructionsTab = tauriPage.locator('[data-testid="ai-settings-tab-instructions"]');
  await instructionsTab.focus();
  await instructionsTab.press("Enter");

  await expect(
    tauriPage.getByText("The assistant currently supports these tools"),
  ).toBeVisible({ timeout: 10_000 });
  await expect(tauriPage.getByText("Allow PDF page capture for AI")).toBeVisible();

  await tauriPage.click('[aria-label="Close settings"]');
});

test("agent handoff hook is available and stores a prompt", async ({ tauriPage }) => {
  await openProject(tauriPage, "E2E Doc");
  await expect(tauriPage.locator(".cm-content")).toBeVisible({ timeout: 20_000 });
  await openRailTab(tauriPage, "Research Assistant");

  const marker = `E2E handoff prompt ${Date.now().toString(36)}`;
  const hasHook = await tauriPage.evaluate<boolean>(
    `typeof window.__agentHandoff === 'function'`,
  );
  expect(hasHook).toBe(true);

  await tauriPage.evaluate(
    `window.__agentHandoff?.(${JSON.stringify(marker)}, false)`,
  );

  const hasInput = await tauriPage.evaluate<boolean>(
    `!!document.querySelector('textarea[placeholder*="Ask AI"], textarea[placeholder*="Describe a figure"]')`,
  );
  if (hasInput) {
    // waitForFunction with an IIFE hangs the tauri bridge deep in a long
    // session (30s timeout); poll a plain evaluate instead.
    await expect
      .poll(
        async () =>
          tauriPage.evaluate<string>(
            `document.querySelector('textarea[placeholder*="Ask AI"], textarea[placeholder*="Describe a figure"]')?.value ?? ""`,
          ),
        { timeout: 8_000 },
      )
      .toContain(marker);
  }
});

test("MCP activity rail tab appears only when the server is running", async ({
  tauriPage,
}) => {
  test.setTimeout(60_000);
  await openProject(tauriPage, "E2E Doc");
  await expect(tauriPage.locator(".cm-content")).toBeVisible({ timeout: 20_000 });

  await openSimpleafyMcpSettings(tauriPage);
  const mcpToggle = tauriPage.locator('[data-testid="mcp-enable-toggle"]');
  if ((await mcpToggle.getAttribute("aria-checked")) === "true") {
    await mcpToggle.click();
    await expect(tauriPage.locator('[data-testid="mcp-status"]')).toContainText("Off", {
      timeout: 15_000,
    });
  }
  await tauriPage.click('[aria-label="Close settings"]');
  await expect(tauriPage.locator('[aria-label="MCP activity"]')).toHaveCount(0);

  await openSimpleafyMcpSettings(tauriPage);
  await tauriPage.click('[data-testid="mcp-enable-toggle"]');
  await expect(tauriPage.locator('[data-testid="mcp-status"]')).toContainText("Running", {
    timeout: 15_000,
  });
  await tauriPage.click('[aria-label="Close settings"]');

  await openRailTab(tauriPage, "Explorer");
  await expect(tauriPage.locator('[aria-label="MCP activity"]')).toBeVisible({
    timeout: 10_000,
  });
  await openRailTab(tauriPage, "MCP activity");
  await expect(tauriPage.getByTestId("mcp-activity-panel")).toBeVisible();
  await expect(tauriPage.getByText("Waiting for external agents")).toBeVisible();

  await openSimpleafyMcpSettings(tauriPage);
  await tauriPage.click('[data-testid="mcp-enable-toggle"]');
  await tauriPage.click('[aria-label="Close settings"]');
  await tauriPage.waitForFunction(
    `!document.querySelector('[aria-label="MCP activity"]')`,
    10_000,
  );
});
