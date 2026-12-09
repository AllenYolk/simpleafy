use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::client::valid_project_id;
use crate::error::{OnlineError, OnlineErrorKind};
use crate::service::{DEFAULT_GIT_ORIGIN, DEFAULT_SERVER};

const MAX_FILES: usize = 5_000;
const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_FILE_BYTES: u64 = 50 * 1024 * 1024;
const IGNORED_NAMES: [&str; 5] = ["__macosx", ".ds_store", "thumbs.db", "desktop.ini", ".git"];

/// The tie between a local project and the online one it was imported from.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncLink {
    pub server: String,
    pub remote_id: String,
    pub linked_at: u64,
    pub auto: bool,
    #[serde(default)]
    pub last_sync_at: Option<u64>,
}

pub fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or_default()
}

/// The address a project is fetched from and pushed to.
pub fn remote_url(server: &str, remote_id: &str) -> Result<String, OnlineError> {
    if !valid_project_id(remote_id) {
        return Err(OnlineError::new(OnlineErrorKind::ProjectUnavailable));
    }
    #[cfg(any(test, feature = "test-support"))]
    if server.starts_with("file://") {
        return Ok(format!("{server}/{remote_id}"));
    }
    if server == DEFAULT_SERVER {
        return Ok(format!("{DEFAULT_GIT_ORIGIN}/{remote_id}"));
    }
    if !crate::session::is_secure_server(server) {
        return Err(OnlineError::new(OnlineErrorKind::InvalidServer).param("server", server));
    }
    Ok(format!("{server}/git/{remote_id}"))
}

/// The name of the flag that says a failed sync may have left files behind.
pub const FILES_MAY_HAVE_CHANGED: &str = "filesMayHaveChanged";

pub fn excluded(rel: &str) -> bool {
    if rel.eq_ignore_ascii_case("project.json") {
        return true;
    }
    let mut parts = rel.split('/');
    if parts
        .next()
        .is_some_and(|first| first.eq_ignore_ascii_case(".simpleafy"))
    {
        return true;
    }
    rel.split('/').any(|part| {
        IGNORED_NAMES.contains(&part.to_ascii_lowercase().as_str())
            || simpleafy_core::exclude::is_quietly_ignored_name(part)
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Scope {
    Library,
    Folder,
}

impl Scope {
    fn skips(self, project: &Path, rel: &str) -> bool {
        excluded(rel)
            || (self == Scope::Folder && kept_local(rel, |sibling| project.join(sibling).is_file()))
            || is_synced_pdf(project, rel)
    }
}

pub fn never_online(project: &Path, rel: &str) -> bool {
    Scope::Folder.skips(project, rel)
}

fn is_synced_pdf(project: &Path, rel: &str) -> bool {
    simpleafy_core::pdf_sync::is_target_name(rel)
        && simpleafy_core::pdf_sync::target_in_folder(project).is_some_and(|target| target == rel)
}

fn private_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    simpleafy_core::exclude::is_private_session_file(name)
        || lower.starts_with(".env")
        || lower == ".private"
        || [".pem", ".p12", ".pfx"]
            .iter()
            .any(|extension| lower.ends_with(extension))
        || (["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"]
            .iter()
            .any(|key| lower.starts_with(key))
            && !lower.ends_with(".pub"))
}

pub fn kept_local(rel: &str, has_sibling: impl Fn(&str) -> bool) -> bool {
    let mut parts: Vec<&str> = rel.split('/').collect();
    let Some(name) = parts.pop() else {
        return false;
    };
    let in_generated_folder = (1..=parts.len()).any(|end| {
        simpleafy_core::exclude::is_generated_folder(&parts[..end].join("/"), &has_sibling)
    });
    parts
        .iter()
        .any(|folder| simpleafy_core::exclude::is_linked_skipped_directory(folder))
        || in_generated_folder
        || private_name(name)
        || simpleafy_core::exclude::is_build_artifact(rel, has_sibling)
}

fn safe_relative(rel: &str) -> bool {
    !rel.is_empty()
        && !rel.starts_with('/')
        && !rel.contains('\\')
        && Path::new(rel)
            .components()
            .all(|component| matches!(component, Component::Normal(_)))
}

/// A name Windows cannot hold: reserved device names, `<>:"|?*`, control
/// characters, a trailing dot or space.
pub fn windows_invalid(rel: &str) -> bool {
    const RESERVED: [&str; 22] = [
        "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
        "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];
    rel.split('/').any(|part| {
        let stem = part
            .split('.')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase();
        part.ends_with('.')
            || part.ends_with(' ')
            || part.chars().any(|character| {
                matches!(character, '<' | '>' | ':' | '"' | '|' | '?' | '*') || character < ' '
            })
            || RESERVED.contains(&stem.as_str())
    })
}

pub fn check_remote_paths(paths: &[String]) -> Result<(), OnlineError> {
    check_remote_paths_on(paths, cfg!(windows))
}

pub fn check_remote_paths_on(paths: &[String], windows: bool) -> Result<(), OnlineError> {
    let mut seen: BTreeMap<String, &String> = BTreeMap::new();
    let mut clashes: BTreeSet<String> = BTreeSet::new();
    let mut invalid: BTreeSet<String> = BTreeSet::new();
    for path in paths {
        if !safe_relative(path) || (windows && windows_invalid(path)) {
            invalid.insert(path.clone());
            continue;
        }
        if let Some(other) = seen.insert(path.to_lowercase(), path) {
            clashes.insert(other.clone());
            clashes.insert(path.clone());
        }
    }
    if !clashes.is_empty() {
        return Err(OnlineError::new(OnlineErrorKind::SyncCaseClash).param(
            "files",
            clashes.into_iter().take(10).collect::<Vec<_>>().join(", "),
        ));
    }
    if !invalid.is_empty() {
        return Err(OnlineError::new(OnlineErrorKind::SyncInvalidNames).param(
            "files",
            invalid.into_iter().take(10).collect::<Vec<_>>().join(", "),
        ));
    }
    Ok(())
}

pub fn project_files(root: &Path) -> Result<BTreeMap<String, PathBuf>, OnlineError> {
    files_in(root, Scope::Library)
}

pub fn online_files(project: &Path) -> Result<BTreeMap<String, PathBuf>, OnlineError> {
    files_in(project, Scope::Folder)
}

fn files_in(root: &Path, scope: Scope) -> Result<BTreeMap<String, PathBuf>, OnlineError> {
    let mut found = FoundFiles::default();
    let mut stack = vec![(root.to_path_buf(), String::new())];
    while let Some((dir, prefix)) = stack.pop() {
        let entries = std::fs::read_dir(&dir).map_err(|error| {
            OnlineError::io(format!("could not read {}: {error}", dir.display()))
        })?;
        for entry in entries {
            let entry = entry?;
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            let rel = child_rel(&prefix, &name);
            if excluded(&rel) {
                continue;
            }
            let metadata = std::fs::symlink_metadata(entry.path())?;
            if metadata.is_dir() {
                if scope == Scope::Folder
                    && simpleafy_core::exclude::is_linked_skipped_directory(&name)
                {
                    continue;
                }
                stack.push((entry.path(), rel));
            } else if metadata.is_file() {
                found.add(scope, root, rel, entry.path(), metadata.len())?;
            }
        }
    }
    Ok(found.files)
}

fn child_rel(prefix: &str, name: &str) -> String {
    if prefix.is_empty() {
        name.to_string()
    } else {
        format!("{prefix}/{name}")
    }
}

#[derive(Default)]
struct FoundFiles {
    files: BTreeMap<String, PathBuf>,
    total: u64,
}

impl FoundFiles {
    fn add(
        &mut self,
        scope: Scope,
        root: &Path,
        rel: String,
        path: PathBuf,
        len: u64,
    ) -> Result<(), OnlineError> {
        if scope.skips(root, &rel) {
            return Ok(());
        }
        if len > MAX_FILE_BYTES {
            return Err(OnlineError::new(OnlineErrorKind::SyncFileTooLarge).param("file", &rel));
        }
        self.total = self.total.saturating_add(len);
        self.files.insert(rel, path);
        if self.files.len() > MAX_FILES || self.total > MAX_TOTAL_BYTES {
            return Err(OnlineError::new(OnlineErrorKind::SyncTooLarge));
        }
        Ok(())
    }
}
