#[path = "support/compiler.rs"]
mod compiler;
#[cfg(unix)]
#[path = "support/exits.rs"]
mod exits;
#[path = "support/running.rs"]
mod running;
#[path = "support/rust_fixture.rs"]
mod rust_fixture;

use serde_json::Value;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};
use std::time::Duration;
use tempfile::TempDir;

fn run(arguments: &[&str], current_directory: Option<&std::path::Path>) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_simpleafy"));
    command.args(arguments);
    if let Some(directory) = current_directory {
        command.current_dir(directory);
    }
    command.output().unwrap()
}

fn json(output: &Output) -> Value {
    serde_json::from_slice(&output.stdout).unwrap_or_else(|error| {
        panic!(
            "simpleafy printed no JSON ({error})\nstdout: {}\nstderr: {}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        )
    })
}

fn compiler_fixture(directory: &TempDir) -> PathBuf {
    compiler::compiler_fixture(directory.path(), false)
}

fn stderr(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).into_owned()
}

/// The subcommands `simpleafy --help` lists.
fn listed_commands(help: &str) -> Vec<String> {
    let section = help
        .split("Commands:\n")
        .nth(1)
        .and_then(|rest| rest.split("\n\n").next())
        .unwrap_or_default();
    section
        .lines()
        .filter_map(|line| {
            let name = line.strip_prefix("  ")?;
            if name.is_empty() || name.starts_with(' ') {
                return None;
            }
            Some(
                name.split_whitespace()
                    .next()
                    .unwrap_or_default()
                    .to_string(),
            )
        })
        .collect()
}

/// A project folder with a main document, the way the app writes one.
fn project(directory: &std::path::Path) {
    simpleafy_core::Workspace::init(directory, Default::default()).unwrap();
}

#[test]
fn the_cli_lists_the_supported_commands() {
    let output = run(&["--help"], None);
    assert!(output.status.success());
    let help = String::from_utf8(output.stdout).unwrap();
    let mut commands = listed_commands(&help);
    commands.sort();
    assert_eq!(
        commands,
        ["check", "compile", "lint", "mcp", "verify-bib"],
        "{help}"
    );
}

#[test]
fn a_removed_command_is_a_usage_error() {
    for command in [
        "build",
        "watch",
        "open",
        "init",
        "clean",
        "project",
        "context",
        "log",
        "doctor",
        "new",
        "templates",
        "typst",
        "checkpoint",
        "config",
        "projects",
        "skills",
        "cite",
        "literature",
        "bib",
        "export",
        "convert",
        "stats",
        "synctex",
        "agent",
        "ask",
        "version",
        "help",
        "completions",
        "man",
        "daemon",
        "install",
        "server",
        "remote",
        "auth",
    ] {
        let output = run(&[command], None);
        assert_eq!(output.status.code(), Some(2), "{command}");
        let message = stderr(&output);
        assert!(
            message.contains("unrecognized subcommand"),
            "{command}: {message}"
        );
    }
}

#[test]
fn compile_builds_the_project_with_the_project_engine() {
    let tools = TempDir::new().unwrap();
    let compiler = compiler_fixture(&tools);
    let data = TempDir::new().unwrap();
    let project_dir = TempDir::new().unwrap();
    project(project_dir.path());
    let cli = tools
        .path()
        .join(simpleafy_core::sidecar::exe_name("simpleafy"));
    std::fs::copy(env!("CARGO_BIN_EXE_simpleafy"), &cli).unwrap();
    std::fs::copy(
        &compiler,
        tools
            .path()
            .join(simpleafy_core::sidecar::exe_name("tectonic")),
    )
    .unwrap();
    let app = tools.path().join("simpleafy-desktop");
    std::fs::write(&app, b"test app").unwrap();
    let compile = || {
        Command::new(&cli)
            .args(["--json", "compile"])
            .current_dir(project_dir.path())
            .env("PATH", "")
            .env("SIMPLEAFY_DATA_DIR", data.path())
            .env("SIMPLEAFY_APP", &app)
            .output()
            .unwrap()
    };
    let output = compile();
    let value = json(&output);
    assert_eq!(value["ok"], true);
    assert_eq!(value["command"], "compile");
    std::fs::write(project_dir.path().join("Tectonic.toml"), "[doc]\nname='Paper'\nbundle='local.ttb'\n[[output]]\nname='paper'\ntype='pdf'\ninputs='index.tex'\n").unwrap();
    let v2 = json(&compile());
    assert_eq!(v2["ok"], true, "{v2}");
    assert!(v2["build"]["log"]
        .as_str()
        .unwrap()
        .contains("fixture-ok:v2"));
    let manifest_path = project_dir.path().join("project.json");
    let mut manifest: Value =
        serde_json::from_slice(&std::fs::read(&manifest_path).unwrap()).unwrap();
    manifest["tectonic_mode"] = "v1".into();
    std::fs::write(manifest_path, serde_json::to_vec(&manifest).unwrap()).unwrap();
    let v1 = json(&compile());
    assert_eq!(v1["ok"], true, "{v1}");
    assert!(!v1["build"]["log"]
        .as_str()
        .unwrap()
        .contains("fixture-ok:v2"));
}

#[test]
fn check_and_lint_run_on_a_project() {
    let project_dir = TempDir::new().unwrap();
    project(project_dir.path());
    for arguments in [
        vec!["--json", "check", "--no-build-output"],
        vec!["--json", "lint"],
    ] {
        let output = run(&arguments, Some(project_dir.path()));
        let value = json(&output);
        assert_eq!(value["command"], arguments[1], "{arguments:?}");
        assert!(value["ok"].is_boolean(), "{arguments:?}: {value}");
    }
}

#[cfg(unix)]
#[test]
fn a_headless_mcp_server_exits_on_sigterm_while_its_client_keeps_stdin_open() {
    let project_dir = TempDir::new().unwrap();
    let data = TempDir::new().unwrap();
    std::fs::write(project_dir.path().join("main.tex"), ARTICLE).unwrap();
    let mut server = running::Running::start(
        Command::new(env!("CARGO_BIN_EXE_simpleafy"))
            .args(["mcp", "--bridge", "never"])
            .current_dir(project_dir.path())
            .env("SIMPLEAFY_DATA_DIR", data.path())
            .stdin(Stdio::piped())
            .stderr(Stdio::null()),
    );
    {
        use std::io::Write;
        let stdin = server.process.stdin.as_mut().unwrap();
        writeln!(stdin, r#"{{"jsonrpc":"2.0","id":1,"method":"ping"}}"#).unwrap();
        stdin.flush().unwrap();
    }
    let line = server
        .lines
        .recv_timeout(Duration::from_secs(60))
        .expect("the server never answered the ping");
    assert!(line.contains("\"id\":1"), "{line}");
    // SAFETY: signals the child this test started.
    unsafe { libc::kill(server.process.id() as i32, libc::SIGTERM) };
    assert_eq!(
        exits::exit_within(&mut server.process, Duration::from_secs(20)).code(),
        Some(0)
    );
}

const ARTICLE: &str = "\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}\n";
