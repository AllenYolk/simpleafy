use super::super::preferences::RememberedChoice;
use super::super::types::*;
use super::{fixture_definition, fixture_temp, runtime};
use crate::acp::AcpRuntime;
use simpleafy_acp::controls::{ConfigKind, ConfigValue};

fn current(snapshot: &SessionSnapshot, id: &str) -> Option<String> {
    match &snapshot.session.controls.by_id(id)?.kind {
        ConfigKind::Select { current_value, .. } => current_value.clone(),
        ConfigKind::Boolean { current_value } => Some(current_value.to_string()),
        ConfigKind::Unsupported { .. } => None,
    }
}

#[tokio::test]
async fn setting_effort_by_category_updates_controls_and_is_remembered() {
    let (_temp, runtime, session) = runtime(vec!["--claude-options".into()]).await;
    let id = session.session.id.clone();
    let snapshot = runtime
        .set_config_option(&id, "effort", ConfigValue::Id("high".into()))
        .await
        .unwrap();
    assert_eq!(current(&snapshot, "effort").as_deref(), Some("high"));
    let remembered = runtime
        .agent_preferences("fixture-agent")
        .unwrap()
        .effort
        .unwrap();
    assert_eq!(
        remembered,
        RememberedChoice {
            value: "high".into(),
            name: "High".into()
        }
    );
    let fast = runtime
        .set_config_option(&id, "fast", ConfigValue::boolean(true))
        .await
        .unwrap();
    assert_eq!(current(&fast, "fast").as_deref(), Some("true"));
    runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn a_new_session_gets_the_remembered_effort_and_mode() {
    let temp = fixture_temp();
    let project = temp.path().join("project");
    std::fs::create_dir(&project).unwrap();
    let runtime = AcpRuntime::new(temp.path().join("acp")).unwrap();
    runtime
        .register(
            &serde_json::to_string(&fixture_definition(
                vec!["--claude-options".into(), "--record-requests".into()],
                temp.path(),
            ))
            .unwrap(),
        )
        .unwrap();
    runtime
        .set_agent_preferences(
            "fixture-agent",
            AgentPreferences {
                effort: Some(RememberedChoice {
                    value: "high".into(),
                    name: "High".into(),
                }),
                mode: Some(RememberedChoice {
                    value: "plan".into(),
                    name: "Plan".into(),
                }),
                ..Default::default()
            },
        )
        .await
        .unwrap();
    let snapshot = runtime
        .start(StartSession {
            project_id: "test-project".into(),
            project_path: project,
            agent_id: "fixture-agent".into(),
            owner: Some("fixture-window".into()),
            ..StartSession::default()
        })
        .await
        .unwrap();
    assert_eq!(current(&snapshot, "effort").as_deref(), Some("high"));
    assert_eq!(current(&snapshot, "mode").as_deref(), Some("plan"));
    let requests = std::fs::read_to_string(temp.path().join("requests.jsonl")).unwrap();
    let sets = requests
        .lines()
        .filter(|line| line.contains("session/set_config_option"))
        .count();
    assert_eq!(sets, 2);
    runtime.close(&snapshot.session.id).await.unwrap();
}

fn choice(value: &str, name: &str) -> Option<RememberedChoice> {
    Some(RememberedChoice {
        value: value.into(),
        name: name.into(),
    })
}

fn config_sets(root: &std::path::Path) -> Vec<(String, String)> {
    std::fs::read_to_string(root.join("requests.jsonl"))
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str::<serde_json::Value>(line).unwrap())
        .filter(|request| request["method"] == "session/set_config_option")
        .map(|request| {
            (
                request["params"]["configId"].as_str().unwrap().to_owned(),
                request["params"]["value"].as_str().unwrap().to_owned(),
            )
        })
        .collect()
}

async fn codex_like(
    prefs: AgentPreferences,
) -> (
    tempfile::TempDir,
    std::sync::Arc<AcpRuntime>,
    SessionSnapshot,
) {
    let temp = fixture_temp();
    let project = temp.path().join("project");
    std::fs::create_dir(&project).unwrap();
    let runtime = AcpRuntime::new(temp.path().join("acp")).unwrap();
    runtime
        .register(
            &serde_json::to_string(&fixture_definition(
                vec!["--codex-options".into(), "--record-requests".into()],
                temp.path(),
            ))
            .unwrap(),
        )
        .unwrap();
    runtime
        .set_agent_preferences("fixture-agent", prefs)
        .await
        .unwrap();
    let snapshot = runtime
        .start(StartSession {
            project_id: "test-project".into(),
            project_path: project,
            agent_id: "fixture-agent".into(),
            owner: Some("fixture-window".into()),
            ..StartSession::default()
        })
        .await
        .unwrap();
    (temp, runtime, snapshot)
}

#[tokio::test]
async fn a_new_session_gets_the_remembered_model_before_the_effort_it_offers() {
    let (temp, runtime, snapshot) = codex_like(AgentPreferences {
        model: choice("gpt-other", "GPT other"),
        effort: choice("high", "High"),
        mode: choice("read-only", "Read-only"),
        ..Default::default()
    })
    .await;
    assert_eq!(current(&snapshot, "model").as_deref(), Some("gpt-other"));
    assert_eq!(
        current(&snapshot, "reasoning_effort").as_deref(),
        Some("high")
    );
    assert_eq!(current(&snapshot, "mode").as_deref(), Some("read-only"));
    assert_eq!(
        config_sets(temp.path()),
        [
            ("model".to_owned(), "gpt-other".to_owned()),
            ("reasoning_effort".to_owned(), "high".to_owned()),
            ("mode".to_owned(), "read-only".to_owned()),
        ]
    );
    runtime.close(&snapshot.session.id).await.unwrap();
}

#[tokio::test]
async fn a_model_change_is_remembered_and_brings_back_the_remembered_effort() {
    let (_temp, runtime, snapshot) = codex_like(AgentPreferences {
        effort: choice("high", "High"),
        ..Default::default()
    })
    .await;
    let id = snapshot.session.id.clone();
    assert_eq!(current(&snapshot, "reasoning_effort"), None);
    let changed = runtime
        .set_config_option(&id, "model", ConfigValue::Id("gpt-other".into()))
        .await
        .unwrap();
    assert_eq!(current(&changed, "model").as_deref(), Some("gpt-other"));
    assert_eq!(
        current(&changed, "reasoning_effort").as_deref(),
        Some("high")
    );
    assert_eq!(
        runtime.agent_preferences("fixture-agent").unwrap().model,
        choice("gpt-other", "GPT other")
    );
    runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn a_legacy_model_change_is_remembered() {
    let (_temp, runtime, session) = runtime(vec!["--legacy-modes".into()]).await;
    let id = session.session.id.clone();
    runtime.set_model(&id, "fixture-second").await.unwrap();
    assert_eq!(
        runtime.agent_preferences("fixture-agent").unwrap().model,
        choice("fixture-second", "Second model")
    );
    runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn full_access_requires_consent_and_only_a_device_grant_survives_reconnect() {
    let _device = crate::trust::testing::LinkedFixture::new();
    let (_temp, runtime, snapshot) = runtime(vec![
        String::new(),
        "--caps-v126".into(),
        "--codex-options".into(),
    ])
    .await;
    let id = &snapshot.session.id;
    let project = &snapshot.session.project_id;
    let agent = &snapshot.session.agent_id;
    let full = "agent-full-access";
    assert!(runtime.set_mode(id, full).await.is_err());
    assert!(runtime
        .set_config_option(id, "mode", ConfigValue::Id(full.into()))
        .await
        .is_err());
    assert!(runtime.enable_full_access(id, "yolo", true).await.is_err());
    let restricted = crate::trust::testing::restrict(project);
    assert!(runtime.enable_full_access(id, full, true).await.is_err());
    drop(restricted);

    let enabled = runtime.enable_full_access(id, full, false).await.unwrap();
    assert_eq!(enabled.session.controls.current_mode(), Some(full));
    assert_eq!(crate::trust::cli_full_access(project, agent).unwrap(), None);
    runtime.close(id).await.unwrap();
    let reopened = runtime
        .reconnect(id, Some("fixture-window".into()))
        .await
        .unwrap();
    assert_eq!(reopened.session.controls.current_mode(), Some("agent"));

    runtime.enable_full_access(id, full, true).await.unwrap();
    assert!(runtime.agent_preferences(agent).unwrap().mode.is_none());
    assert_eq!(crate::trust::cli_full_access("other", agent).unwrap(), None);
    assert_eq!(
        crate::trust::cli_full_access(project, "other").unwrap(),
        None
    );
    runtime.close(id).await.unwrap();
    let reopened = runtime
        .reconnect(id, Some("fixture-window".into()))
        .await
        .unwrap();
    assert_eq!(reopened.session.controls.current_mode(), Some(full));
    let safe = runtime
        .set_config_option(id, "mode", ConfigValue::Id("read-only".into()))
        .await
        .unwrap();
    assert_eq!(safe.session.controls.current_mode(), Some("read-only"));
    assert_eq!(crate::trust::cli_full_access(project, agent).unwrap(), None);

    runtime.enable_full_access(id, full, true).await.unwrap();
    runtime.close(id).await.unwrap();
    crate::trust::revoke_project(project).unwrap();
    let reopened = runtime
        .reconnect(id, Some("fixture-window".into()))
        .await
        .unwrap();
    assert_eq!(reopened.session.controls.current_mode(), Some("read-only"));
    runtime.close(id).await.unwrap();
}

#[tokio::test]
async fn remembered_full_access_is_only_for_interactive_project_sessions() {
    let _device = crate::trust::testing::LinkedFixture::new();
    for (task, parent) in [(None, None), (Some("task"), None), (None, Some("parent"))] {
        let (_temp, runtime, mut options) = super::pending_runtime(vec!["--codex-options".into()]);
        let mode = "agent-full-access";
        crate::trust::set_cli_full_access(&options.project_id, &options.agent_id, Some(mode))
            .unwrap();
        options.task_id = task.map(str::to_owned);
        options.parent_session_id = parent.map(str::to_owned);
        let started = runtime.start(options).await.unwrap().session;
        if task.is_none() && parent.is_none() {
            assert_eq!(started.controls.current_mode(), Some(mode));
        } else {
            assert_eq!(started.controls.current_mode(), Some("agent"));
            assert!(runtime
                .enable_full_access(&started.id, mode, false)
                .await
                .is_err());
        }
        runtime.close(&started.id).await.unwrap();
    }
}

#[tokio::test]
async fn declined_full_access_is_not_remembered() {
    let _device = crate::trust::testing::LinkedFixture::new();
    let (_temp, runtime, snapshot) =
        runtime(vec!["--codex-options".into(), "--refuse-mode".into()]).await;
    let record = snapshot.session;
    assert!(runtime
        .enable_full_access(&record.id, "agent-full-access", true)
        .await
        .is_err());
    assert!(
        crate::trust::cli_full_access(&record.project_id, &record.agent_id)
            .unwrap()
            .is_none()
    );
    runtime.close(&record.id).await.unwrap();
}

#[tokio::test]
async fn a_blocked_mode_is_refused_without_a_request() {
    let (temp, runtime, session) =
        runtime(vec!["--claude-options".into(), "--record-requests".into()]).await;
    let id = session.session.id.clone();
    let error = runtime
        .set_config_option(&id, "mode", ConfigValue::Id("bypassPermissions".into()))
        .await
        .unwrap_err();
    assert_eq!(
        error,
        "Simpleafy keeps permission checks on, so this mode is not available."
    );
    let requests = std::fs::read_to_string(temp.path().join("requests.jsonl")).unwrap();
    assert!(!requests.contains("bypassPermissions"));
    runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn legacy_set_mode_is_used_when_the_agent_has_only_modes() {
    let (temp, runtime, session) =
        runtime(vec!["--legacy-modes".into(), "--record-requests".into()]).await;
    let id = session.session.id.clone();
    assert!(runtime.set_mode(&id, "yolo").await.is_err());
    let snapshot = runtime.set_mode(&id, "plan").await.unwrap();
    assert_eq!(snapshot.session.controls.mode_id.as_deref(), Some("plan"));
    let requests = std::fs::read_to_string(temp.path().join("requests.jsonl")).unwrap();
    assert!(requests.contains("session/set_mode"));
    let remembered = runtime
        .agent_preferences("fixture-agent")
        .unwrap()
        .mode
        .unwrap();
    assert_eq!(remembered.value, "plan");
    runtime.close(&id).await.unwrap();
}

fn notices(runtime: &AcpRuntime, id: &str) -> Vec<serde_json::Value> {
    runtime
        .events(id, 0, 500)
        .unwrap()
        .events
        .into_iter()
        .filter(|event| event.kind == "notice")
        .map(|event| event.data)
        .collect()
}

#[tokio::test]
async fn a_session_that_starts_with_permission_checks_off_is_moved_to_the_safe_mode() {
    let (temp, runtime, session) = runtime(vec![
        "--claude-options".into(),
        "--start-mode".into(),
        "bypassPermissions".into(),
        "--record-requests".into(),
    ])
    .await;
    let id = session.session.id.clone();
    let snapshot = runtime.snapshot(&id).await.unwrap();
    assert_eq!(current(&snapshot, "mode").as_deref(), Some("default"));
    let requests = std::fs::read_to_string(temp.path().join("requests.jsonl")).unwrap();
    assert!(requests
        .lines()
        .any(|line| line.contains("session/set_config_option") && line.contains("\"default\"")));
    assert!(notices(&runtime, &id).is_empty());
    runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn a_legacy_session_in_yolo_mode_is_moved_to_the_default_mode() {
    let (temp, runtime, session) = runtime(vec![
        "--legacy-modes".into(),
        "--start-mode".into(),
        "yolo".into(),
        "--record-requests".into(),
    ])
    .await;
    let id = session.session.id.clone();
    let snapshot = runtime.snapshot(&id).await.unwrap();
    assert_eq!(
        snapshot.session.controls.mode_id.as_deref(),
        Some("default")
    );
    let requests = std::fs::read_to_string(temp.path().join("requests.jsonl")).unwrap();
    assert!(requests.contains("session/set_mode"));
    runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn an_agent_that_stays_in_a_blocked_mode_is_reported_to_the_user() {
    let (_temp, runtime, session) = runtime(vec![
        "--claude-options".into(),
        "--start-mode".into(),
        "bypassPermissions".into(),
        "--refuse-mode".into(),
    ])
    .await;
    let id = session.session.id.clone();
    let snapshot = runtime.snapshot(&id).await.unwrap();
    assert_eq!(
        current(&snapshot, "mode").as_deref(),
        Some("bypassPermissions")
    );
    let notices = notices(&runtime, &id);
    assert_eq!(notices.len(), 1);
    assert_eq!(notices[0]["severity"], "warning");
    assert!(notices[0]["title"]
        .as_str()
        .unwrap()
        .contains("Bypass permissions"));
    assert!(runtime
        .prompt(&id, "Hello".into(), Vec::new())
        .await
        .is_err());
    runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn an_agent_that_goes_into_a_blocked_mode_later_is_moved_out_of_it() {
    let (_temp, runtime, session) = runtime(vec!["--claude-options".into()]).await;
    let id = session.session.id.clone();
    runtime
        .prompt(&id, "go-bypass".into(), Vec::new())
        .await
        .unwrap();
    let mut mode = None;
    for _ in 0..200 {
        let snapshot = runtime.snapshot(&id).await.unwrap();
        mode = current(&snapshot, "mode");
        if mode.as_deref() == Some("default") {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    assert_eq!(mode.as_deref(), Some("default"));
    runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn an_unavailable_model_leaves_the_session_and_preference_unchanged() {
    let (_temp, runtime, snapshot) = runtime(Vec::new()).await;
    let id = &snapshot.session.id;
    let before = &snapshot.session.controls;
    for model in ["", "ghost-model"] {
        assert!(runtime.set_model(id, model).await.is_err());
        assert_eq!(
            &runtime.snapshot(id).await.unwrap().session.controls,
            before
        );
    }
    assert!(runtime
        .agent_preferences("fixture-agent")
        .unwrap()
        .model
        .is_none());
    let changed = runtime.set_model(id, "fixture-second").await.unwrap();
    assert_eq!(
        changed.session.controls.model_id.as_deref(),
        Some("fixture-second")
    );
    runtime.close(id).await.unwrap();
}
