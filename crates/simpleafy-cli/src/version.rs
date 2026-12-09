use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::Serialize;
use simpleafy_core::process_probe::{probe_output, PROBE_TIMEOUT};

use crate::native::BuildTools;

pub const APP_VERSION: &str = env!("SIMPLEAFY_APP_VERSION");

pub const COMMIT: Option<&str> = match option_env!("SIMPLEAFY_COMMIT") {
    Some(commit) if !commit.is_empty() => Some(commit),
    _ => None,
};

pub const VERSION_LINE: &str = concat!(
    env!("SIMPLEAFY_APP_VERSION"),
    " (",
    env!("SIMPLEAFY_COMMIT_LABEL"),
    ")"
);

pub const TARGET: &str = env!("SIMPLEAFY_BUILD_TARGET");

const VERSION_OUTPUT_BYTES: u64 = 64 * 1024;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ToolReport {
    pub path: PathBuf,
    pub version: Option<String>,
    pub source: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supported: Option<bool>,
}

fn first_line_word_after(text: &str, marker: &str) -> Option<String> {
    text.lines().find_map(|line| {
        let index = line.find(marker)?;
        line[index + marker.len()..]
            .split_whitespace()
            .next()
            .map(str::to_owned)
    })
}

/// `Tectonic 0.15.0` → `0.15.0`.
pub(crate) fn tectonic_version(output: &str) -> Option<String> {
    let line = output.lines().next()?;
    let mut words = line.split_whitespace();
    words
        .next()
        .filter(|word| word.eq_ignore_ascii_case("tectonic"))?;
    words.next().map(str::to_owned)
}

/// `Latexmk, John Collins, 7 Jan. 2025. Version 4.86a` → `4.86a`.
pub(crate) fn latexmk_version(output: &str) -> Option<String> {
    first_line_word_after(output, "Version ")
}

fn probe_text(path: &std::path::Path, args: &[&str]) -> Option<String> {
    let output = probe_output(path, args, PROBE_TIMEOUT, VERSION_OUTPUT_BYTES)?;
    output
        .success
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

pub(crate) fn engine_reports(tools: &BuildTools) -> BTreeMap<&'static str, Option<ToolReport>> {
    let source = |name: &str| tools.sources.get(name).copied().unwrap_or("path");
    std::thread::scope(|scope| {
        let tectonic = tools.tectonic.clone().map(|path| {
            scope.spawn(move || {
                let version = probe_text(&path, &["--version"])
                    .as_deref()
                    .and_then(tectonic_version);
                (path, version)
            })
        });
        let latexmk = tools.latexmk.clone().map(|path| {
            scope.spawn(move || {
                let version = probe_text(&path, &["-v"])
                    .as_deref()
                    .and_then(latexmk_version);
                (path, version)
            })
        });
        let mut reports = BTreeMap::new();
        reports.insert(
            "tectonic",
            tectonic
                .and_then(|handle| handle.join().ok())
                .map(|(path, version)| ToolReport {
                    path,
                    version,
                    source: source("tectonic"),
                    supported: None,
                }),
        );
        reports.insert(
            "latexmk",
            latexmk
                .and_then(|handle| handle.join().ok())
                .map(|(path, version)| ToolReport {
                    path,
                    version,
                    source: source("latexmk"),
                    supported: None,
                }),
        );
        reports
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_cli_reports_the_app_version() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../../src-tauri/tauri.conf.json")).unwrap();
        assert_eq!(APP_VERSION, config["version"].as_str().unwrap());
    }

    #[test]
    fn version_line_names_the_commit_or_dev() {
        assert!(VERSION_LINE.starts_with(APP_VERSION));
        assert!(VERSION_LINE.ends_with(')'));
        match COMMIT {
            Some(commit) => assert!(VERSION_LINE.contains(commit)),
            None => assert!(VERSION_LINE.contains("(dev)")),
        }
    }

    #[test]
    fn engine_versions_are_read_from_their_banners() {
        assert_eq!(
            tectonic_version("Tectonic 0.15.0\n").as_deref(),
            Some("0.15.0")
        );
        assert_eq!(tectonic_version("something else"), None);
        assert_eq!(
            latexmk_version("Latexmk, John Collins, 7 Jan. 2025. Version 4.86a\n").as_deref(),
            Some("4.86a")
        );
    }
}
