import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test, expect } from "../fixtures";
import { scriptValue } from "../script-value";
import {
  openEditorContextSubmenu,
  openRailTab,
  grantPickedPaths,
  replaceEditorSource,
  setEditorCaretAfter,
  setNextImportPaths,
  setNextSavePath,
  waitLong,
  writeProjectText,
  type Page,
} from "../helpers";

const FIXTURES = fileURLToPath(new URL("../../fixtures/conversion-matrix", import.meta.url));
const fixture = (name: string) => `${FIXTURES}/${name}`;
const SHOTS = fileURLToPath(new URL("../../e2e-artifacts/conversion-matrix", import.meta.url));
mkdirSync(SHOTS, { recursive: true });

async function shot(page: Page, name: string) {
  try {
    await page.evaluate(`import("/src/lib/tauri.ts").then(({ focusCurrentWindow }) => focusCurrentWindow().then(() => true))`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await (page as unknown as {
      screenshot(options: { path: string }): Promise<unknown>;
    }).screenshot({ path: `${SHOTS}/${name}` });
  } catch {
    // Best effort; DOM assertions carry the pass.
  }
}

async function atLibrary(page: Page) {
  await page.evaluate(`import("/src/store/files.ts").then((m) => {
    const s = m.useFilesStore.getState();
    if (s.projectId) s.closeProject();
  })`);
  await waitLong(page, `!!document.querySelector('[data-testid="library"][data-projects-loaded="true"]')`, 30_000);
}

async function createProject(page: Page, name: string) {
  await page.evaluate(
    `import("/src/store/files.ts").then((m) => m.useFilesStore.getState().createProject(${scriptValue(name)}))`,
  );
  await waitLong(page, `!!document.querySelector('[data-tour="project-editor"] .cm-content')`, 60_000);
}

test("latex paper compiles and shows the pdf preview", async ({ tauriPage }) => {
  test.setTimeout(300_000);
  await atLibrary(tauriPage);
  await grantPickedPaths(tauriPage, [fixture("latex-paper.zip")]);
  await tauriPage.evaluate(
    `import("/src/store/files.ts").then((m) => m.useFilesStore.getState().importProject(${scriptValue(fixture("latex-paper.zip"))}))`,
  );
  await waitLong(tauriPage, `!!document.querySelector('[data-tour="project-editor"] .cm-content')`, 90_000);
  await waitLong(
    tauriPage,
    `import("/src/store/compile.ts").then((m) => m.useCompileStore.getState().pdfBytes !== null)`,
    180_000,
  );
  await shot(tauriPage, "04-latex-paper-pdf-preview.png");
});

test("equation context menu exports a real svg image", async ({ tauriPage }) => {
  test.setTimeout(180_000);
  await atLibrary(tauriPage);
  await createProject(tauriPage, "equation-export-ui");
  await replaceEditorSource(
    tauriPage,
    "\\documentclass{article}\n\\begin{document}\n\\begin{equation}\n  E = mc^2\n\\end{equation}\n\\end{document}\n",
  );
  await setEditorCaretAfter(tauriPage, "E = mc", 1);
  await tauriPage.evaluate(
    `import("/src/components/editor/cm/controller.ts").then((m) => {
      const view = m.getEditorView();
      const editor = document.querySelector('.cm-content');
      if (!view || !(editor instanceof HTMLElement)) throw new Error("editor missing");
      // Right-click exactly at the caret so the enclosing-equation lookup
      // resolves the math under it, like a real user would.
      const head = view.state.selection.main.head;
      const coords = view.coordsAtPos(head) ?? editor.getBoundingClientRect();
      editor.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true,
        clientX: coords.left, clientY: (coords.top + coords.bottom) / 2, button: 2,
      }));
      return true;
    })`,
  );
  await openEditorContextSubmenu(tauriPage, "Import and export");
  await waitLong(tauriPage, `!!document.querySelector('[data-testid="context-export-equation-svg"]')`, 10_000);
  await shot(tauriPage, "07-equation-context-menu.png");
  mkdirSync(`${SHOTS}/07-equation`, { recursive: true });
  rmSync(`${SHOTS}/07-equation/equation.svg`, { force: true });
  await setNextSavePath(tauriPage, `${SHOTS}/07-equation/equation.svg`);
  await tauriPage.locator('[data-testid="context-export-equation-svg"]').click();
  const dest = `${SHOTS}/07-equation/equation.svg`;
  const deadline = Date.now() + 90_000;
  while (!(existsSync(dest) && statSync(dest).size > 0)) {
    if (Date.now() > deadline) throw new Error("equation svg did not land");
    await new Promise((r) => setTimeout(r, 400));
  }
  const svg = readFileSync(dest, "utf8");
  expect(svg.startsWith("<svg")).toBe(true);
  expect(svg).toContain("<path");
});

test("table import dialog previews and inserts a booktabs table", async ({ tauriPage }) => {
  test.setTimeout(180_000);
  await atLibrary(tauriPage);
  await createProject(tauriPage, "table-import-ui");
  await setNextImportPaths(tauriPage, [fixture("messy.csv")]);
  await tauriPage.evaluate(`import("/src/store/table-import.ts").then((m) => m.useTableImportStore.getState().setOpen(true))`);
  await waitLong(tauriPage, `!!document.querySelector('[data-testid="table-import-dialog"]')`, 10_000);
  await tauriPage.getByText("Choose CSV, TSV, XLSX, or JSON").click();
  await waitLong(tauriPage, `!!document.querySelector('[data-testid="table-import-preview"]')`, 30_000);
  await shot(tauriPage, "08-table-import-preview.png");
  await tauriPage.locator('[data-testid="table-import-insert"]').click();
  await waitLong(
    tauriPage,
    `import("/src/components/editor/cm/controller.ts").then((m) => (m.getEditorView()?.state.doc.toString() ?? "").includes("\\\\toprule"))`,
    30_000,
  );
  await shot(tauriPage, "09-table-inserted-booktabs.png");
});

test("references panel cleaner shows the dry-run diff", async ({ tauriPage }) => {
  test.setTimeout(180_000);
  await atLibrary(tauriPage);
  await createProject(tauriPage, "cleaner-ui");
  await writeProjectText(tauriPage, "references.bib", readFileSync(fixture("dirty.bib"), "utf8"));
  await openRailTab(tauriPage, "References & citations");
  await waitLong(tauriPage, `!!document.querySelector('[data-testid="clean-library-button"]')`, 20_000);
  await tauriPage.locator('[data-testid="clean-library-button"]').click();
  await waitLong(tauriPage, `!!document.querySelector('[data-testid="clean-library-dialog"]')`, 10_000);
  await tauriPage.locator('[data-testid="clean-library-dry-run"]').click();
  await waitLong(tauriPage, `!!document.querySelector('[data-testid="clean-library-diff"]')`, 30_000);
  await expect(tauriPage.locator('[data-testid="clean-library-actions"]')).toContainText("Shares a DOI");
  await shot(tauriPage, "10-clean-library-dry-run-diff.png");
});
