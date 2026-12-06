#[path = "support/compiler.rs"]
mod compiler;
#[cfg(unix)]
#[path = "support/exits.rs"]
mod exits;
#[cfg(unix)]
#[path = "support/hangup.rs"]
mod hangup;
#[path = "support/running.rs"]
mod running;
#[path = "support/rust_fixture.rs"]
mod rust_fixture;

use serde_json::Value;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};
use tempfile::TempDir;

fn run(arguments: &[&str], current_directory: Option<&std::path::Path>) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_oleaflyc"));
    command.args(arguments);
    if let Some(directory) = current_directory {
        command.current_dir(directory);
    }
    command.output().unwrap()
}

fn json(output: &Output) -> Value {
    serde_json::from_slice(&output.stdout).unwrap()
}

fn compiler_fixture(directory: &TempDir) -> PathBuf {
    compiler::compiler_fixture(directory.path(), false)
}



#[test]
fn initializes_the_current_directory_and_reports_json() {
    let directory = TempDir::new().unwrap();
    let output = run(
        &["--json", "init", "--name", "Research"],
        Some(directory.path()),
    );
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let value = json(&output);
    assert_eq!(value["ok"], true);
    assert_eq!(value["project"]["name"], "Research");
    assert!(directory.path().join("project.json").is_file());
    assert!(directory.path().join("main.tex").is_file());
}




#[cfg(unix)]
fn launched(record: &std::path::Path) -> Vec<String> {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !record.exists() {
        assert!(Instant::now() < deadline, "the app was never launched");
        std::thread::sleep(Duration::from_millis(20));
    }
    std::fs::read_to_string(record)
        .unwrap()
        .lines()
        .map(str::to_string)
        .collect()
}

#[cfg(unix)]
#[test]
fn a_bare_dot_hands_the_current_folder_to_the_app() {
    let tools = TempDir::new().unwrap();
    let (app, record) = recording_app(tools.path());
    let root = TempDir::new().unwrap();
    let thesis = root.path().join("my thesis").join("論文");
    std::fs::create_dir_all(&thesis).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_oleaflyc"))
        .arg(".")
        .current_dir(&thesis)
        .env("OLEAFLY_APP", &app)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(output.stdout.is_empty(), "a successful open prints nothing");
    let canonical = thesis.canonicalize().unwrap();
    assert_eq!(
        launched(&record),
        vec!["--open-folder".to_string(), canonical.display().to_string()]
    );
}

#[cfg(unix)]
#[test]
fn open_without_a_path_opens_the_current_folder_and_reports_json() {
    let tools = TempDir::new().unwrap();
    let (app, record) = recording_app(tools.path());
    let root = TempDir::new().unwrap();
    std::fs::create_dir(root.path().join("build")).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_oleaflyc"))
        .args(["--json", "open"])
        .current_dir(root.path().join("build"))
        .env("OLEAFLY_APP", &app)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let canonical = root.path().join("build").canonicalize().unwrap();
    let value = json(&output);
    assert_eq!(value["ok"], true);
    assert_eq!(value["command"], "open");
    assert_eq!(value["folder"], canonical.display().to_string());
    assert_eq!(launched(&record)[1], canonical.display().to_string());
}

#[cfg(unix)]
#[test]
fn a_folder_named_like_a_command_opens_through_open_or_a_path() {
    let tools = TempDir::new().unwrap();
    let (app, record) = recording_app(tools.path());
    let root = TempDir::new().unwrap();
    std::fs::create_dir(root.path().join("build")).unwrap();
    let canonical = root.path().join("build").canonicalize().unwrap();
    for arguments in [vec!["open", "build"], vec!["./build"]] {
        let _ = std::fs::remove_file(&record);
        let output = Command::new(env!("CARGO_BIN_EXE_oleaflyc"))
            .args(&arguments)
            .current_dir(root.path())
            .env("OLEAFLY_APP", &app)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{arguments:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert_eq!(launched(&record)[1], canonical.display().to_string());
    }
}

#[test]
fn a_bare_folder_name_is_still_a_command_error_with_a_tip() {
    let root = TempDir::new().unwrap();
    std::fs::create_dir(root.path().join("thesis")).unwrap();
    let output = run(&["thesis"], Some(root.path()));
    assert_eq!(output.status.code(), Some(2));
    let stderr = String::from_utf8(output.stderr).unwrap();
    assert!(stderr.contains("unrecognized subcommand"), "{stderr}");
    assert!(stderr.contains("oleafly ./thesis"), "{stderr}");

    let output = run(&["nothing-here"], Some(root.path()));
    assert_eq!(output.status.code(), Some(2));
    let stderr = String::from_utf8(output.stderr).unwrap();
    assert!(!stderr.contains("oleafly ./"), "{stderr}");
}

#[test]
fn open_refuses_missing_folders_files_and_a_missing_app() {
    let root = TempDir::new().unwrap();
    std::fs::write(root.path().join("paper.tex"), ARTICLE).unwrap();

    let missing = run(&["open", "nowhere"], Some(root.path()));
    assert_eq!(missing.status.code(), Some(3));
    assert!(String::from_utf8_lossy(&missing.stderr).contains("nowhere"));

    let file = run(&["--json", "open", "paper.tex"], Some(root.path()));
    assert_eq!(file.status.code(), Some(3));
    let value = json(&file);
    assert_eq!(value["ok"], false);
    assert_eq!(value["command"], "open");
    assert_eq!(value["error"]["kind"], "invalid_input");

    let app = Command::new(env!("CARGO_BIN_EXE_oleaflyc"))
        .arg(".")
        .current_dir(root.path())
        .env("OLEAFLY_APP", root.path().join("Missing.app"))
        .output()
        .unwrap();
    assert_eq!(app.status.code(), Some(4));
    assert!(String::from_utf8_lossy(&app.stderr).contains("OLEAFLY_APP"));

    let itself = Command::new(env!("CARGO_BIN_EXE_oleaflyc"))
        .arg(".")
        .current_dir(root.path())
        .env("OLEAFLY_APP", env!("CARGO_BIN_EXE_oleaflyc"))
        .output()
        .unwrap();
    assert_eq!(itself.status.code(), Some(4));
    let stderr = String::from_utf8_lossy(&itself.stderr);
    assert!(stderr.contains("that's this command"), "{stderr}");
}

/// Copies an executable without this test process ever holding it open for
/// writing. On Linux, exec fails with "Text file busy" while any process has
/// the file open for writing, and a sibling test that forks during a
/// `std::fs::copy` keeps the copy's descriptor until its own exec. Here `cp`
/// holds the only writer, and it has exited before this returns.
#[cfg(unix)]
fn copy_executable(from: &std::path::Path, to: &std::path::Path) {
    let status = Command::new("cp").arg(from).arg(to).status().unwrap();
    assert!(
        status.success(),
        "cp {} {}: {status}",
        from.display(),
        to.display()
    );
}

/// Windows children inherit only handles marked inheritable, and Rust's files
/// are not, so a copy that has returned has no writer left.
#[cfg(not(unix))]
fn copy_executable(from: &std::path::Path, to: &std::path::Path) {
    std::fs::copy(from, to).unwrap();
}

#[cfg(unix)]
fn write_executable(path: &std::path::Path, contents: &str) {
    use std::io::Write as _;
    let mut writer = Command::new("sh")
        .args(["-c", "cat > \"$1\" && chmod 700 \"$1\"", "sh"])
        .arg(path)
        .stdin(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    writer
        .stdin
        .take()
        .unwrap()
        .write_all(contents.as_bytes())
        .unwrap();
    assert!(writer.wait().unwrap().success());
}


















fn stderr(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).into_owned()
}



#[test]
fn a_variant_for_another_engine_is_noted_and_ignored() {
    let tools = TempDir::new().unwrap();
    let compiler = compiler_fixture(&tools);
    let data = TempDir::new().unwrap();
    let project = TempDir::new().unwrap();
    assert!(run(&["init"], Some(project.path())).status.success());
    let output = build_with_tools(
        project.path(),
        data.path(),
        &[("OLEAFLY_TECTONIC", compiler.as_path())],
        &["build", "--variant", "review"],
    );
    assert!(output.status.success(), "{}", stderr(&output));
    assert!(stderr(&output).contains("warning: --variant is ignored for tectonic projects"));
}







#[cfg(unix)]
#[test]
fn a_headless_mcp_server_exits_on_sigterm_while_its_client_keeps_stdin_open() {
    let project = TempDir::new().unwrap();
    let data = TempDir::new().unwrap();
    std::fs::write(project.path().join("main.tex"), ARTICLE).unwrap();
    let mut server = running::Running::start(
        Command::new(env!("CARGO_BIN_EXE_oleaflyc"))
            .args(["mcp", "--bridge", "never"])
            .current_dir(project.path())
            .env("OLEAFLY_DATA_DIR", data.path())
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

#[cfg(unix)]
fn recording_app(directory: &std::path::Path) -> (PathBuf, PathBuf) {
    let app = directory.join("recording app");
    let record = directory.join("launched.txt");
    write_executable(
        &app,
        &format!(
            "#!/bin/sh\nprintf '%s\\n' \"$@\" > '{}.partial'\nmv '{}.partial' '{}'\n",
            record.display(),
            record.display(),
            record.display()
        ),
    );
    (app, record)
}

fn build_with_tools(
    project: &std::path::Path,
    data: &std::path::Path,
    tools: &[(&str, &std::path::Path)],
    arguments: &[&str],
) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_oleaflyc"));
    command
        .args(arguments)
        .current_dir(project)
        .env("PATH", "")
        .env("OLEAFLY_DATA_DIR", data);
    for (variable, path) in tools {
        command.env(variable, path);
    }
    command.output().unwrap()
}
