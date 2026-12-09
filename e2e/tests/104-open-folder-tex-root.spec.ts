import { test, expect } from "../fixtures";
import { compileAndWait, expectCompiledPdfAbsent, expectCompiledPdfContains } from "../helpers";
import {
  expectFolderUnchanged,
  expectNoSimpleafyFootprint,
  folderFixtures,
  goToLibrary,
  openFolder,
  openedState,
  showSplitView,
  snapshotFolder,
} from "../open-folder";

const fixtures = folderFixtures("tex-root");

test.afterAll(() => fixtures.remove());

test("a TeX root comment in an opened folder compiles the root it declares", async ({ tauriPage: page }) => {
  const folder = fixtures.make("Root Override", {
    "main.tex": "\\documentclass{article}\n\\begin{document}\nSTOREDMAINMARK\n\\end{document}\n",
    "appendix/appendix.tex": "\\documentclass{article}\n\\begin{document}\nROOTOVERRIDEMARK\n\\input{part}\n\\end{document}\n",
    "appendix/part.tex": "% !TeX root = appendix.tex\nAppendix part pulled in by the declared root.\n",
  });
  const before = snapshotFolder(folder);

  await openFolder(page, folder);
  const picker = page.locator('[data-testid="main-document-picker"]');
  await expect(picker).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="main-document-candidates"] label[data-path="appendix/appendix.tex"]')).toBeVisible();
  await page.click('[data-testid="main-document-candidates"] label[data-path="main.tex"]');
  await expect.poll(async () => page.evaluate<string | null>(
    `document.querySelector('[data-testid="main-document-candidates"] input[type="radio"]:checked')?.closest('label')?.getAttribute('data-path') ?? null`,
  )).toBe("main.tex");
  await page.evaluate(`(() => {
    const open = Array.from(document.querySelectorAll('[data-testid="main-document-picker"] button')).find((button) => button.textContent?.trim() === "Open");
    open.click();
    return true;
  })()`);
  await expect(picker).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(async () => (await openedState(page)).mainDoc).toBe("main.tex");

  await showSplitView(page);
  await compileAndWait(page);
  await expectCompiledPdfContains(page, "STOREDMAINMARK");

  await page.evaluate(`import("/src/store/files.ts").then(({ useFilesStore }) => useFilesStore.getState().openFile("appendix/part.tex"))`);
  await expect.poll(async () => page.evaluate<string | null>(
    `import("/src/store/files.ts").then(({ useFilesStore }) => useFilesStore.getState().activePath)`,
  )).toBe("appendix/part.tex");
  await expect.poll(async () => page.evaluate<string>(
    `import("/src/lib/tex-root.ts").then(({ resolveCompileTarget }) => resolveCompileTarget().mainDoc)`,
  ), { timeout: 15_000 }).toBe("appendix/appendix.tex");
  await compileAndWait(page);
  await expectCompiledPdfContains(page, "ROOTOVERRIDEMARK");
  await expectCompiledPdfContains(page, "Appendix part pulled in by the declared root.");
  await expectCompiledPdfAbsent(page, "STOREDMAINMARK");
  expect((await openedState(page)).mainDoc).toBe("main.tex");

  await goToLibrary(page);
  expectFolderUnchanged(folder, before);
  expectNoSimpleafyFootprint(folder);
});
