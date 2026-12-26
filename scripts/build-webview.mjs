import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, renameSync, rmSync } from "node:fs";

// Tauri embeds dist with include_bytes! so rewriting identical assets triggers a release link.
const stage = mkdtempSync(".webview-");
const output = `${stage}/dist`;
try {
  execFileSync("pnpm", ["build", "--outDir", output], { stdio: "inherit" });
  if (!existsSync(`${output}/index.html`)) throw new Error("Missing WebView entry point");
  // Vite still emits assets for the retired tools, emoji picker and import choices.
  for (const folder of ["tool-art", "emojibase"]) {
    rmSync(`${output}/${folder}`, { recursive: true, force: true });
  }
  for (const image of ["first-research-task", "import-html-light", "import-markdown-light", "import-typst-light", "import-word-light"]) {
    rmSync(`${output}/project-kind/${image}.webp`, { force: true });
  }
  if (!existsSync("dist")) {
    renameSync(output, "dist");
  } else {
    const result = spawnSync("diff", ["-qr", "dist", output], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    if (result.status === 0) {
      console.log("WebView assets unchanged");
    } else if (result.status === 1) {
      renameSync("dist", `${stage}/previous`);
      renameSync(output, "dist");
    } else {
      throw result.error ?? new Error("Could not compare WebView assets");
    }
  }
} finally {
  if (!existsSync("dist") && existsSync(`${stage}/previous`)) {
    renameSync(`${stage}/previous`, "dist");
  }
  rmSync(stage, { recursive: true, force: true });
}
