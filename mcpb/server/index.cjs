#!/usr/bin/env node
"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ARGS = ["mcp", "--bridge", "always"];

const NOT_FOUND =
  "Can't find Simpleafy's simpleafy command. Install Simpleafy from https://github.com/AllenYolk/simpleafy " +
  "and open it once, or choose the command in this extension's settings.\n";

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function candidates({
  env = process.env,
  platform = process.platform,
  home = os.homedir(),
} = {}) {
  const windows = platform === "win32";
  const join = windows ? path.win32.join : path.posix.join;
  const exe = windows ? ".exe" : "";
  const list = [];

  const chosen = env.SIMPLEAFY_CLI;
  if (chosen && !chosen.includes("${")) list.push(chosen);

  const data = env.SIMPLEAFY_DATA_DIR || join(home, ".simpleafy");
  list.push(join(data, "cli", "bin", `simpleafy${exe}`));

  const searchPath = env.PATH || env.Path || "";
  for (const folder of searchPath.split(windows ? ";" : ":")) {
    if (folder) list.push(join(folder, `simpleafy${exe}`));
  }

  if (platform === "darwin") {
    for (const apps of ["/Applications", join(home, "Applications")]) {
      list.push(join(apps, "Simpleafy.app", "Contents", "MacOS", "simpleafy-cli"));
    }
  } else if (windows) {
    const local = env.LOCALAPPDATA || join(home, "AppData", "Local");
    list.push(join(local, "Simpleafy", "simpleafy-cli.exe"));
    for (const programs of [env.ProgramFiles, env["ProgramFiles(x86)"]]) {
      if (programs) list.push(join(programs, "Simpleafy", "simpleafy-cli.exe"));
    }
  } else {
    list.push("/usr/bin/simpleafy-cli");
  }

  return [...new Set(list)];
}

function main() {
  const command = candidates().find(isFile);
  if (!command) {
    process.stderr.write(NOT_FOUND);
    process.exit(1);
  }
  const child = spawn(command, ARGS, { stdio: "inherit", windowsHide: true });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => child.kill(signal));
  }
  child.on("error", (error) => {
    process.stderr.write(`Couldn't start ${command}: ${error.message}\n`);
    process.exit(1);
  });
  child.on("exit", (code, signal) => {
    process.exit(code ?? (signal ? 1 : 0));
  });
}

if (require.main === module) main();

module.exports = { ARGS, candidates };
