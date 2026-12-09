import { existsSync } from "node:fs";
import { type Browser, expect, type Page, test, webkit } from "@playwright/test";

const BASE_URL = process.env.SIMPLEAFY_BROWSER_TEST_URL ?? "http://localhost:1420";

type Engine = "latex";
type Snapshot = { doc: string; head: number };
type Harness = {
  mount(engine: Engine, doc: string, caret: number, operators: boolean): void;
  snapshot(): Snapshot;
};

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${BASE_URL}/e2e/script-groups-harness.html`);
  await page.waitForFunction(() => document.body.dataset.fixtureState === "mounted", null, { timeout: 60_000 });
  return errors;
}

async function mount(page: Page, engine: Engine, marked: string, operators = false): Promise<void> {
  const caret = marked.indexOf("|");
  const doc = marked.slice(0, caret) + marked.slice(caret + 1);
  await page.evaluate(
    ([kind, text, at, withOperators]) =>
      (window as unknown as { __scriptGroups: Harness }).__scriptGroups.mount(
        kind as Engine,
        text as string,
        at as number,
        withOperators as boolean,
      ),
    [engine, doc, caret, operators] as const,
  );
}

async function marked(page: Page): Promise<string> {
  const { doc, head } = await page.evaluate(() =>
    (window as unknown as { __scriptGroups: Harness }).__scriptGroups.snapshot(),
  );
  return `${doc.slice(0, head)}|${doc.slice(head)}`;
}

async function typeKeys(page: Page, text: string): Promise<void> {
  for (const character of text) await page.keyboard.type(character);
}

async function keysShapeTheGroup(page: Page): Promise<string[]> {
  const errors = await open(page);

  await mount(page, "latex", "$|$");
  await typeKeys(page, "x^ab");
  await page.keyboard.press("Backspace");
  expect(await marked(page)).toBe("$x^a|$");
  await typeKeys(page, "c");
  expect(await marked(page)).toBe("$x^{ac|}$");
  await page.keyboard.press("ControlOrMeta+z");
  expect(await marked(page)).toBe("$x^ac|$");

  await mount(page, "latex", "$|$");
  await typeKeys(page, "a^(0");
  await page.keyboard.press("Backspace");
  expect(await marked(page)).toBe("$a^{(|)}$");
  await page.keyboard.press("Backspace");
  expect(await marked(page)).toBe("$a^|$");

  await mount(page, "latex", "\\[\n  |\n\\]");
  await typeKeys(page, "x^ab");
  await page.keyboard.press("Enter");
  await typeKeys(page, "y");
  expect(await marked(page)).toBe("\\[\n  x^{ab}\n  y|\n\\]");
  return errors;
}

test.describe("subscript and superscript groups in Chromium", () => {
  test("Backspace, undo and Enter shape the group", async ({ page }) => {
    expect(await keysShapeTheGroup(page)).toEqual([]);
  });
});

test.describe("subscript and superscript groups in WebKit", () => {
  // WebKit is skipped on purpose until CI installs it next to Chromium.
  test.skip(!existsSync(webkit.executablePath()), "WebKit is not installed for Playwright on this machine");

  let browser: Browser;
  test.beforeAll(async () => {
    browser = await webkit.launch();
  });
  test.afterAll(async () => {
    await browser.close();
  });

  async function inWebKit(run: (page: Page) => Promise<string[]>): Promise<string[]> {
    const page = await browser.newPage();
    try {
      return await run(page);
    } finally {
      await page.close();
    }
  }

  test("Backspace, undo and Enter shape the group", async () => {
    expect(await inWebKit(keysShapeTheGroup)).toEqual([]);
  });
});
