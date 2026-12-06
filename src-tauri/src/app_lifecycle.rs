//! The app's exit path: the agent's work stops before the app quits.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::Manager;

pub fn lifecycle_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    let started = Arc::new(AtomicBool::new(false));
    let settled = Arc::new(AtomicBool::new(false));
    tauri::plugin::Builder::new("app-lifecycle")
        .on_event(move |app, event| match event {
            tauri::RunEvent::ExitRequested { api, code, .. } => {
                if settled.load(Ordering::Acquire) || !crate::quit_gate::flush_confirmed() {
                    return;
                }
                api.prevent_exit();
                if started.swap(true, Ordering::AcqRel) {
                    return;
                }
                let app = app.clone();
                let settled = settled.clone();
                let code = code.unwrap_or(0);
                tauri::async_runtime::spawn(async move {
                    shutdown(&app).await;
                    settled.store(true, Ordering::Release);
                    app.exit(code);
                });
            }
            _ => {}
        })
        .build()
}

/// Stops the agent's work and the ACP runtime before the app exits.
pub(crate) async fn shutdown<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let (Some(agent), Some(exec)) = (
        app.try_state::<crate::agent::AgentState>(),
        app.try_state::<crate::agent_exec::AgentExecState>(),
    ) {
        crate::agent::cancel_session_work(agent.inner(), exec.inner(), "app-shutdown").await;
    }
    if let Some(runtime) = app.try_state::<Arc<crate::acp::AcpRuntime>>() {
        runtime.inner().shutdown_all().await;
    }
}
