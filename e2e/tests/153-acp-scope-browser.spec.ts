import { expect, test, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";

const SOURCE = "\\begin{document}\n\\section{Introduction}\nIntro stays frozen.\n\\section{Methods}\nMethods sentence.\n\\subsection{Details}\nNested explanation.\n\\section{Results}\nResults stay frozen.\n\\end{document}\n";

async function open(page: Page, source = SOURCE) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((source) => {
    const state: any = { disk: source, inputs: [] };
    Object.assign(window, {
      __scopeIpc: state,
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback: () => 1, unregisterCallback: () => {},
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        invoke: async (command: string, args: any = {}) => {
          if (command === "skills_list") return [];
          if (command === "project_mutation_generation") return 0;
          if (command === "read_file") return state.disk;
          if (command === "acp_prompt") {
            state.inputs.push(args.input);
            return state.reply();
          }
          if (command === "acp_events") return { events: [], hasMore: false };
          if (command === "acp_prompt_delivered") return false;
          if (command.startsWith("plugin:")) return 1;
          throw new Error("Unexpected scope fixture command: " + command);
        },
      },
    });
  }, source);
  await page.goto(`${process.env.SIMPLEAFY_BROWSER_TEST_URL ?? "http://localhost:1420"}/e2e/acp-scope-harness.html`);
  await expect(page.getByTestId("acp-scope-bar")).toBeVisible();
  return errors;
}

async function choose(page: Page, kind: string) {
  await page.getByTestId("acp-scope-bar").getByRole("button", { name: kind, exact: true }).click();
}

test("scope bar defaults to the project and sends an entire indexed section body", async ({ page }, testInfo) => {
  const errors = await open(page);
  const scope = page.getByTestId("acp-scope-bar");
  await expect(scope).toContainText("Whole project. No frozen content.");
  await page.evaluate(() => (window as any).__scopeIpc.moveCursor("Methods sentence."));
  await choose(page, "Section");
  await expect(scope).toContainText("main.tex:4-7 · Methods");
  await page.getByLabel("Message CLI agent", { exact: true }).fill("Replace Methods sentence. with Methods sentence clarified.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__scopeIpc.inputs.length)).toBe(1);
  const input = await page.evaluate(() => (window as any).__scopeIpc.inputs[0]);
  expect(input.text).toContain("Kind: section");
  expect(input.selections[0].text).toBe("\\section{Methods}\nMethods sentence.\n\\subsection{Details}\nNested explanation.\n");
  expect(input.selections[0].text).not.toContain("Results");
  expect(input.scope).toMatchObject({
    kind: "section", path: "main.tex", from: SOURCE.indexOf("\\section{Methods}"),
    to: SOURCE.indexOf("\\section{Results}"), text: input.selections[0].text,
  });
  await writeFile(testInfo.outputPath("scope-prompt.json"), JSON.stringify({ source: SOURCE, input }, null, 2));
  expect(errors).toEqual([]);
});

test("reveals the same section in a CRLF source without moving its scope into a child section", async ({ page }) => {
  const errors = await open(page, SOURCE.replaceAll("\n", "\r\n"));
  await page.evaluate(() => (window as any).__scopeIpc.moveCursor("Methods sentence."));
  await choose(page, "Section");
  await page.getByRole("button", { name: "main.tex:4-7 · Methods", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__scopeIpc.selection())).toBe("\\section{Methods}\nMethods sentence.\n\\subsection{Details}\nNested explanation.\n");
  await expect(page.getByTestId("acp-scope-bar")).toContainText("main.tex:4-7 · Methods");
  expect(errors).toEqual([]);
});

test("a queued file scope survives changing the next requested scope", async ({ page }) => {
  const errors = await open(page);
  await choose(page, "File");
  await page.evaluate(() => (window as any).__scopeIpc.setRunning(true));
  await page.getByLabel("Message CLI agent", { exact: true }).fill("Revise this file");
  await page.getByLabel("Message CLI agent", { exact: true }).press("Enter");
  await expect(page.getByTestId("acp-queued")).toContainText("main.tex");
  await expect(page.getByRole("button", { name: "Send now", exact: true })).toHaveCount(0);
  await choose(page, "Project");
  await page.evaluate(() => (window as any).__scopeIpc.dispatchQueue());
  await expect.poll(() => page.evaluate(() => (window as any).__scopeIpc.inputs.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).__scopeIpc.inputs[0].text)).toContain("Kind: file");
  expect(await page.evaluate(() => (window as any).__scopeIpc.inputs[0].scope.kind)).toBe("file");
  expect(errors).toEqual([]);
});

test("selection scope retains the captured target after moving the cursor", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => (window as any).__scopeIpc.moveCursor("Methods sentence.", true));
  await choose(page, "Selection");
  await page.evaluate(() => (window as any).__scopeIpc.moveCursor("Methods sentence."));
  await expect(page.getByTestId("acp-scope-bar").getByRole("button", { name: "Selection", exact: true })).toBeDisabled();
  await expect(page.getByTestId("acp-scope-bar")).toContainText("main.tex:5");
  const message = page.getByLabel("Message CLI agent", { exact: true });
  await message.fill("Rewrite this selection");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__scopeIpc.inputs.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).__scopeIpc.inputs[0].selections[0].text)).toBe("Methods sentence.");
  expect(errors).toEqual([]);
});

test("a queued range refuses changed source rather than applying stale offsets", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => (window as any).__scopeIpc.moveCursor("Methods sentence.", true));
  await choose(page, "Selection");
  await page.evaluate(() => (window as any).__scopeIpc.setRunning(true));
  await page.getByLabel("Message CLI agent", { exact: true }).fill("Revise selection");
  await page.getByLabel("Message CLI agent", { exact: true }).press("Enter");
  await page.evaluate(() => { (window as any).__scopeIpc.disk = "Changed outside the editor"; return (window as any).__scopeIpc.dispatchQueue(); });
  await expect(page.getByRole("alert")).toContainText("The scoped text changed.");
  await expect(page.getByTestId("acp-queued")).toBeVisible();
  expect(await page.evaluate(() => (window as any).__scopeIpc.inputs)).toEqual([]);
  expect(errors).toEqual([]);
});

test("compact scope controls wrap in narrow panels without clipping targets or unavailable hints", async ({ page }) => {
  const heading = "MethodsWithALongUnbrokenHeading".repeat(4);
  const errors = await open(page, SOURCE.replace("{Methods}", `{${heading}}`));
  const scope = page.getByRole("group", { name: "Requested edit scope", exact: true });
  for (const width of [240, 320, 480]) {
    await page.locator("#root").evaluate((element, width) => { element.style.width = `${width}px`; }, width);
    await choose(page, "Project");
    await expect(scope).toContainText("Whole project. No frozen content.");
    if (width === 480) expect((await scope.boundingBox())!.height).toBeLessThanOrEqual(32);
    await page.evaluate(() => (window as any).__scopeIpc.moveCursor("Methods sentence.", true));
    for (const kind of ["Selection", "Section", "File"]) {
      await choose(page, kind);
      const target = scope.getByRole("button", { name: /^main\.tex/ });
      await expect(target).toBeVisible();
      if (kind === "Section") await expect(target).toHaveText(`main.tex:4-7 · ${heading}`);
      const box = (await scope.boundingBox())!;
      for (const button of await scope.getByRole("button").all()) {
        const bounds = (await button.boundingBox())!;
        expect(bounds.x).toBeGreaterThanOrEqual(box.x);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(box.x + box.width + 1);
        expect(await button.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      }
      await target.click();
      expect(await page.evaluate(() => (window as any).__scopeIpc.selection())).not.toBe("");
    }
    await choose(page, "Project");
    await page.evaluate(() => (window as any).__scopeIpc.moveCursor("\\begin{document}"));
    for (const [kind, hint] of [
      ["Selection", "Select text in the editor first."],
      ["Section", "Place the cursor in a section and wait for the document outline to update."],
    ]) {
      const button = scope.getByRole("button", { name: kind, exact: true });
      await expect(button).toBeDisabled();
      await button.locator("..").hover();
      await expect(page.getByRole("tooltip")).toHaveText(hint);
    }
  }
  await page.evaluate(() => (window as any).__scopeIpc.closeFile());
  const file = scope.getByRole("button", { name: "File", exact: true });
  await expect(file).toBeDisabled();
  await file.locator("..").hover();
  await expect(page.getByRole("tooltip")).toHaveText("Open a project file first.");
  await expect(scope.getByRole("button", { name: "Project", exact: true })).toBeEnabled();
  expect(errors).toEqual([]);
});
