#[tauri::command]
pub async fn verify_citation(
    doi: Option<String>,
    title: Option<String>,
) -> Result<simpleafy_cli::citation::CitationCheck, String> {
    if !simpleafy_cli::app_config::citation_verification_online(&crate::paths::simpleafy_root()?)? {
        return Err("Online citation verification is off.".into());
    }
    simpleafy_cli::citation::verify_citation(doi.as_deref(), title.as_deref()).await
}

use crate::agent_turns::TurnChanges;
use serde::Serialize;
use simpleafy_cli::citation::batch::{verify_library, LibraryVerification};
use std::collections::BTreeMap;
use tauri::Emitter;

pub(crate) struct LibraryChange {
    pub(crate) path: String,
    pub(crate) before: String,
    pub(crate) after: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectVerification {
    project_id: String,
    full: bool,
    libraries: BTreeMap<String, LibraryVerification>,
    errors: Vec<String>,
}

fn read_bib(project: &str, path: &str) -> Result<String, String> {
    String::from_utf8(crate::commands::read_project_file_limited(
        project,
        path,
        16 * 1024 * 1024,
    )?)
    .map_err(|e| e.to_string())
}

async fn verify_project(
    project_id: String,
    snapshot: Option<String>,
) -> Result<ProjectVerification, String> {
    let full = snapshot.is_none();
    let project = project_id.clone();
    let inputs = tauri::async_runtime::spawn_blocking(move || match snapshot {
        Some(id) => Ok(crate::agent_turns::bibliography_changes(&project, &id)?
            .into_iter()
            .map(|lib| (lib.path, Some((lib.before, lib.after))))
            .collect::<Vec<_>>()),
        None => {
            let root = crate::paths::project_dir(&project)?;
            let paths = simpleafy_core::engine_spec::discover_bibliographies(&root)
                .map_err(|e| e.to_string())?;
            Ok::<_, String>(paths.into_iter().map(|path| (path, None)).collect())
        }
    })
    .await
    .map_err(|e| e.to_string())??;
    let root = crate::paths::simpleafy_root()?;
    let mut checked = BTreeMap::new();
    let mut errors = Vec::new();
    for (path, change) in inputs {
        let project = project_id.clone();
        let file = path.clone();
        let current = tauri::async_runtime::spawn_blocking(move || read_bib(&project, &file))
            .await
            .map_err(|e| e.to_string())?;
        let current = match current {
            Ok(current) => current,
            Err(error) => {
                errors.push(format!("{path}: {error}"));
                continue;
            }
        };
        let before = change.as_ref().map(|(before, _)| before.as_str());
        let captured = change
            .as_ref()
            .map(|(_, after)| after.as_str())
            .filter(|after| *after != current);
        match verify_library(&current, before, captured, Some(&root)).await {
            Ok(result) => {
                checked.insert(path, result);
            }
            Err(error) => errors.push(format!("{path}: {error}")),
        }
    }
    Ok(ProjectVerification {
        project_id,
        full,
        libraries: checked,
        errors,
    })
}

pub(crate) fn verify_after_turn(app: &tauri::AppHandle, project: &str, changes: &TurnChanges) {
    let Some(snapshot) = changes.snapshot_id.clone() else {
        return;
    };
    if changes.more_files == 0
        && !changes.files.iter().any(|file| {
            !file.build
                && file.change != crate::agent_turns::TurnChangeKind::Deleted
                && file.path.to_ascii_lowercase().ends_with(".bib")
        })
    {
        return;
    }
    let app = app.clone();
    let project = project.to_owned();
    tauri::async_runtime::spawn(async move {
        let report = verify_project(project.clone(), Some(snapshot))
            .await
            .unwrap_or_else(|error| ProjectVerification {
                project_id: project,
                full: false,
                libraries: BTreeMap::new(),
                errors: vec![error],
            });
        if !report.errors.is_empty()
            || report
                .libraries
                .values()
                .any(|lib| lib.unchecked > 0 || !lib.entries.is_empty())
        {
            if let Some(label) = crate::project_windows::owner_of(&report.project_id) {
                let _ = app.emit_to(
                    tauri::EventTarget::webview_window(label),
                    "bibliography-verified",
                    report,
                );
            }
        }
    });
}

#[tauri::command]
pub async fn verify_project_bibliography(
    webview: tauri::Webview,
    project_id: String,
) -> Result<ProjectVerification, String> {
    if !crate::project_windows::is_project_webview(&webview) {
        return Err(crate::i18n::t("errors.notProjectWindow"));
    }
    crate::project_windows::refuse_if_open_elsewhere(&webview, &project_id)?;
    verify_project(project_id, None).await
}

#[tauri::command]
pub async fn set_citation_verification_online(
    webview: tauri::Webview,
    enabled: bool,
) -> Result<(), String> {
    if !crate::project_windows::is_project_webview(&webview) {
        return Err(crate::i18n::t("errors.notProjectWindow"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        crate::config::update_config(|config| {
            config.citation_verification_online = enabled;
            Ok(())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryUpdate {
    path: String,
    key: String,
    content_hash: String,
    source: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewedEntryUpdate {
    changes: TurnChanges,
    project_state: crate::project::ProjectStateChanged,
}

#[tauri::command]
pub async fn update_verified_entry(
    app: tauri::AppHandle,
    webview: tauri::Webview,
    state: tauri::State<'_, crate::state::AppState>,
    project_id: String,
    update: EntryUpdate,
    expected_generation: u64,
) -> Result<ReviewedEntryUpdate, String> {
    if !crate::project_windows::is_project_webview(&webview)
        || !update.path.to_ascii_lowercase().ends_with(".bib")
    {
        return Err("Select a project bibliography entry.".into());
    }
    crate::project_windows::refuse_if_open_elsewhere(&webview, &project_id)?;
    let project = project_id.clone();
    let mutation = crate::project::mutate_project_worktree(
        &state,
        project_id.clone(),
        Some(expected_generation),
        move |_| {
            let target = crate::project::resolve_in_project(&project, &update.path)?;
            let bytes = crate::commands::read_regular_file_limited(
                &target,
                &update.path,
                16 * 1024 * 1024,
            )?;
            let before = String::from_utf8(bytes).map_err(|e| e.to_string())?;
            let after = simpleafy_cli::citation::batch::apply_verified_fields(
                &before,
                &update.key,
                &update.content_hash,
                &update.source,
                &crate::paths::simpleafy_root()?,
            )?;
            if after == before {
                return Err("The entry already matches the verified fields.".into());
            }
            let changes =
                crate::agent_turns::record_tool_edit(&project, &update.path, &before, &after)?;
            let changed = crate::project::write_project_bytes(
                &project,
                &target,
                &update.path,
                after.as_bytes(),
            )?;
            Ok((changes, changed))
        },
    )
    .await?;
    let project_state = crate::project::publish_project_state_changed(
        &app,
        &state,
        &project_id,
        mutation.project,
        "update-verified-entry",
        true,
        Some(mutation.generation),
    )?;
    Ok(ReviewedEntryUpdate {
        changes: mutation.value?,
        project_state,
    })
}
