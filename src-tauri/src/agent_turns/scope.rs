use super::*;
use std::ops::Range;

use std::sync::Arc;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct TurnScope {
    kind: ScopeKind,
    path: String,
    from: usize,
    to: usize,
    text: String,
    label: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum ScopeKind {
    Selection,
    Section,
    File,
}

#[derive(Clone, Debug)]
pub(crate) struct ResolvedScope {
    pub(crate) path: String,
    pub(crate) label: String,
    pub(crate) range: Option<Range<usize>>,
    pub(crate) before_text: Arc<str>,
}

impl ResolvedScope {
    pub(crate) fn touches_frozen(&self, after: &str) -> bool {
        let Some(range) = self.range.as_ref() else {
            return false;
        };
        changes::split(&self.path, &self.before_text, after)
            .units
            .into_iter()
            .any(|unit| unit.before.start < range.start || unit.before.end > range.end)
    }
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScopeReconciliation {
    pub reverted_files: usize,
    pub reverted_units: usize,
    pub unresolved: Vec<String>,
}

fn byte_offset(text: &str, utf16: usize) -> Option<usize> {
    let mut offset = 0;
    for (byte, ch) in text.char_indices() {
        if offset == utf16 {
            return Some(byte);
        }
        offset += ch.len_utf16();
    }
    (offset == utf16).then_some(text.len())
}

pub(crate) fn validate_scope(
    project_id: &str,
    begin: &TurnBegin,
    scope: TurnScope,
) -> Result<ResolvedScope, String> {
    let missing = "The edit scope could not be snapshotted. No prompt was sent. Re-select the scope and try again.";
    let snapshot_id = begin.snapshot_id.as_deref().ok_or(missing)?;
    let store = lock_store(project_id)?.ok_or(missing)?;
    let snapshot = store.load_snapshot(snapshot_id).ok_or(missing)?;
    // A partial baseline cannot protect files outside the requested range.
    if let Some((path, _)) = snapshot
        .before
        .iter()
        .find(|(_, entry)| entry.skip.is_some())
    {
        return Err(format!(
            "Could not snapshot {path}. No scoped prompt was sent."
        ));
    }
    let entry = snapshot.before.get(&scope.path).ok_or(missing)?;
    let sha = entry.sha256.as_deref().ok_or(missing)?;
    let bytes = store.read_blob(sha, entry.size).ok_or(missing)?;
    let text = std::str::from_utf8(&bytes).map_err(|_| missing)?;
    let from = byte_offset(text, scope.from).ok_or(missing)?;
    let to = byte_offset(text, scope.to).ok_or(missing)?;
    if from > to
        || text.get(from..to) != Some(scope.text.as_str())
        || (scope.kind == ScopeKind::File && (from != 0 || to != text.len()))
        || (scope.kind != ScopeKind::File && from == to)
    {
        return Err("The edit scope changed before the turn began. No prompt was sent. Re-select the scope.".into());
    }
    Ok(ResolvedScope {
        path: scope.path,
        label: scope.label,
        range: (scope.kind != ScopeKind::File).then_some(from..to),
        before_text: Arc::from(text),
    })
}

pub(crate) async fn reconcile_scope<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &crate::state::AppState,
    project_id: String,
    snapshot_id: String,
    scope: ResolvedScope,
) -> Result<ScopeReconciliation, String> {
    let operation_project = project_id.clone();
    let mutation =
        crate::project::mutate_project_worktree(state, project_id.clone(), None, move |root| {
            reconcile(&operation_project, root, &snapshot_id, &scope)
        })
        .await?;
    // Publish even after a partial failure so editors reload any successful reversions.
    let changed = mutation.value.as_ref().map_or(true, |result| result.1);
    crate::project::publish_project_state_changed(
        app,
        state,
        &project_id,
        mutation.project,
        "agent-scope-reconcile",
        changed,
        Some(mutation.generation),
    )?;
    mutation.value.map(|result| result.0)
}

fn reconcile(
    project_id: &str,
    root: &Path,
    snapshot_id: &str,
    scope: &ResolvedScope,
) -> Result<((ScopeReconciliation, bool), bool), String> {
    let (record, selections) = {
        let store = lock_store(project_id)?.ok_or(EXPIRED)?;
        let record = finished_record(&store, snapshot_id).ok_or(EXPIRED)?;
        if record.unavailable.is_some() {
            return Err("Frozen-region reconciliation is unavailable for this turn.".into());
        }
        let mut selections = Vec::new();
        for change in &record.changes {
            if change.build || change.path != scope.path || scope.range.is_none() {
                continue;
            }
            let range = scope.range.as_ref().unwrap();
            let ids = turn_texts(&store, change).map(|texts| {
                changes::split(&change.path, &texts.before, &texts.after)
                    .units
                    .into_iter()
                    .filter(|unit| unit.before.start < range.start || unit.before.end > range.end)
                    .map(|unit| unit.id)
                    .collect::<Vec<_>>()
            });
            selections.push((change.index, ids));
        }
        (record, selections)
    };
    let mut report = ScopeReconciliation::default();
    report
        .unresolved
        .extend(record.skipped.iter().map(|file| file.path.clone()));
    let mut whole = Vec::new();
    let mut changed = false;
    for change in &record.changes {
        if change.build {
            continue;
        }
        let selection = selections.iter().find(|(index, _)| *index == change.index);
        let outside = change.path != scope.path || selection.is_some();
        if !outside {
            continue;
        }
        if selection.is_some_and(|(_, ids)| ids.as_ref().is_some_and(Vec::is_empty)) {
            continue;
        }
        if record.overlapped || change.also_edited_here {
            report.unresolved.push(change.path.clone());
            continue;
        }
        match selection {
            Some((_, Some(ids))) => {
                let result = apply_units(
                    project_id,
                    root,
                    &UnitSelection {
                        snapshot_id: snapshot_id.to_owned(),
                        index: change.index,
                        ids: ids.clone(),
                    },
                    Direction::Undo,
                )?;
                report.reverted_units += result.done.len();
                changed |= result.changed;
                if !result.skipped.is_empty() {
                    report.unresolved.push(change.path.clone());
                }
            }
            // Non-text changes and deletion of a partially allowed file cross the boundary.
            _ => whole.push(change.index),
        }
    }
    let result = apply_changes(project_id, root, snapshot_id, Some(&whole), Direction::Undo)?;
    report.reverted_files = result.reverted.len();
    changed |= result.changed;
    report
        .unresolved
        .extend(result.skipped.iter().filter_map(|skip| {
            record
                .changes
                .get(skip.index as usize)
                .map(|change| change.path.clone())
        }));
    report.unresolved.sort();
    report.unresolved.dedup();
    Ok(((report, changed), changed))
}
