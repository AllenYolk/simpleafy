import { appendFileSync } from "node:fs";
import { test } from "../../fixtures";
import { createBlankProject, replaceEditorSource, writeProjectText } from "../../helpers";

const output = process.env.COMPILE_SAMPLES;
test.skip(!output, "Run with scripts/measure-compile.py and a disposable native app");

for (const size of ["short", "long"]) {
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
      await events.listenHere("checkpoint:publication", ({payload}) => {
        if (payload.phase === "finished") {
          probe.publication = { at: Date.now(), status: payload.outcome.status };
        }
      });
      await events.listenHere("compile:log", ({payload}) => {
        if (probe.row) probe.transcript += payload;
      });
      const send = window.fetch;
      window.fetch = function(url, options) {
        const cmd = String(url).split("/").pop();
        if (probe.row && String(url).startsWith("ipc:")) {
          const row = probe.row;
          row.calls[cmd] = (row.calls[cmd] || 0) + 1;
          if (cmd === "compile_project") row.request = Date.now();
          if (cmd === "read_compiled_pdf") row.read = Date.now();
        }
        return send.call(this, url, options);
      };
      store.subscribe((state, previous) => {
        if (probe.row && state.lastCompileCheckpoint !== previous.lastCompileCheckpoint) {
          probe.row.applied = Date.now();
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
    for (let round = 0; round <= 5; round++) {
      for (const scenario of ["clean", "same", "sentence", "bibliography", "typing"]) {
        const result = await page.evaluate<string>(`(async () => {
          const p = window.probe;
          const {store, editor, tauri, index} = p;
          const view = editor.getEditorView();
          const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
          const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
          const scenario = "${scenario}";
          const round = ${round};
          const typing = scenario === "typing";
          const ref = round + Number(scenario === "bibliography" || typing);
          const draft = round * 2 + Number(!["clean","same"].includes(scenario)) + Number(typing);
          const project = document.querySelector("[data-e2e-project-id]").dataset.e2eProjectId;
          if (scenario === "bibliography") {
            await tauri.writeFileContent(project, "refs.bib",
              "@book{k,author={Lee},title={Ref"+ref+"},year={2020},publisher={Press}}");
          }
          store.getState().setAutoCompile(typing);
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
          const row = p.row = { calls: {}, start: Date.now(), visibility: document.visibilityState };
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
            void store.getState().recompile({ fromScratch: scenario === "clean" });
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
              && (current !== canvas || previous?.outputId === state.lastCompileCheckpoint.outputId)
              && text.includes("Draft"+draft+".") && text.includes("Ref"+ref) && !text.includes("[?]")) {
              await frame();
              row.visible = Date.now();
              view.dispatch({selection:{anchor:2}});
              await frame();
              if (view.state.selection.main.head !== 2) throw new Error("editor did not respond");
              row.interactive = Date.now();
            }
            if (row.interactive && p.publication?.at >= row.applied &&
                index.useIndexStore.getState().intelligenceState.status !== "running") {
              row.end = Date.now();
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
        appendFileSync(output!, JSON.stringify({ size, round, scenario, ...row }) + "\n");
      }
    }
  });
}
