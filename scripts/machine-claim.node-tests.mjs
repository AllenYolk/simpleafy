import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./machine-claim.sh", import.meta.url));

function claim(labels, readStatus = 0) {
  const directory = mkdtempSync(join(tmpdir(), "simpleafy-claim-"));
  const log = join(directory, "gh-calls.jsonl");
  const gh = join(directory, "gh");
  const git = join(directory, "git");
  try {
    writeFileSync(gh, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.CLAIM_TEST_LOG, JSON.stringify(args) + "\\n");
if (args[0] === "issue" && args[1] === "view") {
  if (process.env.CLAIM_TEST_READ_STATUS !== "0") {
    process.stderr.write("cannot read issue labels\\n");
    process.exit(Number(process.env.CLAIM_TEST_READ_STATUS));
  }
  process.stdout.write(process.env.CLAIM_TEST_LABELS + "\\n");
}
`, { mode: 0o755 });
    writeFileSync(git, `#!${process.execPath}
process.stdout.write(process.argv.includes("remote.origin.url")
  ? "https://github.com/AllenYolk/simpleafy\\n" : "123456789abc\\n");
`, { mode: 0o755 });
    const result = spawnSync("bash", [script, "123", "--machine", "mini"], {
      cwd: directory,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        CLAIM_TEST_LOG: log,
        CLAIM_TEST_LABELS: labels.join("\n"),
        CLAIM_TEST_READ_STATUS: String(readStatus),
      },
    });
    const calls = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    return { ...result, calls };
  } finally {
    for (const path of [gh, git, log]) if (existsSync(path)) unlinkSync(path);
    rmdirSync(directory);
  }
}

test("refuses another machine's claim without writing any GitHub state", () => {
  const result = claim(["ready-for-agent", "machine:mbp"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /mbp/);
  assert.deepEqual(result.calls.map((args) => args.slice(0, 2)), [["issue", "view"]]);
});

test("stops before any writes when reading issue ownership fails", () => {
  const result = claim([], 42);
  assert.equal(result.status, 42);
  assert.match(result.stderr, /cannot read issue labels/);
  assert.deepEqual(result.calls.map((args) => args.slice(0, 2)), [["issue", "view"]]);
});

for (const labels of [["ready-for-agent"], ["machine:mini"]]) {
  test(`claims for mini when ownership is ${labels.includes("machine:mini") ? "already mini" : "unassigned"}`, () => {
    const result = claim(labels);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.calls.some((args) => args.includes("--add-label") && args.includes("machine:mini")));
    assert.ok(result.calls.some((args) => args[1] === "comment" && args.some((arg) => arg.includes("simpleafy-claim machine=mini"))));
    assert.ok(result.calls.every((args) => !args.includes("--remove-label")));
  });
}
