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
mkdir -p "$3"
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
