#!/usr/bin/env python3

import json
import mmap
import os
from pathlib import Path
import re
import shlex
import shutil
import stat
import subprocess
import sys
import tempfile
import time

ANSI = re.compile(rb"\x1b\[[0-9;]*m")
RUN_ID = re.compile(rb"\bNextest run ID ([0-9a-fA-F-]{36})\b")
STALE_AFTER = 24 * 60 * 60
ENV_DEP_MANIFEST_PREFIX = "# env-dep:CARGO_MANIFEST_DIR="
DEBUG_SOURCE_SUFFIXES = (
    b"/@/",
    b".rs",
    b".c",
    b".h",
    b".cc",
    b".cpp",
    b".m",
    b".mm",
    b".s",
    b".S",
)
RUNS = {
    "workspace": ("nextest", "run", "--workspace", "--all-targets"),
    "lib": ("nextest", "run", "--workspace", "--lib"),
    "cli": ("nextest", "run", "-p", "simpleafy-cli", "--test", "cli"),
    "shared": (
        "nextest", "run", "--all-targets",
        "-p", "simpleafy-core",
        "-p", "simpleafy-cli",
        "-p", "simpleafy-sandbox",
        "-p", "simpleafy-secrets",
        "-p", "simpleafy-online",
        "-p", "simpleafy-research",
        "-p", "simpleafy-acp",
    ),
    "windows": (
        "nextest", "run", "--workspace", "--all-targets",
    ),
    "history-msrv": ("+1.89.0", "nextest", "run", "-p", "simpleafy-history", "--all-targets"),
    "coverage": (
        "llvm-cov", "nextest", "--workspace", "--all-targets",
        "--lcov", "--output-path", "coverage/rust/lcov.info",
    ),
}


def remove_stale_runs(root):
    cutoff = time.time() - STALE_AFTER
    try:
        entries = list(root.iterdir())
    except FileNotFoundError:
        return
    for entry in entries:
        if entry.is_symlink() or not entry.is_dir():
            continue
        try:
            stale = entry.stat().st_mtime < cutoff
        except FileNotFoundError:
            continue
        if stale:
            shutil.rmtree(entry, ignore_errors=True)


def build_list_command(cargo, run_args):
    for idx in range(len(run_args) - 1):
        if run_args[idx] == "nextest" and run_args[idx + 1] == "run":
            if idx > 0 and not run_args[0].startswith("+"):
                return None
            return [
                cargo,
                *run_args[: idx + 1],
                "list",
                *run_args[idx + 2 :],
                "--list-type",
                "binaries-only",
                "--message-format",
                "json",
            ]
    return None


def dep_info_path(binary_path):
    if binary_path.suffix.lower() == ".exe":
        return binary_path.with_suffix(".d")
    return Path(f"{binary_path}.d")


def resolve_worktrees_roots(cwd=None):
    roots = []
    base = Path(cwd) if cwd is not None else Path.cwd()
    try:
        proc = subprocess.run(
            ["git", "rev-parse", "--git-common-dir"],
            cwd=str(base),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=5,
        )
        if proc.returncode == 0:
            raw = proc.stdout.strip()
            if raw:
                common_dir = Path(raw)
                if not common_dir.is_absolute():
                    common_dir = base / common_dir
                repo_root = common_dir.parent
                for candidate in (repo_root / ".worktrees", repo_root.resolve() / ".worktrees"):
                    if candidate not in roots:
                        roots.append(candidate)
    except (OSError, subprocess.SubprocessError):
        pass
    if not roots:
        for start in (base, base.resolve()):
            parts = start.parts
            if ".worktrees" in parts:
                idx = parts.index(".worktrees")
                candidate = Path(*parts[: idx + 1])
            else:
                candidate = start / ".worktrees"
            if candidate not in roots:
                roots.append(candidate)
    return roots


def parse_listed_binaries(raw_json):
    payload = json.loads(raw_json)
    if not isinstance(payload, dict):
        return []
    paths = []
    seen = set()
    for key in ("rust-binaries", "rust-suites"):
        entries = payload.get(key)
        if not isinstance(entries, dict):
            continue
        for entry in entries.values():
            if not isinstance(entry, dict):
                continue
            binary_path = entry.get("binary-path")
            if isinstance(binary_path, str) and binary_path and binary_path not in seen:
                seen.add(binary_path)
                paths.append(Path(binary_path))
    return paths


def extract_missing_worktree_from_manifest(manifest_dir):
    for sep in ("/", "\\"):
        marker = f"{sep}.worktrees{sep}"
        idx = manifest_dir.find(marker)
        if idx == -1:
            continue
        rest = manifest_dir[idx + len(marker) :]
        wt_name = rest.split(sep, 1)[0]
        if not wt_name or wt_name in (".", ".."):
            continue
        wt_path = manifest_dir[: idx + len(marker)] + wt_name
        if not Path(wt_path).exists():
            return wt_path
    return None


def find_stale_worktrees_in_binary(binary_path, worktrees_roots):
    stale = set()
    dep_file = dep_info_path(binary_path)
    if dep_file.is_file():
        try:
            for line in dep_file.read_text(encoding="utf-8", errors="replace").splitlines():
                if line.startswith(ENV_DEP_MANIFEST_PREFIX):
                    manifest_dir = line[len(ENV_DEP_MANIFEST_PREFIX) :].strip()
                    missing = extract_missing_worktree_from_manifest(manifest_dir)
                    if missing is not None:
                        stale.add(missing)
        except OSError:
            pass

    if not binary_path.is_file():
        return sorted(stale)

    prefixes = []
    seen_prefixes = set()
    for wt_root in worktrees_roots:
        for sep in ({os.sep, "/"}):
            prefix_str = str(wt_root).rstrip("/\\") + sep
            prefix_bytes = prefix_str.encode("utf-8")
            if prefix_bytes not in seen_prefixes:
                seen_prefixes.add(prefix_bytes)
                prefixes.append((wt_root, prefix_bytes, sep.encode("utf-8")))

    try:
        size = binary_path.stat().st_size
        if size > 0:
            with binary_path.open("rb") as fh:
                with mmap.mmap(fh.fileno(), 0, access=mmap.ACCESS_READ) as mm:
                    for wt_root, prefix_bytes, sep_byte in prefixes:
                        idx = 0
                        while True:
                            pos = mm.find(prefix_bytes, idx)
                            if pos == -1:
                                break
                            idx = pos + len(prefix_bytes)
                            nul = mm.find(b"\x00", pos, min(size, pos + 512))
                            chunk = mm[pos:nul] if nul != -1 else mm[pos : min(size, pos + 256)]
                            # Ignore Mach-O STABS (/@/) and DWARF source-file paths
                            # inherited from linked .rlibs.
                            if chunk.endswith(DEBUG_SOURCE_SUFFIXES):
                                continue
                            rest = chunk[len(prefix_bytes) :]
                            sep_idx = rest.find(sep_byte)
                            if sep_idx <= 0:
                                continue
                            try:
                                wt_name = rest[:sep_idx].decode("utf-8")
                            except UnicodeDecodeError:
                                continue
                            if not wt_name or wt_name in (".", "..") or any(ord(c) < 32 for c in wt_name):
                                continue
                            wt_path = wt_root / wt_name
                            if not wt_path.exists():
                                stale.add(str(wt_path))
    except (OSError, ValueError):
        pass

    return sorted(stale)


def format_stale_binaries_error(findings):
    lines = [
        "error: stale test binaries embed deleted .worktrees/ paths (shared target-dir hazard):",
    ]
    cleanup_paths = []
    for binary_path, missing_worktrees in findings:
        joined = ", ".join(missing_worktrees)
        lines.append(f"  - {binary_path} -> missing {joined}")
        cleanup_paths.append(str(binary_path))
        dep_file = dep_info_path(binary_path)
        if dep_file.exists():
            cleanup_paths.append(str(dep_file))

    lines.append("")
    lines.append(
        "Cargo considers these binaries fresh even though their embedded CARGO_MANIFEST_DIR"
    )
    lines.append(
        "no longer exists, which causes fixture tests to fail with misleading errors such as"
    )
    lines.append('"no golden fixtures found".')
    lines.append("")
    lines.append("Remove the stale binaries and their .d dep-info files, then re-run:")
    if os.name == "nt":
        quoted = " ".join(f'"{p}"' for p in cleanup_paths)
        lines.append(f"  Remove-Item -Force {quoted}")
    else:
        quoted = " ".join(shlex.quote(p) for p in cleanup_paths)
        lines.append(f"  rm -f {quoted}")
    lines.append("")
    lines.append(
        'See docs/development.md ("Shared target directory and stale worktree test binaries") for details.'
    )
    return "\n".join(lines)


def precheck_stale_worktree_binaries(cargo, run_args, env):
    list_command = build_list_command(cargo, run_args)
    if list_command is None:
        return []
    try:
        proc = subprocess.run(
            list_command,
            env=env,
            stdout=subprocess.PIPE,
            stderr=None,
            text=True,
        )
    except OSError:
        return []
    if proc.returncode != 0 or not proc.stdout.strip():
        return []
    try:
        binaries = parse_listed_binaries(proc.stdout)
    except json.JSONDecodeError:
        return []
    if not binaries:
        return []

    worktrees_roots = resolve_worktrees_roots()
    findings = []
    for binary_path in binaries:
        missing = find_stale_worktrees_in_binary(binary_path, worktrees_roots)
        if missing:
            findings.append((binary_path, missing))
    return findings


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in RUNS:
        print(f"usage: {sys.argv[0]} {{{'|'.join(RUNS)}}}", file=sys.stderr)
        return 2
    cargo = shutil.which("cargo")
    if cargo is None:
        print("cargo is not on PATH", file=sys.stderr)
        return 127

    env = os.environ.copy()
    if sys.stdout.isatty():
        env.setdefault("CARGO_TERM_COLOR", "always")

    stale = precheck_stale_worktree_binaries(cargo, RUNS[sys.argv[1]], env)
    if stale:
        print(format_stale_binaries_error(stale), file=sys.stderr)
        return 1

    root = Path(tempfile.gettempdir()) / "simpleafy-test-data"
    try:
        os.makedirs(root, mode=0o700, exist_ok=True)
        metadata = os.lstat(root)
        owned = stat.S_ISDIR(metadata.st_mode) and (
            not hasattr(os, "getuid") or metadata.st_uid == os.getuid()
        )
    except OSError:
        owned = False
    if owned:
        remove_stale_runs(root)
    else:
        print(f"not cleaning {root}: not a directory you own", file=sys.stderr)

    run_id = None
    process = None
    # Cap test parallelism so a full run does not cook the machine; the gate
    # exports SIMPLEAFY_TEST_THREADS, and anyone can override it here.
    threads = os.environ.get("SIMPLEAFY_TEST_THREADS", "4").strip()
    command = [cargo, *RUNS[sys.argv[1]]]
    if threads.isdigit() and int(threads) > 0:
        command += ["--test-threads", threads]
    try:
        process = subprocess.Popen(
            command,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            bufsize=-1,
        )
        for line in process.stdout:
            sys.stdout.buffer.write(line)
            sys.stdout.buffer.flush()
            if run_id is None:
                match = RUN_ID.search(ANSI.sub(b"", line))
                if match:
                    run_id = match.group(1).decode("ascii")
        return process.wait()
    finally:
        if process is not None and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        if run_id is not None and owned:
            shutil.rmtree(os.path.join(root, run_id), ignore_errors=True)
        if owned:
            try:
                os.rmdir(root)
            except OSError:
                pass


if __name__ == "__main__":
    sys.exit(main())
