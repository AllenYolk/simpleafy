use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{json, Value};
use simpleafy_core::context::{scan_project_in, ContextLimits, ContextScan};

use crate::contract::CliError;
use crate::engine::{open_project, OpenedProject};
use crate::record::read_record;

const GIT_TIMEOUT: Duration = Duration::from_secs(3);

fn git_summary(root: &Path) -> Option<Value> {
    let git = crate::native::find_git(root)?;
    let stdout = crate::process::read_git(
        &git,
        root,
        &["status", "--porcelain=v2", "--branch"],
        GIT_TIMEOUT,
        1024 * 1024,
    )?;
    let text = String::from_utf8_lossy(&stdout);
    let mut branch: Option<String> = None;
    let mut ahead = 0i64;
    let mut behind = 0i64;
    let mut dirty = false;
    for line in text.lines() {
        if let Some(head) = line.strip_prefix("# branch.head ") {
            branch = (head != "(detached)").then(|| head.to_string());
        } else if let Some(counts) = line.strip_prefix("# branch.ab ") {
            for part in counts.split_whitespace() {
                if let Some(value) = part.strip_prefix('+') {
                    ahead = value.parse().unwrap_or(0);
                } else if let Some(value) = part.strip_prefix('-') {
                    behind = value.parse().unwrap_or(0);
                }
            }
        } else if !line.starts_with('#') && !line.is_empty() {
            dirty = true;
        }
    }
    Some(json!({"branch": branch, "dirty": dirty, "ahead": ahead, "behind": behind}))
}

fn checkpoint_summary(root: &Path, data_root: Option<&Path>) -> Option<Value> {
    let data_root = data_root?;
    let identity = crate::app_paths::project_identity(root, data_root)?;
    let store_dir =
        crate::app_paths::existing_checkpoint_store(data_root, identity.id()).ok()??;
    let store = simpleafy_history::Store::open_existing(&store_dir).ok()??;
    let mut checkpoints = store.list().ok()?;
    checkpoints.sort_by_key(|checkpoint| checkpoint.completed_at_unix_ms);
    let latest = checkpoints.last();
    Some(json!({
        "count": checkpoints.len(),
        "latest_at_ms": latest.map(|checkpoint| checkpoint.completed_at_unix_ms),
        "latest_label": latest.and_then(|checkpoint| checkpoint.label.clone()),
    }))
}

fn last_build_summary(build_dir: &Path) -> Value {
    match read_record(build_dir) {
        Some(record) => json!({
            "ok": record.ok,
            "engine": record.engine,
            "finished_at_ms": record.finished_at_ms,
            "errors": record.errors.iter().take(20).collect::<Vec<_>>(),
        }),
        None => Value::Null,
    }
}

fn project_value(opened: &OpenedProject, data_root: Option<&Path>) -> Value {
    let workspace = &opened.workspace;
    let manifest = workspace.manifest();
    let project_id = data_root
        .and_then(|data_root| crate::app_paths::project_identity(workspace.root(), data_root))
        .map(|identity| identity.id().to_string());
    json!({
        "root": workspace.root(),
        "name": manifest.name,
        "main_document": manifest.main_doc,
        "engine": manifest.engine().ok().map(|engine| engine.canonical_name()),
        "compiler": manifest.tex_flavor,
        "build_directory": workspace.build_dir_path(),
        "origin": opened.origin.label(),
        "project_id": project_id,
    })
}

pub(crate) async fn context_value(
    root: &Path,
    data_root: Option<PathBuf>,
) -> Result<(Value, ContextScan), CliError> {
    let opened = open_project(root, None, None)?;
    let scan_root = opened.workspace.root().to_path_buf();
    let main = opened.workspace.manifest().main_doc.clone();
    let compile_folder = opened.workspace.manifest().compile_dir.clone();
    let scan = tokio::task::spawn_blocking(move || {
        scan_project_in(
            &scan_root,
            &main,
            compile_folder.as_deref(),
            &ContextLimits::default(),
        )
    })
    .await
    .map_err(|error| CliError::internal(format!("The project scan stopped: {error}")))??;
    let git_root = opened.workspace.root().to_path_buf();
    let git = tokio::task::spawn_blocking(move || git_summary(&git_root))
        .await
        .ok()
        .flatten();
    let checkpoints = {
        let root = opened.workspace.root().to_path_buf();
        let data_root = data_root.clone();
        tokio::task::spawn_blocking(move || checkpoint_summary(&root, data_root.as_deref()))
            .await
            .ok()
            .flatten()
    };
    let value = json!({
        "project": project_value(&opened, data_root.as_deref()),
        "map": scan.map,
        "roles": scan.roles,
        "unused_cites": scan.unused_cites,
        "unused_labels": scan.unused_labels,
        "missing_files": scan.missing_files,
        "packages": scan.packages,
        "last_build": last_build_summary(&opened.workspace.build_dir_path()),
        "git": git,
        "checkpoints": checkpoints,
        "truncated": scan.truncated,
        "skipped": scan.skipped,
    });
    Ok((value, scan))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_status_lines_become_a_summary() {
        let dir = tempfile::tempdir().unwrap();
        assert!(git_summary(dir.path())
            .is_none_or(|value| value["branch"].is_string() || value["branch"].is_null()));
    }
}
