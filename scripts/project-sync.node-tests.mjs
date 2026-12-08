import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function run(args = [], stage = "核心") {
  const dir = mkdtempSync(join(tmpdir(), "simpleafy-project-sync-test-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const item = (number, status, machine, stage) => ({
    id: `item-${number}`, status, machine, "���段": stage,
    priority: "P0", content: { number, repository: "AllenYolk/simpleafy" },
  });
  const data = {
    project: { id: "project" },
    fields: { fields: [
      { id: "status", name: "Status", options: [{ id: "todo", name: "Todo" }, { id: "done", name: "Done" }] },
      { id: "machine", name: "Machine", options: [{ id: "mini", name: "mini" }, { id: "mbp", name: "mbp" }] },
      { id: "stage", name: "阶段", options: [{ id: "core", name: "核心" }, { id: "clean", name: "清理" }] },
    ] },
    items: { items: [item(32, "In Progress", "mini", stage), item(31, "Done", undefined, "核心"), item(17, "In Progress", "mbp", "清理"), item(99, "In Review", undefined, "保留")] },
    issues: [
      { number: 32, state: "OPEN", labels: [{ name: "ready-for-agent" }], milestone: { title: "M2 作用域契约" } },
      { number: 31, state: "CLOSED", labels: [{ name: "machine:mini" }], milestone: { title: "M2 作用域契约" } },
      { number: 17, state: "OPEN", labels: [{ name: "machine:mbp" }, { name: "ready-for-human" }], milestone: { title: "M1 清理" } },
      { number: 99, state: "OPEN", labels: [], milestone: null },
    ],
  };
  const fixture = join(dir, "fixture.json");
  const log = join(dir, "writes.jsonl");
  writeFileSync(fixture, JSON.stringify(data));
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync(process.env.GH_SYNC_FIXTURE, "utf8"));
if (args[0] === "project") {
  const key = { view: "project", "field-list": "fields", "item-list": "items" }[args[1]];
  if (key) process.stdout.write(JSON.stringify(data[key]));
  else if (args[1] === "item-edit") fs.appendFileSync(process.env.GH_SYNC_LOG, JSON.stringify(args) + "\\n");
  else throw new Error("Unexpected project command: " + args[1]);
} else if (args[0] === "issue" && args[1] === "list") {
  if (!args.includes("AllenYolk/simpleafy")) throw new Error("Missing explicit repository");
  process.stdout.write(JSON.stringify(data.issues));
} else throw new Error("Unexpected gh command");
`, { mode: 0o755 });
  const result = spawnSync("bash", [join(ROOT, "scripts/project-sync.sh"), ...args], {
    cwd: ROOT,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GH_SYNC_FIXTURE: fixture, GH_SYNC_LOG: log },
    encoding: "utf8", timeout: 10_000,
  });
  assert(!result.error, result.error?.message);
  const writes = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map(JSON.parse) : [];
  return { ...result, writes };
}

test("keeps active claims and completed releases owned by the Project", () => {
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.writes, []);
});

test("updates only the milestone stage and preserves unset milestones", () => {
  const result = run([], "清理");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.writes.length, 1);
  const args = result.writes[0];
  assert.equal(args[args.indexOf("--id") + 1], "item-32");
  assert.equal(args[args.indexOf("--field-id") + 1], "stage");
  assert.equal(args[args.indexOf("--single-select-option-id") + 1], "core");
});

test("check reports stage drift without writing and respects the issue filter", () => {
  const drift = run(["--check"], "清理");
  assert.equal(drift.status, 1);
  assert.deepEqual(drift.writes, []);
  assert.match(drift.stdout, /阶段/);
  const unrelated = run(["--check", "--issue", "31"], "清理");
  assert.equal(unrelated.status, 0, unrelated.stderr);
  assert.deepEqual(unrelated.writes, []);
});
