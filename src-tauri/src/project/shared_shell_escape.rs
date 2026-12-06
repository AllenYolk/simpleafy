use tauri::async_runtime::Mutex;

use super::ProjectMeta;

/// Turn external commands on or off for a project. Shared projects are gone,
/// so there is no second computer to confirm with and no warning to show.
pub(crate) async fn change(
    project_id: &str,
    allow: bool,
    compile_lock: &Mutex<()>,
) -> Result<ProjectMeta, String> {
    let _guard = compile_lock.lock().await;
    super::set_project_shell_escape_unlocked(project_id, allow, None)
}
