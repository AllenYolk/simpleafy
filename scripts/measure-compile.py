"""Run from the repository root with uv run scripts/measure-compile.py <E2E .app>."""

import csv
import json
import os
import plistlib
import subprocess
import sys
import tempfile
import time
from pathlib import Path


def snapshot():
    rows = subprocess.check_output(
        ["ps", "-axo", "pid=,ppid=,time=,rss=,comm="], text=True
    )
    processes = {}
    for line in rows.splitlines():
        pid, parent, cpu, rss, command = line.split(None, 4)
        seconds = 0
        for part in cpu.split(":"):
            seconds = seconds * 60 + float(part)
        processes[int(pid)] = (
            int(parent),
            round(seconds * 1000),
            int(rss),
            Path(command).name,
        )
    return processes


def sample(app, existing, test, budget):
    previous = {}
    samples = []
    start = time.time()
    while test.poll() is None:
        if app.poll() is not None:
            raise RuntimeError("E2E app exited")
        processes = snapshot()
        now = time.time()
        tree = {app.pid}
        tree.update(
            pid
            for pid, (_, _, _, name) in processes.items()
            if pid not in existing and name.startswith("com.apple.WebKit.")
        )
        while (
            children := {
                pid for pid, (parent, *_) in processes.items() if parent in tree
            }
            - tree
        ):
            tree.update(children)
        current = {pid: processes[pid] for pid in tree if pid in processes}
        delta = {
            pid: ms - previous.get(pid, (0, 0))[1]
            for pid, (_, ms, _, _) in current.items()
        }
        cpu = sum(delta.values())
        rss = sum(row[2] for row in current.values())
        engines = {
            pid for pid, row in current.items() if row[3] in ("tectonic", "latexmk")
        }
        biber = {pid for pid, row in current.items() if "biber" in row[3]}
        percent = cpu / (now - start) / 10
        if previous and percent > budget * 100:
            print(
                [(current[pid][3], ms) for pid, ms in delta.items() if ms], flush=True
            )
            raise RuntimeError(f"CPU budget exceeded: {percent:.0f}% > {budget * 100}%")
        tool_cpu = sum(delta[pid] for pid in engines | biber)
        samples.append((round(now * 1000), cpu, percent, rss, engines, biber, tool_cpu))
        previous, start = current, now
        time.sleep(0.05)
    if test.returncode:
        raise RuntimeError("native test failed")
    return samples


def report(folder, samples):
    with (folder / "samples.csv").open("w") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(
            "size round case visibility requestMs spawnMs texMs engineMs prepareMs firstTexMs bibMs rerunMs pdfMs finishMs readyMs appliedMs canvasMs interactiveMs endMs editMs cpuMs toolCpuMs avgPct peakPct rssMiB requests starts passes bibtex biber pdfReads bytes pages checkpoint totalPdfBytes distinctOutputs loads auxReads indexRuns publications".split()
        )
        for line in (folder / "rows.jsonl").read_text().splitlines():
            row = json.loads(line)
            trigger = row["trigger"]
            ticks = [s for s in samples if row["start"] <= s[0] <= row["end"]]
            engine = [s for s in ticks if s[4] and s[0] >= row["request"]]
            if not engine or not row["pages"] or row["end"] < row["interactive"]:
                raise RuntimeError("incomplete compiler or preview sample")
            phases = row["phases"]
            marks = [
                row["request"],
                *(phases.get(key) for key in ("tex", "bib", "rerun", "pdf", "write")),
                row["read"],
            ]
            cpu = sum(s[1] for s in ticks)
            writer.writerow(
                [
                    row["size"],
                    row["round"],
                    row["scenario"],
                    row["visibility"],
                    row["request"] - trigger,
                    engine[0][0] - trigger,
                    engine[-1][0] - engine[0][0],
                    row["engineMs"],
                    *(
                        b - a if a is not None and b is not None else None
                        for a, b in zip(marks, marks[1:])
                    ),
                    *(
                        row[key] - trigger
                        for key in ("read", "applied", "visible", "interactive", "end")
                    ),
                    row["editMs"],
                    cpu,
                    sum(s[6] for s in ticks),
                    round(cpu * 100 / (row["end"] - row["start"])),
                    round(max(s[2] for s in ticks)),
                    round(max(s[3] for s in ticks) / 1024),
                    row["calls"]["compile_project"],
                    len(set.union(*(s[4] for s in ticks))),
                    row["passes"],
                    row["bibtex"],
                    len(set.union(*(s[5] for s in ticks))),
                    row["calls"]["read_compiled_pdf"],
                    row["bytes"],
                    row["pages"],
                    row["publication"],
                    row["pdfBytes"],
                    len(set(row["outputs"])),
                    row["loads"],
                    row["calls"].get("read_build_artifact", 0),
                    row["indexRuns"],
                    len(row["outcomes"]),
                ]
            )


def main():
    contents = Path(sys.argv[1]).resolve() / "Contents"
    info = plistlib.loads((contents / "Info.plist").read_bytes())
    if info["CFBundleIdentifier"] != "io.github.allenyolk.simpleafy.e2e":
        sys.exit("Expected an isolated E2E app")
    folder = Path(tempfile.mkdtemp(prefix="compile-", dir="/tmp"))
    print(folder, flush=True)
    (folder / "config.json").write_text('{"checkpoints_enabled":true,"ui_locale":"en"}')
    budget = min(
        4, max(1, int(subprocess.check_output(["sysctl", "-n", "hw.physicalcpu"])) // 2)
    )
    env = dict(
        os.environ,
        SIMPLEAFY_DATA_DIR=str(folder),
        SIMPLEAFY_E2E_PRODUCTION="1",
        TAURI_PLAYWRIGHT_SOCKET=str(folder / "bridge.sock"),
        COMPILE_SAMPLES=str(folder / "rows.jsonl"),
        SIMPLEAFY_E2E_BOOT_LOCALSTORAGE=json.dumps(
            {
                "simpleafy.tours": json.dumps(
                    {
                        "state": {"enabled": False, "tours": {}, "schemaVersion": 1},
                        "version": 1,
                    }
                ),
                "simpleafy:compile:mode": "normal",
                "simpleafy:compile:auto": "0",
                "simpleafy.locale": "en",
                "simpleafy.harper": "0",
                "simpleafy.spellcheck": "0",
                "simpleafy.openInTree": "0",
            }
        ),
    )
    for key in ("RAYON_NUM_THREADS", "TOKIO_WORKER_THREADS", "GOMAXPROCS"):
        env[key] = "1"
    existing = snapshot()
    with (folder / "native.log").open("w") as log:
        app = subprocess.Popen(
            ["nice", "-n", "10", contents / "MacOS" / info["CFBundleExecutable"]],
            env=env,
            stdout=log,
            stderr=log,
        )
        try:
            test = subprocess.Popen(
                ["pnpm", "test:e2e", "performance/compile.spec.ts", "--max-failures=1"],
                env=env,
                start_new_session=True,
            )
            try:
                samples = sample(app, existing, test, budget)
            finally:
                if test.poll() is None:
                    os.killpg(test.pid, 15)
                    test.wait(timeout=10)
        finally:
            app.terminate()
            app.wait(timeout=10)
    report(folder, samples)
    if env.get("COMPILE_POST_ONLY") == "1":
        return
    pair = json.loads((folder / "rows.jsonl.pair").read_text())
    ticks = [s for s in samples if pair["start"] <= s[0] <= pair["end"]]
    starts = len(set.union(*(s[4] for s in ticks)))
    if starts != 2 or max(len(s[4]) for s in ticks) != 1:
        raise RuntimeError("expected two serial compilers across windows")
    cpu = sum(s[1] for s in ticks)
    elapsed = pair["end"] - pair["start"]
    print(
        f"Two windows: {elapsed} ms, {starts} starts, {cpu} CPU ms, "
        f"{cpu * 100 / elapsed:.0f}% average, {max(s[2] for s in ticks):.0f}% peak, "
        f"{max(s[3] for s in ticks) / 1024:.0f} MiB peak"
    )


if __name__ == "__main__":
    main()
