//! The Disable AI switch. One flag in config.json, checked at every boundary
//! that can send text to a model or spawn an agent, so a hidden button cannot
//! still fire a request.

use std::sync::{Arc, OnceLock};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::acp::AcpRuntime;
use crate::agent::AgentState;
use crate::agent_exec::AgentExecState;

/// Tells every window that the switch moved, so each one shows or hides its
/// AI surfaces without reloading.
pub(crate) const AI_DISABLED_EVENT: &str = "simpleafy:ai-disabled";

pub(crate) fn ai_enabled() -> bool {
    !crate::config::ai_disabled()
}

/// The refusal every gated command returns. Callers see it as a normal
/// command error, so nothing looks like a crash.
pub(crate) fn require_ai() -> Result<(), String> {
    if ai_enabled() {
        Ok(())
    } else {
        Err(crate::i18n::t("errors.aiDisabled"))
    }
}

/// What turning the switch off stopped, so the app can say so instead of
/// leaving a half-finished turn behind.
#[derive(Serialize, Debug, Default, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiSwitchReport {
    /// Agent turns that were running and are now cancelled.
    pub stopped_turns: usize,
    /// Direct model requests that were in flight and are now cancelled.
    pub stopped_requests: usize,
    /// Whether the built-in MCP server was serving agents and is now stopped.
    pub mcp_stopped: bool,
}

/// One transition at a time, so two windows moving the switch at once cannot
/// publish an event that disagrees with what is on disk.
static SWITCH_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

fn switch_lock() -> &'static tokio::sync::Mutex<()> {
    SWITCH_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

/// One whole transition: persist, stop or restore, then tell every window.
/// Nothing runs before the lock is held, so the last event always matches the
/// last value written.
pub(crate) async fn apply_switch(
    disabled: bool,
    stop: impl std::future::Future<Output = AiSwitchReport>,
    restore: impl std::future::Future<Output = ()>,
    publish: impl FnOnce(bool),
) -> Result<AiSwitchReport, String> {
    let _transition = switch_lock().lock().await;
    // Persist first: from here on every gated command refuses, whatever
    // happens while the running work is being stopped.
    crate::config::update_config(|config| {
        config.ai_disabled = disabled;
        Ok(())
    })?;
    let report = if disabled {
        stop.await
    } else {
        restore.await;
        AiSwitchReport::default()
    };
    publish(disabled);
    Ok(report)
}

#[tauri::command]
pub async fn set_ai_disabled(
    app: AppHandle,
    acp: State<'_, Arc<AcpRuntime>>,
    agent: State<'_, AgentState>,
    exec: State<'_, AgentExecState>,
    disabled: bool,
) -> Result<AiSwitchReport, String> {
    apply_switch(
        disabled,
        stop_everything(&app, acp.inner(), agent.inner(), exec.inner()),
        restore(&app),
        |value| {
            let _ = app.emit(AI_DISABLED_EVENT, value);
        },
    )
    .await
}

async fn stop_everything(
    app: &AppHandle,
    acp: &Arc<AcpRuntime>,
    agent: &AgentState,
    exec: &AgentExecState,
) -> AiSwitchReport {
    let stopped_turns = acp.stop_all_sessions().await;
    let stopped_requests = crate::agent::stop_all_agent_work(agent, exec).await;
    let mcp_stopped = crate::mcp::stop_for_disabled_ai(app).await;
    let _ = tauri::async_runtime::spawn_blocking(crate::skills_share::unshare_now).await;
    AiSwitchReport {
        stopped_turns,
        stopped_requests,
        mcp_stopped,
    }
}

/// Turning the switch back on leaves every setting as the user had it: the
/// MCP server starts again when it was enabled, and the skills go back into
/// the agents' folders when sharing was on.
async fn restore(app: &AppHandle) {
    let port = crate::config::read_config()
        .map(|config| config.mcp_port)
        .unwrap_or(0);
    if let Err(error) = crate::mcp::start_configured(app.clone(), port).await {
        eprintln!("ai: could not restart the MCP server: {error}");
    }
    let _ = tauri::async_runtime::spawn_blocking(crate::skills_share::resync_now).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    struct DataDirGuard;

    impl Drop for DataDirGuard {
        fn drop(&mut self) {
            std::env::remove_var("SIMPLEAFY_DATA_DIR");
        }
    }

    fn with_data_dir(test: impl FnOnce(&std::path::Path)) {
        let _env_guard = crate::paths::data_dir_env_lock();
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("SIMPLEAFY_DATA_DIR", dir.path());
        let _guard = DataDirGuard;
        test(dir.path());
    }

    fn write(path: &std::path::Path, body: &str) {
        std::fs::write(path, body).unwrap();
    }

    #[test]
    fn ai_is_on_without_a_config_and_off_when_the_switch_says_so() {
        with_data_dir(|root| {
            assert!(ai_enabled());
            assert!(require_ai().is_ok());

            write(&root.join("config.json"), r#"{"ai_disabled": true}"#);
            assert!(!ai_enabled());
            let refusal = require_ai().unwrap_err();
            assert!(refusal.contains("AI is turned off"), "{refusal}");

            write(&root.join("config.json"), r#"{"ai_disabled": false}"#);
            assert!(ai_enabled());
        });
    }

    #[test]
    fn a_config_without_the_switch_or_an_unreadable_one_keeps_ai_on() {
        with_data_dir(|root| {
            write(&root.join("config.json"), r#"{"ai_provider": "openai"}"#);
            assert!(ai_enabled());

            write(&root.join("config.json"), "{ not json");
            assert!(ai_enabled());
        });
    }

    #[test]
    fn a_settings_write_cannot_turn_ai_back_on() {
        with_data_dir(|root| {
            write(&root.join("config.json"), r#"{"ai_disabled": true}"#);

            let mut config = crate::config::read_config().unwrap();
            config.ai_disabled = false;
            config.ai_provider = "openai".into();
            crate::config::set_config_blocking(config).unwrap();

            assert!(!ai_enabled());
            assert_eq!(
                crate::config::read_config().unwrap().ai_provider,
                "openai",
                "the rest of the settings write still lands"
            );
        });
    }

    #[test]
    fn the_switch_survives_a_round_trip_through_the_config_file() {
        with_data_dir(|root| {
            crate::config::update_config(|config| {
                config.ai_disabled = true;
                Ok(())
            })
            .unwrap();

            assert!(!ai_enabled());
            let stored: serde_json::Value =
                serde_json::from_str(&std::fs::read_to_string(root.join("config.json")).unwrap())
                    .unwrap();
            assert_eq!(stored["ai_disabled"], serde_json::Value::Bool(true));
        });
    }

    #[tokio::test]
    #[allow(clippy::await_holding_lock)]
    async fn two_windows_moving_the_switch_at_once_never_publish_a_stale_value() {
        let _env_guard = crate::paths::data_dir_env_lock();
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("SIMPLEAFY_DATA_DIR", dir.path());
        let _guard = DataDirGuard;

        let published = std::sync::Arc::new(std::sync::Mutex::new(Vec::<(bool, bool)>::new()));
        let first_published = published.clone();
        let second_published = published.clone();

        let first = apply_switch(
            true,
            async {
                tokio::time::sleep(std::time::Duration::from_millis(60)).await;
                AiSwitchReport::default()
            },
            async {},
            move |value| {
                first_published
                    .lock()
                    .unwrap()
                    .push((value, crate::config::ai_disabled()));
            },
        );
        let second = apply_switch(
            false,
            async { AiSwitchReport::default() },
            async { tokio::time::sleep(std::time::Duration::from_millis(10)).await },
            move |value| {
                second_published
                    .lock()
                    .unwrap()
                    .push((value, crate::config::ai_disabled()));
            },
        );
        let (first, second) = tokio::join!(first, second);
        first.unwrap();
        second.unwrap();

        let published = published.lock().unwrap().clone();
        assert_eq!(published.len(), 2);
        for (value, on_disk) in &published {
            assert_eq!(
                value, on_disk,
                "a window was told {value} while the file says {on_disk}"
            );
        }
        assert_eq!(published.last().unwrap().0, crate::config::ai_disabled());
    }
}
