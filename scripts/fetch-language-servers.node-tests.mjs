import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { gzipSync } from "node:zlib";
import {
  appDataExecutablePath,
  assertDirectorySnapshot,
  assertHttpsUrl,
  assertWindowsReparseQuerySafe,
  atomicWrite,
  captureDirectorySnapshot,
  currentTarget,
  defaultAppDataDirectory,
  downloadSources,
  downloadWithRetry,
  extractPinnedBinary,
  isSafeArchivePath,
  openExclusiveNoFollow,
  parseArgs,
  resourceArchivePath,
} from "./fetch-language-servers.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SCRIPT_DIR, "..");
const MANIFEST_PATH = join(SCRIPT_DIR, "language-servers", "manifest.json");
const FETCHER_PATH = join(SCRIPT_DIR, "fetch-language-servers.mjs");
const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8"));
const EXPECTED_TARGETS = [
  "aarch64-apple-darwin",
  "x86_64-apple-darwin",
  "aarch64-unknown-linux-gnu",
  "x86_64-unknown-linux-gnu",
  "x86_64-pc-windows-msvc",
];
const EXPECTED_DOWNLOAD_HOSTS = [
  "github.com",
  "release-assets.githubusercontent.com",
  "objects.githubusercontent.com",
];
const SHA256_RE = /^[a-f0-9]{64}$/;
const DIRECTORY_LINK_TYPE = process.platform === "win32" ? "junction" : "dir";

async function createOutsideLink(root, link) {
  const directory = join(root, "outside-directory");
  const outside = join(directory, "keep.txt");
  await mkdir(directory);
  await writeFile(outside, "outside-content");
  // Junctions exercise Windows reparse-point rejection without requiring the
  // symlink privilege. Unix continues to exercise a link to a regular file.
  await symlink(process.platform === "win32" ? directory : outside, link,
    process.platform === "win32" ? "junction" : "file");
  return outside;
}

async function temporaryDirectory(t) {
  const canonicalTemporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(
    join(canonicalTemporaryRoot, "simpleafy-language-server-test-"),
  );
  t.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

function writeTarOctal(header, value, offset, length) {
  const encoded = value.toString(8).padStart(length - 1, "0");
  header.write(encoded, offset, length - 1, "ascii");
  header[offset + length - 1] = 0;
}

function makeTarGz(entries) {
  const blocks = [];
  for (const entry of entries) {
    const data = Buffer.from(entry.data ?? "");
    const header = Buffer.alloc(512);
    header.write(entry.name, 0, 100, "utf8");
    writeTarOctal(header, 0o755, 100, 8);
    writeTarOctal(header, 0, 108, 8);
    writeTarOctal(header, 0, 116, 8);
    writeTarOctal(header, data.length, 124, 12);
    writeTarOctal(header, 0, 136, 12);
    header.fill(0x20, 148, 156);
    header[156] = (entry.type ?? "0").charCodeAt(0);
    header.write("ustar", 257, 5, "ascii");
    header[262] = 0;
    header.write("00", 263, 2, "ascii");
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    const checksumText = checksum.toString(8).padStart(6, "0");
    header.write(checksumText, 148, 6, "ascii");
    header[154] = 0;
    header[155] = 0x20;
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

function crc32(data) {
  let crc = 0xffff_ffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb8_8320 : 0);
    }
  }
  return (crc ^ 0xffff_ffff) >>> 0;
}

function makeStoredZip(entries) {
  const localRecords = [];
  const centralRecords = [];
  let localOffset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.from(entry.data ?? "");
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((entry.unixMode ?? 0o100755) << 16) >>> 0, 38);
    central.writeUInt32LE(localOffset, 42);

    localRecords.push(local, name, data);
    centralRecords.push(central, name);
    localOffset += local.length + name.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralRecords);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localRecords, centralDirectory, end]);
}

function fixtureTarget(archiveType, archiveMember, binary) {
  return {
    archiveType,
    archiveMember,
    binarySize: binary.length,
    binarySha256: createHash("sha256").update(binary).digest("hex"),
  };
}

test("manifest has a closed schema and the pinned production releases", () => {
  assert.equal(manifest.schemaVersion, 1);
  assert.match(manifest.verifiedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(manifest.supportedTargets, EXPECTED_TARGETS);
  assert.deepEqual(
    manifest.allowedDownloadHosts,
    EXPECTED_DOWNLOAD_HOSTS,
  );
  assert.deepEqual(Object.keys(manifest.servers).sort(), ["texlab"]);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(manifest.servers).map(([id, server]) => [id, server.version]),
    ),
    { texlab: "5.26.0" },
  );
  for (const server of Object.values(manifest.servers)) {
    assert.equal(server.tag, `v${server.version}`);
    assert.match(server.releaseApi, new RegExp(`/releases/tags/${server.tag}$`));
    const sampleVersionOutput = `texlab ${server.version}`;
    assert.equal(new RegExp(server.versionProbe.pattern, "m").test(sampleVersionOutput), true);
    assert.deepEqual(
      Object.keys(server.lsp).sort(),
      [
        "args",
        "didChangeConfiguration",
        "helpArgs",
        "initializationOptions",
      ].sort(),
    );
    assert.equal("runtimeProfile" in server, false);
  }
  assert.deepEqual(manifest.servers.texlab.lsp, {
    args: ["run"],
    helpArgs: ["run", "--help"],
    initializationOptions: {},
    didChangeConfiguration: {
      settings: {
        texlab: {
          build: {
            onSave: false,
          },
        },
      },
    },
  });
});

test("every server covers the exact supported target allowlist", () => {
  const filenames = new Set();
  for (const [serverId, server] of Object.entries(manifest.servers)) {
    assert.deepEqual(Object.keys(server.targets), EXPECTED_TARGETS);
    for (const [target, entry] of Object.entries(server.targets)) {
      assert.equal(entry.outputFilename.startsWith(`${serverId}-`), true);
      assert.equal(entry.outputFilename.endsWith(".exe"), target.includes("windows"));
      assert.equal(filenames.has(entry.outputFilename), false, entry.outputFilename);
      filenames.add(entry.outputFilename);
    }
  }
  assert.equal(filenames.size, EXPECTED_TARGETS.length * Object.keys(manifest.servers).length);
});

test("all artifacts have pinned archive and extracted-binary integrity metadata", () => {
  for (const server of Object.values(manifest.servers)) {
    for (const entry of Object.values(server.targets)) {
      assert.match(entry.archiveSha256, SHA256_RE);
      assert.match(entry.binarySha256, SHA256_RE);
      assert.ok(Number.isSafeInteger(entry.archiveSize) && entry.archiveSize > 0);
      assert.ok(Number.isSafeInteger(entry.binarySize) && entry.binarySize > 0);
      assert.ok(["tar.gz", "zip"].includes(entry.archiveType));
      assert.equal(entry.asset.endsWith(entry.archiveType === "zip" ? ".zip" : ".tar.gz"), true);
    }
  }
});

test("no server ships a Tauri resource archive, and unsafe resource paths are refused", () => {
  for (const entry of Object.values(manifest.servers.texlab.targets)) {
    assert.equal(entry.resourceRelativePath, undefined);
  }
  assert.throws(
    () =>
      resourceArchivePath({
        resourceRelativePath: "../binaries/texlab",
      }),
    /unsafe Tauri resource path/,
  );
});

test("download URLs, assets, and archive members are safe and exact", () => {
  const allowedHosts = new Set(EXPECTED_DOWNLOAD_HOSTS);
  assert.equal(
    assertHttpsUrl(
      "https://github.com/latex-lsp/texlab",
      allowedHosts,
    ).hostname,
    "github.com",
  );
  for (const unsafeUrl of [
    "http://github.com/latex-lsp/texlab",
    "https://user@github.com/latex-lsp/texlab",
    "https://github.com:444/latex-lsp/texlab",
    "https://github.com.example.test/latex-lsp/texlab",
    "https://example.test/latex-lsp/texlab",
  ]) {
    assert.throws(
      () => assertHttpsUrl(unsafeUrl, allowedHosts),
      /refusing/u,
      unsafeUrl,
    );
  }

  for (const [serverKey, server] of Object.entries(manifest.servers)) {
    for (const entry of Object.values(server.targets)) {
      const url = new URL(entry.url);
      assert.equal(url.protocol, "https:");
      const repoForTarget = new URL(server.repository);
      assert.equal(url.hostname, "github.com");
      assert.equal(url.username, "");
      assert.equal(url.password, "");
      assert.equal(url.search, "");
      assert.equal(url.hash, "");
      assert.equal(
        url.pathname,
        repoForTarget.pathname + "/releases/download/" + server.tag + "/" + entry.asset,
      );
      assert.match(entry.asset, /^[A-Za-z0-9][A-Za-z0-9._+-]*$/);
      assert.equal(isSafeArchivePath(entry.archiveMember), true, entry.archiveMember);
      assert.equal(entry.archiveMember.endsWith("/"), false);
      if (entry.upstreamChecksumUrl) {
        const repository = new URL(server.repository);
        const checksumUrl = new URL(entry.upstreamChecksumUrl);
        assert.equal(checksumUrl.protocol, "https:");
        assert.equal(checksumUrl.hostname, "github.com");
        assert.equal(
          checksumUrl.pathname,
          `${repository.pathname}/releases/download/${server.tag}/${entry.asset}.sha256`,
        );
      }
      const repository = new URL(server.repository);
      const githubUrl = new URL(entry.githubUrl);
      assert.equal(githubUrl.protocol, "https:");
      assert.equal(githubUrl.hostname, "github.com");
      assert.equal(githubUrl.search, "");
      assert.equal(githubUrl.hash, "");
      assert.equal(
        githubUrl.pathname,
        `${repository.pathname}/releases/download/${server.tag}/${entry.asset}`,
      );
      assert.deepEqual(downloadSources(entry), [entry.githubUrl]);
    }
  }

  for (const unsafe of [
    "",
    "/absolute",
    "../escape",
    "nested/../escape",
    "nested//file",
    "C:\\escape.exe",
    "nested\\escape",
    ".",
    "nested/.",
    "entry\0name",
    "-option",
  ]) {
    assert.equal(isSafeArchivePath(unsafe), false, unsafe);
  }
});

test("downloads fall back to the upstream release after the mirror keeps failing", async () => {
  const payload = Buffer.from("archive bytes");
  const entry = {
    url: "https://mirror.example.edu/archive",
    githubUrl: "https://github.com/owner/repo/releases/download/v1/archive",
    archiveSize: payload.length,
    archiveSha256: createHash("sha256").update(payload).digest("hex"),
  };
  const attempts = [];
  const downloaded = await downloadWithRetry(entry, new Set(), async (source) => {
    attempts.push(source);
    if (source === entry.url) throw new Error("mirror returned HTTP 404");
    return payload;
  });
  assert.equal(downloaded.equals(payload), true);
  assert.equal(attempts.filter((source) => source === entry.url).length, 3);
  assert.equal(attempts.at(-1), entry.githubUrl);
});

test("extractor returns only the exact checksum-pinned tar and ZIP member", () => {
  const binary = Buffer.from("fixture-language-server");
  const tarTarget = fixtureTarget("tar.gz", "nested/server", binary);
  const zipTarget = fixtureTarget("zip", "nested/server.exe", binary);

  assert.deepEqual(
    extractPinnedBinary(
      makeTarGz([
        { name: "nested/", type: "5" },
        { name: "nested/server", data: binary },
      ]),
      tarTarget,
    ),
    binary,
  );
  assert.deepEqual(
    extractPinnedBinary(makeStoredZip([{ name: "nested/server.exe", data: binary }]), zipTarget),
    binary,
  );
});

test("extractor rejects traversal, links, duplicates, and checksum mismatches", () => {
  const binary = Buffer.from("fixture-language-server");
  const tarTarget = fixtureTarget("tar.gz", "server", binary);
  const zipTarget = fixtureTarget("zip", "server.exe", binary);

  assert.throws(
    () =>
      extractPinnedBinary(
        makeTarGz([
          { name: "../escape", data: "bad" },
          { name: "server", data: binary },
        ]),
        tarTarget,
      ),
    /unsafe tar entry/,
  );
  assert.throws(
    () =>
      extractPinnedBinary(
        makeTarGz([
          { name: "link", type: "2" },
          { name: "server", data: binary },
        ]),
        tarTarget,
      ),
    /unsupported tar entry type/,
  );
  assert.throws(
    () =>
      extractPinnedBinary(
        makeStoredZip([
          { name: "server.exe", data: binary },
          { name: "server.exe", data: binary },
        ]),
        zipTarget,
      ),
    /duplicate ZIP entry/,
  );
  assert.throws(
    () =>
      extractPinnedBinary(
        makeStoredZip([
          { name: "link", unixMode: 0o120777 },
          { name: "server.exe", data: binary },
        ]),
        zipTarget,
      ),
    /non-regular ZIP entry/,
  );
  assert.throws(
    () => extractPinnedBinary(makeStoredZip([{ name: "server.exe", data: "tampered" }]), zipTarget),
    /binary (size|checksum) mismatch/,
  );
});

test("secure output rejects linked ancestors and linked destinations", async (t) => {
  const root = await temporaryDirectory(t);
  const realCache = join(root, "real-cache");
  const linkedCache = join(root, "linked-cache");
  const output = join(root, "output");
  await mkdir(realCache);
  await mkdir(output);
  await symlink(realCache, linkedCache, DIRECTORY_LINK_TYPE);

  await assert.rejects(
    atomicWrite(join(linkedCache, "archives", "server.bin"), Buffer.from("server"), 0o600),
    /linked directory ancestor|realpath changed/,
  );

  const linkedOutput = join(output, "server");
  const outside = await createOutsideLink(root, linkedOutput);
  await assert.rejects(
    atomicWrite(linkedOutput, Buffer.from("replacement"), 0o700),
    /symbolic-link file|realpath changed/,
  );
  assert.equal(await readFile(outside, "utf8"), "outside-content");
});

test("exclusive temporary descriptors reject a pre-existing link", async (t) => {
  const root = await temporaryDirectory(t);
  const temporary = join(root, ".server.tmp");
  const outside = await createOutsideLink(root, temporary);

  await assert.rejects(
    async () => {
      const handle = await openExclusiveNoFollow(temporary);
      await handle.close();
    },
    (error) => ["EEXIST", "ELOOP"].includes(error?.code),
  );
  assert.equal(await readFile(outside, "utf8"), "outside-content");
});

test(
  "exclusive temporary descriptors apply the requested mode when the file is created",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await temporaryDirectory(t);
    const temporary = join(root, ".server.tmp");
    const requestedMode = 0o640;
    const expectedMode = requestedMode & ~process.umask();

    const handle = await openExclusiveNoFollow(temporary, requestedMode);
    try {
      const opened = await handle.stat();
      assert.equal(opened.mode & 0o777, expectedMode);
    } finally {
      await handle.close();
    }

    assert.equal((await stat(temporary)).mode & 0o777, expectedMode);
  },
);

test("Windows reparse-point queries fail closed on links and ambiguity", () => {
  assert.doesNotThrow(() =>
    assertWindowsReparseQuerySafe("C:\\safe", {
      error: undefined,
      status: 1,
      stderr:
        "Error 4390: The file or directory is not a reparse point.",
    }),
  );
  assert.throws(
    () =>
      assertWindowsReparseQuerySafe("C:\\linked", {
        error: undefined,
        status: 0,
      }),
    /reparse-point path/,
  );
  assert.throws(
    () =>
      assertWindowsReparseQuerySafe("C:\\ambiguous", {
        error: undefined,
        status: 2,
      }),
    /ambiguous Windows reparse-point query/,
  );
  assert.throws(
    () =>
      assertWindowsReparseQuerySafe("C:\\access-denied", {
        error: undefined,
        status: 1,
        stderr: "Access is denied.",
      }),
    /ambiguous Windows reparse-point query/,
  );
  assert.throws(
    () =>
      assertWindowsReparseQuerySafe("C:\\unknown", {
        error: new Error("fsutil unavailable"),
        status: null,
      }),
    /cannot rule out a Windows reparse point/,
  );
});

test("directory snapshots detect an ancestor swap before rename", async (t) => {
  const root = await temporaryDirectory(t);
  const output = join(root, "output");
  const movedOutput = join(root, "moved-output");
  await mkdir(output);
  const snapshot = await captureDirectorySnapshot(output);

  await rename(output, movedOutput);
  await symlink(movedOutput, output, DIRECTORY_LINK_TYPE);
  await assert.rejects(
    assertDirectorySnapshot(snapshot),
    /linked directory ancestor|directory changed/,
  );
});

test("atomic write rechecks directory identity around the final rename", async (t) => {
  const root = await temporaryDirectory(t);
  const output = join(root, "output");
  const movedOutput = join(root, "moved-output");
  await mkdir(output);

  await assert.rejects(
    atomicWrite(
      join(output, "server"),
      Buffer.from("pinned-server"),
      0o700,
      {
        async afterTemporarySync() {
          await rename(output, movedOutput);
          await symlink(movedOutput, output, DIRECTORY_LINK_TYPE);
        },
      },
    ),
    /linked directory ancestor|directory changed/,
  );
});

test("CLI rejects a symlinked archive-cache ancestor without network access", async (t) => {
  const root = await temporaryDirectory(t);
  const realCache = join(root, "real-cache");
  const linkedCache = join(root, "linked-cache");
  const appData = join(root, "app-data");
  await mkdir(realCache);
  await symlink(realCache, linkedCache, DIRECTORY_LINK_TYPE);

  const result = spawnSync(
    process.execPath,
    [
      FETCHER_PATH,
      "--offline",
      "--server",
      "texlab",
      "--install-mode",
      "app-data",
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        [manifest.cacheEnvironmentVariable]: linkedCache,
        [manifest.appDataInstallation.overrideEnvironmentVariable]: appData,
      },
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /linked directory ancestor|realpath changed/);
});

test("license and redistribution metadata is explicit and pinned", async () => {
  const toolchainDocument = await readFile(join(ROOT, "docs", "language-server-toolchain.md"), "utf8");
  const tauriConfig = JSON.parse(
    await readFile(
      join(ROOT, "src-tauri", "tauri.conf.json"),
      "utf8",
    ),
  );
  for (const server of Object.values(manifest.servers)) {
    const license = server.license;
    assert.ok(["GPL-3.0-only", "Apache-2.0"].includes(license.spdx));
    assert.equal(new URL(license.licenseUrl).protocol, "https:");
    assert.equal(new URL(license.sourceUrl).protocol, "https:");
    assert.equal(new URL(license.sourceArchiveUrl).protocol, "https:");
    assert.ok(license.licenseUrl.includes(`/${server.tag}/`));
    assert.ok(license.sourceUrl.endsWith(`/tree/${server.tag}`));
    assert.ok(license.sourceArchiveUrl.endsWith(`/${server.tag}.tar.gz`));
    assert.ok(license.copyrightNotice.length > 20);
    assert.equal(license.upstreamNotice.presentAtPinnedTag, false);
    assert.equal(license.upstreamNotice.url, null);
    assert.ok(license.distributionObligations.length >= 3);
    assert.ok(toolchainDocument.includes(server.displayName));
    assert.ok(toolchainDocument.includes(server.version));
    assert.ok(toolchainDocument.includes(license.spdx));
    assert.ok(toolchainDocument.includes(server.repository));
    assert.equal(server.distribution.decisionDocument, "docs/language-server-toolchain.md");
    assert.equal(server.tauriExternalBin, null);
    assert.equal(server.distribution.defaultPolicy, "app-data-download");
    assert.equal(server.distribution.runtimeLocation, "app-data");
    assert.equal(server.distribution.requiresUserConsent, true);
    assert.equal(server.distribution.retryRequiresUserAction, true);
    assert.equal(server.distribution.redistributionApproved, false);
    assert.equal(server.distribution.bundleOverrideFlag, null);
  }
  assert.deepEqual(manifest.appDataInstallation, {
    applicationIdentifier: "io.github.allenyolk.simpleafy",
    overrideEnvironmentVariable: "SIMPLEAFY_LANGUAGE_SERVER_APP_DATA_DIR",
    relativeDirectory: "language-servers",
  });
  for (const requiredPolicyText of [
    "explicit user action",
    "Retry",
    "GPL-3.0-only license",
    "pinned corresponding source",
    "SIMPLEAFY_LANGUAGE_SERVER_APP_DATA_DIR",
  ]) {
    assert.ok(
      toolchainDocument.includes(requiredPolicyText),
      requiredPolicyText,
    );
  }
  assert.equal(
    tauriConfig.bundle.resources["resources/licenses/"],
    "resources/licenses/",
    "Tauri bundles the pinned licence resources",
  );
});

test("Tauri resources and package scripts mirror the manifest without a language-server externalBin", async () => {
  const tauriConfig = JSON.parse(await readFile(join(ROOT, "src-tauri", "tauri.conf.json"), "utf8"));
  const packageManifest = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
  const expectedBins = Object.values(manifest.servers)
    .map((server) => server.tauriExternalBin)
    .filter((value) => value !== null);
  for (const externalBin of expectedBins) {
    assert.ok(tauriConfig.bundle.externalBin.includes(externalBin), externalBin);
  }
  assert.equal(tauriConfig.bundle.externalBin.includes("binaries/texlab"), false);
  assert.equal(
    tauriConfig.bundle.resources["resources/language-servers/"],
    "resources/language-servers/",
  );
  assert.equal(
    tauriConfig.bundle.externalBin.some((entry) => /texlab/u.test(entry)),
    false,
  );
  assert.equal(
    packageManifest.scripts["language-servers:fetch"],
    "node scripts/fetch-language-servers.mjs",
  );
  assert.equal(
    packageManifest.scripts["language-servers:check"],
    "node scripts/fetch-language-servers.mjs --check",
  );
  assert.equal(
    packageManifest.scripts["language-servers:test"],
    "node --test scripts/fetch-language-servers.node-tests.mjs",
  );
  assert.equal(
    packageManifest.scripts["language-servers:smoke"],
    "node scripts/smoke-language-servers.mjs",
  );
  assert.equal(packageManifest.scripts.build, "tsc -b && vite build");
});

function buildsOnlyTheCli(source, tauriActionPattern, e2eBuildPattern) {
  if (tauriActionPattern.test(source) || e2eBuildPattern.test(source)) return false;
  const cargoCommands = [...source.matchAll(/run:\s*(cargo [^\n]*)/g)].map((match) => match[1]);
  return (
    cargoCommands.length > 0 &&
    cargoCommands.every((command) => {
      const packages = [...command.matchAll(/(?:^|\s)(?:-p|--package)(?:\s+|=)(\S+)/g)].map((match) => match[1]);
      return (
        packages.length > 0 &&
        packages.every((name) => name === "simpleafy-cli") &&
        !/(?:^|\s)--(?:workspace|all)(?=\s|$)/.test(command)
      );
    })
  );
}

test("only a job whose every cargo command targets the CLI skips the language-server fetch", () => {
  const tauri = /uses:\s*tauri-apps\/tauri-action@/;
  const e2e = /run:\s*[^\n]*scripts\/e2e\.(?:sh|ps1)\b/;
  assert.equal(buildsOnlyTheCli("run: cargo test -p simpleafy-cli --test real_latexmk", tauri, e2e), true);
  assert.equal(
    buildsOnlyTheCli("run: cargo test -p simpleafy-cli\nrun: cargo test --workspace", tauri, e2e),
    false,
  );
  assert.equal(buildsOnlyTheCli("run: cargo test -p simpleafy-cli --workspace", tauri, e2e), false);
  assert.equal(buildsOnlyTheCli("run: cargo test -p simpleafy-cli -p simpleafy-desktop", tauri, e2e), false);
  assert.equal(buildsOnlyTheCli("run: cargo test -p simpleafy-cli --package=simpleafy-desktop", tauri, e2e), false);
  assert.equal(buildsOnlyTheCli("run: cargo test -p simpleafy-cli --all", tauri, e2e), false);
  assert.equal(buildsOnlyTheCli("run: cargo test -p simpleafy-cli --all-targets", tauri, e2e), true);
  assert.equal(buildsOnlyTheCli("run: cargo build -p simpleafy-desktop", tauri, e2e), false);
  assert.equal(
    buildsOnlyTheCli("run: cargo test -p simpleafy-cli\nuses: tauri-apps/tauri-action@v1", tauri, e2e),
    false,
  );
});

test("app-data resolution matches Tauri's identifier-scoped directory model", () => {
  assert.equal(
    defaultAppDataDirectory(
      "io.github.allenyolk.simpleafy",
      "darwin",
      {},
      "/Users/researcher",
    ),
    "/Users/researcher/Library/Application Support/io.github.allenyolk.simpleafy",
  );
  assert.equal(
    defaultAppDataDirectory(
      "io.github.allenyolk.simpleafy",
      "linux",
      { XDG_DATA_HOME: "/data/researcher" },
      "/home/researcher",
    ),
    "/data/researcher/io.github.allenyolk.simpleafy",
  );
  assert.equal(
    defaultAppDataDirectory(
      "io.github.allenyolk.simpleafy",
      "linux",
      {},
      "/home/researcher",
    ),
    "/home/researcher/.local/share/io.github.allenyolk.simpleafy",
  );
  assert.match(
    defaultAppDataDirectory(
      "io.github.allenyolk.simpleafy",
      "win32",
      { LOCALAPPDATA: "C:\\Users\\Researcher\\AppData\\Local" },
      "C:\\Users\\Researcher",
    ),
    /io\.github\.allenyolk\.simpleafy$/,
  );
  assert.throws(
    () =>
      defaultAppDataDirectory(
        "io.github.allenyolk.simpleafy",
        "win32",
        {},
        "C:\\Users\\Researcher",
      ),
    /LOCALAPPDATA is unavailable/,
  );
  assert.equal(
    appDataExecutablePath(
      manifest,
      "texlab",
      manifest.servers.texlab,
      "aarch64-apple-darwin",
    ).endsWith(
      join(
        "language-servers",
        "texlab",
        "5.26.0",
        "aarch64-apple-darwin",
        "texlab",
      ),
    ),
    true,
  );
  assert.equal(
    appDataExecutablePath(
      manifest,
      "texlab",
      manifest.servers.texlab,
      "x86_64-pc-windows-msvc",
    ).endsWith(
      join(
        "language-servers",
        "texlab",
        "5.26.0",
        "x86_64-pc-windows-msvc",
        "texlab.exe",
      ),
    ),
    true,
  );
});

test("diagnostic smoke reads all runtime behavior from the manifest profile", async () => {
  const smokeSource = await readFile(
    join(ROOT, "scripts", "smoke-language-servers.mjs"),
    "utf8",
  );
  assert.match(smokeSource, /server\.lsp/);
  assert.match(smokeSource, /profile\.args/);
  assert.match(smokeSource, /profile\.initializationOptions/);
  assert.match(smokeSource, /profile\.didChangeConfiguration/);
  for (const forbiddenRuntimeLiteral of [
    "exportPdf",
    "compileStatus",
    "onSave",
    '"run"',
    '"lsp"',
  ]) {
    assert.equal(
      smokeSource.includes(forbiddenRuntimeLiteral),
      false,
      forbiddenRuntimeLiteral,
    );
  }
  assert.match(smokeSource, /observedAfterSentEpoch/);
  assert.match(smokeSource, /acceptedFinalDiagnosticSequence/);
  assert.match(smokeSource, /staleRegressionCount/);
});

test("CLI parsing and host mapping fail closed", () => {
  assert.deepEqual(parseArgs([]), {
    target: "current",
    server: "all",
    installMode: "policy",
    check: false,
    offline: false,
    force: false,
    help: false,
  });
  assert.equal(parseArgs(["all", "--server", "texlab", "--offline"]).target, "all");
  assert.equal(parseArgs(["--", "--force"]).force, true);
  assert.equal(parseArgs(["--install-mode=app-data"]).installMode, "app-data");
  assert.equal(parseArgs(["--install-mode=resource"]).installMode, "resource");
  assert.throws(() => parseArgs(["--install-mode=bundle"]), /unknown install mode/);
  assert.throws(() => parseArgs(["--check", "--force"]), /cannot be combined/);
  assert.throws(() => parseArgs(["--offline", "--force"]), /cannot be combined/);
  assert.throws(() => parseArgs(["--install-mode", "unsafe"]), /unknown install mode/);
  assert.throws(() => parseArgs(["--unknown"]), /unknown option/);

  assert.equal(currentTarget("darwin", "arm64"), "aarch64-apple-darwin");
  assert.equal(currentTarget("darwin", "x64"), "x86_64-apple-darwin");
  assert.equal(currentTarget("linux", "arm64"), "aarch64-unknown-linux-gnu");
  assert.equal(currentTarget("linux", "x64"), "x86_64-unknown-linux-gnu");
  assert.equal(currentTarget("win32", "x64"), "x86_64-pc-windows-msvc");
  assert.throws(() => currentTarget("freebsd", "x64"), /unsupported host platform/);
});

test("CLI help succeeds and unresolved TexLab resource mode is blocked", () => {
  const help = spawnSync(process.execPath, [FETCHER_PATH, "--help"], {
    encoding: "utf8",
  });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--check/);
  assert.match(help.stdout, /--force/);
  assert.match(help.stdout, /app-data/);
  assert.doesNotMatch(help.stdout, /allow-unresolved/);

  const blocked = spawnSync(
    process.execPath,
    [
      FETCHER_PATH,
      "--check",
      "--target",
      "aarch64-apple-darwin",
      "--server",
      "texlab",
      "--install-mode",
      "resource",
    ],
    { encoding: "utf8" },
  );
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /blocked-pending-maintainer-approval/);
  assert.match(blocked.stderr, /consent-gated app-data setup/);
});

