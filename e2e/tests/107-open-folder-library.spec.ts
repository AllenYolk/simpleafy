import { test, expect } from "../fixtures";
import { chooseAppSelectOption, createBlankProject, libraryCardNames } from "../helpers";
import {
  expectFolderUnchanged,
  expectNoSimpleafyFootprint,
  folderCard,
  folderCardDetails,
  folderFixtures,
  goToLibrary,
  openFolder,
  showSplitView,
  snapshotFolder,
  waitForCompileSuccess,
} from "../open-folder";
import { scriptValue } from "../script-value";

const fixtures = folderFixtures("library");
const CARD = `Card Paper ${fixtures.tag}`;
const LIBRARY_ONLY = `Library Only Paper ${fixtures.tag}`;

test.afterAll(() => fixtures.remove());

function article(body: string): string {
  return `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
}

type LibraryPage = Parameters<typeof openFolder>[0];

const FILTERS_BUTTON = '[aria-label="Advanced project filters"]';
const LOCATION = "#project-filter-location";

async function locationShown(page: LibraryPage): Promise<string | null> {
  return page.evaluate<string | null>(
    `document.querySelector(${scriptValue(LOCATION)})?.textContent?.trim() ?? null`,
  );
}

async function openFilters(page: LibraryPage) {
  if ((await locationShown(page)) === null) await page.click(FILTERS_BUTTON);
  await expect.poll(async () => locationShown(page), { timeout: 10_000 }).not.toBeNull();
}

async function chooseLocation(page: LibraryPage, label: "All projects" | "In Simpleafy" | "External projects") {
  await openFilters(page);
  await chooseAppSelectOption(page, LOCATION, { attribute: "data-label", value: label });
  await expect.poll(async () => locationShown(page)).toBe(label);
}

async function resetFilters(page: LibraryPage) {
  const clicked = await page.evaluate<boolean>(`(() => {
    const panel = document.querySelector(${scriptValue(LOCATION)})?.closest("[data-radix-popper-content-wrapper]");
    const reset = Array.from(panel?.querySelectorAll("button") ?? []).find((button) => button.textContent?.trim() === ${scriptValue("Reset")});
    if (!reset || reset.disabled) return false;
    reset.click();
    return true;
  })()`);
  expect(clicked, "the Reset button in the filters must be enabled while a location is chosen").toBe(true);
  await expect.poll(async () => locationShown(page)).toBe("All projects");
}

async function closeFilters(page: LibraryPage) {
  await page.evaluate(`(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);
  await expect.poll(async () => locationShown(page), { timeout: 10_000 }).toBeNull();
}

async function gridCards(page: LibraryPage): Promise<string[]> {
  return libraryCardNames(page);
}

test("the library shows an opened folder as an external card and filters by location", async ({ tauriPage: page }) => {
  await createBlankProject(page, LIBRARY_ONLY);
  await goToLibrary(page);
  const folder = fixtures.make(CARD, { "main.tex": article("Card paper body.") });
  const before = snapshotFolder(folder);
  await openFolder(page, folder);
  await showSplitView(page);
  await waitForCompileSuccess(page);
  await goToLibrary(page);

  await expect(page.locator(folderCard(CARD))).toBeVisible({ timeout: 20_000 });
  const details = await folderCardDetails(page, CARD);
  expect(details?.kind).toBe("external");
  expect(details?.date).toMatch(/^Updated /);
  expect(details?.text).not.toContain("Folder missing");
  expect(details?.text).not.toContain("No main document");
  expect(details?.text).not.toContain(fixtures.root);
  expect((await folderCardDetails(page, LIBRARY_ONLY))?.kind).toBe("document");

  await openFilters(page);
  expect(await locationShown(page)).toBe("All projects");
  const all = await gridCards(page);
  expect(all).toEqual(expect.arrayContaining([CARD, LIBRARY_ONLY]));

  await chooseLocation(page, "External projects");
  await expect.poll(async () => gridCards(page)).not.toContain(LIBRARY_ONLY);
  const external = await gridCards(page);
  expect(external).toContain(CARD);

  await chooseLocation(page, "In Simpleafy");
  await expect.poll(async () => gridCards(page)).not.toContain(CARD);
  const library = await gridCards(page);
  expect(library).toContain(LIBRARY_ONLY);
  expect([...external, ...library].sort()).toEqual([...all].sort());

  await resetFilters(page);
  await expect.poll(async () => gridCards(page)).toEqual(expect.arrayContaining([CARD, LIBRARY_ONLY]));
  expect((await gridCards(page)).sort()).toEqual([...all].sort());
  await closeFilters(page);

  expectFolderUnchanged(folder, before);
  expectNoSimpleafyFootprint(folder);
});
