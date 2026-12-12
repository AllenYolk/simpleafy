use simpleafy_doctools::bib_clean::{apply_plan_to, plan_project, BackupLocation, CleanOutcome};

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppCleanOutcome {
    #[serde(flatten)]
    pub outcome: CleanOutcome,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_state: Option<crate::project::ProjectStateChanged>,
}

fn backup_location(project_id: &str) -> Result<BackupLocation, String> {
    let location = crate::project_location::locate(project_id)?;
    Ok(match location.kind {
        crate::project_location::ProjectKind::Library => BackupLocation::InProject,
        crate::project_location::ProjectKind::Linked => {
            BackupLocation::External(crate::paths::state_subdirectory(&location, "backups")?)
        }
    })
}

#[tauri::command]
pub async fn clean_bibtex_library(
    app: tauri::AppHandle,
    state: tauri::State<'_, crate::state::AppState>,
    project_id: String,
    bib_path: String,
    apply: bool,
    preview_token: Option<String>,
    expected_generation: Option<u64>,
) -> Result<AppCleanOutcome, String> {
    if apply {
        crate::citation::require_writable_bibliography(&project_id, &bib_path)?;
    }
    if !apply {
        return tauri::async_runtime::spawn_blocking(move || {
            let _lock = crate::worktree_lock::ProjectWorktreeLock::shared(&project_id)?;
            let root = crate::paths::project_dir(&project_id)?;
            let plan = plan_project(&root, &bib_path).map_err(|error| error.message)?;
            Ok(AppCleanOutcome {
                outcome: plan.into_outcome(),
                project_state: None,
            })
        })
        .await
        .map_err(|e| e.to_string())?;
    }
    let token = preview_token.ok_or("Preview the changes before applying them.")?;
    let backup_project_id = project_id.clone();
    let mutation = crate::project::mutate_project_worktree(
        &state,
        project_id.clone(),
        expected_generation,
        move |root| {
            crate::citation::require_writable_bibliography(&backup_project_id, &bib_path)?;
            let backups = backup_location(&backup_project_id)?;
            let plan = plan_project(root, &bib_path).map_err(|error| error.message)?;
            let changed = plan.changes_files();
            Ok((
                apply_plan_to(plan, &token, &backups).map_err(|error| error.message)?,
                changed,
            ))
        },
    )
    .await?;
    let event = crate::project::publish_project_state_changed(
        &app,
        &state,
        &project_id,
        mutation.project,
        "clean-reference-library",
        true,
        Some(mutation.generation),
    )?;
    let outcome = mutation.value?;
    Ok(AppCleanOutcome {
        outcome,
        project_state: Some(event),
    })
}

pub(crate) async fn clean_after_turn<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &crate::state::AppState,
    project: &str,
    changes: crate::agent_turns::TurnChanges,
    scope: Option<crate::agent_turns::ResolvedScope>,
) -> Result<crate::agent_turns::TurnChanges, String> {
    if crate::citation::bibliography_frozen(project)? {
        if let Some(snapshot) = changes.snapshot_id.clone() {
            let paths = match crate::agent_turns::reconcile_frozen_bibliography(
                app,
                state,
                project.to_owned(),
                snapshot,
            )
            .await
            {
                Ok(paths) => paths,
                Err(error) => {
                    crate::cloud::gate::mark_reconcile_blocked(project);
                    return Err(error);
                }
            };
            if !paths.is_empty() {
                use tauri::Emitter;
                if let Some(label) = crate::project_windows::owner_of(project) {
                    let _=app.emit_to(tauri::EventTarget::webview_window(label),"bibliography-cleanup-notice",
                        serde_json::json!({"projectId":project,"notes":[format!("Changes to the frozen bibliography were rejected and restored: {}",paths.join(", "))]}));
                }
            }
        }
        return Ok(changes);
    }
    let Some(snapshot) = changes.snapshot_id.clone() else {
        return Ok(changes);
    };
    if changes.unavailable.is_some()
        || (changes.more_files == 0
            && !changes.files.iter().any(|file| {
                !file.build
                    && file.change != crate::agent_turns::TurnChangeKind::Deleted
                    && file.path.to_ascii_lowercase().ends_with(".bib")
            }))
    {
        return Ok(changes);
    }
    let project_id = project.to_owned();
    let operation_project = project_id.clone();
    let guard = crate::cloud::gate::acquire_turn_work_guard(project);
    let mutation =
        crate::project::mutate_project_worktree(state, project_id.clone(), None, move |root| {
            let _guard = guard;
            let libraries =
                crate::agent_turns::bibliography_changes(&operation_project, &snapshot)?;
            let mut result = changes;
            let mut wrote = false;
            let mut notes = Vec::new();
            for library in libraries {
                let target = crate::project::resolve_in_project(&operation_project, &library.path)?;
                if std::fs::read_to_string(&target).map_err(|e| e.to_string())? != library.after {
                    continue;
                }
                let plan = simpleafy_doctools::bib_clean::plan_turn_cleanup(
                    root,
                    &library.path,
                    |path, _, after| {
                        scope
                            .as_ref()
                            .is_none_or(|scope| scope.path == path && !scope.touches_frozen(after))
                    },
                )
                .map_err(|e| e.message)?;
                notes.extend(plan.outcome().actions.iter().filter_map(|action| {
                    action
                        .field
                        .as_ref()
                        .map(|field| format!("{}: {field}", library.path))
                }));
                if !plan.changes_files() {
                    continue;
                }
                let edits = plan
                    .changes()
                    .map(|(path, before, after)| {
                        (
                            simpleafy_core::slash_path(
                                path.strip_prefix(root).expect("planned project path"),
                            ),
                            before.to_owned(),
                            after.to_owned(),
                        )
                    })
                    .collect::<Vec<_>>();
                // Persist undo data before the filesystem transaction, so a crash cannot lose the originals.
                result =
                    crate::agent_turns::append_tool_changes(&operation_project, &snapshot, &edits)?;
                let token = plan.token().to_owned();
                match apply_plan_to(plan, &token, &backup_location(&operation_project)?) {
                    Ok(_) => wrote = true,
                    Err(error) => {
                        // The plan rolls back committed files. Keep its recorded originals available
                        // if any rollback failed, and publish the resulting state for review.
                        notes.push(format!("{}: {}", library.path, error.message));
                        wrote = true;
                        break;
                    }
                }
            }
            Ok(((result, notes, wrote), wrote))
        })
        .await?;
    crate::project::publish_project_state_changed(
        app,
        state,
        &project_id,
        mutation.project,
        "automatic-reference-cleanup",
        mutation
            .value
            .as_ref()
            .map_or(true, |(_, _, changed)| *changed),
        Some(mutation.generation),
    )?;
    let (changes, notes, _) = mutation.value?;
    if !notes.is_empty() {
        use tauri::Emitter;
        if let Some(label) = crate::project_windows::owner_of(&project_id) {
            let _ = app.emit_to(
                tauri::EventTarget::webview_window(label),
                "bibliography-cleanup-notice",
                serde_json::json!({"projectId":project_id,"notes":notes}),
            );
        }
    }
    Ok(changes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linked_reference_backups_go_to_central_state() {
        let _env_guard = crate::paths::data_dir_env_lock();
        let data = tempfile::tempdir().unwrap();
        let folders = tempfile::tempdir().unwrap();
        std::env::set_var("SIMPLEAFY_DATA_DIR", data.path());
        let folder = folders.path().join("thesis");
        std::fs::create_dir(&folder).unwrap();
        let record = crate::linked_registry::register_folder_for_test(&folder);
        let project = crate::paths::create_project_dir("paper").unwrap();

        let linked = backup_location(&record.id).unwrap();
        let state = crate::paths::existing_linked_root()
            .unwrap()
            .unwrap()
            .join(&record.id);
        assert_eq!(linked, BackupLocation::External(state.join("backups")));
        assert!(state.join("backups").is_dir());
        assert_eq!(backup_location("paper").unwrap(), BackupLocation::InProject);
        assert!(!folder.join(".simpleafy").exists());
        assert!(!project.join(".simpleafy").exists());
        std::env::remove_var("SIMPLEAFY_DATA_DIR");
    }
}
