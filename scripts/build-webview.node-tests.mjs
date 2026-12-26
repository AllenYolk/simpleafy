import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("Tauri keeps identical assets, replaces changed trees and stops on build failure", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "webview-"));
  t.after(() => rmSync(cwd, { recursive: true }));
  const script = fileURLToPath(new URL("./build-webview.mjs", import.meta.url));
  writeFileSync(join(cwd, "pnpm"), `#!/bin/sh
set -e
mkdir -p "$3/project-kind" "$3/tool-art" "$3/emojibase/en"
touch "$3/project-kind/open-folder-light.webp" "$3/project-kind/import-word-light.webp"
touch "$3/tool-art/bibtex.webp" "$3/emojibase/en/data.json"
echo html > "$3/index.html"
echo "$ASSET" > "$3/app.js"
test "$ASSET" != fail
`, { mode: 0o755 });
  const build = (asset) => spawnSync(process.execPath, [script], {
    cwd,
    env: { ...process.env, PATH: `${cwd}:${process.env.PATH}`, ASSET: asset },
  }).status;
  const js = join(cwd, "dist/app.js");
  assert.equal(build("one"), 0);
  assert.ok(existsSync(join(cwd, "dist/project-kind/open-folder-light.webp")));
  for (const retired of ["project-kind/import-word-light.webp", "tool-art", "emojibase"]) {
    assert.equal(existsSync(join(cwd, "dist", retired)), false);
  }
  const inode = statSync(js).ino;
  assert.equal(build("one"), 0);
  assert.equal(statSync(js).ino, inode);
  const stale = join(cwd, "dist/stale.js");
  writeFileSync(stale, "unused");
  assert.equal(build("two"), 0);
  assert.equal(existsSync(stale), false);
  assert.equal(build("fail"), 1);
  assert.equal(readFileSync(js, "utf8"), "two\n");
});
