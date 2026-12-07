import type { TauriPage } from "@srsholmes/tauri-playwright";
import { test, expect } from "../fixtures";
import {
  caretIn,
  caretLineIncludes,
  clickToolbarControl,
  compileAndProbe,
  createBlankProject,
  editorSource,
  replaceEditorSource,
  type Page,
} from "../helpers";

const RUN = Date.now().toString(36);

async function freshLatex(page: Page, suffix: string, source: string) {
  await createBlankProject(page, `E2E Workflow ${suffix} ${RUN}`);
  await page.waitForFunction(
    `import("/src/store/compile.ts").then(({ useCompileStore }) => {
      const compile = useCompileStore.getState();
      return compile.status === "success" && compile.lastCompileCheckpoint !== null;
    })`,
    120_000,
  );
  await replaceEditorSource(page, source);
}

async function readWordCounts(
  page: TauriPage,
): Promise<{ Words: number; Characters: number; Lines: number }> {
  await page.waitForFunction(
    `(() => {
      const title = Array.from(document.querySelectorAll("p"))
        .find((node) =>
          node.textContent?.trim() === "Project info" &&
          node.closest('[data-state="open"]')
        );
      if (!title?.parentElement) return false;
      const lines = (title.parentElement.innerText || "")
        .split("\\n")
        .map((line) => line.trim())
        .filter(Boolean);
      return ["Words", "Characters", "Lines"].every((label) => lines.includes(label));
    })()`,
    10_000,
  );
  return page.evaluate<{ Words: number; Characters: number; Lines: number }>(
    `(() => {
      const title = Array.from(document.querySelectorAll("p"))
        .find((node) =>
          node.textContent?.trim() === "Project info" &&
          node.closest('[data-state="open"]')
        );
      if (!title?.parentElement) throw new Error("project-info popover not found");
      const lines = (title.parentElement.innerText || "")
        .split("\\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const valueAfter = (label) => {
        const index = lines.indexOf(label);
        if (index < 0) throw new Error("missing project-info row: " + label);
        const value = Number(lines[index + 1].replaceAll(",", ""));
        if (!Number.isFinite(value)) throw new Error("invalid project-info value: " + lines[index + 1]);
        return value;
      };
      return {
        Words: valueAfter("Words"),
        Characters: valueAfter("Characters"),
        Lines: valueAfter("Lines"),
      };
    })()`,
  );
}

async function currentEditorSelection(
  page: TauriPage,
): Promise<{ from: number; to: number; text: string }> {
  return page.evaluate<{ from: number; to: number; text: string }>(
    `import("/src/components/editor/cm/controller.ts").then(({ getEditorView }) => {
      const view = getEditorView();
      if (!view) throw new Error("CodeMirror is unavailable");
      const selection = view.state.selection.main;
      return {
        from: selection.from,
        to: selection.to,
        text: view.state.sliceDoc(selection.from, selection.to),
      };
    })`,
  );
}

function codeIntelligenceButtonExpression(label: string) {
  return `Array.from(
    document.querySelectorAll('[data-radix-popper-content-wrapper] button, [data-radix-popper-content-wrapper] [role="menuitem"]')
  ).find((candidate) => {
    if (!candidate.textContent?.trim().startsWith(${JSON.stringify(label)})) return false;
    const style = getComputedStyle(candidate);
    const rect = candidate.getBoundingClientRect();
    return style.display !== 'none'
      && style.visibility !== 'hidden'
      && rect.width > 0
      && rect.height > 0;
  })`;
}

async function openCodeIntelligence(page: TauriPage) {
  const actionExpression = codeIntelligenceButtonExpression("Go to definition");
  for (let attempt = 0; attempt < 5; attempt++) {
    if (await page.evaluate<boolean>(`!!(${actionExpression})`)) return;
    await clickToolbarControl(page, '[aria-label="Code intelligence"]', "Code");
    const opened = await page
      .waitForFunction(`!!(${actionExpression})`, 3_000)
      .then(() => true)
      .catch(() => false);
    if (opened) return;
  }
  throw new Error("Code intelligence menu did not remain open");
}

async function clickCodeIntelligenceAction(page: TauriPage, label: string) {
  const buttonExpression = codeIntelligenceButtonExpression(label);
  const atomicClick = () =>
    page.evaluate<boolean>(`(() => {
      const button = ${buttonExpression};
      if (!(button instanceof HTMLElement)) return false;
      button.click();
      return true;
    })()`);
  for (let attempt = 0; attempt < 5; attempt++) {
    if (await atomicClick()) return;
    await clickToolbarControl(page, '[aria-label="Code intelligence"]', "Code");
    await page
      .waitForFunction(`!!(${buttonExpression})`, 3_000)
      .catch(() => undefined);
  }
  if (!(await atomicClick())) {
    throw new Error(`${label} code-intelligence action never became clickable`);
  }
}

test("word count is exact after mutation and Find navigates, reverses, and replaces", async ({
  tauriPage,
}) => {
  await freshLatex(
    tauriPage,
    "Count find",
    String.raw`\documentclass{article}
\begin{document}
alpha beta
gamma
FINDTARGET first. middle FINDTARGET second.
\end{document}
`,
  );

  await clickToolbarControl(tauriPage, '[aria-label="Project info"]', 'Project info');
  expect(await readWordCounts(tauriPage)).toEqual({
    Words: 8,
    Characters: 60,
    Lines: 3,
  });
  await tauriPage.press("body", "Escape");

  await replaceEditorSource(
    tauriPage,
    String.raw`\documentclass{article}
\begin{document}
alpha beta
gamma delta epsilon
zeta
FINDTARGET first. middle FINDTARGET second.
\end{document}
`,
  );
  await clickToolbarControl(tauriPage, '[aria-label="Project info"]', 'Project info');
  expect(await readWordCounts(tauriPage)).toEqual({
    Words: 11,
    Characters: 79,
    Lines: 4,
  });
  await tauriPage.press("body", "Escape");

  await clickToolbarControl(tauriPage, '[aria-label="Find"][aria-keyshortcuts]', "Find");
  await expect(tauriPage.locator(".cm-vs-search")).toBeVisible({ timeout: 5_000 });
  await tauriPage.fill('.cm-vs-search [aria-label="Find"]', "FINDTARGET");

  await tauriPage.click('[aria-label="Next match (Enter)"]');
  const first = await currentEditorSelection(tauriPage);
  expect(first.text).toBe("FINDTARGET");
  await tauriPage.click('[aria-label="Next match (Enter)"]');
  const second = await currentEditorSelection(tauriPage);
  expect(second.text).toBe("FINDTARGET");
  expect(second.from).not.toBe(first.from);
  await tauriPage.click('[aria-label="Previous match (⇧Enter)"]');
  const previous = await currentEditorSelection(tauriPage);
  expect(previous.from).toBe(first.from);

  await tauriPage.click('[aria-label="Toggle Replace"]');
  await tauriPage.fill('[aria-label="Replace"]', "REPLACEDTARGET");
  await tauriPage.click('[aria-label="Replace next"]');
  const source = await editorSource(tauriPage);
  expect(source.match(/REPLACEDTARGET/g)).toHaveLength(1);
  expect(source.match(/FINDTARGET/g)).toHaveLength(1);
});

test("Find covers filters, select-all, close, preserve-case, and replace-all", async ({
  tauriPage,
}) => {
  await freshLatex(
    tauriPage,
    "Find complete",
    String.raw`\documentclass{article}
\begin{document}
CaseToken casetoken CaseTokenish
RX1 RX22
selectme middle selectme
FOO Foo foo food
\end{document}
`,
  );
  await clickToolbarControl(tauriPage, '[aria-label="Find"][aria-keyshortcuts]', "Find");
  const panel = tauriPage.locator('[role="search"][aria-label="Find and replace"]');
  await expect(panel).toBeVisible({ timeout: 5_000 });
  await expect(tauriPage.locator('.cm-vs-count[role="status"]')).toHaveAttribute(
    "aria-live",
    "polite",
  );
  await tauriPage.focus('.cm-vs-search [aria-label="Find"]');
  const focusAffordance = await tauriPage.evaluate<{
    focused: string;
    blurred: string;
  }>(
    `(() => {
      const input = document.querySelector('.cm-vs-search [aria-label="Find"]');
      const box = input.closest('.cm-vs-box');
      input.focus();
      const focused = getComputedStyle(box).borderColor;
      input.blur();
      const blurred = getComputedStyle(box).borderColor;
      input.focus();
      return { focused, blurred };
    })()`,
  );
  expect(focusAffordance.focused).not.toBe(focusAffordance.blurred);

  const count = async () =>
    tauriPage.evaluate<string>(
      `document.querySelector(".cm-vs-count")?.textContent ?? ""`,
    );
  await tauriPage.fill('.cm-vs-search [aria-label="Find"]', "CaseToken");
  expect(await count()).toBe("3 results");
  await tauriPage.click('[aria-label="Match case"]');
  await expect(tauriPage.locator('[aria-label="Match case"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await count()).toBe("2 results");
  await tauriPage.click('[aria-label="Match whole word"]');
  await expect(
    tauriPage.locator('[aria-label="Match whole word"]'),
  ).toHaveAttribute("aria-pressed", "true");
  expect(await count()).toBe("1 result");
  await tauriPage.click('[aria-label="Match case"]');
  expect(await count()).toBe("2 results");

  await tauriPage.click('[aria-label="Match whole word"]');
  await tauriPage.click('[aria-label="Use regular expression"]');
  await expect(
    tauriPage.locator('[aria-label="Use regular expression"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await tauriPage.fill('.cm-vs-search [aria-label="Find"]', String.raw`RX\d+`);
  expect(await count()).toBe("2 results");
  await tauriPage.fill('.cm-vs-search [aria-label="Find"]', "[");
  expect(await count()).toBe("Invalid");
  await tauriPage.click('[aria-label="Use regular expression"]');

  await tauriPage.fill('.cm-vs-search [aria-label="Find"]', "selectme");
  await tauriPage.click('[aria-label="Select all matches"]');
  const selected = await tauriPage.evaluate<string[]>(
    `import("/src/components/editor/cm/controller.ts").then(({ getEditorView }) => {
      const view = getEditorView();
      if (!view) throw new Error("CodeMirror is unavailable");
      return view.state.selection.ranges.map(
        (range) => view.state.sliceDoc(range.from, range.to)
      );
    })`,
  );
  expect(selected).toEqual(["selectme", "selectme"]);

  await tauriPage.click('[aria-label="Close (Esc)"]');
  await expect(panel).toBeHidden();

  await clickToolbarControl(tauriPage, '[aria-label="Find"][aria-keyshortcuts]', "Find");
  await tauriPage.fill('.cm-vs-search [aria-label="Find"]', "foo");
  await tauriPage.click('[aria-label="Match whole word"]');
  const disclosure = tauriPage.locator('[aria-label="Toggle Replace"]');
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await disclosure.click();
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  await tauriPage.fill('[aria-label="Replace"]', "bar");
  await tauriPage.click('[aria-label="Preserve case"]');
  await expect(
    tauriPage.locator('[aria-label="Preserve case"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await tauriPage.click('[aria-label="Replace all"]');
  expect(await editorSource(tauriPage)).toContain("BAR Bar bar food");
  expect(await count()).toBe("No results");

  await tauriPage.press('.cm-vs-search [aria-label="Find"]', "Escape");
  await expect(panel).toBeHidden();
});

test("toolbar code intelligence commits rename and keeps the PDF reference resolved", async ({
  tauriPage,
}) => {
  test.setTimeout(300_000);
  await freshLatex(
    tauriPage,
    "Code intelligence",
    String.raw`\documentclass{article}
\usepackage[T1]{fontenc}
\usepackage[hidelinks]{hyperref}
\begin{document}
\section{RENAMEDSECTIONSEMANTIC}\label{sec:toolbar-original}
Resolved reference: \ref{sec:toolbar-original}.
\end{document}
`,
  );
  await compileAndProbe(tauriPage);

  await caretIn(tauriPage, "sec:toolbar-original", 2);
  await openCodeIntelligence(tauriPage);
  await clickCodeIntelligenceAction(tauriPage, "Go to definition");
  await tauriPage.waitForFunction(
    caretLineIncludes("label{sec:toolbar-original}"),
    10_000,
  );

  await caretIn(tauriPage, "sec:toolbar-original", 2);
  await openCodeIntelligence(tauriPage);
  await clickCodeIntelligenceAction(tauriPage, "Find references");
  await expect(
    tauriPage.locator('[aria-label="References (Shift-F12)"]'),
  ).toBeVisible({ timeout: 10_000 });

  for (let attempt = 0; ; attempt++) {
    await caretIn(tauriPage, "sec:toolbar-original", 2);
    await openCodeIntelligence(tauriPage);
    await clickCodeIntelligenceAction(tauriPage, "Rename symbol");
    const opened = await tauriPage
      .waitForFunction(
        `!!document.querySelector('[role="dialog"][aria-labelledby="rename-title"]')`,
        5_000,
      )
      .then(() => true)
      .catch(() => false);
    if (opened) break;
    if (attempt >= 3) throw new Error("rename dialog never opened");
  }
  const dialog = tauriPage.locator(
    '[role="dialog"][aria-labelledby="rename-title"]',
  );
  await expect(dialog).toBeVisible({ timeout: 5_000 });
  await tauriPage.fill('[aria-label="New name"]', "sec:toolbar-renamed");
  await expect(tauriPage.locator('[aria-label="New name"]')).toHaveValue(
    "sec:toolbar-renamed",
  );
  await expect(dialog).toContainText("2 edits across 1 file");
  const renameButton = tauriPage.locator('[aria-label="Commit rename"]');
  await expect(renameButton).toBeEnabled({ timeout: 5_000 });
  await renameButton.click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  const renameDeadline = Date.now() + 10_000;
  let renamedSource = "";
  do {
    renamedSource = await editorSource(tauriPage);
    if (
      !renamedSource.includes("sec:toolbar-original") &&
      renamedSource.match(/sec:toolbar-renamed/g)?.length === 2
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() < renameDeadline);
  expect(renamedSource).not.toContain("sec:toolbar-original");
  expect(renamedSource.match(/sec:toolbar-renamed/g)).toHaveLength(2);

  const probe = await compileAndProbe(tauriPage);
  expect(probe.text).toContain("RENAMEDSECTIONSEMANTIC");
  expect(probe.text).not.toContain("??");
  expect(
    probe.pages
      .flatMap((page) => page.annotations)
      .some((annotation) => annotation.destination !== null),
  ).toBe(true);
});
