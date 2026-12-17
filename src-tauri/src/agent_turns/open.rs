//! Durable record of a turn that is open, so a turn interrupted by a crash, a
//! force-quit or a power loss can be reconciled on the next launch.
//!
//! The snapshot of a turn already lives in the store; what it cannot say is
//! whether the turn was still running, which scope it carried, and what the
//! files looked like the last time this process saw them. This module keeps
//! that next to the snapshot and removes it once the turn has settled.

use super::store;
use super::{normalize_relative, read_limited, valid_snapshot_id, TurnChangeKind};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

const OPEN: &str = "open";
const ZSTD_LEVEL: i32 = 3;
/// Kept content of the files an open turn touched, per turn.
const KEEP_BYTES: u64 = 512 * 1024 * 1024;

pub(super) const VERSION: u32 = 1;

static GUARD: Mutex<()> = Mutex::new(());

fn guard() -> MutexGuard<'static, ()> {
    GUARD.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The scope a turn was sent with, as it was validated against the snapshot.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct StoredScope {
    pub(super) path: String,
    pub(super) label: String,
    pub(super) from: usize,
    pub(super) to: usize,
    pub(super) whole_file: bool,
}

/// The last state this process saw of a file while the turn was open.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Observed {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) sha256: Option<String>,
    #[serde(default)]
    pub(super) size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) mtime: Option<i64>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) absent: bool,
    /// Simpleafy itself wrote the file while the turn was open.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) app_write: bool,
    /// The observed content is kept, so a later edit can be told apart from
    /// the turn's own.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) kept: bool,
}

/// A file an interrupted turn left behind that still needs the author.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct PendingFile {
    pub(super) path: String,
    /// Unknown for a file the comparison could not read or keep.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) change: Option<TurnChangeKind>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OpenTurn {
    pub(super) version: u32,
    pub(super) snapshot_id: String,
    #[serde(default)]
    pub(super) label: String,
    pub(super) opened_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) scope: Option<StoredScope>,
    #[serde(default)]
    pub(super) observed: BTreeMap<String, Observed>,
    /// An earlier process left this turn open.
    #[serde(default)]
    pub(super) interrupted: bool,
    /// A recovery pass ran; `pending` lists what still needs the author.
    #[serde(default)]
    pub(super) recovered: bool,
    #[serde(default)]
    pub(super) pending: Vec<PendingFile>,
    /// The turn changed files the author still has to review.
    #[serde(default)]
    pub(super) review: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) reconciliation: Option<super::ScopeReconciliation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) unrecoverable: Option<String>,
}

impl OpenTurn {
    pub(super) fn new(snapshot_id: &str, label: &str, opened_ms: u64) -> Self {
        Self {
            version: VERSION,
            snapshot_id: snapshot_id.to_owned(),
            label: label.to_owned(),
            opened_ms,
            scope: None,
            observed: BTreeMap::new(),
            interrupted: false,
            recovered: false,
            pending: Vec::new(),
            review: false,
            reconciliation: None,
            unrecoverable: None,
        }
    }
}

pub(super) const MISSING: &str = "the turn is no longer on record";

pub(super) fn open_dir(project_id: &str) -> Result<PathBuf, String> {
    Ok(store::store_dir(project_id)?.join(OPEN))
}

fn record_path(project_id: &str, snapshot_id: &str) -> Result<PathBuf, String> {
    if !valid_snapshot_id(snapshot_id) {
        return Err("invalid turn id".into());
    }
    Ok(open_dir(project_id)?.join(format!("{snapshot_id}.json")))
}

fn content_dir(project_id: &str, snapshot_id: &str) -> Result<PathBuf, String> {
    if !valid_snapshot_id(snapshot_id) {
        return Err("invalid turn id".into());
    }
    Ok(open_dir(project_id)?.join(snapshot_id))
}

fn read_unlocked(project_id: &str, snapshot_id: &str) -> Option<OpenTurn> {
    let bytes = std::fs::read(record_path(project_id, snapshot_id).ok()?).ok()?;
    let record: OpenTurn = serde_json::from_slice(&bytes).ok()?;
    (record.version == VERSION && record.snapshot_id == snapshot_id).then_some(record)
}

fn write_unlocked(project_id: &str, record: &OpenTurn) -> Result<(), String> {
    let path = record_path(project_id, &record.snapshot_id)?;
    let folder = path.parent().ok_or("the turn record has no folder")?;
    std::fs::create_dir_all(folder)
        .map_err(|error| format!("could not create the turn record folder: {error}"))?;
    let bytes = serde_json::to_vec(record)
        .map_err(|error| format!("could not encode the turn record: {error}"))?;
    crate::sandbox::atomic_write(&path, &bytes)?;
    // A power loss must not lose the record of a turn that is still open.
    if let Ok(folder) = std::fs::File::open(folder) {
        let _ = folder.sync_all();
    }
    Ok(())
}

pub(super) fn read(project_id: &str, snapshot_id: &str) -> Option<OpenTurn> {
    let _guard = guard();
    read_unlocked(project_id, snapshot_id)
}

pub(super) fn write(project_id: &str, record: &OpenTurn) -> Result<(), String> {
    let _guard = guard();
    write_unlocked(project_id, record)
}

/// Reads the record, lets `change` edit it and writes it back. The caller only
/// learns the result once the record is on disk, so a turn is never treated as
/// recorded when the write failed.
pub(super) fn update<R>(
    project_id: &str,
    snapshot_id: &str,
    change: impl FnOnce(&mut OpenTurn) -> R,
) -> Result<R, String> {
    let _guard = guard();
    let mut record = read_unlocked(project_id, snapshot_id).ok_or(MISSING)?;
    let result = change(&mut record);
    write_unlocked(project_id, &record)?;
    Ok(result)
}

/// Takes the turn off record. A record that is already gone counts as removed.
pub(super) fn remove(project_id: &str, snapshot_id: &str) -> Result<(), String> {
    let _guard = guard();
    let path = record_path(project_id, snapshot_id)?;
    match std::fs::remove_file(path) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(format!("could not remove the turn record: {error}")),
    }
    if let Ok(folder) = content_dir(project_id, snapshot_id) {
        let _ = std::fs::remove_dir_all(folder);
    }
    Ok(())
}

fn is_record_name(name: &str) -> bool {
    !name.starts_with('.') && name.strip_suffix(".json").is_some_and(valid_snapshot_id)
}

pub(super) fn list(project_id: &str) -> Vec<OpenTurn> {
    let Ok(folder) = open_dir(project_id) else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(folder) else {
        return Vec::new();
    };
    let _guard = guard();
    let mut records: Vec<OpenTurn> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let name = name.to_str()?;
            let id = name.strip_suffix(".json")?;
            is_record_name(name).then(|| read_unlocked(project_id, id))?
        })
        .collect();
    records.sort_by_key(|record| (record.opened_ms, record.snapshot_id.clone()));
    records
}

/// Projects with at least one turn still on record.
pub(super) fn projects() -> Vec<String> {
    let Ok(root) = store::store_root() else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(root) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let project_id = name.to_str()?.to_owned();
            crate::paths::validate_project_id(&project_id).ok()?;
            (!list(&project_id).is_empty()).then_some(project_id)
        })
        .collect()
}

fn kept_bytes(folder: &Path) -> u64 {
    std::fs::read_dir(folder)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| entry.metadata().ok())
        .map(|metadata| metadata.len())
        .sum()
}

fn keep_content(project_id: &str, snapshot_id: &str, sha: &str, bytes: &[u8]) -> bool {
    let Ok(folder) = content_dir(project_id, snapshot_id) else {
        return false;
    };
    let target = folder.join(sha);
    if target.is_file() {
        return true;
    }
    let Ok(compressed) = zstd::stream::encode_all(bytes, ZSTD_LEVEL) else {
        return false;
    };
    if kept_bytes(&folder).saturating_add(compressed.len() as u64) > KEEP_BYTES {
        return false;
    }
    if std::fs::create_dir_all(&folder).is_err() {
        return false;
    }
    crate::sandbox::atomic_write(&target, &compressed).is_ok()
}

pub(super) fn read_content(
    project_id: &str,
    snapshot_id: &str,
    sha: &str,
    size: u64,
) -> Option<Vec<u8>> {
    use std::io::Read as _;
    if !store::is_sha256(sha) {
        return None;
    }
    let file = std::fs::File::open(content_dir(project_id, snapshot_id).ok()?.join(sha)).ok()?;
    let mut bytes = Vec::with_capacity(usize::try_from(size).unwrap_or(0));
    let decoded = zstd::stream::read::Decoder::new(file)
        .and_then(|decoder| decoder.take(size.saturating_add(1)).read_to_end(&mut bytes));
    (decoded.is_ok() && bytes.len() as u64 == size && store::sha256_hex(&bytes) == sha)
        .then_some(bytes)
}

fn observe_path(root: &Path, path: &str, limit: u64) -> Option<(Observed, Option<Vec<u8>>)> {
    let target = crate::sandbox::resolve_within(root, path).ok()?;
    let metadata = match std::fs::symlink_metadata(&target) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Some((
                Observed {
                    absent: true,
                    ..Observed::default()
                },
                None,
            ))
        }
        Err(_) => return Some((Observed::default(), None)),
    };
    if !metadata.is_file() || metadata.file_type().is_symlink() {
        return Some((Observed::default(), None));
    }
    let observed = Observed {
        size: metadata.len(),
        mtime: super::walk::mtime_ns(&metadata),
        ..Observed::default()
    };
    match read_limited(&target, limit) {
        Ok(bytes) => {
            let observed = Observed {
                sha256: Some(store::sha256_hex(&bytes)),
                size: bytes.len() as u64,
                ..observed
            };
            Some((observed, Some(bytes)))
        }
        // Too large or unreadable: seen, but not comparable.
        Err(_) => Some((observed, None)),
    }
}

/// Records what this process last saw of `paths` while the turn was open.
pub(super) fn observe(
    project_id: &str,
    snapshot_id: &str,
    root: &Path,
    paths: &[String],
    limit: u64,
    app_write: bool,
) {
    let mut seen: BTreeMap<String, Observed> = BTreeMap::new();
    for path in paths {
        let path = normalize_relative(path);
        if path.is_empty() {
            continue;
        }
        let Some((mut observed, bytes)) = observe_path(root, &path, limit) else {
            continue;
        };
        observed.app_write = app_write;
        if !app_write {
            if let (Some(sha), Some(bytes)) = (observed.sha256.clone(), bytes) {
                observed.kept = keep_content(project_id, snapshot_id, &sha, &bytes);
            }
        }
        seen.insert(path, observed);
    }
    if seen.is_empty() {
        return;
    }
    // An observation that could not be saved leaves the file less attributable,
    // never more, so the failure needs no handling here.
    let _ = update(project_id, snapshot_id, |record| {
        for (path, mut observed) in seen {
            // A file Simpleafy wrote during the turn stays the author's: a
            // later observation must not make it look like the turn's own edit.
            if record
                .observed
                .get(&path)
                .is_some_and(|seen| seen.app_write)
            {
                observed.app_write = true;
            }
            record.observed.insert(path, observed);
        }
    });
}
