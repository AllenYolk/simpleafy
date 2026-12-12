use std::path::{Path, PathBuf};

use biblatex::ChunksExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use simpleafy_doctools::bib_parse::parse_library;

pub(crate) const MAX_LIBRARY_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedEntry {
    key: String,
    title: String,
    author: String,
    year: String,
    doi: Option<String>,
    bibtex: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedBibliography {
    exists: bool,
    content: String,
    content_hash: String,
    entries: Vec<SharedEntry>,
}

pub(crate) fn library_path() -> Result<PathBuf, String> {
    Ok(crate::paths::simpleafy_root()?.join("library.bib"))
}

pub(crate) fn lock_library(root: &Path) -> Result<std::fs::File, String> {
    std::fs::create_dir_all(root).map_err(|error| error.to_string())?;
    let path = root.join(".library-bib.lock");
    if std::fs::symlink_metadata(&path).is_ok_and(|meta| !meta.is_file()) {
        return Err("The shared bibliography lock is not a regular file.".into());
    }
    let mut options = std::fs::OpenOptions::new();
    options.read(true).write(true).create(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW);
    }
    let lock = options.open(path).map_err(|error| error.to_string())?;
    simpleafy_core::locking::lock_file(&lock, true, simpleafy_core::locking::STORAGE_LOCK_TIMEOUT)
        .map_err(|error| error.to_string())?;
    Ok(lock)
}

fn read_at(path: &Path) -> Result<SharedBibliography, String> {
    let exists = match std::fs::symlink_metadata(path) {
        Ok(_) => true,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
        Err(error) => return Err(error.to_string()),
    };
    let content = if exists {
        String::from_utf8(crate::commands::read_regular_file_limited(
            path,
            "library.bib",
            MAX_LIBRARY_BYTES,
        )?)
        .map_err(|error| error.to_string())?
    } else {
        String::new()
    };
    let library = parse_library(&content)?;
    let mut entries = Vec::new();
    for entry in library.iter() {
        let mut portable = entry.clone();
        portable.remove("crossref");
        let field = |name| {
            entry
                .get(name)
                .map(|chunks| chunks.format_verbatim())
                .unwrap_or_default()
        };
        entries.push(SharedEntry {
            key: entry.key.clone(),
            title: field("title"),
            author: field("author"),
            year: entry
                .get("year")
                .map(|chunks| chunks.format_verbatim())
                .unwrap_or_else(|| simpleafy_core::bibkey::year_of(&field("date"))),
            doi: entry.get("doi").map(|chunks| chunks.format_verbatim()),
            bibtex: portable
                .to_bibtex_string()
                .map_err(|error| error.to_string())?,
        });
    }
    Ok(SharedBibliography {
        exists,
        content_hash: format!("{:x}", Sha256::digest(content.as_bytes())),
        content,
        entries,
    })
}

fn write_at(path: &Path, content: &str, expected_hash: &str) -> Result<SharedBibliography, String> {
    if content.len() as u64 > MAX_LIBRARY_BYTES {
        return Err("The shared bibliography exceeds 16 MB.".into());
    }
    parse_library(content)?;
    let _lock = lock_library(
        path.parent()
            .ok_or("Missing shared bibliography directory.")?,
    )?;
    let current = read_at(path)?;
    if current.content_hash != expected_hash {
        return Err("The shared bibliography changed. Reload it before saving.".into());
    }
    simpleafy_core::atomic::write_atomic(path, content.as_bytes())
        .map_err(|error| error.to_string())?;
    read_at(path)
}

#[tauri::command]
pub async fn read_shared_bibliography(
    webview: tauri::Webview,
) -> Result<SharedBibliography, String> {
    if !crate::project_windows::is_project_webview(&webview) {
        return Err(crate::i18n::t("errors.notProjectWindow"));
    }
    tauri::async_runtime::spawn_blocking(|| read_at(&library_path()?))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_shared_bibliography(
    webview: tauri::Webview,
    content: String,
    expected_hash: String,
) -> Result<SharedBibliography, String> {
    if !crate::project_windows::is_project_webview(&webview) {
        return Err(crate::i18n::t("errors.notProjectWindow"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        write_at(&library_path()?, &content, &expected_hash)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedEntry {
    key: String,
    project_state: crate::project::ProjectStateChanged,
}

fn copy_entry(
    root: &Path,
    target: &Path,
    entry: &SharedEntry,
) -> Result<(String, Option<String>), String> {
    for path in
        simpleafy_core::engine_spec::discover_bibliographies(root).map_err(|e| e.to_string())?
    {
        let bytes = crate::commands::read_regular_file_limited(
            &root.join(&path),
            &path,
            MAX_LIBRARY_BYTES,
        )?;
        let text = String::from_utf8(bytes).map_err(|e| e.to_string())?;
        let bib = parse_library(&text)?;
        if bib.get(&entry.key).is_some() {
            return Ok((entry.key.clone(), None));
        }
        if let Some(doi) = &entry.doi {
            if let Some(key) = simpleafy_core::bibkey::find_key_by_doi(&text, doi) {
                return Ok((key, None));
            }
            let wanted = simpleafy_cli::literature::sources::normalize_doi(doi)
                .map(|value| value.to_ascii_lowercase());
            if wanted.is_some() {
                if let Some(found) = bib.iter().find(|candidate| {
                    candidate
                        .get("doi")
                        .and_then(|chunks| {
                            simpleafy_cli::literature::sources::normalize_doi(
                                &chunks.format_verbatim(),
                            )
                        })
                        .is_some_and(|value| Some(value.to_ascii_lowercase()) == wanted)
                }) {
                    return Ok((found.key.clone(), None));
                }
            }
        }
    }
    let current = if target.exists() {
        String::from_utf8(crate::commands::read_regular_file_limited(
            target,
            "project bibliography",
            MAX_LIBRARY_BYTES,
        )?)
        .map_err(|e| e.to_string())?
    } else {
        String::new()
    };
    parse_library(&current)?;
    Ok((
        entry.key.clone(),
        Some(simpleafy_core::bibkey::append_entries(
            &current,
            std::slice::from_ref(&entry.bibtex),
        )),
    ))
}

#[tauri::command]
pub async fn import_shared_entry(
    app: tauri::AppHandle,
    webview: tauri::Webview,
    state: tauri::State<'_, crate::state::AppState>,
    project_id: String,
    key: String,
    target: String,
    expected_generation: u64,
) -> Result<ImportedEntry, String> {
    if !crate::project_windows::is_project_webview(&webview) {
        return Err(crate::i18n::t("errors.notProjectWindow"));
    }
    crate::project_windows::refuse_if_open_elsewhere(&webview, &project_id)?;
    if !target.to_ascii_lowercase().ends_with(".bib") {
        return Err("Choose a project .bib file.".into());
    }
    let project = project_id.clone();
    let mutation = crate::project::mutate_project_worktree(
        &state,
        project_id.clone(),
        Some(expected_generation),
        move |root| {
            let library = read_at(&library_path()?)?;
            let entry = library
                .entries
                .iter()
                .find(|entry| entry.key == key)
                .ok_or("The shared entry no longer exists. Refresh the library.")?;
            let path = crate::project::resolve_in_project(&project, &target)?;
            let (key, content) = copy_entry(root, &path, entry)?;
            let changed = match content {
                Some(content) => crate::project::write_project_bytes(
                    &project,
                    &path,
                    &target,
                    content.as_bytes(),
                )?,
                None => false,
            };
            Ok((key, changed))
        },
    )
    .await?;
    let project_state = crate::project::publish_project_state_changed(
        &app,
        &state,
        &project_id,
        mutation.project,
        "import-shared-reference",
        true,
        Some(mutation.generation),
    )?;
    Ok(ImportedEntry {
        key: mutation.value?,
        project_state,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_library_can_be_created_and_stale_edits_are_refused() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("library.bib");
        let missing = read_at(&path).unwrap();
        assert!(!missing.exists && missing.entries.is_empty());
        let saved = write_at(
            &path,
            "@article{stable,title={Shared paper},year={2024}}",
            &missing.content_hash,
        )
        .unwrap();
        assert_eq!(saved.entries[0].key, "stable");
        assert!(
            write_at(&path, "@misc{other,title={Other}}", &missing.content_hash)
                .err()
                .unwrap()
                .contains("changed")
        );
        assert_eq!(read_at(&path).unwrap().content, saved.content);
    }

    #[test]
    fn a_copy_is_portable_preserves_the_key_and_reuses_matching_project_records() {
        let shared = tempfile::tempdir().unwrap();
        let library = shared.path().join("library.bib");
        let original = "@string{venue={Proceedings}}
@proceedings{parent,title=venue,year={2024}}
@inproceedings{stable,title={A chapter},crossref={parent},doi={10.1/example}}";
        std::fs::write(&library, original).unwrap();
        let catalog = read_at(&library).unwrap();
        let entry = catalog
            .entries
            .iter()
            .find(|entry| entry.key == "stable")
            .unwrap();
        assert!(!entry.bibtex.contains("crossref"));
        let project = tempfile::tempdir().unwrap();
        let target = project.path().join("refs.bib");
        let (key, body) = copy_entry(project.path(), &target, entry).unwrap();
        assert_eq!(key, "stable");
        let body = body.unwrap();
        let copied = parse_library(&body).unwrap();
        assert_eq!(
            copied
                .get("stable")
                .unwrap()
                .get("booktitle")
                .unwrap()
                .format_verbatim(),
            "Proceedings"
        );
        std::fs::write(&target, body).unwrap();
        assert!(copy_entry(project.path(), &target, entry)
            .unwrap()
            .1
            .is_none());
        std::fs::write(
            &target,
            "@article{projectKey,doi={https://doi.org/10.1/EXAMPLE}}",
        )
        .unwrap();
        let reused = copy_entry(project.path(), &target, entry).unwrap();
        assert_eq!(reused.0, "projectKey");
        assert!(reused.1.is_none());
        assert_eq!(std::fs::read_to_string(&library).unwrap(), original);
    }

    #[cfg(unix)]
    #[test]
    fn shared_library_links_are_refused() {
        let root = tempfile::tempdir().unwrap();
        std::fs::write(root.path().join("outside.bib"), "@misc{private}").unwrap();
        let path = root.path().join("library.bib");
        std::os::unix::fs::symlink(root.path().join("outside.bib"), &path).unwrap();
        assert!(read_at(&path).is_err());
        assert!(write_at(&path, "@misc{replace}", "").is_err());
    }
}
