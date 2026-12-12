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
            require_writable_bibliography(&project, &update.path)?;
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

const FROZEN: &str =
    "The bibliography is frozen. Unfreeze it in References before editing .bib files.";

#[derive(serde::Serialize, serde::Deserialize)]
struct FrozenFile {
    path: String,
    #[cfg(not(unix))]
    readonly: bool,
    #[cfg(all(unix, not(target_os = "macos")))]
    mode: u32,
    #[cfg(target_os = "macos")]
    flags: u32,
}

fn protect_bibliography_file(
    root: &std::path::Path,
    file: &FrozenFile,
    freeze: bool,
) -> Result<(), String> {
    let path = crate::sandbox::resolve_within(root, &file.path)?;
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW);
    }
    let opened = options.open(&path).map_err(|e| e.to_string())?;
    let metadata = opened.metadata().map_err(|e| e.to_string())?;
    if !metadata.is_file() {
        return Err("The bibliography path is no longer a regular file.".into());
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::fd::AsRawFd;
        let flags = if freeze {
            file.flags | libc::UF_IMMUTABLE
        } else {
            file.flags
        };
        if unsafe { libc::fchflags(opened.as_raw_fd(), flags) } != 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let mut permissions = metadata.permissions();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            permissions.set_mode(if freeze {
                file.mode & !0o222
            } else {
                file.mode
            });
        }
        #[cfg(not(unix))]
        permissions.set_readonly(if freeze { true } else { file.readonly });
        opened
            .set_permissions(permissions)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn change_bibliography_freeze(project: &str, frozen: bool) -> Result<(), String> {
    let location = crate::project_location::locate(project)?;
    let state_path = crate::paths::private_state_file(&location, "bibliography-frozen.json")?;
    if frozen {
        if bibliography_frozen(project)? {
            return Ok(());
        }
        let mut files = Vec::new();
        for path in simpleafy_core::engine_spec::discover_bibliographies(&location.root)
            .map_err(|e| e.to_string())?
        {
            let metadata =
                std::fs::symlink_metadata(location.root.join(&path)).map_err(|e| e.to_string())?;
            if !metadata.is_file() {
                return Err("Freeze requires regular bibliography files.".into());
            }
            #[cfg(all(unix, not(target_os = "macos")))]
            use std::os::unix::fs::MetadataExt;
            files.push(FrozenFile {
                path,
                #[cfg(not(unix))]
                readonly: metadata.permissions().readonly(),
                #[cfg(all(unix, not(target_os = "macos")))]
                mode: metadata.mode(),
                #[cfg(target_os = "macos")]
                flags: std::os::macos::fs::MetadataExt::st_flags(&metadata),
            });
        }
        crate::sandbox::atomic_write(
            &state_path,
            &serde_json::to_vec(&files).map_err(|e| e.to_string())?,
        )?;
        for file in &files {
            if let Err(error) = protect_bibliography_file(&location.root, file, true) {
                let rollback = files
                    .iter()
                    .try_for_each(|file| protect_bibliography_file(&location.root, file, false));
                return match rollback {
                    Ok(()) => {
                        std::fs::remove_file(&state_path).map_err(|e|e.to_string())?;
                        Err(format!("Could not freeze {}: {error}",file.path))
                    }
                    Err(rollback) => Err(format!("Could not freeze {}: {error}. Restoring permissions also failed: {rollback}. Retry unfreezing.",file.path)),
                };
            }
        }
    } else {
        let files: Vec<FrozenFile> = match std::fs::read(&state_path) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string())?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(error.to_string()),
        };
        for file in &files {
            if let Err(error) = protect_bibliography_file(&location.root, file, false) {
                let rollback = files
                    .iter()
                    .try_for_each(|file| protect_bibliography_file(&location.root, file, true));
                return Err(match rollback {
                    Ok(()) => format!("Could not unfreeze {}: {error}",file.path),
                    Err(rollback) => format!("Could not unfreeze {}: {error}. Restoring freeze protection also failed: {rollback}. Retry unfreezing.",file.path),
                });
            }
        }
        std::fs::remove_file(&state_path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub(crate) fn restore_frozen_file(
    project: &str,
    path: &str,
    target: &std::path::Path,
    before: Option<&[u8]>,
) -> Result<(), String> {
    let location = crate::project_location::locate(project)?;
    let bytes = std::fs::read(
        location
            .private_state_dir()
            .join("bibliography-frozen.json"),
    )
    .map_err(|e| e.to_string())?;
    let files: Vec<FrozenFile> = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    let frozen = files.iter().find(|file| file.path == path);
    if target.exists() {
        if let Some(file) = frozen {
            protect_bibliography_file(&location.root, file, false)?;
        }
    }
    let result = match before {
        Some(bytes) => crate::sandbox::atomic_write(target, bytes),
        None => std::fs::remove_file(target).map_err(|e| e.to_string()),
    };
    if target.exists() {
        if let Some(file) = frozen {
            protect_bibliography_file(&location.root, file, true)?;
        }
    }
    result
}

pub(crate) fn bibliography_frozen(project: &str) -> Result<bool, String> {
    let location = match crate::project_location::locate(project) {
        Ok(location) => location,
        Err(crate::project_location::LocateError::NotFound(_)) => return Ok(false),
        Err(error) => return Err(error.into()),
    };
    let path = location
        .private_state_dir()
        .join("bibliography-frozen.json");
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice::<Vec<FrozenFile>>(&bytes)
            .map(|_| true)
            .map_err(|e| format!("Invalid bibliography freeze state: {e}")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.to_string()),
    }
}

pub(crate) fn require_writable_bibliography(project: &str, path: &str) -> Result<(), String> {
    if path.to_ascii_lowercase().ends_with(".bib") && bibliography_frozen(project)? {
        return Err(FROZEN.into());
    }
    Ok(())
}

#[tauri::command]
pub async fn get_bibliography_frozen(project_id: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || bibliography_frozen(&project_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_bibliography_frozen(
    app: tauri::AppHandle,
    webview: tauri::Webview,
    state: tauri::State<'_, crate::state::AppState>,
    project_id: String,
    frozen: bool,
) -> Result<crate::project::ProjectStateChanged, String> {
    if !crate::project_windows::is_project_webview(&webview) {
        return Err(crate::i18n::t("errors.notProjectWindow"));
    }
    crate::project_windows::refuse_if_open_elsewhere(&webview, &project_id)?;
    let project = project_id.clone();
    let meta = tauri::async_runtime::spawn_blocking(move || {
        let _lock = crate::worktree_lock::ProjectWorktreeLock::exclusive(&project)?;
        if crate::cloud::gate::is_project_busy(&project) {
            return Err(
                "Wait for the current agent turn before changing bibliography freeze.".into(),
            );
        }
        change_bibliography_freeze(&project, frozen)?;
        crate::project::read_meta(&project)
    })
    .await
    .map_err(|e| e.to_string())??;
    crate::project::publish_project_state_changed(
        &app,
        &state,
        &project_id,
        meta,
        "bibliography-freeze",
        true,
        None,
    )
}

#[cfg(test)]
mod freeze_tests {
    use super::*;

    #[test]
    fn freeze_blocks_app_and_direct_writes_keeps_verification_readable_and_thaws() {
        let _env = crate::paths::data_dir_env_lock();
        let data = tempfile::tempdir().unwrap();
        std::env::set_var("SIMPLEAFY_DATA_DIR", data.path());
        let project = "freeze-bibliography";
        let root = crate::paths::create_project_dir(project).unwrap();
        let original = "@misc{key,note={A real entry}}";
        std::fs::write(root.join("refs.bib"), original).unwrap();
        struct Thaw(&'static str);
        impl Drop for Thaw {
            fn drop(&mut self) {
                let _ = change_bibliography_freeze(self.0, false);
                std::env::remove_var("SIMPLEAFY_DATA_DIR");
            }
        }
        let _thaw = Thaw(project);
        change_bibliography_freeze(project, true).unwrap();
        assert!(bibliography_frozen(project).unwrap());
        assert!(require_writable_bibliography(project, "refs.bib")
            .unwrap_err()
            .contains("frozen"));
        let direct = std::fs::write(root.join("refs.bib"), "replacement");
        assert!(direct.is_err());
        assert_eq!(
            std::fs::read_to_string(root.join("refs.bib")).unwrap(),
            original
        );
        let begin = crate::agent_turns::begin(project, "Frozen test");
        let location = crate::project_location::locate(project).unwrap();
        let state_bytes = std::fs::read(
            location
                .private_state_dir()
                .join("bibliography-frozen.json"),
        )
        .unwrap();
        let frozen_files: Vec<FrozenFile> = serde_json::from_slice(&state_bytes).unwrap();
        protect_bibliography_file(&root, &frozen_files[0], false).unwrap();
        std::fs::write(
            root.join("refs.bib"),
            "@misc{key,note={Changed outside the app}}",
        )
        .unwrap();
        let changes =
            crate::agent_turns::finish(project, begin.snapshot_id.as_deref().unwrap(), None);
        let app = tauri::test::mock_builder()
            .manage(crate::state::AppState::default())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        use tauri::Manager;
        tauri::async_runtime::block_on(crate::bib_clean::clean_after_turn(
            app.handle(),
            &app.state::<crate::state::AppState>(),
            project,
            changes,
            None,
        ))
        .unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("refs.bib")).unwrap(),
            original
        );
        assert!(std::fs::write(root.join("refs.bib"), "blocked again").is_err());
        let verified =
            tauri::async_runtime::block_on(verify_library(original, None, None, None)).unwrap();
        assert_eq!(verified.entries.len(), 1);
        let generation = crate::project::project_mutation_generation(project.into()).unwrap();
        assert!(crate::project::admit_project_file_write(
            project.into(),
            "refs.bib".into(),
            Some(generation)
        )
        .and_then(|write| write.write(b"replacement"))
        .is_err());
        change_bibliography_freeze(project, false).unwrap();
        assert!(!bibliography_frozen(project).unwrap());
        require_writable_bibliography(project, "refs.bib").unwrap();
        std::fs::write(root.join("refs.bib"), "replacement").unwrap();
    }
}
