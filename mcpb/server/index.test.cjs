"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { ARGS, candidates } = require("./index.cjs");

const LAUNCHER = path.join(__dirname, "index.cjs");

test("macOS looks at the chosen command, the app's link, PATH, then the app", () => {
  const list = candidates({
    platform: "darwin",
    home: "/Users/ada",
    env: { SIMPLEAFY_CLI: "/opt/simpleafy", PATH: "/usr/local/bin:/opt/homebrew/bin" },
  });
  assert.deepEqual(list, [
    "/opt/simpleafy",
    "/Users/ada/.simpleafy/cli/bin/simpleafy",
    "/usr/local/bin/simpleafy",
    "/opt/homebrew/bin/simpleafy",
    "/Applications/Simpleafy.app/Contents/MacOS/simpleafy-cli",
    "/Users/ada/Applications/Simpleafy.app/Contents/MacOS/simpleafy-cli",
  ]);
  assert.ok(!list.some((file) => file.endsWith("/MacOS/simpleafy")));
});

test("an empty setting arrives as a placeholder and is skipped", () => {
  const list = candidates({
    platform: "linux",
    home: "/home/ada",
    env: { SIMPLEAFY_CLI: "${user_config.simpleafy_command}", PATH: "" },
  });
  assert.deepEqual(list, ["/home/ada/.simpleafy/cli/bin/simpleafy", "/usr/bin/simpleafy-cli"]);
});

test("SIMPLEAFY_DATA_DIR moves the app's link like it moves the app's data", () => {
  const list = candidates({
    platform: "linux",
    home: "/home/ada",
    env: { SIMPLEAFY_DATA_DIR: "/data/simpleafy", PATH: "/usr/bin" },
  });
  assert.deepEqual(list, [
    "/data/simpleafy/cli/bin/simpleafy",
    "/usr/bin/simpleafy",
    "/usr/bin/simpleafy-cli",
  ]);
});

test("Windows uses .exe, ; between PATH folders, and both install folders", () => {
  const list = candidates({
    platform: "win32",
    home: "C:\\Users\\ada",
    env: {
      Path: "C:\\Windows;C:\\Users\\ada\\AppData\\Local\\Simpleafy\\bin",
      LOCALAPPDATA: "C:\\Users\\ada\\AppData\\Local",
      ProgramFiles: "C:\\Program Files",
    },
  });
  assert.deepEqual(list, [
    "C:\\Users\\ada\\.simpleafy\\cli\\bin\\simpleafy.exe",
    "C:\\Windows\\simpleafy.exe",
    "C:\\Users\\ada\\AppData\\Local\\Simpleafy\\bin\\simpleafy.exe",
    "C:\\Users\\ada\\AppData\\Local\\Simpleafy\\simpleafy-cli.exe",
    "C:\\Program Files\\Simpleafy\\simpleafy-cli.exe",
  ]);
});

test("the same folder listed twice is checked once", () => {
  const list = candidates({ platform: "linux", home: "/h", env: { PATH: "/usr/bin:/usr/bin" } });
  assert.equal(list.filter((file) => file === "/usr/bin/simpleafy").length, 1);
});

test(
  "runs the command with `mcp --bridge always` and passes stdio and the exit code through",
  { skip: process.platform === "win32" && "uses a shell-script stand-in" },
  () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "simpleafy-mcpb-"));
    try {
      const fake = path.join(folder, "simpleafy");
      fs.writeFileSync(
        fake,
        '#!/bin/sh\nread -r line\nprintf \'{"args":"%s","stdin":%s}\\n\' "$*" "$line"\nexit 7\n',
      );
      fs.chmodSync(fake, 0o755);
      const run = spawnSync(process.execPath, [LAUNCHER], {
        input: '{"jsonrpc":"2.0","id":1,"method":"initialize"}\n',
        env: { ...process.env, SIMPLEAFY_CLI: fake },
        encoding: "utf8",
      });
      assert.equal(run.status, 7);
      const reply = JSON.parse(run.stdout);
      assert.equal(reply.args, ARGS.join(" "));
      assert.equal(reply.stdin.method, "initialize");
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  },
);

test("says how to fix it when no command is found", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "simpleafy-mcpb-home-"));
  try {
    const env = { HOME: home, USERPROFILE: home, PATH: "", LOCALAPPDATA: home };
    const defaults = candidates({ env, home });
    if (defaults.some((file) => fs.existsSync(file))) {
      t.skip("Simpleafy is installed on this machine");
      return;
    }
    const run = spawnSync(process.execPath, [LAUNCHER], { env, encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /Install Simpleafy from https:\/\/github\.com\/AllenYolk\/simpleafy/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
