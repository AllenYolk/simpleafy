import { test, expect } from "../fixtures";
import {
  createBlankProject,
  openProject,
  openSettings,
  waitLong,
  type Page,
} from "../helpers";
import { SKILL_FIXTURE_ID, startFeedFixtureServer } from "../feed-fixture-server";

const PROJECT = "Skills E2E";
const RESEARCH_LOOP = "simpleafy-literature-sweep";
const PAPER_LOOKUP = "simpleafy-review-manuscript";

let fixtures: Awaited<ReturnType<typeof startFeedFixtureServer>> | undefined;

test.beforeAll(async () => {
  fixtures = await startFeedFixtureServer();
});

test.afterAll(async () => {
  await fixtures?.close();
});

async function openSkillsProject(page: Page) {
  const exists = await page.evaluate<boolean>(
    `document.body.innerText.includes(${JSON.stringify(PROJECT)})`,
  );
  if (exists) {
    await openProject(page, PROJECT);
  } else {
    await createBlankProject(page, PROJECT);
  }
  await expect(page.locator(".cm-content")).toBeVisible({ timeout: 20_000 });
}

async function openSkillsSettings(page: Page) {
  await openSettings(page, "ai");
  const tab = '[data-testid="ai-settings-tab-skills"]';
  const selectedExpression = `document.querySelector(${JSON.stringify(tab)})?.getAttribute("aria-selected") === "true"`;
  for (let attempt = 0; attempt < 8; attempt++) {
    if (await page.evaluate<boolean>(selectedExpression)) break;
    await page.evaluate(
      `(() => {
        const trigger = document.querySelector(${JSON.stringify(tab)});
        if (trigger instanceof HTMLElement) trigger.click();
        return true;
      })()`,
    );
    if (await page.evaluate<boolean>(selectedExpression)) break;
    await page.focus(tab);
    await page.press(tab, "Enter");
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  await waitLong(page, selectedExpression, 10_000);
  await waitLong(
    page,
    `!!document.querySelector('[data-testid="skills-catalog-section"]')`,
    20_000,
  );
}

async function clickWhenEnabled(page: Page, selector: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const clicked = await page.evaluate<boolean>(
      `(() => {
        const button = document.querySelector(${JSON.stringify(selector)});
        if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
        button.click();
        return true;
      })()`,
    );
    if (clicked) return;
    if (Date.now() > deadline) throw new Error(`never became clickable: ${selector}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

async function skillRowText(page: Page, id: string): Promise<string> {
  return page.evaluate<string>(
    `document.querySelector('[data-testid="skill-row-${id}"]')?.textContent ?? ""`,
  );
}

async function groupOwning(page: Page, id: string): Promise<string> {
  return page.evaluate<string>(
    `(() => {
      const row = document.querySelector('[data-testid="skill-row-${id}"]');
      const group = row?.closest('[data-testid^="skills-phase-"]');
      return group?.getAttribute("data-testid") ?? "";
    })()`,
  );
}

test("Settings lists the bundled skill pack grouped by research phase", async ({ tauriPage }) => {
  test.setTimeout(180_000);
  await openSkillsProject(tauriPage);
  await openSkillsSettings(tauriPage);

  await waitLong(
    tauriPage,
    `!!document.querySelector('[data-testid="skill-row-${RESEARCH_LOOP}"]')`,
    90_000,
  );
  await waitLong(
    tauriPage,
    `!!document.querySelector('[data-testid="skill-row-${PAPER_LOOKUP}"]')`,
    30_000,
  );

  const phases = await tauriPage.evaluate<string[]>(
    `[...document.querySelectorAll('[data-testid^="skills-phase-"]')].map((group) => group.getAttribute("data-testid"))`,
  );
  expect(phases).toContain("skills-phase-research");
  expect(phases).toContain("skills-phase-review");

  expect(await groupOwning(tauriPage, RESEARCH_LOOP)).toBe("skills-phase-research");
  expect(await groupOwning(tauriPage, PAPER_LOOKUP)).toBe("skills-phase-review");
  expect(await skillRowText(tauriPage, RESEARCH_LOOP)).toContain("Built in");
  expect(await skillRowText(tauriPage, PAPER_LOOKUP)).toContain("Built in");

  await tauriPage.click('[aria-label="Close settings"]');
});

test("a shelf skill installs from the catalog and uninstalls again", async ({ tauriPage }) => {
  test.setTimeout(180_000);
  await openSkillsProject(tauriPage);
  await openSkillsSettings(tauriPage);

  await clickWhenEnabled(tauriPage, '[data-testid="skills-catalog-refresh"]', 60_000);
  await waitLong(
    tauriPage,
    `!!document.querySelector('[data-testid="skill-shelf-row-${SKILL_FIXTURE_ID}"]')`,
    60_000,
  );

  await clickWhenEnabled(tauriPage, `[data-testid="skill-shelf-install-${SKILL_FIXTURE_ID}"]`);

  await waitLong(
    tauriPage,
    `!!document.querySelector('[data-testid="skill-row-${SKILL_FIXTURE_ID}"]')`,
    90_000,
  );
  expect(await groupOwning(tauriPage, SKILL_FIXTURE_ID)).toBe("skills-phase-shelf");
  expect(await skillRowText(tauriPage, SKILL_FIXTURE_ID)).toContain("Installed");
  expect(await skillRowText(tauriPage, SKILL_FIXTURE_ID)).toContain("Domain shelf");

  await clickWhenEnabled(tauriPage, `[data-testid="skill-shelf-uninstall-${SKILL_FIXTURE_ID}"]`);

  await waitLong(
    tauriPage,
    `!document.querySelector('[data-testid="skill-row-${SKILL_FIXTURE_ID}"]')`,
    60_000,
  );
  await waitLong(
    tauriPage,
    `!!document.querySelector('[data-testid="skill-shelf-install-${SKILL_FIXTURE_ID}"]')`,
    30_000,
  );

  await tauriPage.click('[aria-label="Close settings"]');
});
