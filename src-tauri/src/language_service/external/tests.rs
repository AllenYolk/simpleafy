use super::simulated::{configure, fake_server, texlab, write_fake_server};
use super::*;

fn version(value: &str) -> ToolchainVersion {
    ToolchainVersion::parse(value).unwrap()
}

fn refused(kind: LanguageServiceKind, value: impl Into<OsString>) -> String {
    let _configured = configure(kind, value);
    configured(kind).unwrap().unwrap_err()
}

#[test]
fn a_bad_setting_fails_instead_of_falling_back_to_a_download() {
    let directory = tempfile::tempdir().unwrap();
    let missing = directory.path().join("texlab-private-name");
    let cases = [
        (OsString::new(), "set but empty"),
        (OsString::from("bin/texlab"), "full path"),
        (missing.clone().into_os_string(), "doesn't exist"),
        (directory.path().as_os_str().to_owned(), "a folder"),
    ];
    for (value, expected) in cases {
        let _configured = configure(LanguageServiceKind::TexLab, value.clone());
        assert!(configured(LanguageServiceKind::TexLab).is_some());
        let message = configured(LanguageServiceKind::TexLab)
            .unwrap()
            .unwrap_err();
        assert!(message.contains("SIMPLEAFY_TEXLAB"), "{value:?}: {message}");
        assert!(message.contains(expected), "{value:?}: {message}");
        assert!(!message.contains("texlab-private-name"), "{message}");
    }
}

#[cfg(unix)]
#[test]
fn a_file_without_the_executable_bit_is_refused() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("texlab");
    std::fs::write(&path, "#!/bin/sh\necho texlab 5.26.0\n").unwrap();
    let message = refused(LanguageServiceKind::TexLab, path);
    assert!(message.contains("isn't executable"), "{message}");
}

#[test]
fn the_version_comes_from_the_program_itself() {
    let server = texlab("5.27.1");
    let _configured = configure(LanguageServiceKind::TexLab, &server.path);
    let resolved = configured(LanguageServiceKind::TexLab).unwrap().unwrap();
    assert_eq!(resolved.version, version("5.27.1"));
    assert_eq!(resolved.executable, server.path);
}

#[test]
fn a_program_that_is_not_the_server_is_refused() {
    let other = fake_server("texlab", "echo 'git 2.45.0'", "echo git 2.45.0", "");
    let message = refused(LanguageServiceKind::TexLab, &other.path);
    assert!(
        message.contains("didn't report a TexLab version"),
        "{message}"
    );

    let failing = fake_server(
        "texlab",
        "echo 'texlab 5.26.0'; exit 3",
        "echo texlab 5.26.0& exit /b 3",
        "",
    );
    let message = refused(LanguageServiceKind::TexLab, &failing.path);
    assert!(message.contains("`texlab --version` failed"), "{message}");
}

fn probes(server: &super::simulated::FakeServer) -> usize {
    std::fs::read_to_string(server.path.with_file_name("probes"))
        .map(|text| text.lines().count())
        .unwrap_or(0)
}

#[test]
fn a_failed_probe_is_not_repeated_until_the_program_changes() {
    let server = fake_server(
        "texlab",
        "echo x >> \"$(dirname \"$0\")/probes\"; exit 3",
        "echo x>>\"%~dp0probes\"& exit /b 3",
        "",
    );
    let _configured = configure(LanguageServiceKind::TexLab, &server.path);
    for _ in 0..3 {
        assert!(configured(LanguageServiceKind::TexLab).unwrap().is_err());
    }
    assert_eq!(probes(&server), 1);

    write_fake_server(
        &server.path,
        "echo x >> \"$(dirname \"$0\")/probes\"; echo 'texlab 5.26.1'",
        "echo x>>\"%~dp0probes\"& echo texlab 5.26.1",
        "",
    );
    assert_eq!(
        configured(LanguageServiceKind::TexLab)
            .unwrap()
            .unwrap()
            .version,
        version("5.26.1")
    );
    assert_eq!(probes(&server), 2);
}

#[test]
fn a_hanging_probe_gives_up_and_is_not_retried_at_once() {
    let server = fake_server(
        "texlab",
        "echo x >> \"$(dirname \"$0\")/probes\"; sleep 30",
        "echo x>>\"%~dp0probes\"& ping -n 30 127.0.0.1 >nul",
        "",
    );
    let timeout = std::time::Duration::from_secs(2);
    let message = resolve(
        LanguageServiceKind::TexLab,
        server.path.as_os_str(),
        timeout,
    )
    .unwrap_err();
    assert!(
        message.contains("`texlab --version` didn't finish within 2 seconds"),
        "{message}"
    );
    assert_eq!(
        resolve(
            LanguageServiceKind::TexLab,
            server.path.as_os_str(),
            timeout
        )
        .unwrap_err(),
        message
    );
    assert_eq!(probes(&server), 1);
}

#[cfg(unix)]
#[test]
fn a_program_other_accounts_can_replace_is_refused() {
    use std::os::unix::fs::PermissionsExt;
    let server = texlab("5.26.0");
    let folder = server.path.parent().unwrap().to_path_buf();
    let mode = |path: &std::path::Path, mode: u32| {
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
    };

    mode(&server.path, 0o777);
    let message = refused(LanguageServiceKind::TexLab, &server.path);
    assert!(
        message.contains("other accounts on this computer can change"),
        "{message}"
    );
    mode(&server.path, 0o755);

    mode(&folder, 0o777);
    let message = refused(LanguageServiceKind::TexLab, &server.path);
    assert!(
        message.contains("other accounts on this computer can change"),
        "{message}"
    );

    mode(&folder, 0o1777);
    let _configured = configure(LanguageServiceKind::TexLab, &server.path);
    assert!(configured(LanguageServiceKind::TexLab).unwrap().is_ok());
    mode(&folder, 0o700);
}

#[test]
fn an_interpreter_is_not_a_language_server() {
    let python = fake_server("python3", "echo 'texlab 5.26.0'", "echo texlab 5.26.0", "");
    let message = refused(LanguageServiceKind::TexLab, &python.path);
    assert!(message.contains("interpreter"), "{message}");
}

#[test]
fn an_oversized_version_is_refused() {
    let long = "x".repeat(200);
    let server = fake_server(
        "texlab",
        &format!("echo 'texlab 5.26.0-{long}'"),
        &format!("echo texlab 5.26.0-{long}"),
        "",
    );
    let message = refused(LanguageServiceKind::TexLab, &server.path);
    assert!(
        message.contains("didn't report a TexLab version"),
        "{message}"
    );
}

#[cfg(windows)]
#[test]
fn a_network_path_is_refused_before_it_is_opened() {
    let message = refused(LanguageServiceKind::TexLab, r"\\server\share\texlab.exe");
    assert!(message.contains("network location"), "{message}");
}
