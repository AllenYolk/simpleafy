//! Reconciling a turn that an earlier process left open.
//!
//! A turn is on record from the moment it begins until its post-turn
//! reconciliation has run. When the process dies in between, the next launch
//! finds the record, compares the project with the turn's snapshot, reverts
//! what can be proved to be the turn's own out-of-scope edits, and asks the
//! author about everything it cannot attribute.

use super::open::{self, OpenTurn, StoredScope};
use super::store::{self, FinishRecord, Store, StoredChange};
use super::{
    blocking, compare_turn, current_file, disk_at, finished_record, lock_store, preview_text,
    read_limited, write_file, Disk, Limits, ResolvedScope, ScopeReconciliation, TurnChangeKind,
    TurnChanges, TurnUnavailable, EXPIRED, MAX_UNIT_BYTES,
};
use serde::Serialize;
use simpleafy_core::changes::{self, UnitState};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::{Arc, Mutex, PoisonError};

const RECOVERY_BUDGET: std::time::Duration = std::time::Duration::from_secs(60);
pub(crate) const RECOVERY_EVENT: &str = "agent-turn-recovery";

/// A file an interrupted turn left behind that still needs the author.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingFileView {
    pub path: String,
    pub change: Option<TurnChangeKind>,
    /// The turn's edits to this file can still be undone without touching
    /// edits made after the turn was interrupted.
    pub restorable: bool,
}

/// An interrupted turn, as the agent panel shows it.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InterruptedTurn {
    pub snapshot_id: String,
    pub label: String,
    pub opened_ms: u64,
    pub changes: TurnChanges,
    pub scope_reconciliation: Option<ScopeReconciliation>,
    pub pending: Vec<PendingFileView>,
    pub unrecoverable: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreOutcome {
    pub settled: bool,
    pub restored: usize,
    pub skipped: usize,
    pub project_state: crate::project::ProjectStateChanged,
}

enum Prepared {
    /// The project cannot be reached right now; try again later.
    Skip,
    Unavailable(String),
    Ready {
        scope: Option<ResolvedScope>,
        protect: BTreeSet<String>,
        changed: Vec<(String, TurnChangeKind)>,
    },
}

fn limits() -> Limits {
    Limits {
        budget: RECOVERY_BUDGET,
        ..Limits::DEFAULT
    }
}

type RecoveryLock = Arc<tokio::sync::Mutex<()>>;

fn recovery_locks() -> &'static Mutex<BTreeMap<String, RecoveryLock>> {
    static LOCKS: std::sync::OnceLock<Mutex<BTreeMap<String, RecoveryLock>>> =
        std::sync::OnceLock::new();
    LOCKS.get_or_init(|| Mutex::new(BTreeMap::new()))
}

fn lock_for(project_id: &str) -> RecoveryLock {
    let mut locks = recovery_locks()
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    Arc::clone(
        locks
            .entry(project_id.to_owned())
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(()))),
    )
}

/// Marks every turn an earlier process left open as interrupted and keeps its
/// project out of cloud sync until the turn is settled. Runs before anything
/// can sync, so an unreconciled turn is never uploaded.
pub(crate) fn quarantine_interrupted_turns() -> Vec<String> {
    let projects = open::projects();
    for project in &projects {
        for record in open::list(project) {
            if !record.interrupted {
                open::update(project, &record.snapshot_id, |record| {
                    record.interrupted = true
                });
            }
        }
        crate::cloud::gate::mark_reconcile_blocked(project);
    }
    projects
}

/// Whether the project still has an interrupted turn that has to be resolved
/// before a new turn may begin.
pub(crate) fn has_unsettled_turn(project_id: &str) -> bool {
    open::list(project_id)
        .iter()
        .any(|record| record.interrupted)
}

fn settle(project_id: &str, snapshot_id: &str) {
    open::remove(project_id, snapshot_id);
    if !has_unsettled_turn(project_id) {
        crate::cloud::gate::clear_reconcile_blocked(project_id);
    }
}

/// Whether everything on disk is still what this process last saw while the
/// turn was open.
fn attributable(root: &Path, record: &OpenTurn, path: &str) -> bool {
    let Some(observed) = record.observed.get(path) else {
        return false;
    };
    if observed.app_write {
        return false;
    }
    let Ok(target) = crate::sandbox::resolve_within(root, path) else {
        return false;
    };
    if observed.absent {
        return std::fs::symlink_metadata(&target)
            .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound);
    }
    let Some(sha) = observed.sha256.as_deref() else {
        return false;
    };
    read_limited(&target, Limits::DEFAULT.max_file_bytes)
        .is_ok_and(|bytes| store::sha256_hex(&bytes) == sha)
}

fn rehydrate_scope(
    project_id: &str,
    snapshot_id: &str,
    scope: &StoredScope,
) -> Option<ResolvedScope> {
    let store = lock_store(project_id).ok()??;
    let snapshot = store.load_snapshot(snapshot_id)?;
    let side = snapshot
        .before
        .get(&scope.path)
        .and_then(|entry| Some((entry.sha256.clone()?, entry.size)))
        .or_else(|| {
            snapshot.finish.as_ref().and_then(|finish| {
                finish
                    .changes
                    .iter()
                    .find(|change| change.path == scope.path)
                    .and_then(|change| {
                        change
                            .before
                            .as_ref()
                            .and_then(|side| Some((side.sha256.clone()?, side.size)))
                    })
            })
        })?;
    let bytes = store.read_blob(&side.0, side.1)?;
    let text = std::str::from_utf8(&bytes).ok()?;
    Some(ResolvedScope {
        path: scope.path.clone(),
        label: scope.label.clone(),
        range: (!scope.whole_file).then_some(scope.from..scope.to),
        before_text: Arc::from(text),
    })
}

/// The files the recovery must not touch on its own, with every file the turn
/// changed.
type Protected = (BTreeSet<String>, Vec<(String, TurnChangeKind)>);

/// Flags every change that cannot be attributed to the turn alone, so neither
/// the reconciliation nor the review card ever reverts it on its own.
fn flag_unattributable(
    project_id: &str,
    snapshot_id: &str,
    record: &OpenTurn,
    root: &Path,
    everything: bool,
) -> Option<Protected> {
    let store = lock_store(project_id).ok()??;
    let mut snapshot = store.load_snapshot(snapshot_id)?;
    let finish = snapshot.finish.as_mut()?;
    let mut protect = BTreeSet::new();
    let mut changed = Vec::new();
    for change in &mut finish.changes {
        if change.build {
            continue;
        }
        changed.push((change.path.clone(), change.change));
        if everything || !attributable(root, record, &change.path) {
            change.also_edited_here = true;
            protect.insert(change.path.clone());
        }
    }
    store.save_snapshot(&snapshot).ok()?;
    Some((protect, changed))
}

fn unavailable_message(reason: TurnUnavailable) -> String {
    match reason {
        TurnUnavailable::TooLarge => {
            "The project is too large to compare with the interrupted turn.".into()
        }
        TurnUnavailable::TooManyFiles => {
            "The project has too many files to compare with the interrupted turn.".into()
        }
        TurnUnavailable::Timeout => {
            "Comparing the project with the interrupted turn took too long.".into()
        }
        TurnUnavailable::Error => {
            "The interrupted turn could not be compared with the project.".into()
        }
    }
}

fn prepare(project_id: &str, record: &OpenTurn) -> Prepared {
    let snapshot_id = record.snapshot_id.as_str();
    let Ok(location) = crate::project_location::locate(project_id) else {
        return Prepared::Skip;
    };
    let scope = record
        .scope
        .as_ref()
        .and_then(|scope| rehydrate_scope(project_id, snapshot_id, scope));
    // A scope whose baseline text is gone cannot say what was out of scope.
    let everything = record.scope.is_some() && scope.is_none();
    match compare_turn(project_id, snapshot_id, None, &limits()) {
        Ok(changes) => {
            // A scoped turn whose comparison failed in the earlier process was
            // never reconciled, and nothing here can reconcile it either.
            if let (Some(_), Some(reason)) = (&record.scope, changes.unavailable) {
                return Prepared::Unavailable(unavailable_message(reason));
            }
        }
        Err(reason) => return Prepared::Unavailable(unavailable_message(reason)),
    }
    match flag_unattributable(project_id, snapshot_id, record, &location.root, everything) {
        Some((protect, changed)) => Prepared::Ready {
            scope,
            protect,
            changed,
        },
        None => Prepared::Unavailable("The interrupted turn could not be reviewed.".into()),
    }
}

async fn recover_turn<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &crate::state::AppState,
    project_id: &str,
    record: &OpenTurn,
) {
    if record.recovered {
        return;
    }
    crate::cloud::gate::mark_reconcile_blocked(project_id);
    let project = project_id.to_owned();
    let snapshot_id = record.snapshot_id.clone();
    let owned = record.clone();
    let prepared = blocking(move || prepare(&project, &owned))
        .await
        .unwrap_or_else(Prepared::Unavailable);
    let (scope, protect, changed) = match prepared {
        Prepared::Skip => return,
        Prepared::Unavailable(message) => {
            open::update(project_id, &snapshot_id, |record| {
                record.recovered = true;
                record.unrecoverable = Some(message);
            });
            return;
        }
        Prepared::Ready {
            scope,
            protect,
            changed,
        } => (scope, protect, changed),
    };
    let mut pending: BTreeSet<String> = protect.clone();
    let mut reconciliation = None;
    if let Some(scope) = scope {
        match super::scope::reconcile_scope_keeping_record(
            app,
            state,
            project_id.to_owned(),
            snapshot_id.clone(),
            scope,
        )
        .await
        {
            Ok(report) => {
                // Every file the reconciliation could not revert safely waits
                // for the author, including the ones the comparison skipped.
                pending.extend(report.unresolved.iter().cloned());
                reconciliation = Some(report);
            }
            Err(error) => {
                log(format!("Could not reconcile an interrupted turn: {error}"));
                // Nothing is known about what was reverted: ask about every file.
                pending.extend(changed.iter().map(|(path, _)| path.clone()));
            }
        }
    }
    let files: Vec<open::PendingFile> = pending
        .iter()
        .map(|path| open::PendingFile {
            path: path.clone(),
            change: changed
                .iter()
                .find(|(changed, _)| changed == path)
                .map(|(_, change)| *change),
        })
        .collect();
    if files.is_empty() {
        settle(project_id, &snapshot_id);
        return;
    }
    open::update(project_id, &snapshot_id, |record| {
        record.recovered = true;
        record.pending = files;
        record.reconciliation = reconciliation;
    });
}

fn log(message: String) {
    let _ = crate::project::append_app_log(message);
}

/// Runs the post-turn reconciliation for every interrupted turn of a project
/// and returns what the author still has to resolve.
pub(crate) async fn recover_project<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &crate::state::AppState,
    project_id: &str,
) -> Vec<InterruptedTurn> {
    let lock = lock_for(project_id);
    let _guard = lock.lock().await;
    let records: Vec<OpenTurn> = open::list(project_id)
        .into_iter()
        .filter(|record| record.interrupted)
        .collect();
    for record in &records {
        recover_turn(app, state, project_id, record).await;
    }
    let project = project_id.to_owned();
    let views = blocking(move || interrupted_turns(&project))
        .await
        .unwrap_or_default();
    if !views.is_empty() {
        use tauri::Emitter as _;
        let _ = app.emit(RECOVERY_EVENT, project_id);
    }
    views
}

pub(crate) async fn recover_all<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &crate::state::AppState,
) {
    for project in open::projects() {
        recover_project(app, state, &project).await;
    }
}

fn change_of<'a>(finish: &'a FinishRecord, path: &str) -> Option<&'a StoredChange> {
    finish
        .changes
        .iter()
        .find(|change| change.path == path && !change.build)
}

/// The texts a restore works from: the turn's baseline, the last content this
/// process saw the turn write, and what is on disk now.
fn restore_sides(
    project_id: &str,
    record: &OpenTurn,
    store: &Store,
    root: &Path,
    change: &StoredChange,
) -> Option<(String, String, String)> {
    if change.change != TurnChangeKind::Modified {
        return None;
    }
    let read = |side: &Option<store::Side>| -> Option<String> {
        let side = side.as_ref().filter(|side| side.size <= MAX_UNIT_BYTES)?;
        let bytes = store.read_blob(side.sha256.as_deref()?, side.size)?;
        preview_text(Some(bytes)).ok().flatten()
    };
    let before = read(&change.before)?;
    let observed = record.observed.get(&change.path);
    let turn_after = match observed {
        Some(observed) if observed.kept => {
            let sha = observed.sha256.as_deref()?;
            let bytes = open::read_content(project_id, &record.snapshot_id, sha, observed.size)?;
            preview_text(Some(bytes)).ok().flatten()?
        }
        _ if attributable(root, record, &change.path) => read(&change.after)?,
        _ => return None,
    };
    let (_, current) = current_file(root, change)?;
    Some((before, turn_after, current))
}

fn restorable(
    project_id: &str,
    record: &OpenTurn,
    store: &Store,
    root: &Path,
    change: &StoredChange,
) -> bool {
    match change.change {
        TurnChangeKind::Deleted => {
            crate::sandbox::resolve_within(root, &change.path)
                .is_ok_and(|target| matches!(disk_at(&target, &change.path), Disk::Absent))
                && change
                    .before
                    .as_ref()
                    .is_some_and(|side| store.has_blob(side.sha256.as_deref().unwrap_or_default()))
        }
        TurnChangeKind::Modified => {
            restore_sides(project_id, record, store, root, change).is_some()
        }
        TurnChangeKind::Added => false,
    }
}

fn interrupted_turns(project_id: &str) -> Vec<InterruptedTurn> {
    let Ok(location) = crate::project_location::locate(project_id) else {
        return Vec::new();
    };
    let store = lock_store(project_id).ok().flatten();
    open::list(project_id)
        .into_iter()
        .filter(|record| record.interrupted)
        .map(|record| {
            let hidden: BTreeSet<&str> = record
                .pending
                .iter()
                .map(|file| file.path.as_str())
                .collect();
            let finish = store
                .as_ref()
                .and_then(|store| finished_record(store, &record.snapshot_id));
            let changes = match &finish {
                Some(finish) => {
                    let listed = finish
                        .changes
                        .iter()
                        .filter(|change| !hidden.contains(change.path.as_str()));
                    let files: Vec<super::TurnChange> = listed
                        .clone()
                        .take(Limits::DEFAULT.max_payload_files)
                        .map(super::to_turn_change)
                        .collect();
                    let more = listed.count().saturating_sub(files.len());
                    TurnChanges {
                        snapshot_id: Some(record.snapshot_id.clone()),
                        files,
                        more_files: u32::try_from(more).unwrap_or(u32::MAX),
                        skipped: finish.skipped.clone(),
                        overlapped: finish.overlapped,
                        unavailable: finish.unavailable,
                    }
                }
                None => TurnChanges {
                    snapshot_id: Some(record.snapshot_id.clone()),
                    ..TurnChanges::default()
                },
            };
            let pending = record
                .pending
                .iter()
                .map(|file| {
                    let restorable = match (&store, &finish) {
                        (Some(store), Some(finish)) => {
                            change_of(finish, &file.path).is_some_and(|change| {
                                restorable(project_id, &record, store, &location.root, change)
                            })
                        }
                        _ => false,
                    };
                    PendingFileView {
                        path: file.path.clone(),
                        change: file.change,
                        restorable,
                    }
                })
                .collect();
            InterruptedTurn {
                snapshot_id: record.snapshot_id.clone(),
                label: record.label.clone(),
                opened_ms: record.opened_ms,
                changes,
                scope_reconciliation: record.reconciliation.clone(),
                pending,
                unrecoverable: record.unrecoverable.clone(),
            }
        })
        .collect()
}

/// Undoes the turn's own edits to one file, leaving everything written after
/// the turn was interrupted in place. Returns how many changes were undone and
/// how many were left alone.
fn restore_file(
    project_id: &str,
    snapshot_id: &str,
    root: &Path,
    path: &str,
) -> Result<(usize, usize), String> {
    let record = open::read(project_id, snapshot_id).ok_or(EXPIRED)?;
    let store = lock_store(project_id)?.ok_or(EXPIRED)?;
    let finish = finished_record(&store, snapshot_id).ok_or(EXPIRED)?;
    let change = change_of(&finish, path)
        .ok_or("This file is not part of the interrupted turn.")?
        .clone();
    let target = crate::sandbox::resolve_within(root, path)?;
    match change.change {
        TurnChangeKind::Deleted => {
            if !matches!(disk_at(&target, path), Disk::Absent) {
                return Err("This file exists again, so the turn's deletion cannot be undone safely.".into());
            }
            let side = change.before.as_ref().ok_or(EXPIRED)?;
            let bytes = store
                .read_blob(side.sha256.as_deref().ok_or(EXPIRED)?, side.size)
                .ok_or(EXPIRED)?;
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|error| format!("could not restore {path}: {error}"))?;
            }
            write_file(project_id, &target, path, &bytes)?;
            Ok((1, 0))
        }
        TurnChangeKind::Modified => {
            let (before, turn_after, current) = restore_sides(project_id, &record, &store, root, &change)
                .ok_or("This file cannot be restored without discarding edits made after the turn was interrupted.")?;
            let split = changes::split(path, &before, &turn_after);
            let selected: Vec<usize> = (0..split.units.len()).collect();
            let rewritten = changes::rewrite(
                &before,
                &turn_after,
                &split.units,
                &current,
                &selected,
                UnitState::Undone,
            );
            if rewritten.text != current {
                write_file(project_id, &target, path, rewritten.text.as_bytes())?;
            }
            Ok((rewritten.done.len(), rewritten.skipped.len()))
        }
        TurnChangeKind::Added => {
            Err("A file the turn added cannot be removed without discarding edits made after the turn was interrupted.".into())
        }
    }
}

fn resolve_pending(project_id: &str, snapshot_id: &str, path: &str) -> Result<bool, String> {
    let settled = open::update(project_id, snapshot_id, |record| {
        record.pending.retain(|file| file.path != path);
        record.pending.is_empty()
    })
    .ok_or(EXPIRED)?;
    if settled {
        settle(project_id, snapshot_id);
    }
    Ok(settled)
}

/// Marks one file of an interrupted turn as the author's to keep, or dismisses
/// a turn that could not be reconciled at all. Returns whether the turn has
/// settled.
pub(crate) fn settle_interrupted_file(
    project_id: &str,
    snapshot_id: &str,
    path: Option<&str>,
) -> Result<bool, String> {
    let record = open::read(project_id, snapshot_id).ok_or(EXPIRED)?;
    if !record.interrupted || !record.recovered {
        return Err("This turn is not waiting to be resolved.".into());
    }
    match path {
        Some(path) => resolve_pending(project_id, snapshot_id, path),
        None if record.pending.is_empty() && record.unrecoverable.is_some() => {
            settle(project_id, snapshot_id);
            Ok(true)
        }
        None => Err("This turn still has files to resolve.".into()),
    }
}

pub(crate) async fn restore_interrupted_file<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &crate::state::AppState,
    project_id: String,
    snapshot_id: String,
    path: String,
    expected_generation: u64,
) -> Result<RestoreOutcome, String> {
    let record = open::read(&project_id, &snapshot_id).ok_or(EXPIRED)?;
    if !record.interrupted {
        return Err("This turn is not waiting to be resolved.".into());
    }
    if !record.pending.iter().any(|file| file.path == path) {
        return Err("This file is not waiting to be resolved.".into());
    }
    let operation_project = project_id.clone();
    let operation_snapshot = snapshot_id.clone();
    let operation_path = path.clone();
    let mutation = crate::project::mutate_project_worktree(
        state,
        project_id.clone(),
        Some(expected_generation),
        move |root| {
            let applied = restore_file(
                &operation_project,
                &operation_snapshot,
                root,
                &operation_path,
            )?;
            Ok((applied, applied.0 > 0))
        },
    )
    .await?;
    let (restored, skipped) = mutation.value?;
    let settled = resolve_pending(&project_id, &snapshot_id, &path)?;
    let project_state = crate::project::publish_project_state_changed(
        app,
        state,
        &project_id,
        mutation.project,
        "agent-turn-recovery",
        restored > 0,
        Some(mutation.generation),
    )?;
    Ok(RestoreOutcome {
        settled,
        restored,
        skipped,
        project_state,
    })
}

#[tauri::command]
pub async fn agent_turn_recoveries(
    app: tauri::AppHandle,
    state: tauri::State<'_, crate::state::AppState>,
    project_id: String,
) -> Result<Vec<InterruptedTurn>, String> {
    crate::paths::validate_project_id(&project_id)?;
    Ok(recover_project(&app, &state, &project_id).await)
}

#[tauri::command]
pub async fn agent_turn_recover_restore(
    app: tauri::AppHandle,
    state: tauri::State<'_, crate::state::AppState>,
    project_id: String,
    snapshot_id: String,
    path: String,
    expected_generation: u64,
) -> Result<RestoreOutcome, String> {
    restore_interrupted_file(
        &app,
        &state,
        project_id,
        snapshot_id,
        path,
        expected_generation,
    )
    .await
}

#[tauri::command]
pub async fn agent_turn_recover_settle(
    project_id: String,
    snapshot_id: String,
    path: Option<String>,
) -> Result<bool, String> {
    crate::paths::validate_project_id(&project_id)?;
    blocking(move || settle_interrupted_file(&project_id, &snapshot_id, path.as_deref())).await?
}
