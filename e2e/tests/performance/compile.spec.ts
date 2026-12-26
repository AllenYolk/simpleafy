import { appendFileSync, readFileSync } from "node:fs";
import { expect, test } from "../../fixtures";
import { createBlankProject, replaceEditorSource, writeProjectText } from "../../helpers";

const output = process.env.COMPILE_SAMPLES;
const postOnly = process.env.COMPILE_POST_ONLY === "1";
test.skip(!output, "Run with scripts/measure-compile.py and a disposable native app");

let shortProject: string;
for (const size of postOnly ? ["long"] : ["short", "long"]) {
  test(`compile latency (${size})`, async ({ tauriPage: page }) => {
    test.setTimeout(600_000);
    if (await page.evaluate(`!!document.querySelector('[data-toolbar-part="home"]')`)) await page.click('[data-toolbar-part="home"][aria-label="Home"]');
    await page.evaluate(`import("/src/store/settings.ts").then(({ useSettingsStore }) => {
      useSettingsStore.getState().setOffline(true);
      if (document.hidden) {
        // Locked macOS sessions suspend rAF. Drive only the test WebView and label these rows offscreen.
        const channel = new MessageChannel();
        const frames = new Map();
        let id = 0;
        channel.port1.onmessage = () => setTimeout(() => {
          const callbacks = Array.from(frames.values());
          frames.clear();
          for (const callback of callbacks) callback(performance.now());
        }, 16);
        window.requestAnimationFrame = callback => {
          if (!frames.size) channel.port2.postMessage(null);
          frames.set(++id, callback);
          return id;
        };
        window.cancelAnimationFrame = key => frames.delete(key);
      }
      return true;
    })`);
    await new Promise(resolve => setTimeout(resolve, 2000));
    await createBlankProject(page, `Latency ${size}`);
    await page.evaluate(`Promise.all([
      import("/src/store/compile.ts"), import("/src/store/settings.ts"),
      import("/src/components/editor/cm/controller.ts"), import("/src/lib/tauri.ts"),
      import("/src/store/project-index.ts"), import("/src/lib/window-events.ts")
    ]).then(async ([compile, settings, editor, tauri, index, events]) => {
      const store = compile.useCompileStore;
      store.getState().setAutoCompile(false);

      settings.useSettingsStore.getState().setViewMode("split");
      const probe = window.probe = { store, editor, tauri, index };
      index.useIndexStore.subscribe((state, previous) => {
        if (probe.row && state.intelligenceState !== previous.intelligenceState &&
            state.intelligenceState.status === "running") probe.row.indexRuns++;
      });
      new MutationObserver(records => {
        if (probe.row && records.some(r => r.target.dataset.pdfState === "ready")) probe.row.loads++;
      }).observe(document, {subtree:true, attributes:true, attributeFilter:["data-pdf-state"]});
      await events.listenHere("checkpoint:publication", ({payload}) => {
        if (payload.phase === "finished") {
          probe.row?.outcomes.push(payload.outcome.status);
          probe.publication = { at: Date.now(), status: payload.outcome.status };
        }
      });
      await events.listenHere("compile:log", ({payload}) => {
        if (!probe.row) return;
        probe.transcript += payload;
        for (const [phase, pattern] of Object.entries({
          tex: "Running TeX", bib: "Running BibTeX", rerun: "Rerunning TeX",
          pdf: "Running xdvipdfmx", write: "note: Writing "
        })) {
          if (payload.includes(pattern)) probe.row.phases[phase] ??= Date.now();
        }
      });
      const send = window.fetch;
      window.fetch = function(url, options) {
        const cmd = String(url).split("/").pop();
        if (probe.row && String(url).startsWith("ipc:")) {
          const row = probe.row;
          row.calls[cmd] = (row.calls[cmd] || 0) + 1;
          if (cmd === "compile_project") {
            row.request = Date.now();
            row.phases = {};
          }
          if (cmd === "read_compiled_pdf") row.read = Date.now();
        }
        return send.call(this, url, options);
      };
      store.subscribe((state, previous) => {
        if (probe.row && state.lastCompileCheckpoint !== previous.lastCompileCheckpoint) {
          probe.row.applied = Date.now();
          probe.row.outputs.push(state.lastCompileCheckpoint.outputId);
          probe.row.pdfBytes += state.pdfBytes.byteLength;
        }
      });
      return true;
    })`);
    await page.waitForFunction('window.probe.store.getState().lastAttemptIdentity && window.probe.store.getState().status !== "compiling"', 30_000);
    const body = Array.from({ length: size === "short" ? 1 : 240 }, (_, n) =>
      String.raw`Paragraph ${n}. We compare repeated observations with the reference model.
The predicted value $x_{${n}}=a+b^2$ remains stable when the input is unchanged.\par`
    ).join("\n");
    await writeProjectText(page, "body.tex", body);
    await writeProjectText(page, "refs.bib", "@book{k,author={Lee},title={Ref0},year={2020},publisher={Press}}");
    await replaceEditorSource(page, String.raw`\documentclass{article}
\begin{document}
Draft0. See \cite{k}.
\bibliographystyle{plain}
\bibliography{refs}
\input{body}
\end{document}`);
    await page.waitForFunction('window.probe.store.getState().status !== "compiling"', 30_000);
    const cases = ["clean", "same", "sentence", "bibliography", "typing"];
    if (postOnly) {
      cases.splice(3, 2, "pair");
    } else if (size === "short") {
      shortProject = await page.evaluate<string>(`document.querySelector("[data-e2e-project-id]").dataset.e2eProjectId`);
    } else {
      cases.push("manual", "during", "pair");
    }
    let draft = 0;
    let ref = 0;
    for (let round = 0; round <= (postOnly ? 0 : 5); round++) {
      for (const scenario of cases) {
        if (scenario === "bibliography") ref++;
        else if (!["clean", "same", "pair"].includes(scenario)) draft++;
        // The app stamps PDF metadata in whole seconds. Start the pair early in a second.
        if (scenario === "pair") await new Promise(resolve => setTimeout(resolve, 1010 - Date.now() % 1000));
        const result = await page.evaluate<string>(`(async () => {
          const p = window.probe;
          const {store, editor, tauri, index} = p;
          const view = editor.getEditorView();
          const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
          const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
          const scenario = "${scenario}";
          const manual = scenario === "manual";
          const during = scenario === "during";
          const pair = scenario === "pair";
          const typing = scenario === "typing";
          const ref = ${ref};
          const draft = ${draft};
          const project = document.querySelector("[data-e2e-project-id]").dataset.e2eProjectId;
          if (scenario === "bibliography") {
            await tauri.writeFileContent(project, "refs.bib",
              "@book{k,author={Lee},title={Ref"+ref+"},year={2020},publisher={Press}}");
          }
          store.getState().setAutoCompile(typing || manual || during);
          view.focus();
          const from = view.state.doc.toString().indexOf("Draft");
          const to = view.state.doc.toString().indexOf(".", from);
          const marker = "Draft"+draft;
          const change = (from, to, insert) => view.dispatch({
            changes:{from,to,insert}, selection:{anchor:from+insert.length}, userEvent:"input.type"
          });
          if (scenario === "sentence") change(from, to, marker);
          const previous = store.getState().lastCompileCheckpoint;
          const canvas = document.querySelector('[data-page="1"] .pdf-canvas');
          const row = p.row = {
            calls: {}, start: Date.now(), visibility: document.visibilityState,
            outputs: [], pdfBytes: 0, loads: 0, indexRuns: 0, outcomes: []
          };
          p.publication = null;
          p.transcript = "";
          if (typing) {
            for (let i = 0; i < marker.length; i++) {
              if (i) await delay(80);
              row.trigger = Date.now();
              change(from+i, i ? from+i : to, marker[i]);
            }
          } else {
            row.trigger = Date.now();
            if (manual) {
              change(from, to, marker);
              await delay(150);
            }
            if (pair) {
              const first = await store.getState().recompile();
              if (!first?.ok) throw Error("first build in pair failed");
              p.publication = null;
              delete row.applied;
            }
            void store.getState().recompile({ fromScratch: scenario === "clean" });
            if (during) {
              while (!row.request && Date.now() - row.start < 5000) await frame();
              if (store.getState().status !== "compiling") throw Error("missed running build");
              row.trigger = Date.now();
              change(from, to, marker);
            }
          }
          while (Date.now() - row.start < 20000) {
            await frame();
            const state = store.getState();
            if (state.status === "error" || state.status === "unavailable")
              throw new Error(state.failureReason + " " + state.log.slice(-900));
            if (row.request && !row.editMs) {
              const before = Date.now();
              view.dispatch({selection:{anchor:1}});
              await frame();
              if (view.state.selection.main.head !== 1) throw new Error("caret did not move");
              row.editMs = Date.now() - before;
            }
            const page = document.querySelector('[data-page="1"][data-pdf-rendered="true"]');
            const text = page?.querySelector(".textLayer")?.textContent || "";
            const current = page?.querySelector(".pdf-canvas");
            if (!row.visible && row.applied && current?.getClientRects().length
              && document.querySelector('[data-testid="pdf-renderer"]')?.dataset.pdfState === "ready"
              && (current !== canvas || previous?.outputId === state.lastCompileCheckpoint.outputId)
              && text.includes("Draft"+draft+".") && text.includes("Ref"+ref) && !text.includes("[?]")) {
              await frame();
              row.visible = Date.now();
              view.dispatch({selection:{anchor:2}});
              await frame();
              if (view.state.selection.main.head !== 2) throw new Error("editor did not respond");
              row.interactive = Date.now();
            }
            if (manual && Date.now() - row.trigger < 3600) continue;
            if (row.interactive && (!pair || row.outcomes.length === 2) && p.publication?.at >= row.applied &&
                index.useIndexStore.getState().intelligenceState.status !== "running") {
              row.end = Date.now();
              const indexed = index.useIndexStore.getState().texts["main.tex"];
              if (indexed !== view.state.doc.toString()) throw Error("stale source index");
              if (state.diagnostics?.some(d => d.severity === "error")) throw Error("stale diagnostics");
              row.publication = p.publication.status;
              row.bytes = state.pdfBytes.byteLength;
              row.engineMs = state.compileTimeMs;
              row.bibtex = (p.transcript.match(/Running BibTeX/gi) || []).length;
              row.passes = (p.transcript.match(/(?:Re-)?running TeX/gi) || []).length;
              row.pages = document.querySelector('[data-testid="pdf-renderer"]').dataset.pdfPageCount;
              p.row = null;
              store.getState().setAutoCompile(false);
              return JSON.stringify(row);
            }
          }
          throw new Error(JSON.stringify([row,p.publication,store.getState().status,
            document.querySelector(".textLayer")?.textContent?.slice(0,150),store.getState().log.slice(-600), document.visibilityState,document.querySelector('[data-testid="pdf-renderer"]')?.dataset]));
        })()`);
        const row = JSON.parse(result);
        if (!row.request || !["published", "unchanged"].includes(row.publication)) throw Error(result);
        const expected = ["during", "pair"].includes(scenario) ? 2 : 1;
        if (row.calls.compile_project !== expected) throw Error(result);
        appendFileSync(output!, JSON.stringify({ size, round, scenario, ...row }) + "\n");
      }
    }
    // Compare actual artifacts outside the timed samples. A failed include must not poison the next run.
    await writeProjectText(page, "body.tex", String.raw`\MissingCompileProbeCommand`);
    await page.evaluate(`window.probe.store.getState().recompile().then(result => {
      if (result?.ok !== false || !result.errors.length) throw Error("missing failure diagnostics");
      return true;
    })`);
    await writeProjectText(page, "body.tex", "Recovered body. " + body);
    const dest = output + "." + size + ".pdf";
    for (const fromScratch of [false, true]) {
      const bytes = await page.evaluate<string>(`(async () => {
        const { store, tauri } = window.probe;
        const result = await store.getState().recompile({ fromScratch: ${fromScratch} });
        if (!result?.ok) throw Error(store.getState().log.slice(-800));
        const { pdfBytes, diagnostics, lastCompileCheckpoint } = store.getState();
        const { projectId, mainDocument } = lastCompileCheckpoint;
        const hit = await tauri.synctexForward(projectId, mainDocument, mainDocument, 3);
        if (hit?.page !== 1) throw Error("missing SyncTeX location");
        const back = await tauri.synctexInverse(projectId, mainDocument, hit.page,
          hit.x + hit.width / 2, hit.y + hit.height / 2);
        if (back?.file !== mainDocument || back.line !== 3) throw Error(JSON.stringify({hit,back}));
        const { text, pageCount } = await window.__e2ePdfProbe();
        if (!text.includes("Recovered body") || !text.includes("Draft${draft}.")
          || !text.includes("Ref${ref}") || text.includes("[?]")) throw Error(text.slice(0,250));
        const actual = JSON.stringify({ text, pageCount, diagnostics, hit, back });
        if (${fromScratch} && actual !== window.probe.recovered) throw Error("clean build differs");
        window.probe.recovered = actual;
        const path = await tauri.grantTestSavePath(${JSON.stringify(dest)});
        await tauri.exportPdf(projectId, path);
        return tauri.uint8ToBase64(pdfBytes);
      })()`);
      expect(readFileSync(dest).equals(Buffer.from(bytes, "base64"))).toBe(true);
    }
    if (postOnly) {
      await page.evaluate(`(async () => {
        const { store, tauri } = window.probe;
        const id = store.getState().lastCompileCheckpoint.projectId;
        const config = await tauri.getConfig();
        await new Promise(resolve => setTimeout(resolve, 2000));
        const before = await tauri.checkpointList(id);
        await tauri.setConfig({ ...config, checkpoints_enabled: false });
        await tauri.writeFileContent(id, "body.tex", "Checkpoints disabled.");
        window.probe.publication = null;
        const result = await store.getState().recompile();
        await new Promise(resolve => setTimeout(resolve, 2100));
        const after = await tauri.checkpointList(id);
        if (!result?.ok || !before.length || window.probe.publication ||
          JSON.stringify(before) !== JSON.stringify(after)) throw Error("disabled checkpoint changed");
        return true;
      })()`);
      return;
    }
    if (size !== "long" || !shortProject) return;
    const label = await page.evaluate<string>(`window.__TAURI_INTERNALS__.invoke("window_open_new",
      { projectId: ${JSON.stringify(shortProject)}, request: null, session: null }).then(r => r.window)`);
    const other = await page.waitForWindow(w => w.label === label, { timeout: 30_000 });
    await other.waitForFunction(`!!document.querySelector("[data-e2e-project-id]")`, 30_000);
    await new Promise(resolve => setTimeout(resolve, 4000));
    const start = Date.now();
    for (const target of [page, other]) {
      await target.evaluate(`import("/src/store/compile.ts").then(({useCompileStore}) => {
        window.paired = null;
        void useCompileStore.getState().recompile().then(result => {
          window.paired = result?.ok ?? false;
        });
        return true;
      })`);
    }
    for (const target of [page, other]) {
      await target.waitForFunction("window.paired === true", 30_000);
    }
    appendFileSync(output! + ".pair", JSON.stringify({ start, end: Date.now() }));
  });
}
