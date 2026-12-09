import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "../fixtures";
import { scriptValue } from "../script-value";
import {
  compileAndProbe,
  createBlankProject,
  evaluateLong,
  grantPickedPaths,
  readProjectText,
  waitLong,
  writeProjectText,
  type Page,
} from "../helpers";

const FIXTURES = fileURLToPath(new URL("../../fixtures/conversion-matrix", import.meta.url));
const fixture = (name: string) => join(FIXTURES, name);
const skipNetwork = process.env.E2E_SKIP_NETWORK === "1";

function projectState(page: Page) {
  return page.evaluate<{ main: string; engineId: string; paths: string[] }>(
    `import("/src/store/files.ts").then((m) => {
      const s = m.useFilesStore.getState();
      return {
        main: s.mainDoc,
        engineId: s.engine.id,
        paths: s.tree.map((f) => f.path),
      };
    })`,
  );
}

async function convertTable(page: Page, path: string, target: "latex" | "typst") {
  return page.evaluate<string>(
    `import("/src/features/table-import.ts").then(() => window.__e2eConvertTableFile(${scriptValue(path)}, { header: true, target: ${scriptValue(target)} }))`,
  );
}

test.describe("LaTeX project exports (registry routes)", () => {
  test("imports the paper zip and compiles it", async ({ tauriPage }) => {
    test.setTimeout(300_000);
    await grantPickedPaths(tauriPage, [fixture("latex-paper.zip")]);
    await tauriPage.evaluate(
      `import("/src/store/files.ts").then((m) => m.useFilesStore.getState().importProject(${scriptValue(fixture("latex-paper.zip"))}))`,
    );
    await waitLong(tauriPage, `!!document.querySelector('[data-tour="project-editor"] .cm-content')`, 60_000);
    const state = await projectState(tauriPage);
    expect(state.main).toBe("main.tex");
    expect(state.engineId).toBe("latex");
    expect(state.paths).toContain("sections/method.tex");
    await compileAndProbe(tauriPage);
    await waitLong(tauriPage, `import("/src/store/compile.ts").then((m) => m.useCompileStore.getState().pdfBytes !== null)`, 120_000);
  });

});

test.describe("spreadsheet tables (G17)", () => {
  test("csv to LaTeX escapes every special exactly once", async ({ tauriPage }) => {
    const latex = await convertTable(tauriPage, fixture("messy.csv"), "latex");
    expect(latex).toContain("\\toprule");
    expect(latex).toContain("\\midrule");
    expect(latex).toContain("\\bottomrule");
    expect(latex).toContain("\\textbf{Name}");
    expect(latex).toContain("a\\&b\\%c\\$d\\#e\\_f\\{g\\}h");
    expect(latex).toContain("\\textasciitilde{}i\\textasciicircum{}j\\textbackslash{}k");
    expect(latex).not.toContain("textbackslash\\{");
    expect(latex).toContain("Smith, Jane");
    expect(latex).toContain("line one line two");
    // Unicode passes through for the XeTeX default engine.
    expect(latex).toContain("αβγ");
  });

  test("csv to Typst emits a table with a header", async ({ tauriPage }) => {
    const typst = await convertTable(tauriPage, fixture("messy.csv"), "typst");
    expect(typst).toContain("#table(");
    expect(typst).toContain("table.header([*Name*]");
    expect(typst).toContain("[Smith, Jane]");
  });

  test("xlsx honors merged cells and formula results", async ({ tauriPage }) => {
    const latex = await convertTable(tauriPage, fixture("messy.xlsx"), "latex");
    expect(latex).toContain("merged-right &");
    expect(latex).toContain("49");
    expect(latex).not.toContain("SUM(D2");
  });
});

test.describe("equation export (G16)", () => {
  test("renders SVG through MathJax and rejects broken TeX", async ({ tauriPage }) => {
    await tauriPage.evaluate(`import("/src/features/equation-export.ts").then(() => true)`);
    const svg = await tauriPage.evaluate<string>(
      `window.__e2eEquationSvg("E = mc^2", true)`,
    );
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<path");
    const aligned = await tauriPage.evaluate<string>(
      `window.__e2eEquationSvg("\\\\begin{aligned} a &= b + c \\\\\\\\ d &= e \\\\end{aligned}", true)`,
    );
    expect(aligned).toContain("<path");
    const matrix = await tauriPage.evaluate<string>(
      `window.__e2eEquationSvg("\\\\begin{pmatrix} 1 & 2 \\\\\\\\ 3 & 4 \\\\end{pmatrix}", true)`,
    );
    expect(matrix).toContain("<path");
    await expect(
      tauriPage.evaluate(`window.__e2eEquationSvg("\\\\begin{aligned}", true)`),
    ).rejects.toThrow();
  });
});

test.describe("bibtex cleaner (G6)", () => {
  test("preview preserves conflicting metadata and apply rewrites duplicate citations", async ({ tauriPage }) => {
    test.setTimeout(120_000);
    await createBlankProject(tauriPage, "cleaner-fixture");
    const dirty = readFileSync(fixture("dirty.bib"), "utf8");
    const firstEntry = dirty.match(/@article\{vaswani2023attention,[\s\S]*?\n\}/)?.[0];
    if (!firstEntry) throw new Error("Cleaner fixture is missing its first entry");
    const library = `${dirty}\n${firstEntry.replace("vaswani2023attention", "exactDuplicate")}\n`;
    const citations = String.raw`\cite{vaswani2023attention,vaswani17,exactDuplicate}`;
    await writeProjectText(tauriPage, "references.bib", library);
    await writeProjectText(tauriPage, "citations.tex", citations);

    const clean = (apply: boolean, previewToken?: string) =>
      tauriPage.evaluate(
        `Promise.all([import("/src/lib/tauri.ts"), import("/src/store/files.ts")]).then(([m, f]) => {
          const store = f.useFilesStore.getState();
          if (!store.projectId) throw new Error("No active project");
          if (!${apply}) return m.cleanBibtexLibrary(store.projectId, "references.bib", false);
          return store.runExternalProjectMutation(store.projectId, async (generation) => {
            const result = await m.cleanBibtexLibrary(store.projectId, "references.bib", true, ${scriptValue(previewToken ?? null)}, generation);
            if (!result.projectState) throw new Error("Cleanup did not return project state");
            return { ...result, projectState: result.projectState };
          });
        })`,
      );
    const outcome = await clean(false);
    expect(outcome.entriesBefore).toBe(6);
    expect(outcome.entriesAfter).toBe(5);
    expect(outcome.previewToken).toMatch(/^[a-f0-9]{64}$/);
    expect(outcome.changedFiles).toContain("citations.tex");
    expect(outcome.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "removed-duplicate", removed: "exactDuplicate" }),
      expect.objectContaining({ kind: "advisory", key: "vaswani17" }),
      expect.objectContaining({ kind: "renamed-key", old: "vaswani2023attention" }),
    ]));
    expect(outcome.cleaned).toContain("Shazeer");
    expect(outcome.cleaned).toContain("A Very Deep Study of Attention Mechanism}");
    expect(outcome.cleaned).toContain("A Very Deep Study of Attention Mechanisms}");
    expect(await readProjectText(tauriPage, "references.bib")).toBe(library);
    expect(await readProjectText(tauriPage, "citations.tex")).toBe(citations);

    const applied = await clean(true, outcome.previewToken);
    expect(applied.applied).toBe(true);
    expect(await readProjectText(tauriPage, "references.bib")).toBe(outcome.cleaned);
    expect(await readProjectText(tauriPage, "citations.tex")).not.toContain("exactDuplicate");
    expect(await readProjectText(tauriPage, "citations.tex")).toContain("vaswani2017attention");
    expect(await readProjectText(tauriPage, `${applied.backupPath}/references.bib`)).toBe(library);
  });
});

test.describe("statistics calculators (G39)", () => {
  test("matches reference values from the statrs backend", async ({ tauriPage }) => {
    const p = await tauriPage.evaluate(
      `import("/src/lib/tauri.ts").then((m) => m.statsPValue("t-two", 2.34, 28))`,
    );
    expect(Math.abs(p.p - 0.02664)).toBeLessThan(1e-4);
    const n = await tauriPage.evaluate(
      `import("/src/lib/tauri.ts").then((m) => m.statsSampleSize(50, 5, 95, 1000))`,
    );
    expect(n.infinitePopulation).toBe(385);
    expect(n.finitePopulation).toBe(278);
    const ci = await tauriPage.evaluate(
      `import("/src/lib/tauri.ts").then((m) => m.statsConfidenceInterval("mean", 95, { mean: 100, sd: 15, n: 9 }))`,
    );
    expect(Math.abs(ci.criticalValue - 2.306)).toBeLessThan(1e-3);
    expect(Math.abs(ci.marginOfError - 11.53)).toBeLessThan(1e-2);
  });
});

test("long renderer operations survive the bridge deadline and retain failures", async ({ tauriPage }) => {
  test.setTimeout(60_000);
  await expect(evaluateLong(tauriPage,
    `new Promise(resolve => setTimeout(() => resolve({ bibtex: "delayed result" }), 35_000))`,
    45_000,
  )).resolves.toEqual({ bibtex: "delayed result" });
  await expect(evaluateLong(tauriPage, `Promise.reject(new Error("lookup failed"))`, 5_000))
    .rejects.toThrow("lookup failed");
  await expect(evaluateLong(tauriPage, `new Promise(() => {})`, 100))
    .rejects.toThrow("waitLong timeout");
  expect(await tauriPage.evaluate(`Object.keys(window).filter(key => key.startsWith("__simpleafyE2eEval_"))`))
    .toEqual([]);
});

test.describe("live identifier lookups (G7)", () => {
  test.skip(skipNetwork, "network lookups skipped (E2E_SKIP_NETWORK=1)");

  test("doi, isbn, and pmid resolve to real bibtex", async ({ tauriPage }) => {
    test.setTimeout(120_000);
    const lookup = (identifier: string) => evaluateLong<{ bibtex?: string; error?: string }>(
      tauriPage,
      `import("/src/features/citation.ts").then((m) => m.resolveCitation(${scriptValue(identifier)}))`,
      60_000,
    );
    const doi = await lookup("10.1093/comjnl/27.2.97");
    expect(doi.error).toBeUndefined();
    expect(doi.bibtex ?? "").toMatch(/@article\{/);
    expect(doi.bibtex ?? "").toContain("Literate Programming");

    const isbn = await lookup("978-0-262-03561-3");
    expect(isbn.error).toBeUndefined();
    expect(isbn.bibtex ?? "").toMatch(/@book\{/);
    expect(isbn.bibtex ?? "").toContain("Deep Learning");

    const pmid = await lookup("32172672");
    expect(pmid.error).toBeUndefined();
    expect(pmid.bibtex ?? "").toMatch(/@article\{/);
    expect(pmid.bibtex ?? "").toContain("pmid = {32172672}");
  });

  test("an arxiv e-print round-trips into a compiling project", async ({ tauriPage }) => {
    test.setTimeout(480_000);
    await tauriPage.evaluate(
      `import("/src/features/project-import.ts").then((m) => m.importArxivPaper("2106.09685"))`,
    );
    await waitLong(tauriPage, `!!document.querySelector('[data-tour="project-editor"] .cm-content')`, 180_000);
    const state = await projectState(tauriPage);
    expect(state.main.endsWith(".tex")).toBe(true);
    expect(state.engineId).toBe("latex");
    await compileAndProbe(tauriPage);
    await waitLong(tauriPage, `import("/src/store/compile.ts").then((m) => m.useCompileStore.getState().pdfBytes !== null)`, 240_000);
  });
});
