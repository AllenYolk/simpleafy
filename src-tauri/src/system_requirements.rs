//! The systems Simpleafy runs on, and the message an unsupported one gets
//! instead of a system-level error.
//!
//! The app is built for Apple silicon only (ADR-0002), so an Intel build or a
//! Mac older than the minimum below is refused before any window opens.

use tauri_plugin_os::Version;

/// The oldest macOS Simpleafy runs on. Apple silicon shipped with macOS 11, and
/// the app is built for arm64 only. `bundle.macOS.minimumSystemVersion` in
/// `tauri.conf.json` states the same version.
const MINIMUM_MACOS: (u64, u64) = (11, 0);

const SUPPORTED_ARCH: &str = "aarch64";

/// The title of the alert an unsupported system gets.
#[cfg(target_os = "macos")]
const ALERT_TITLE: &str = "Simpleafy cannot start";

/// Why this system cannot run Simpleafy, or `None` when it can. An unknown
/// macOS version never blocks the launch.
fn unsupported_reason(arch: &str, version: &Version) -> Option<String> {
    let mut reasons = Vec::new();
    if arch != SUPPORTED_ARCH {
        reasons.push(format!(
            "Simpleafy runs on Macs with Apple silicon only. This copy is built for {arch}."
        ));
    }
    let running = match version {
        Version::Semantic(major, minor, _) => Some((*major, *minor)),
        _ => None,
    };
    if let Some((major, minor)) = running.filter(|running| *running < MINIMUM_MACOS) {
        let (minimum_major, minimum_minor) = MINIMUM_MACOS;
        reasons.push(format!(
            "Simpleafy needs macOS {minimum_major}.{minimum_minor} or later. This Mac runs macOS {major}.{minor}."
        ));
    }
    (!reasons.is_empty()).then(|| reasons.join(" "))
}

/// Quotes `text` as an AppleScript string literal.
fn apple_script_string(text: &str) -> String {
    let escaped = text
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace(['\n', '\r'], " ");
    format!("\"{escaped}\"")
}

/// Stops the launch with an alert when this system cannot run Simpleafy.
#[cfg(target_os = "macos")]
pub(crate) fn enforce() {
    let Some(reason) = unsupported_reason(std::env::consts::ARCH, &tauri_plugin_os::version())
    else {
        return;
    };
    eprintln!("{ALERT_TITLE}: {reason}");
    let script = format!(
        "display alert {} message {} buttons {{\"OK\"}}",
        apple_script_string(ALERT_TITLE),
        apple_script_string(&reason),
    );
    let _ = std::process::Command::new("/usr/bin/osascript")
        .arg("-e")
        .arg(script)
        .status();
    std::process::exit(1);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_apple_silicon_mac_from_the_minimum_onwards_is_supported() {
        assert_eq!(
            unsupported_reason("aarch64", &Version::Semantic(11, 0, 0)),
            None
        );
        assert_eq!(
            unsupported_reason("aarch64", &Version::Semantic(15, 6, 1)),
            None
        );
        assert_eq!(
            unsupported_reason("aarch64", &Version::Semantic(26, 1, 0)),
            None
        );
    }

    #[test]
    fn an_older_macos_is_named_with_the_version_it_runs() {
        let reason = unsupported_reason("aarch64", &Version::Semantic(10, 15, 7)).unwrap();
        assert_eq!(
            reason,
            "Simpleafy needs macOS 11.0 or later. This Mac runs macOS 10.15."
        );
    }

    #[test]
    fn a_copy_built_for_another_architecture_is_named() {
        let reason = unsupported_reason("x86_64", &Version::Semantic(15, 6, 1)).unwrap();
        assert_eq!(
            reason,
            "Simpleafy runs on Macs with Apple silicon only. This copy is built for x86_64."
        );
    }

    #[test]
    fn both_reasons_are_reported_together() {
        let reason = unsupported_reason("x86_64", &Version::Semantic(10, 15, 7)).unwrap();
        assert!(reason.contains("Apple silicon only"));
        assert!(reason.contains("macOS 11.0 or later"));
    }

    #[test]
    fn an_unknown_macos_version_never_blocks_the_launch() {
        assert_eq!(unsupported_reason("aarch64", &Version::Unknown), None);
        assert_eq!(
            unsupported_reason("aarch64", &Version::Custom("unknown".into())),
            None
        );
        assert_eq!(unsupported_reason("aarch64", &Version::Rolling(None)), None);
    }

    #[test]
    fn apple_script_strings_escape_quotes_backslashes_and_line_breaks() {
        assert_eq!(apple_script_string("plain"), "\"plain\"");
        assert_eq!(
            apple_script_string("say \"hi\" \\ now\nagain"),
            "\"say \\\"hi\\\" \\\\ now again\""
        );
    }
}
