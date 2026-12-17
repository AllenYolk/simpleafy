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

const MAX_REVERTED_ITEMS: usize = 100;
const MAX_PREVIEW_CHARS: usize = 120;
const MAX_NOTICE_ITEMS: usize = 12;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RevertedChange {
    pub index: u32,
    pub path: String,
    pub change: TurnChangeKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<UnitKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScopeReconciliation {
    pub reverted_files: usize,
    pub reverted_units: usize,
    #[serde(default)]
    pub reverted: Vec<RevertedChange>,
    pub unresolved: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope_label: Option<String>,
}

fn snippet(text: &str) -> String {
    let compact: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = compact.chars();
    let head: String = chars.by_ref().take(MAX_PREVIEW_CHARS).collect();
    if chars.next().is_some() {
        format!("{head}…")
    } else {
        head
    }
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
    let entry = snapshot.before.get(&scope.path).ok_or(missing)?;
    // The scoped file is the one whose baseline the range is read from. Other
    // files Simpleafy could not snapshot are reported by the reconciliation.
    if entry.skip.is_some() {
        return Err(format!(
            "Could not snapshot {}. No scoped prompt was sent.",
            scope.path
        ));
    }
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
    // The scope has to outlive the process: an interrupted turn is reconciled
    // against it on the next launch.
    open::update(project_id, snapshot_id, |record| {
        record.scope = Some(open::StoredScope {
            path: scope.path.clone(),
            label: scope.label.clone(),
            from,
            to,
            whole_file: scope.kind == ScopeKind::File,
        });
    })
    .map_err(|error| format!("The edit scope could not be saved. No prompt was sent. ({error})"))?;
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
    let report =
        reconcile_scope_keeping_record(app, state, project_id.clone(), snapshot_id.clone(), scope)
            .await?;
    // The turn has settled: nothing is left to recover after a crash.
    if let Err(error) = open::remove(&project_id, &snapshot_id) {
        log(format!(
            "Could not clear the record of a reconciled turn: {error}"
        ));
    }
    Ok(report)
}

/// Runs the frozen-region reconciliation and leaves the open-turn record in
/// place, so an interrupted turn can still be recovered.
pub(crate) async fn reconcile_scope_keeping_record<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &crate::state::AppState,
    project_id: String,
    snapshot_id: String,
    scope: ResolvedScope,
) -> Result<ScopeReconciliation, String> {
    let operation_project = project_id.clone();
    // Hold a dedicated turn-work guard inside the blocking worktree mutation so
    // aborting the caller future never drops cloud sync protection before
    // frozen-region reversions finish writing to disk.
    let work_guard = crate::cloud::gate::acquire_turn_work_guard(&project_id);
    let mutation =
        crate::project::mutate_project_worktree(state, project_id.clone(), None, move |root| {
            let _work_guard = work_guard;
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
            let items = turn_texts(&store, change).map(|texts| {
                let before_lines = changes::LineIndex::new(&texts.before);
                changes::split(&change.path, &texts.before, &texts.after)
                    .units
                    .into_iter()
                    .filter(|unit| unit.before.start < range.start || unit.before.end > range.end)
                    .map(|unit| RevertedChange {
                        index: change.index,
                        path: change.path.clone(),
                        change: change.change,
                        unit_id: Some(unit.id),
                        kind: Some(unit.kind),
                        line: Some(before_lines.line(unit.before.start)),
                        before: Some(snippet(&texts.before[unit.before.clone()])),
                        after: Some(snippet(&texts.after[unit.after.clone()])),
                    })
                    .collect::<Vec<_>>()
            });
            selections.push((change.index, items));
        }
        (record, selections)
    };
    let mut report = ScopeReconciliation {
        scope_label: Some(scope.label.clone()),
        ..ScopeReconciliation::default()
    };
    report
        .unresolved
        .extend(record.skipped.iter().map(|file| file.path.clone()));
    // Bibliography reconciliation also restores filesystem protection after this scope pass.
    let bibliography_frozen = crate::citation::bibliography_frozen(project_id)?;
    let mut whole = Vec::new();
    let mut changed = false;
    for change in &record.changes {
        if change.build
            || (bibliography_frozen && change.path.to_ascii_lowercase().ends_with(".bib"))
        {
            continue;
        }
        let selection = selections.iter().find(|(index, _)| *index == change.index);
        let outside = change.path != scope.path || selection.is_some();
        if !outside {
            continue;
        }
        if selection.is_some_and(|(_, items)| items.as_ref().is_some_and(Vec::is_empty)) {
            continue;
        }
        if record.overlapped || change.also_edited_here {
            report.unresolved.push(change.path.clone());
            continue;
        }
        match selection {
            Some((_, Some(items))) => {
                let ids: Vec<String> = items
                    .iter()
                    .filter_map(|item| item.unit_id.clone())
                    .collect();
                let result = apply_units(
                    project_id,
                    root,
                    &UnitSelection {
                        snapshot_id: snapshot_id.to_owned(),
                        index: change.index,
                        ids,
                    },
                    Direction::Undo,
                )?;
                let done: BTreeSet<&str> = result.done.iter().map(String::as_str).collect();
                report.reverted_units += result.done.len();
                for item in items {
                    if item.unit_id.as_deref().is_some_and(|id| done.contains(id))
                        && report.reverted.len() < MAX_REVERTED_ITEMS
                    {
                        report.reverted.push(item.clone());
                    }
                }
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
    for index in &result.reverted {
        if report.reverted.len() >= MAX_REVERTED_ITEMS {
            break;
        }
        if let Some(change) = record.changes.get(*index as usize) {
            report.reverted.push(RevertedChange {
                index: change.index,
                path: change.path.clone(),
                change: change.change,
                unit_id: None,
                kind: None,
                line: None,
                before: None,
                after: None,
            });
        }
    }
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

pub(crate) fn still_reverted(
    project_id: &str,
    snapshot_id: &str,
    items: &[RevertedChange],
) -> Vec<RevertedChange> {
    if items.is_empty() {
        return Vec::new();
    }
    let Ok(turn_status) = status(project_id, snapshot_id) else {
        return items.to_vec();
    };
    if turn_status.expired {
        return items.to_vec();
    }
    let file_states: BTreeMap<u32, TurnFileState> = turn_status
        .files
        .into_iter()
        .map(|entry| (entry.index, entry.state))
        .collect();
    let mut unit_states: BTreeMap<u32, BTreeMap<String, UnitState>> = BTreeMap::new();
    let mut kept = Vec::new();
    for item in items {
        let Some(unit_id) = item.unit_id.as_deref() else {
            if file_states.get(&item.index).copied() == Some(TurnFileState::Undone) {
                kept.push(item.clone());
            }
            continue;
        };
        let units = unit_states.entry(item.index).or_insert_with(|| {
            preview(project_id, snapshot_id, item.index)
                .map(|file_preview| {
                    file_preview
                        .units
                        .into_iter()
                        .map(|unit| (unit.id, unit.state))
                        .collect()
                })
                .unwrap_or_default()
        });
        let undone = units.get(unit_id).copied().map_or_else(
            || file_states.get(&item.index).copied() == Some(TurnFileState::Undone),
            |state| state == UnitState::Undone,
        );
        if undone {
            kept.push(item.clone());
        }
    }
    kept
}

pub(crate) fn format_reversion_notice(
    scope_label: Option<&str>,
    reverted: &[RevertedChange],
    total_reverted: usize,
) -> String {
    let count = if reverted.is_empty() {
        total_reverted
    } else {
        reverted.len().max(total_reverted)
    };
    let scope_part = match scope_label.filter(|label| !label.trim().is_empty()) {
        Some(label) => format!(" ({label})"),
        None => String::new(),
    };
    let mut lines = vec![format!(
        "Note from Simpleafy: In the previous turn, you made changes outside the allowed edit scope{scope_part}. Simpleafy automatically reverted {count} out-of-scope {} on disk:",
        if count == 1 { "change" } else { "changes" }
    )];
    for item in reverted.iter().take(MAX_NOTICE_ITEMS) {
        let detail = if item.unit_id.is_some() {
            let line = item
                .line
                .map(|n| format!("line {n}"))
                .unwrap_or_else(|| "in-file".into());
            match (item.before.as_deref(), item.after.as_deref()) {
                (Some(before), Some(after)) => {
                    format!("- {} ({line}): \"{before}\" -> \"{after}\"", item.path)
                }
                _ => format!("- {} ({line}, reverted)", item.path),
            }
        } else {
            let action = match item.change {
                TurnChangeKind::Added => "added file reverted",
                TurnChangeKind::Modified => "modified file reverted",
                TurnChangeKind::Deleted => "deleted file restored",
            };
            format!("- {} ({action})", item.path)
        };
        lines.push(detail);
    }
    let omitted = count.saturating_sub(reverted.len().min(MAX_NOTICE_ITEMS));
    if omitted > 0 {
        lines.push(format!(
            "- ... and {omitted} more out-of-scope {} reverted.",
            if omitted == 1 { "change" } else { "changes" }
        ));
    }
    lines.push(
        "Re-read affected files if you need their current disk contents, and keep edits within the declared scope."
            .into(),
    );
    lines.join("\n")
}
