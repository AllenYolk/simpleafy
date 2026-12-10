#!/usr/bin/env python3

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

SCRIPT = Path(__file__).with_name("run-nextest.py")
RUN_ID = "12345678-1234-1234-1234-123456789abc"
FAKE_CARGO = r"""import os
from pathlib import Path
import sys

if sys.argv[1:3] == ["nextest", "list"]:
    list_args = os.environ.get("FAKE_CARGO_LIST_ARGS")
    if list_args:
        Path(list_args).write_text("\n".join(sys.argv[1:]))
    list_status = int(os.environ.get("FAKE_CARGO_LIST_STATUS", "0"))
    if list_status != 0:
        raise SystemExit(list_status)
    print(os.environ.get("FAKE_CARGO_LIST_JSON", '{"rust-binaries": {}}'))
    raise SystemExit(0)

Path(os.environ["FAKE_CARGO_ARGS"]).write_text("\n".join(sys.argv[1:]))
run_id = os.environ["FAKE_CARGO_RUN_ID"]
if run_id:
    run = Path(os.environ["TMPDIR"]) / "simpleafy-test-data" / run_id
    run.mkdir(parents=True)
    (run / "child").mkdir()
os.write(1, b"\xff")
if run_id:
    print(f"\x1b[32;1m Nextest run\x1b[0m ID \x1b[1m{run_id}\x1b[0m with nextest profile: \x1b[1mci\x1b[0m")
raise SystemExit(int(os.environ["FAKE_CARGO_STATUS"]))
"""


def install_fake_cargo(root):
    tools = root / "bin"
    tools.mkdir()
    script = tools / "fake_cargo.py"
    script.write_text(FAKE_CARGO)
    if os.name == "nt":
        (tools / "cargo.cmd").write_text(
            f'@"{sys.executable}" "{script}" %*\n@exit /b %ERRORLEVEL%\n'
        )
    else:
        launcher = tools / "cargo"
        launcher.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{script}" "$@"\n')
        launcher.chmod(0o700)
    return tools


class RunNextestTests(unittest.TestCase):
    def run_wrapper(
        self,
        root,
        exit_status=0,
        run_id=RUN_ID,
        run="workspace",
        list_json=None,
        list_status=0,
        cwd=None,
        threads=None,
    ):
        env = os.environ.copy()
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        env["PATH"] = str(install_fake_cargo(root)) + os.pathsep + env.get("PATH", "")
        env["FAKE_CARGO_ARGS"] = str(root / "cargo-args")
        env["FAKE_CARGO_LIST_ARGS"] = str(root / "cargo-list-args")
        env["FAKE_CARGO_LIST_STATUS"] = str(list_status)
        if list_json is not None:
            env["FAKE_CARGO_LIST_JSON"] = json.dumps(list_json)
        else:
            env.pop("FAKE_CARGO_LIST_JSON", None)
        env["FAKE_CARGO_RUN_ID"] = run_id or ""
        env["FAKE_CARGO_STATUS"] = str(exit_status)
        if threads is None:
            env.pop("SIMPLEAFY_TEST_THREADS", None)
        else:
            env["SIMPLEAFY_TEST_THREADS"] = str(threads)
        for name in ("TMPDIR", "TEMP", "TMP"):
            env[name] = str(root)
        return subprocess.run(
            [sys.executable, str(SCRIPT), run],
            env=env,
            cwd=str(cwd) if cwd is not None else None,
            capture_output=True,
        )

    def test_runs_cargo_with_the_named_run(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            result = self.run_wrapper(root, run="cli")

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(
                (root / "cargo-args").read_text().splitlines(),
                ["nextest", "run", "-p", "simpleafy-cli", "--test", "cli", "--test-threads", "4"],
            )

    def test_unknown_run_starts_nothing(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            result = self.run_wrapper(root, run="echo")

            self.assertEqual(result.returncode, 2)
            self.assertIn(b"usage:", result.stderr)
            self.assertFalse((root / "cargo-args").exists())

    def test_success_cleans_its_run_and_only_stale_runs(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            data = root / "simpleafy-test-data"
            stale = data / "stale"
            active = data / "active"
            stale.mkdir(parents=True)
            active.mkdir()
            old = time.time() - 3 * 24 * 60 * 60
            os.utime(stale, (old, old))

            result = self.run_wrapper(root)

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue(result.stdout.startswith(b"\xff"))
            self.assertIn(RUN_ID.encode(), result.stdout)
            self.assertFalse((data / RUN_ID).exists())
            self.assertFalse(stale.exists())
            self.assertTrue(active.is_dir())

    def test_failure_status_is_preserved_and_run_is_cleaned(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            result = self.run_wrapper(root, exit_status=23)

            self.assertEqual(result.returncode, 23, result.stderr)
            self.assertFalse((root / "simpleafy-test-data" / RUN_ID).exists())

    def test_empty_parent_is_removed(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            result = self.run_wrapper(root, run_id=None)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertFalse((root / "simpleafy-test-data").exists())

    def test_symlinked_root_is_left_untouched(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            target = root / "target"
            old = target / "old"
            old.mkdir(parents=True)
            link = root / "simpleafy-test-data"
            try:
                link.symlink_to(target, target_is_directory=True)
            except OSError as error:
                self.skipTest(f"symlinks unavailable: {error}")

            result = self.run_wrapper(root)

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue(link.is_symlink())
            self.assertTrue(old.is_dir())
            self.assertTrue((target / RUN_ID / "child").is_dir())
            self.assertIn(b"not cleaning", result.stderr)

    def test_broken_symlink_does_not_abort_the_run(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            link = root / "simpleafy-test-data"
            try:
                link.symlink_to(root / "missing", target_is_directory=True)
            except OSError as error:
                self.skipTest(f"symlinks unavailable: {error}")

            result = self.run_wrapper(root, run_id=None)

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue(link.is_symlink())
            self.assertIn(b"not cleaning", result.stderr)

    def test_regular_file_root_does_not_abort_the_run(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            file = root / "simpleafy-test-data"
            file.write_text("keep")

            result = self.run_wrapper(root, run_id=None)

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(file.read_text(), "keep")
            self.assertIn(b"not cleaning", result.stderr)

    def test_precheck_blocks_stale_worktree_from_dep_file(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            repo = root / "repo"
            repo.mkdir()
            binary = root / "compile_log-49dddbba4599c033"
            binary.write_bytes(b"binary-content")
            dep = Path(f"{binary}.d")
            missing_wt = repo / ".worktrees" / "bump-0.7.0"
            dep.write_text(
                f"# env-dep:CARGO_MANIFEST_DIR={missing_wt}/crates/simpleafy-core\n"
            )
            list_json = {
                "rust-binaries": {
                    "simpleafy-core::compile_log": {"binary-path": str(binary)}
                }
            }

            result = self.run_wrapper(root, list_json=list_json, cwd=repo)

            self.assertEqual(result.returncode, 1)
            stderr = result.stderr.decode("utf-8", "replace")
            self.assertIn("stale test binaries embed deleted .worktrees/ paths", stderr)
            self.assertIn(str(binary), stderr)
            self.assertIn(str(missing_wt), stderr)
            self.assertIn(str(dep), stderr)
            self.assertIn("docs/development.md", stderr)
            self.assertFalse((root / "cargo-args").exists())

    def test_precheck_blocks_stale_worktree_from_embedded_binary_bytes(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            repo = root / "repo"
            repo.mkdir()
            binary = root / "simpleafy-c7efc988f0ba9797"
            missing_wt = repo.resolve() / ".worktrees" / "deleted-branch"
            binary.write_bytes(
                b"header\x00"
                + f"{missing_wt}/crates/simpleafy-cli../../src-tauri/binaries".encode("utf-8")
                + b"\x00trailer"
            )
            list_json = {
                "rust-binaries": {
                    "simpleafy-cli::bin/simpleafy": {"binary-path": str(binary)}
                }
            }

            result = self.run_wrapper(root, list_json=list_json, cwd=repo)

            self.assertEqual(result.returncode, 1)
            stderr = result.stderr.decode("utf-8", "replace")
            self.assertIn("stale test binaries embed deleted .worktrees/ paths", stderr)
            self.assertIn(str(missing_wt), stderr)
            self.assertFalse((root / "cargo-args").exists())

    def test_precheck_allows_existing_worktree_binary(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            repo = root / "repo"
            active_wt = repo.resolve() / ".worktrees" / "active-feature"
            (active_wt / "crates" / "simpleafy-core").mkdir(parents=True)
            binary = root / "compile_log-active"
            binary.write_bytes(
                f"{active_wt}/crates/simpleafy-core".encode("utf-8")
            )
            Path(f"{binary}.d").write_text(
                f"# env-dep:CARGO_MANIFEST_DIR={active_wt}/crates/simpleafy-core\n"
            )
            list_json = {
                "rust-binaries": {
                    "simpleafy-core::compile_log": {"binary-path": str(binary)}
                }
            }

            result = self.run_wrapper(root, list_json=list_json, cwd=active_wt)

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue((root / "cargo-args").exists())

    def test_precheck_ignores_debug_symbol_paths_to_deleted_worktree(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            repo = root / "repo"
            (repo / "crates" / "simpleafy-core").mkdir(parents=True)
            binary = root / "compile_log-rebuilt"
            missing_wt = repo.resolve() / ".worktrees" / "bump-0.7.0"
            binary.write_bytes(
                b"macho\x00"
                + f"{missing_wt}/crates/simpleafy-core/src/lib.rs/@/\x00".encode("utf-8")
                + f"{missing_wt}/crates/simpleafy-core/src/parser.rs\x00".encode("utf-8")
            )
            Path(f"{binary}.d").write_text(
                f"# env-dep:CARGO_MANIFEST_DIR={repo.resolve()}/crates/simpleafy-core\n"
            )
            list_json = {
                "rust-binaries": {
                    "simpleafy-core::compile_log": {"binary-path": str(binary)}
                }
            }

            result = self.run_wrapper(root, list_json=list_json, cwd=repo)

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue((root / "cargo-args").exists())

    def test_precheck_falls_through_when_nextest_list_fails(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            result = self.run_wrapper(root, exit_status=17, list_status=101)

            self.assertEqual(result.returncode, 17, result.stderr)
            self.assertTrue((root / "cargo-args").exists())

    def test_precheck_skips_coverage_run(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            result = self.run_wrapper(root, run="coverage", run_id=None)

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertFalse((root / "cargo-list-args").exists())
            self.assertEqual(
                (root / "cargo-args").read_text().splitlines()[:2],
                ["llvm-cov", "nextest"],
            )


if __name__ == "__main__":
    unittest.main()
