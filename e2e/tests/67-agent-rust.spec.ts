import { test, expect } from "../fixtures";
import {
  createBlankProject,
  openProject,
  type Page,
} from "../helpers";
import { startMockAiServer, type MockAiServer } from "../mock-ai-server";

const PROJECT = "Agent Rust";

let server: MockAiServer;

test.beforeAll(async () => {
  server = await startMockAiServer();
});

test.afterAll(async () => {
  await server?.close();
});

async function connect(page: Page) {
  const ok = await page.evaluate<boolean>(
    `window.__aiConnect?.("ollama", ${JSON.stringify(server.url)}, "llama3.2") ?? false`,
  );
  expect(ok, "__aiConnect devtools hook must be present").toBe(true);
}

async function openAgentProject(page: Page) {
  const exists = await page.evaluate<boolean>(
    `document.body.innerText.includes(${JSON.stringify(PROJECT)})`,
  );
  if (exists) {
    await openProject(page, PROJECT);
  } else {
    await createBlankProject(page, PROJECT);
  }
  await expect(page.locator(".cm-content")).toBeVisible({ timeout: 20_000 });
  await connect(page);
}

test("provider credentials are never handed to the webview", async ({ tauriPage }) => {
  test.setTimeout(60_000);
  await openAgentProject(tauriPage);

  const leaked = await tauriPage.evaluate<{ stored: string; visible: string }>(`
    (async () => {
      const { getConfig, setConfig } = await import("/src/lib/tauri.ts");
      const before = await getConfig();
      await setConfig({ ...before, ai_keys: { ...before.ai_keys, openai: "sk-LEAKCANARY123" } });
      const after = await getConfig();
      return {
        stored: after.ai_keys.openai || "",
        visible: JSON.stringify(after),
      };
    })()
  `);

  expect(leaked.stored, "the raw key must not come back").not.toContain("LEAKCANARY123");
  expect(leaked.visible, "no part of the config may carry the key").not.toContain("LEAKCANARY123");
  expect(leaked.stored, "presence must still be reported").not.toBe("");
});

test("a redacted config round trip does not destroy the stored key", async ({ tauriPage }) => {
  test.setTimeout(60_000);
  await openAgentProject(tauriPage);

  const stillPresent = await tauriPage.evaluate<boolean>(`
    (async () => {
      const { getConfig, setConfig } = await import("/src/lib/tauri.ts");
      const cfg = await getConfig();
      await setConfig({ ...cfg, ai_model: "llama3.2" });
      const after = await getConfig();
      return (after.ai_keys.openai || "") !== "";
    })()
  `);
  expect(stillPresent).toBe(true);
});

test("the Ollama host stays readable because it is not a secret", async ({ tauriPage }) => {
  test.setTimeout(60_000);
  await openAgentProject(tauriPage);

  const host = await tauriPage.evaluate<string>(`
    (async () => {
      const { getConfig } = await import("/src/lib/tauri.ts");
      return (await getConfig()).ai_keys.ollama || "";
    })()
  `);
  expect(host).toBe(server.url);
});

test("the redaction marker has one definition, not two", async ({ tauriPage }) => {
  test.setTimeout(60_000);
  await openAgentProject(tauriPage);

  const agreed = await tauriPage.evaluate<{ frontend: string; backend: string }>(`
    (async () => {
      const { REDACTED_MARKER, redactedSecretMarker } = await import("/src/lib/tauri.ts");
      return { frontend: REDACTED_MARKER, backend: await redactedSecretMarker() };
    })()
  `);

  expect(agreed.backend).not.toBe("");
  expect(agreed.frontend, "a drifted marker silently breaks the credential round trip").toBe(
    agreed.backend,
  );
});

test("the AI SDK is gone from the shipped bundle", async ({ tauriPage }) => {
  const present = await tauriPage.evaluate<boolean>(`
    (async () => {
      try {
        await import("ai");
        return true;
      } catch {
        return false;
      }
    })()
  `);
  expect(present, "the ai package must not be importable in the renderer").toBe(false);
});
