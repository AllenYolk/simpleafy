#[cfg(windows)]
use std::ffi::OsString;
use std::path::{Path, PathBuf};

#[cfg(windows)]
const REGISTRY_KEY: &str = r"Software\Simpleafy\Simpleafy";

#[cfg(windows)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Hive {
    CurrentUser,
    LocalMachine,
}

pub(crate) fn is_this_command(candidate: &Path, own: Option<&Path>) -> bool {
    own.is_some_and(|own| {
        candidate
            .canonicalize()
            .is_ok_and(|resolved| resolved == own)
    })
}

#[cfg(windows)]
fn windows_dirs(
    registry: impl Fn(Hive, Option<&str>) -> Option<OsString>,
    local_app_data: Option<PathBuf>,
    program_files: Option<PathBuf>,
) -> Vec<PathBuf> {
    let mut directories = Vec::new();
    for hive in [Hive::CurrentUser, Hive::LocalMachine] {
        for value in [None, Some("InstallDir")] {
            directories.extend(
                registry(hive, value)
                    .and_then(|directory| unquoted(&directory))
                    .map(PathBuf::from),
            );
        }
    }
    directories.extend(local_app_data.map(|directory| directory.join("Simpleafy")));
    directories.extend(program_files.map(|directory| directory.join("Simpleafy")));
    unique(directories)
}

pub(crate) fn windows_install_dirs() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        windows_dirs(
            registry_value,
            std::env::var_os("LOCALAPPDATA").map(PathBuf::from),
            std::env::var_os("ProgramFiles").map(PathBuf::from),
        )
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

#[cfg(windows)]
fn unquoted(value: &std::ffi::OsStr) -> Option<OsString> {
    let text = value.to_str()?.trim();
    let text = text
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
        .unwrap_or(text);
    (!text.is_empty()).then(|| OsString::from(text))
}

#[cfg(windows)]
fn unique(candidates: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut seen = Vec::with_capacity(candidates.len());
    for candidate in candidates {
        if !seen.contains(&candidate) {
            seen.push(candidate);
        }
    }
    seen
}

#[cfg(windows)]
fn registry_value(hive: Hive, value: Option<&str>) -> Option<OsString> {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ,
    };
    let root = match hive {
        Hive::CurrentUser => HKEY_CURRENT_USER,
        Hive::LocalMachine => HKEY_LOCAL_MACHINE,
    };
    let wide = |text: &str| -> Vec<u16> {
        std::ffi::OsStr::new(text)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    };
    let key = wide(REGISTRY_KEY);
    let name = value.map(wide);
    let name_pointer = name.as_ref().map_or(std::ptr::null(), |name| name.as_ptr());
    let mut size: u32 = 0;
    let status = unsafe {
        RegGetValueW(
            root,
            key.as_ptr(),
            name_pointer,
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut size,
        )
    };
    if status != ERROR_SUCCESS || size < 2 {
        return None;
    }
    let mut buffer = vec![0u16; (size as usize).div_ceil(2)];
    let status = unsafe {
        RegGetValueW(
            root,
            key.as_ptr(),
            name_pointer,
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buffer.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if status != ERROR_SUCCESS {
        return None;
    }
    let length = buffer
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(buffer.len());
    Some(OsString::from_wide(&buffer[..length]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn the_linux_app_binary_matches_the_bundle_configuration() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let linux: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(root.join("src-tauri/tauri.linux.conf.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(linux["mainBinaryName"], "simpleafy-desktop");
        for package in ["deb", "rpm"] {
            assert_eq!(
                linux["bundle"]["linux"][package]["files"]["/usr/bin/simpleafy"],
                "./linux/simpleafy",
                "{package} packages keep /usr/bin/simpleafy working after the rename"
            );
        }
        let base: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(root.join("src-tauri/tauri.conf.json")).unwrap(),
        )
        .unwrap();
        assert!(
            base.get("mainBinaryName").is_none(),
            "macOS and Windows keep the binary name Cargo gives them"
        );
        assert_eq!(base["identifier"], "io.github.allenyolk.simpleafy");
        assert_eq!(base["productName"], "Simpleafy");
        assert_eq!(base["bundle"]["publisher"], "Simpleafy");
    }

    #[cfg(unix)]
    #[test]
    fn the_packaged_simpleafy_opens_the_app_bare_and_runs_the_command_otherwise() {
        use std::os::unix::fs::PermissionsExt;
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let shim = root.join("src-tauri/linux/simpleafy");
        let mode = std::fs::metadata(&shim).unwrap().permissions().mode();
        assert_eq!(
            mode & 0o111,
            0o111,
            "the packaged command must be executable"
        );
        let staged = TempDir::new().unwrap();
        let bin = staged.path().join("usr-bin");
        std::fs::create_dir(&bin).unwrap();
        let record = staged.path().join("record.txt");
        for (name, label) in [("simpleafy-desktop", "app"), ("simpleafy-cli", "command")] {
            let program = bin.join(name);
            std::fs::write(
                &program,
                format!(
                    "#!/bin/sh\nprintf '%s\\n' {label} \"$@\" > '{}'\n",
                    record.display()
                ),
            )
            .unwrap();
            std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let text = std::fs::read_to_string(&shim)
            .unwrap()
            .replace("/usr/bin/", &format!("{}/", bin.display()));
        let staged_shim = bin.join("simpleafy");
        std::fs::write(&staged_shim, text).unwrap();
        std::fs::set_permissions(&staged_shim, std::fs::Permissions::from_mode(0o755)).unwrap();

        let run = |arguments: &[&str]| -> Vec<String> {
            let _ = std::fs::remove_file(&record);
            let status = std::process::Command::new(&staged_shim)
                .args(arguments)
                .status()
                .unwrap();
            assert!(status.success(), "{arguments:?}");
            std::fs::read_to_string(&record)
                .unwrap()
                .lines()
                .map(str::to_string)
                .collect()
        };
        assert_eq!(run(&[]), vec!["app"]);
        assert_eq!(run(&["."]), vec!["command", "."]);
        assert_eq!(
            run(&["--json", "open", "my thesis/論文"]),
            vec!["command", "--json", "open", "my thesis/論文"]
        );
        assert_eq!(run(&[""]), vec!["command", ""]);
    }

    #[test]
    fn no_script_or_workflow_still_launches_the_app_as_usr_bin_simpleafy() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let mut stale = Vec::new();
        let mut pending = vec![
            root.join(".github"),
            root.join("scripts"),
            root.join("e2e"),
            root.join("src-tauri/tauri.conf.json"),
            root.join("src-tauri/tauri.linux.conf.json"),
            root.join("src-tauri/tauri.e2e.conf.json"),
        ];
        while let Some(path) = pending.pop() {
            if path.is_dir() {
                for entry in std::fs::read_dir(&path).unwrap() {
                    let entry = entry.unwrap().path();
                    if entry.file_name().is_some_and(|name| name != "node_modules") {
                        pending.push(entry);
                    }
                }
                continue;
            }
            let fixture = path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.contains(".test."));
            let Ok(text) = std::fs::read_to_string(&path) else {
                continue;
            };
            if fixture {
                continue;
            }
            for (index, _) in text.match_indices("/usr/bin/simpleafy") {
                let rest = &text[index + "/usr/bin/simpleafy".len()..];
                let packaged = rest.starts_with("\":");
                let next = rest.chars().next();
                if !packaged && !next.is_some_and(|next| next == '-' || next.is_alphanumeric()) {
                    stale.push(path.display().to_string());
                }
            }
        }
        assert!(stale.is_empty(), "stale GUI paths in {stale:?}");
    }
}
