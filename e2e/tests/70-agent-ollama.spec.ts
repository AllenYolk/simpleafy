import { test, expect } from "../fixtures";
import {
  createBlankProject,
  openProject,
  type Page,
} from "../helpers";

const HOST = process.env.E2E_OLLAMA_HOST || "http://localhost:11434";
const MODEL = process.env.E2E_OLLAMA_MODEL || "llama3.2:3b";

const PROJECT = "Agent Ollama";

const REPLY_TIMEOUT = 120_000;

let available = false;

test.beforeAll(async () => {
  try {
    const response = await fetch(`${HOST}/v1/models`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return;
    const body = (await response.json()) as { data?: { id: string }[] };
    available = (body.data ?? []).some((m) => m.id === MODEL);
  } catch {
    available = false;
  }
});

async function openOllamaProject(page: Page) {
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

async function connectOllama(page: Page, host = HOST) {
  const ok = await page.evaluate<boolean>(`
    (async () => {
      const { getConfig, setConfig } = await import("/src/lib/tauri.ts");
      const cfg = await getConfig();
      await setConfig({
        ...cfg,
        ai_keys: { ...cfg.ai_keys, ollama: ${JSON.stringify(host)} },
        ai_provider: "ollama",
        ai_model: ${JSON.stringify(MODEL)},
      });
      window.dispatchEvent(new CustomEvent("simpleafy:ai-config-changed"));
      return true;
    })()
  `);
  expect(ok).toBe(true);
}

test.describe("local Ollama", () => {
  test.beforeEach(() => {
    // Ignored on purpose when no local Ollama daemon serves the model.
    test.skip(!available, `no Ollama daemon at ${HOST} serving ${MODEL}`);
  });

  test("lists locally pulled models with no credential configured", async ({ tauriPage }) => {
    test.setTimeout(REPLY_TIMEOUT);
    await openOllamaProject(tauriPage);
    await connectOllama(tauriPage);

    const models = await tauriPage.evaluate<{ id: string }[]>(`
      (async () => {
        const { agentListModels } = await import("/src/lib/tauri.ts");
        return await agentListModels({ providerId: "ollama" });
      })()
    `);

    expect(models.length, "no local models were listed").toBeGreaterThan(0);
    expect(models.map((m) => m.id)).toContain(MODEL);
  });

  test("a host pasted with a trailing slash still reaches the daemon", async ({ tauriPage }) => {
    test.setTimeout(REPLY_TIMEOUT);
    await openOllamaProject(tauriPage);

    await connectOllama(tauriPage, `${HOST}/`);

    const models = await tauriPage.evaluate<{ id: string }[]>(`
      (async () => {
        const { agentListModels } = await import("/src/lib/tauri.ts");
        return await agentListModels({ providerId: "ollama" });
      })()
    `);
    expect(models.length).toBeGreaterThan(0);
  });

  test("the host is stored and shown, never treated as a secret", async ({ tauriPage }) => {
    test.setTimeout(REPLY_TIMEOUT);
    await openOllamaProject(tauriPage);
    await connectOllama(tauriPage);

    const stored = await tauriPage.evaluate<string>(`
      (async () => {
        const { getConfig } = await import("/src/lib/tauri.ts");
        return (await getConfig()).ai_keys.ollama || "";
      })()
    `);
    expect(stored).toBe(HOST);
  });
});
