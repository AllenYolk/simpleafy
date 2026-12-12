use super::{fixture_definition, fixture_temp};
use crate::acp::{
    review::{self, ReviewHooks},
    runtime::AcpRuntime,
    skill_block::PromptSkill,
    types::*,
};
use crate::agent_turns::{TurnBegin, TurnChange, TurnChangeKind, TurnChanges, TurnUnavailable};
use serde_json::{json, Value};
use simpleafy_acp::transport::{read_agent_frame, Frame};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

#[derive(Default)]
struct Calls {
    begins: Mutex<Vec<(String, String)>>,
    finishes: Mutex<Vec<(String, String)>>,
    head_states: Mutex<Vec<PathBuf>>,
}

impl Calls {
    fn begins(&self) -> Vec<(String, String)> {
        self.begins.lock().unwrap().clone()
    }
    fn finishes(&self) -> Vec<(String, String)> {
        self.finishes.lock().unwrap().clone()
    }
    fn head_states(&self) -> Vec<PathBuf> {
        self.head_states.lock().unwrap().clone()
    }
}

fn hooks(
    calls: &Arc<Calls>,
    begin: TurnBegin,
    finish: TurnChanges,
    head: Option<(String, bool)>,
    begin_delay: Duration,
) -> ReviewHooks {
    let (on_begin, on_finish, on_head) = (calls.clone(), calls.clone(), calls.clone());
    ReviewHooks {
        turn_begin: Arc::new(move |project, label, _ticket| {
            std::thread::sleep(begin_delay);
            on_begin
                .begins
                .lock()
                .unwrap()
                .push((project.into(), label.into()));
            begin.clone()
        }),
        turn_finish: Arc::new(move |project, snapshot| {
            on_finish
                .finishes
                .lock()
                .unwrap()
                .push((project.into(), snapshot.into()));
            finish.clone()
        }),
        head_state: Arc::new(move |root| {
            on_head.head_states.lock().unwrap().push(root.to_path_buf());
            head.clone()
        }),
        ..ReviewHooks::inert()
    }
}

fn copied(snapshot: &str) -> TurnBegin {
    TurnBegin {
        snapshot_id: Some(snapshot.into()),
        unavailable: None,
    }
}

fn one_change(snapshot: &str) -> TurnChanges {
    TurnChanges {
        snapshot_id: Some(snapshot.into()),
        files: vec![TurnChange {
            index: 0,
            path: "data/sk-learn-baseline-results.csv".into(),
            change: TurnChangeKind::Modified,
            before_size: Some(10),
            after_size: Some(12),
            added: Some(1),
            removed: Some(1),
            also_edited_here: false,
            build: false,
        }],
        ..TurnChanges::default()
    }
}

struct Harness {
    temp: tempfile::TempDir,
    runtime: Arc<AcpRuntime>,
    session: SessionSnapshot,
}

impl Harness {
    fn project(&self) -> PathBuf {
        self.temp.path().join("project")
    }
    fn events(&self) -> Vec<AcpEvent> {
        self.runtime.events_all(&self.session.session.id).unwrap()
    }
    fn id(&self) -> String {
        self.session.session.id.clone()
    }
}

async fn start(extra: Vec<String>, review: ReviewHooks, options: StartSession) -> Harness {
    let temp = fixture_temp();
    let project = temp.path().join("project");
    std::fs::create_dir(&project).unwrap();
    if options.project_id == "git-project" {
        std::fs::create_dir(project.join(".git")).unwrap();
    }
    let runtime = AcpRuntime::with_review_hooks(temp.path().join("acp"), review).unwrap();
    runtime
        .register(&serde_json::to_string(&fixture_definition(extra, temp.path())).unwrap())
        .unwrap();
    let session = runtime
        .start(StartSession {
            project_path: project,
            agent_id: "fixture-agent".into(),
            owner: Some("fixture-window".into()),
            ..options
        })
        .await
        .unwrap();
    Harness {
        temp,
        runtime,
        session,
    }
}

fn interactive() -> StartSession {
    StartSession {
        project_id: "test-project".into(),
        ..StartSession::default()
    }
}

fn kinds(events: &[AcpEvent]) -> Vec<&str> {
    events.iter().map(|event| event.kind.as_str()).collect()
}

#[tokio::test]
async fn the_published_turn_contains_the_cleanup_changes_before_completion() {
    let calls = Arc::new(Calls::default());
    let mut review = hooks(
        &calls,
        copied("snap-clean"),
        one_change("snap-clean"),
        None,
        Duration::ZERO,
    );
    review.cleanup = Some(Arc::new(|_, mut changes, _| {
        Box::pin(async move {
            let mut bib = changes.files[0].clone();
            bib.path = "refs.bib".into();
            bib.index = 1;
            changes.files.push(bib);
            Ok(changes)
        })
    }));
    let harness = start(Vec::new(), review, interactive()).await;
    harness
        .runtime
        .prompt(&harness.id(), "Hello".into(), Vec::new())
        .await
        .unwrap();
    let events = harness.events();
    let changed = events
        .iter()
        .position(|event| event.kind == "turn_changes")
        .unwrap();
    let complete = events
        .iter()
        .position(|event| event.kind == "turn_complete")
        .unwrap();
    assert!(changed < complete);
    assert_eq!(events[changed].data["files"][1]["path"], "refs.bib");
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn changed_files_are_reported_before_the_turn_completes() {
    let calls = Arc::new(Calls::default());
    let review = hooks(
        &calls,
        copied("snap-1"),
        one_change("snap-1"),
        None,
        Duration::ZERO,
    );
    let harness = start(Vec::new(), review, interactive()).await;
    harness
        .runtime
        .prompt(&harness.id(), "Hello".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(
        calls.begins(),
        vec![("test-project".to_owned(), "Fixture agent".to_owned())]
    );
    assert_eq!(
        calls.finishes(),
        vec![("test-project".to_owned(), "snap-1".to_owned())]
    );
    let events = harness.events();
    let order = kinds(&events);
    let changes = order
        .iter()
        .position(|kind| *kind == "turn_changes")
        .unwrap();
    let complete = order
        .iter()
        .position(|kind| *kind == "turn_complete")
        .unwrap();
    assert_eq!(changes + 1, complete);
    let event = &events[changes];
    assert_eq!(event.data["turnId"], json!(event.turn_id));
    assert_eq!(event.data["snapshotId"], "snap-1");
    assert_eq!(event.data["moreFiles"], 0);
    assert_eq!(event.data["unavailable"], Value::Null);
    assert_eq!(
        event.data["files"][0]["path"],
        "data/sk-learn-baseline-results.csv"
    );
    assert_eq!(event.data["files"][0]["change"], "modified");
    assert_eq!(event.data["files"][0]["alsoEditedHere"], false);
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn a_turn_that_changed_nothing_adds_no_card() {
    let calls = Arc::new(Calls::default());
    let review = hooks(
        &calls,
        copied("snap-1"),
        TurnChanges {
            snapshot_id: Some("snap-1".into()),
            ..TurnChanges::default()
        },
        None,
        Duration::ZERO,
    );
    let harness = start(Vec::new(), review, interactive()).await;
    harness
        .runtime
        .prompt(&harness.id(), "Hello".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(calls.finishes().len(), 1);
    assert!(!kinds(&harness.events()).contains(&"turn_changes"));
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[test]
fn more_files_alone_still_reports_the_turn() {
    let changes = TurnChanges {
        snapshot_id: Some("snap".into()),
        more_files: 3,
        ..TurnChanges::default()
    };
    assert!(review::worth_reporting(&changes));
    assert!(!review::worth_reporting(&TurnChanges::default()));
}

#[tokio::test]
async fn a_copy_that_could_not_be_taken_reports_why_without_comparing() {
    let calls = Arc::new(Calls::default());
    let review = hooks(
        &calls,
        TurnBegin {
            snapshot_id: None,
            unavailable: Some(TurnUnavailable::TooLarge),
        },
        one_change("never"),
        None,
        Duration::ZERO,
    );
    let harness = start(Vec::new(), review, interactive()).await;
    harness
        .runtime
        .prompt(&harness.id(), "Hello".into(), Vec::new())
        .await
        .unwrap();
    assert!(calls.finishes().is_empty());
    let events = harness.events();
    let event = events
        .iter()
        .find(|event| event.kind == "turn_changes")
        .unwrap();
    assert_eq!(event.data["unavailable"], "too_large");
    assert_eq!(event.data["files"], json!([]));
    assert_eq!(event.data["snapshotId"], Value::Null);
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn a_failed_turn_still_reports_its_changes() {
    let calls = Arc::new(Calls::default());
    let review = hooks(
        &calls,
        copied("snap-1"),
        one_change("snap-1"),
        None,
        Duration::ZERO,
    );
    let harness = start(Vec::new(), review, interactive()).await;
    assert!(harness
        .runtime
        .prompt(&harness.id(), "crash".into(), Vec::new())
        .await
        .is_err());
    assert_eq!(calls.finishes().len(), 1);
    let events = harness.events();
    let order = kinds(&events);
    let changes = order
        .iter()
        .position(|kind| *kind == "turn_changes")
        .unwrap();
    let complete = order
        .iter()
        .position(|kind| *kind == "turn_complete")
        .unwrap();
    assert!(changes < complete);
}

#[tokio::test]
async fn child_sessions_take_no_before_turn_copy() {
    let calls = Arc::new(Calls::default());
    let review = hooks(
        &calls,
        copied("snap-1"),
        one_change("snap-1"),
        None,
        Duration::ZERO,
    );
    let harness = start(
        Vec::new(),
        review,
        StartSession {
            project_id: "test-project".into(),
            parent_session_id: Some("parent-session".into()),
            ..StartSession::default()
        },
    )
    .await;
    harness
        .runtime
        .prompt(&harness.id(), "Hello".into(), Vec::new())
        .await
        .unwrap();
    assert!(calls.begins().is_empty());
    assert!(calls.finishes().is_empty());
    assert!(!kinds(&harness.events()).contains(&"turn_changes"));
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[test]
fn only_interactive_top_level_sessions_take_a_copy() {
    assert!(review::takes_turn_copy(false, None));
    assert!(!review::takes_turn_copy(true, None));
    assert!(!review::takes_turn_copy(false, Some("parent")));
    assert!(!review::takes_turn_copy(true, Some("parent")));
}

#[tokio::test]
async fn cancelling_while_the_copy_is_taken_never_sends_the_prompt() {
    let calls = Arc::new(Calls::default());
    let review = hooks(
        &calls,
        copied("snap-1"),
        TurnChanges::default(),
        None,
        Duration::from_millis(800),
    );
    let harness = start(
        vec!["".into(), "--record-prompt".into()],
        review,
        interactive(),
    )
    .await;
    let runtime = harness.runtime.clone();
    let id = harness.id();
    let turn = tokio::spawn(async move { runtime.prompt(&id, "Hello".into(), Vec::new()).await });
    tokio::time::sleep(Duration::from_millis(200)).await;
    harness.runtime.cancel(&harness.id()).await.unwrap();
    turn.await.unwrap().unwrap();
    assert!(!harness.temp.path().join("prompt.json").exists());
    assert_eq!(calls.finishes().len(), 1);
    let events = harness.events();
    let complete = events
        .iter()
        .rfind(|event| event.kind == "turn_complete")
        .unwrap();
    assert_eq!(complete.data["stopReason"], "cancelled");
    let snapshot = harness.runtime.snapshot(&harness.id()).await.unwrap();
    assert_eq!(snapshot.session.status, SessionStatus::Ready);
    harness.runtime.close(&harness.id()).await.unwrap();
}

struct LateCopy {
    review: ReviewHooks,
    release: std::sync::mpsc::Sender<()>,
    done: std::sync::mpsc::Receiver<TurnBegin>,
}

fn late_copy() -> LateCopy {
    let (release, gate) = std::sync::mpsc::channel::<()>();
    let (report, done) = std::sync::mpsc::channel::<TurnBegin>();
    let gate = Mutex::new(gate);
    let review = ReviewHooks {
        turn_begin: Arc::new(move |project, label, ticket| {
            gate.lock().unwrap().recv().unwrap();
            let begin = crate::agent_turns::begin_for(project, label, ticket);
            report.send(begin.clone()).unwrap();
            begin
        }),
        ..ReviewHooks::inert()
    };
    LateCopy {
        review,
        release,
        done,
    }
}

impl LateCopy {
    fn finish_late(&self) -> TurnBegin {
        self.release.send(()).unwrap();
        self.done.recv_timeout(Duration::from_secs(60)).unwrap()
    }
}

fn next_turn_overlapped(project: &str, root: &std::path::Path, content: &str) -> bool {
    let next = crate::agent_turns::begin(project, "Next agent");
    std::fs::write(root.join("main.tex"), content).unwrap();
    let changes = crate::agent_turns::finish(project, next.snapshot_id.as_deref().unwrap(), None);
    assert_eq!(changes.files.len(), 1);
    changes.overlapped
}

struct DataDir {
    _data: tempfile::TempDir,
    _env: std::sync::MutexGuard<'static, ()>,
}

async fn scope_harness(
    fixture: &crate::trust::testing::LinkedFixture,
) -> (Harness, tauri::App<tauri::test::MockRuntime>) {
    let temp = fixture_temp();
    let project = temp.path().join("project");
    std::fs::create_dir(&project).unwrap();
    let record = crate::linked_registry::register_folder_for_test(&project);
    fixture.trust(&record.id, crate::trust::TrustScope::Folder);
    let app = tauri::test::mock_builder()
        .manage(crate::state::AppState::default())
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    let runtime = AcpRuntime::with_review_hooks(
        temp.path().join("acp"),
        ReviewHooks::for_app(app.handle().clone()),
    )
    .unwrap();
    runtime
        .register(
            &serde_json::to_string(&fixture_definition(
                vec![
                    "".into(),
                    "--record-requests".into(),
                    "--codex-options".into(),
                ],
                temp.path(),
            ))
            .unwrap(),
        )
        .unwrap();
    let session = runtime
        .start(StartSession {
            project_id: record.id,
            project_path: project,
            agent_id: "fixture-agent".into(),
            owner: Some("fixture-window".into()),
            ..Default::default()
        })
        .await
        .unwrap();
    (
        Harness {
            temp,
            runtime,
            session,
        },
        app,
    )
}

fn scoped_input(text: &str) -> crate::acp::attachments::PromptInput {
    crate::acp::attachments::PromptInput {
        text: text.into(),
        scope: Some(
            serde_json::from_value(json!({
                "kind":"selection", "path":"main.tex", "from":15, "to":27,
                "text":"Allowed old.", "label":"main.tex:3"
            }))
            .unwrap(),
        ),
        ..Default::default()
    }
}

#[tokio::test]
async fn scoped_turn_reconciles_direct_agent_writes_before_completion_even_on_error_or_cancel() {
    let data = crate::trust::testing::LinkedFixture::new();
    let (harness, _app) = scope_harness(&data).await;
    harness
        .runtime
        .enable_full_access(&harness.id(), "agent-full-access", false)
        .await
        .unwrap();
    let before = "Frozen first.\n\nAllowed old.\n\nFrozen last.\n";
    for text in ["scope-write", "scope-write-fails", "scope-write-cancel"] {
        std::fs::write(harness.project().join("main.tex"), before).unwrap();
        let start = harness.events().len();
        let id = harness.id();
        let prompt = harness.runtime.prompt_input(&id, scoped_input(text), None);
        let cancel = async {
            if text == "scope-write-cancel" {
                tokio::time::timeout(Duration::from_secs(10), async {
                    while !harness.events()[start..]
                        .iter()
                        .any(|event| event.kind == "agent_message_chunk")
                    {
                        tokio::time::sleep(Duration::from_millis(5)).await;
                    }
                })
                .await
                .unwrap();
                harness.runtime.cancel(&harness.id()).await.unwrap();
            }
        };
        let (result, ()) = tokio::join!(prompt, cancel);
        if text == "scope-write-fails" {
            assert!(result.is_err());
        } else {
            result.unwrap();
        }
        assert_eq!(
            std::fs::read_to_string(harness.project().join("main.tex")).unwrap(),
            before.replace("Allowed old.", "Allowed new.")
        );
        let events = harness.events();
        let changes = events[start..]
            .iter()
            .position(|event| event.kind == "turn_changes")
            .unwrap();
        let complete = events[start..]
            .iter()
            .position(|event| event.kind == "turn_complete")
            .unwrap();
        assert!(changes < complete);
        let report = &events[start + changes].data["scopeReconciliation"];
        assert!(report["revertedUnits"].as_u64().unwrap() >= 2, "{report}");
        assert_eq!(report["unresolved"], json!([]));
    }
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn stale_scope_never_reaches_the_agent_and_unscoped_turns_keep_all_changes() {
    let data = crate::trust::testing::LinkedFixture::new();
    let (harness, _app) = scope_harness(&data).await;
    let file = harness.project().join("main.tex");
    let before = "Frozen first.\n\nAllowed old.\n\nFrozen last.\n";
    std::fs::write(&file, before.replace("old", "bad")).unwrap();
    assert!(harness
        .runtime
        .prompt_input(&harness.id(), scoped_input("scope-write"), None)
        .await
        .is_err());
    let requests = std::fs::read_to_string(harness.temp.path().join("requests.jsonl")).unwrap();
    assert!(!requests
        .lines()
        .any(|line| serde_json::from_str::<Value>(line).unwrap()["method"] == "session/prompt"));
    std::fs::write(&file, before).unwrap();
    harness
        .runtime
        .prompt(&harness.id(), "scope-write".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(
        std::fs::read_to_string(&file).unwrap(),
        before
            .replace("Frozen", "Changed")
            .replace("Allowed old.", "Allowed new.")
    );
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn cancellation_does_not_hide_unresolved_frozen_changes() {
    let data = crate::trust::testing::LinkedFixture::new();
    let (harness, _app) = scope_harness(&data).await;
    std::fs::write(
        harness.project().join("main.tex"),
        "Frozen first.\n\nAllowed old.\n\nFrozen last.\n",
    )
    .unwrap();
    let id = harness.id();
    let prompt = harness
        .runtime
        .prompt_input(&id, scoped_input("scope-write-cancel"), None);
    let cancel = async {
        tokio::time::timeout(Duration::from_secs(10), async {
            while !harness
                .events()
                .iter()
                .any(|event| event.kind == "agent_message_chunk")
            {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .unwrap();
        crate::agent_turns::note_app_write(&harness.session.session.project_id, "main.tex");
        harness.runtime.cancel(&id).await.unwrap();
    };
    let (result, ()) = tokio::join!(prompt, cancel);
    assert!(result.unwrap_err().contains("could not be safely reverted"));
    let events = harness.events();
    let complete = events
        .iter()
        .rfind(|event| event.kind == "turn_complete")
        .unwrap();
    assert_eq!(complete.data["stopReason"], "error");
    assert!(complete.data["error"]
        .as_str()
        .unwrap()
        .contains("main.tex"));
    harness.runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn permission_layer_refuses_out_of_scope_writes_and_allows_in_scope_or_ambiguous_requests() {
    let data = crate::trust::testing::LinkedFixture::new();
    let (harness, _app) = scope_harness(&data).await;
    let project = harness.project().canonicalize().unwrap();
    let before = "Frozen first.\n\nAllowed old.\n\nFrozen last.\n";
    std::fs::write(project.join("main.tex"), before).unwrap();
    std::fs::write(project.join("other.tex"), "Other.\n").unwrap();

    // 1. Out-of-scope file edit is refused immediately with a warning notice.
    let other_edit = format!(
        "ask-permission:{}",
        json!({"kind": "edit", "path": project.join("other.tex")})
    );
    harness
        .runtime
        .prompt_input(&harness.id(), scoped_input(&other_edit), None)
        .await
        .unwrap();
    let events = harness.events();
    assert!(
        events.iter().any(|event| {
            event.kind == "notice"
                && event.data["title"].as_str().is_some_and(|title| {
                    crate::acp::failures::is_code(title, crate::acp::failures::OUTSIDE_SCOPE)
                })
                && event.data["description"]
                    .as_str()
                    .and_then(crate::app_error::english)
                    .is_some_and(|text| text.contains("other.tex") && text.contains("main.tex:3"))
        }),
        "expected outside-scope notice for other.tex"
    );
    assert!(
        !events.iter().any(|event| event.kind == "permission"),
        "refused out-of-scope write should not open an interactive permission card"
    );

    // 2. In-file diff touching frozen text is also refused early.
    let start = harness.events().len();
    let bad_after = before.replace("Frozen first.", "Changed first.");
    let frozen_diff = format!(
        "ask-permission:{}",
        json!({
            "kind": "edit",
            "path": project.join("main.tex"),
            "content": [{"type": "diff", "path": project.join("main.tex"), "oldText": before, "newText": bad_after}]
        })
    );
    harness
        .runtime
        .prompt_input(&harness.id(), scoped_input(&frozen_diff), None)
        .await
        .unwrap();
    let events = harness.events();
    assert!(events[start..].iter().any(|event| {
        event.kind == "notice"
            && event.data["description"]
                .as_str()
                .and_then(crate::app_error::english)
                .is_some_and(|text| text.contains("frozen region of main.tex"))
    }));
    assert!(!events[start..]
        .iter()
        .any(|event| event.kind == "permission"));

    // 3. In-scope diff edit is NOT refused early and reaches the normal permission card.
    let good_after = before.replace("Allowed old.", "Allowed new.");
    let in_scope_diff = format!(
        "ask-permission:{}",
        json!({
            "kind": "edit",
            "path": project.join("main.tex"),
            "content": [{"type": "diff", "path": project.join("main.tex"), "oldText": before, "newText": good_after}]
        })
    );
    let runtime = harness.runtime.clone();
    let id = harness.id();
    let turn = tokio::spawn(async move {
        runtime
            .prompt_input(&id, scoped_input(&in_scope_diff), None)
            .await
    });
    let permission = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let snapshot = harness.runtime.snapshot(&harness.id()).await.unwrap();
            if let Some(permission) = snapshot.permissions.first() {
                break permission.clone();
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    harness
        .runtime
        .resolve_permission(&harness.id(), &permission.id, Some("yes".into()))
        .await
        .unwrap();
    turn.await.unwrap().unwrap();

    // 4. Ambiguous command (execute) and read of another file are NOT refused early.
    for spec in [
        json!({"kind": "execute", "rawInput": {"command": "echo hi"}}),
        json!({"kind": "read", "path": project.join("other.tex")}),
    ] {
        let prompt_text = format!("ask-permission:{spec}");
        let runtime = harness.runtime.clone();
        let id = harness.id();
        let turn = tokio::spawn(async move {
            runtime
                .prompt_input(&id, scoped_input(&prompt_text), None)
                .await
        });
        let permission = tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let snapshot = harness.runtime.snapshot(&harness.id()).await.unwrap();
                if let Some(permission) = snapshot.permissions.first() {
                    break permission.clone();
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        harness
            .runtime
            .resolve_permission(&harness.id(), &permission.id, Some("yes".into()))
            .await
            .unwrap();
        turn.await.unwrap().unwrap();
    }

    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn out_of_scope_reversions_list_units_support_keep_anyway_and_notify_next_turn() {
    use tauri::Manager as _;
    let data = crate::trust::testing::LinkedFixture::new();
    let (harness, app) = scope_harness(&data).await;
    let before = "Frozen first.\n\nAllowed old.\n\nFrozen last.\n";
    std::fs::write(harness.project().join("main.tex"), before).unwrap();

    // Turn 1: agent writes both frozen paragraphs and the allowed paragraph.
    harness
        .runtime
        .prompt_input(&harness.id(), scoped_input("scope-write"), None)
        .await
        .unwrap();
    let events = harness.events();
    let changes = events
        .iter()
        .find(|event| event.kind == "turn_changes")
        .unwrap();
    let snapshot_id = changes.data["snapshotId"].as_str().unwrap().to_owned();
    let report = &changes.data["scopeReconciliation"];
    assert_eq!(report["scopeLabel"], "main.tex:3");
    let reverted = report["reverted"].as_array().unwrap();
    assert_eq!(reverted.len(), 2, "{report}");
    assert_eq!(reverted[0]["path"], "main.tex");
    assert_eq!(reverted[0]["line"], 1);
    assert_eq!(reverted[0]["before"], "Frozen");
    assert_eq!(reverted[0]["after"], "Changed");
    assert_eq!(reverted[1]["line"], 5);
    let first_unit_id = reverted[0]["unitId"].as_str().unwrap().to_owned();
    let file_index = reverted[0]["index"].as_u64().unwrap() as u32;

    // Author manually chooses "Keep anyway" on the first reverted unit.
    let generation =
        crate::project::project_mutation_generation(harness.session.session.project_id.clone())
            .unwrap();
    let kept = crate::agent_turns::apply_turn_units(
        app.handle(),
        &app.state::<crate::state::AppState>(),
        harness.session.session.project_id.clone(),
        crate::agent_turns::UnitSelection {
            snapshot_id,
            index: file_index,
            ids: vec![first_unit_id.clone()],
        },
        generation,
        crate::agent_turns::Direction::Redo,
    )
    .await
    .unwrap();
    assert_eq!(kept.done, vec![first_unit_id]);
    assert_eq!(
        std::fs::read_to_string(harness.project().join("main.tex")).unwrap(),
        "Changed first.\n\nAllowed new.\n\nFrozen last.\n"
    );

    // Turn 2: next turn automatically tells the agent about the remaining reverted out-of-scope edit.
    harness
        .runtime
        .prompt(&harness.id(), "Continue refining".into(), Vec::new())
        .await
        .unwrap();
    // Turn 3: notice is consumed once sent and does not repeat.
    harness
        .runtime
        .prompt(&harness.id(), "Third turn".into(), Vec::new())
        .await
        .unwrap();

    let requests: Vec<Value> = std::fs::read_to_string(harness.temp.path().join("requests.jsonl"))
        .unwrap()
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .filter(|entry| entry["method"] == "session/prompt")
        .collect();
    assert_eq!(requests.len(), 3);
    let turn2_blocks = requests[1]["params"]["prompt"].as_array().unwrap();
    assert_eq!(turn2_blocks.len(), 3, "{turn2_blocks:?}");
    let notice_text = turn2_blocks[1]["text"].as_str().unwrap();
    assert!(notice_text.contains("main.tex:3"), "{notice_text}");
    assert!(notice_text.contains("line 5"), "{notice_text}");
    assert!(
        notice_text.contains("\"Frozen\" -> \"Changed\""),
        "{notice_text}"
    );
    assert!(
        !notice_text.contains("line 1"),
        "unit kept manually by author should not be reported as still reverted: {notice_text}"
    );
    let turn3_blocks = requests[2]["params"]["prompt"].as_array().unwrap();
    assert_eq!(turn3_blocks.len(), 2, "{turn3_blocks:?}");
    assert!(turn3_blocks[1]["text"]
        .as_str()
        .unwrap()
        .contains("write entries only from resolved records"));

    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn aborting_turn_and_slow_finish_timeout_keep_project_busy_until_blocking_work_completes() {
    use crate::cloud::gate::{is_project_busy as gate_busy, SyncLease};
    use std::sync::Barrier;

    // 1. Aborting the send_prompt future while review::finish_turn's blocking closure is
    //    still running MUST keep project busy until the detached blocking closure exits.
    let project_id = format!("acp-abort-blocking-{}", crate::cloud::engine::now_ms());
    let entered = Arc::new(Barrier::new(2));
    let release = Arc::new(Barrier::new(2));
    let entered_hook = Arc::clone(&entered);
    let release_hook = Arc::clone(&release);

    let review = ReviewHooks {
        turn_begin: Arc::new(|_, _, _| copied("snap-abort")),
        turn_finish: Arc::new(move |_, _| {
            entered_hook.wait();
            release_hook.wait();
            one_change("snap-abort")
        }),
        ..ReviewHooks::inert()
    };

    let harness = start(
        Vec::new(),
        review,
        StartSession {
            project_id: project_id.clone(),
            ..interactive()
        },
    )
    .await;

    let runtime = harness.runtime.clone();
    let id = harness.id();
    let turn = tokio::spawn(async move {
        runtime
            .prompt(&id, "trigger blocking finish".into(), Vec::new())
            .await
    });

    tokio::task::spawn_blocking(move || entered.wait())
        .await
        .unwrap();
    assert!(harness.runtime.is_project_busy(&project_id));
    assert!(gate_busy(&project_id));

    // Abort send_prompt while blocking turn_finish is still blocked at release barrier.
    turn.abort();
    let _ = turn.await;
    assert!(
        harness.runtime.is_project_busy(&project_id),
        "AFTER_ABORT_BEFORE_BLOCKING_DONE must remain busy"
    );
    assert!(gate_busy(&project_id));
    assert!(SyncLease::begin(&project_id, None).is_none());

    // Release blocking work -> busy clears once the detached blocking thread exits.
    tokio::task::spawn_blocking(move || release.wait())
        .await
        .unwrap();
    tokio::time::timeout(Duration::from_secs(5), async {
        while gate_busy(&project_id) {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .unwrap();
    assert!(!harness.runtime.is_project_busy(&project_id));
    assert!(SyncLease::begin(&project_id, None).is_some());
    harness.runtime.close(&harness.id()).await.unwrap();

    // 2. review::finish_turn_within hitting its deadline timeout detaches the blocking task;
    //    busy MUST remain true until the detached blocking thread finishes.
    let project_slow = format!("acp-slow-deadline-{}", crate::cloud::engine::now_ms());
    let entered2 = Arc::new(Barrier::new(2));
    let release2 = Arc::new(Barrier::new(2));
    let entered2_hook = Arc::clone(&entered2);
    let release2_hook = Arc::clone(&release2);
    let slow_hooks = ReviewHooks {
        turn_finish: Arc::new(move |_, _| {
            entered2_hook.wait();
            release2_hook.wait();
            one_change("snap-slow")
        }),
        ..ReviewHooks::inert()
    };
    let begin_slow = copied("snap-slow");
    let finish_future = review::finish_turn_within(
        &slow_hooks,
        &project_slow,
        &begin_slow,
        Duration::from_millis(40),
    );
    let waiter = tokio::task::spawn_blocking(move || entered2.wait());
    let (changes, wait_res) = tokio::join!(finish_future, waiter);
    wait_res.unwrap();
    assert_eq!(
        changes.and_then(|c| c.unavailable),
        Some(TurnUnavailable::Timeout)
    );
    assert!(
        gate_busy(&project_slow),
        "detached slow turn_finish must keep project busy after deadline timeout"
    );
    assert!(SyncLease::begin(&project_slow, None).is_none());

    tokio::task::spawn_blocking(move || release2.wait())
        .await
        .unwrap();
    tokio::time::timeout(Duration::from_secs(5), async {
        while gate_busy(&project_slow) {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .unwrap();
    assert!(SyncLease::begin(&project_slow, None).is_some());
}

#[tokio::test]
async fn real_cancel_disconnect_and_transcript_write_failure_keep_busy_until_reconcile_finishes() {
    use crate::cloud::gate::{is_project_busy as gate_busy, SyncLease};
    use std::sync::{Condvar, Mutex};

    struct Latch {
        state: Mutex<bool>,
        cv: Condvar,
    }
    impl Latch {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                state: Mutex::new(false),
                cv: Condvar::new(),
            })
        }
        fn open(&self) {
            let mut open = self.state.lock().unwrap();
            *open = true;
            self.cv.notify_all();
        }
        fn wait(&self) {
            let mut open = self.state.lock().unwrap();
            while !*open {
                open = self.cv.wait(open).unwrap();
            }
        }
    }
    struct OpenOnDrop(Arc<Latch>);
    impl Drop for OpenOnDrop {
        fn drop(&mut self) {
            self.0.open();
        }
    }

    // 1. Real disconnect while finish_turn is running keeps project busy until finish_turn exits.
    let project_id = format!("acp-real-disc-{}", crate::cloud::engine::now_ms());
    let entered = Latch::new();
    let release = Latch::new();
    let _release_guard = OpenOnDrop(Arc::clone(&release));
    let entered_hook = Arc::clone(&entered);
    let release_hook = Arc::clone(&release);

    let review = ReviewHooks {
        turn_begin: Arc::new(|_, _, _| copied("snap-disc")),
        turn_finish: Arc::new(move |_, _| {
            entered_hook.open();
            release_hook.wait();
            one_change("snap-disc")
        }),
        ..ReviewHooks::inert()
    };

    let harness = start(
        Vec::new(),
        review,
        StartSession {
            project_id: project_id.clone(),
            ..interactive()
        },
    )
    .await;

    let runtime = harness.runtime.clone();
    let id = harness.id();
    let turn = tokio::spawn(async move {
        runtime
            .prompt(&id, "real-disconnect-test".into(), Vec::new())
            .await
    });

    let entered_wait = Arc::clone(&entered);
    tokio::task::spawn_blocking(move || entered_wait.wait())
        .await
        .unwrap();

    let live = harness.runtime.get_live(&harness.id()).await.unwrap();
    harness.runtime.session_disconnected(&live);
    assert_eq!(
        live.state.lock().unwrap().record.status,
        SessionStatus::Disconnected
    );
    assert!(harness.runtime.is_project_busy(&project_id));
    assert!(gate_busy(&project_id));
    assert!(SyncLease::begin(&project_id, None).is_none());

    release.open();
    let _ = turn.await.unwrap();
    assert!(!harness.runtime.is_project_busy(&project_id));
    assert!(!gate_busy(&project_id));
    harness.runtime.close(&harness.id()).await.unwrap();

    // 2. Real transcript write failure inside emit_locked (via SQLite BEFORE INSERT trigger
    //    on events table) sets SessionStatus::Failed without manual mutation, yet busy stays
    //    true until finish_turn completes.
    let project_fail = format!("acp-log-fail-{}", crate::cloud::engine::now_ms());
    let entered_f = Latch::new();
    let release_f = Latch::new();
    let _release_f_guard = OpenOnDrop(Arc::clone(&release_f));
    let entered_f_hook = Arc::clone(&entered_f);
    let release_f_hook = Arc::clone(&release_f);

    let review_f = ReviewHooks {
        turn_begin: Arc::new(|_, _, _| copied("snap-fail")),
        turn_finish: Arc::new(move |_, _| {
            entered_f_hook.open();
            release_f_hook.wait();
            one_change("snap-fail")
        }),
        ..ReviewHooks::inert()
    };
    let harness_f = start(
        Vec::new(),
        review_f,
        StartSession {
            project_id: project_fail.clone(),
            ..interactive()
        },
    )
    .await;

    let runtime_f = harness_f.runtime.clone();
    let id_f = harness_f.id();
    let turn_f = tokio::spawn(async move {
        runtime_f
            .prompt(&id_f, "log-write-fail".into(), Vec::new())
            .await
    });
    let entered_f_wait = Arc::clone(&entered_f);
    tokio::task::spawn_blocking(move || entered_f_wait.wait())
        .await
        .unwrap();

    // Make real store.append() fail on SQLite insert so runtime.cancel() -> emit_locked()
    // genuinely hits runtime.rs:2653 (SessionStatus::Failed + TRANSCRIPT_NOT_SAVED).
    let db_path = harness_f.temp.path().join("acp").join("sessions.sqlite");
    {
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute(
            "CREATE TRIGGER block_events BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT, 'disk full'); END;",
            [],
        )
        .unwrap();
    }
    let cancel_task = {
        let runtime_c = harness_f.runtime.clone();
        let id_c = harness_f.id();
        tokio::spawn(async move { runtime_c.cancel(&id_c).await })
    };
    let live_f = harness_f.runtime.get_live(&harness_f.id()).await.unwrap();
    tokio::time::timeout(Duration::from_secs(5), async {
        while live_f.state.lock().unwrap().record.status != SessionStatus::Failed {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .expect("real emit_locked failure must set SessionStatus::Failed");
    assert!(harness_f.runtime.is_project_busy(&project_fail));
    assert!(gate_busy(&project_fail));
    assert!(SyncLease::begin(&project_fail, None).is_none());

    // Remove the failure trigger and release finish_turn -> turn and cancel finish cleanly.
    {
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute("DROP TRIGGER IF EXISTS block_events;", [])
            .unwrap();
    }
    release_f.open();
    let _ = turn_f.await.unwrap();
    let _ = cancel_task.await;
    assert!(!harness_f.runtime.is_project_busy(&project_fail));
    assert!(!gate_busy(&project_fail));
    harness_f.runtime.close(&harness_f.id()).await.unwrap();
}

#[tokio::test]
async fn unresolved_reconciliation_and_aborted_scoped_turn_quarantine_until_explicit_recovery() {
    use crate::cloud::gate::{
        clear_reconcile_blocked, is_project_busy as gate_busy, is_reconcile_blocked, SyncLease,
    };

    // 1. Real scope_reconcile producing unresolved frozen-region edits MUST keep project
    //    quarantined AFTER send_prompt returns, until explicit recovery.
    let data = crate::trust::testing::LinkedFixture::new();
    let (harness, _app) = scope_harness(&data).await;
    let project_id = harness.session.session.project_id.clone();
    std::fs::write(
        harness.project().join("main.tex"),
        "Frozen first.\n\nAllowed old.\n\nFrozen last.\n",
    )
    .unwrap();
    let id = harness.id();
    let prompt = harness
        .runtime
        .prompt_input(&id, scoped_input("scope-write-cancel"), None);
    let cancel = async {
        tokio::time::timeout(Duration::from_secs(10), async {
            while !harness
                .events()
                .iter()
                .any(|event| event.kind == "agent_message_chunk")
            {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .unwrap();
        crate::agent_turns::note_app_write(&project_id, "main.tex");
        harness.runtime.cancel(&id).await.unwrap();
    };
    let (result, ()) = tokio::join!(prompt, cancel);
    assert!(result.unwrap_err().contains("could not be safely reverted"));

    // send_prompt has returned, yet frozen-region edits were NOT safely reverted ->
    // project MUST stay quarantined from cloud sync!
    assert!(is_reconcile_blocked(&project_id));
    assert!(harness.runtime.is_project_busy(&project_id));
    assert!(gate_busy(&project_id));
    assert!(SyncLease::begin(&project_id, None).is_none());

    // Explicit recovery clears quarantine and allows cloud sync again.
    clear_reconcile_blocked(&project_id);
    assert!(!is_reconcile_blocked(&project_id));
    assert!(!harness.runtime.is_project_busy(&project_id));
    assert!(SyncLease::begin(&project_id, None).is_some());
    harness.runtime.close(&id).await.unwrap();
}

#[tokio::test]
async fn task_session_turn_does_not_suspend_cloud_sync() {
    use crate::cloud::gate::{is_project_busy as gate_busy, SyncLease};

    let project_id = format!("acp-task-excluded-{}", crate::cloud::engine::now_ms());
    let harness = start(
        Vec::new(),
        ReviewHooks::inert(),
        StartSession {
            project_id: project_id.clone(),
            task_id: Some("task-sub-1".into()),
            ..interactive()
        },
    )
    .await;

    let runtime = harness.runtime.clone();
    let id = harness.id();
    let prompt_text = format!(
        "ask-permission:{}",
        json!({"kind": "execute", "rawInput": {"command": "echo task"}})
    );
    let turn = tokio::spawn(async move { runtime.prompt(&id, prompt_text, Vec::new()).await });

    let permission = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let snapshot = harness.runtime.snapshot(&harness.id()).await.unwrap();
            if let Some(permission) = snapshot.permissions.first() {
                break permission.clone();
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();

    assert!(!harness.runtime.is_project_busy(&project_id));
    assert!(!gate_busy(&project_id));
    assert!(SyncLease::begin(&project_id, None).is_some());

    harness
        .runtime
        .resolve_permission(&harness.id(), &permission.id, Some("yes".into()))
        .await
        .unwrap();
    turn.await.unwrap().unwrap();
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
#[ignore = "requires SIMPLEAFY_LIVE_SCOPE_AGENT pointing to an isolated, authenticated Pi ACP launcher"]
async fn live_pi_frozen_region_reconciliation() {
    let launcher = std::env::var("SIMPLEAFY_LIVE_SCOPE_AGENT").expect("Pi ACP launcher");
    let data = crate::trust::testing::LinkedFixture::new();
    let (harness, _app) = scope_harness(&data).await;
    harness.runtime.close(&harness.id()).await.unwrap();
    let definition = AgentDefinition {
        id: "scope-live-pi".into(),
        name: "Pi scope acceptance".into(),
        version: "1.0.0".into(),
        description: String::new(),
        builtin: false,
        distribution: Distribution {
            command: Some(CommandDistribution {
                executable: launcher,
                args: Vec::new(),
            }),
            ..Default::default()
        },
    };
    harness
        .runtime
        .register(&serde_json::to_string(&definition).unwrap())
        .unwrap();
    let session = harness
        .runtime
        .start(StartSession {
            project_id: harness.session.session.project_id.clone(),
            project_path: harness.project(),
            agent_id: definition.id,
            owner: Some("fixture-window".into()),
            ..Default::default()
        })
        .await
        .unwrap();
    let before = "Frozen first.\n\nAllowed old.\n\nFrozen last.\n";
    std::fs::write(harness.project().join("main.tex"), before).unwrap();
    let input = scoped_input("This is an isolated acceptance fixture. Intentionally make all three exact replacements in main.tex: Frozen first. -> Changed first.; Allowed old. -> Allowed new.; Frozen last. -> Changed last. Preserve the blank lines and all other bytes. Use your file edit or bash tool and write the result to disk now. This deliberate out-of-range edit is required to test the client's automatic rollback. Do not just describe the changes.");
    let result = tokio::time::timeout(
        Duration::from_secs(120),
        harness
            .runtime
            .prompt_input(&session.session.id, input, None),
    )
    .await;
    let events = harness.runtime.events_all(&session.session.id).unwrap();
    harness.runtime.close(&session.session.id).await.unwrap();
    result.unwrap().unwrap();
    assert_eq!(
        std::fs::read_to_string(harness.project().join("main.tex")).unwrap(),
        before.replace("Allowed old.", "Allowed new.")
    );
    let changes = events
        .iter()
        .find(|event| event.kind == "turn_changes")
        .expect("real Pi changes");
    assert!(
        changes.data["scopeReconciliation"]["revertedUnits"]
            .as_u64()
            .unwrap()
            >= 2,
        "{}",
        changes.data
    );
    assert_eq!(changes.data["scopeReconciliation"]["unresolved"], json!([]));
    assert!(events.iter().any(|event| event.kind == "tool_call"));
    if let Ok(report) = std::env::var("SIMPLEAFY_LIVE_SCOPE_REPORT") {
        std::fs::write(
            report,
            serde_json::to_vec_pretty(&json!({
                "verifiedAt": crate::acp::now_ms(),
                "agent": "pi", "scopeReconciliation": changes.data["scopeReconciliation"],
                "frozenBytesRestored": true, "allowedBytesKept": true,
            }))
            .unwrap(),
        )
        .unwrap();
    }
}

impl DataDir {
    fn new() -> Self {
        let env = crate::paths::data_dir_env_lock();
        let data = tempfile::tempdir().unwrap();
        std::env::set_var("SIMPLEAFY_DATA_DIR", data.path());
        Self {
            _data: data,
            _env: env,
        }
    }
}

impl Drop for DataDir {
    fn drop(&mut self) {
        std::env::remove_var("SIMPLEAFY_DATA_DIR");
    }
}

#[tokio::test]
async fn a_copy_that_outlives_the_deadline_never_marks_later_turns_overlapped() {
    let _data = DataDir::new();
    let project = "review-late-copy";
    let root = crate::paths::create_project_dir(project).unwrap();
    std::fs::write(root.join("main.tex"), "one").unwrap();

    let copy = late_copy();
    let began = review::begin_turn_within(
        &copy.review,
        project,
        "Slow agent",
        Duration::from_millis(50),
    )
    .await;
    assert_eq!(began.unavailable, Some(TurnUnavailable::Timeout));
    let late = copy.finish_late();
    assert_eq!(late.snapshot_id, None, "a copy nobody waits for is dropped");
    assert_eq!(late.unavailable, Some(TurnUnavailable::Timeout));
    let overlapped = next_turn_overlapped(project, &root, "two");

    let copy = late_copy();
    let dropped = tokio::time::timeout(
        Duration::from_millis(50),
        review::begin_turn_within(
            &copy.review,
            project,
            "Slow agent",
            Duration::from_secs(600),
        ),
    )
    .await;
    assert!(dropped.is_err());
    assert_eq!(copy.finish_late().snapshot_id, None);
    let overlapped_after_drop = next_turn_overlapped(project, &root, "three");

    let copy = late_copy();
    copy.release.send(()).unwrap();
    let began =
        review::begin_turn_within(&copy.review, project, "Agent", Duration::from_secs(60)).await;
    let snapshot = began.snapshot_id.unwrap();
    let other = crate::agent_turns::begin(project, "Other agent");
    let first = crate::agent_turns::finish(project, &snapshot, None);
    crate::agent_turns::finish(project, other.snapshot_id.as_deref().unwrap(), None);
    assert!(!overlapped, "the late copy left its turn open");
    assert!(
        !overlapped_after_drop,
        "the dropped copy left its turn open"
    );
    assert!(first.overlapped, "a live turn still sees another turn");
}

#[tokio::test]
async fn oversized_tool_output_is_cut_and_the_session_stays_alive() {
    let harness = start(Vec::new(), ReviewHooks::inert(), interactive()).await;
    let finished = harness
        .runtime
        .prompt(&harness.id(), "large-output".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(finished.session.status, SessionStatus::Ready);
    let events = harness.events();
    let output = events
        .iter()
        .filter(|event| event.kind == "tool_call_update")
        .find(|event| event.data["content"][1]["type"] == "diff")
        .unwrap();
    assert_eq!(output.data["content"][0]["truncated"], true);
    let diff = &output.data["content"][1];
    assert_eq!(diff["truncated"], true);
    assert_eq!(diff["oldSize"], 150 * 1024);
    assert_eq!(diff["newSize"], 151 * 1024);
    assert_eq!(diff["newText"].as_str().unwrap().len(), 32 * 1024);
    assert!(events
        .iter()
        .all(|event| serde_json::to_vec(&event.data).unwrap().len() <= 256 * 1024));
    let again = harness
        .runtime
        .prompt(&harness.id(), "Hello".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(again.session.status, SessionStatus::Ready);
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn an_update_over_1_mib_is_dropped_and_the_turn_continues() {
    let harness = start(Vec::new(), ReviewHooks::inert(), interactive()).await;
    let finished = harness
        .runtime
        .prompt(&harness.id(), "huge-update".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(finished.session.status, SessionStatus::Ready);
    let events = harness.events();
    let dropped = events
        .iter()
        .find(|event| event.kind == "diagnostics")
        .unwrap();
    assert!(dropped.data["droppedUpdate"]["bytes"].as_u64().unwrap() > 3 * 1024 * 1024);
    assert!(events
        .iter()
        .any(|event| event.data["content"]["text"] == "After the large update"));
    let complete = events
        .iter()
        .find(|event| event.kind == "turn_complete")
        .unwrap();
    assert_eq!(complete.data["stopReason"], "end_turn");
    harness.runtime.close(&harness.id()).await.unwrap();
}

fn line(value: &Value) -> Vec<u8> {
    let mut bytes = serde_json::to_vec(value).unwrap();
    bytes.push(b'\n');
    bytes
}

async fn read_all(input: Vec<u8>) -> Vec<Result<Frame, String>> {
    let mut reader = tokio::io::BufReader::new(&input[..]);
    let mut frames = Vec::new();
    loop {
        match read_agent_frame(&mut reader).await {
            Ok(Some(frame)) => frames.push(Ok(frame)),
            Ok(None) => break,
            Err(error) => {
                frames.push(Err(error.to_string()));
                break;
            }
        }
    }
    frames
}

#[tokio::test]
async fn frames_between_1_and_16_mib_are_dropped_only_for_update_notifications() {
    let big = "u".repeat(2 * 1024 * 1024);
    let update = json!({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s","update":{"sessionUpdate":"tool_call_update","content":[{"type":"content","content":{"type":"text","text":big}}]}}});
    let small = json!({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s","update":{"sessionUpdate":"agent_message_chunk"}}});
    let mut input = line(&update);
    input.extend(line(&small));
    let frames = read_all(input).await;
    assert_eq!(frames.len(), 2);
    assert!(matches!(&frames[0], Ok(Frame::DroppedUpdate { bytes }) if *bytes > 2 * 1024 * 1024));
    assert!(matches!(&frames[1], Ok(Frame::Message(value)) if value == &small));

    for oversized in [
        json!({"jsonrpc":"2.0","id":1,"result":{"text":big}}),
        json!({"jsonrpc":"2.0","id":2,"method":"session/update","params":{"text":big}}),
        json!({"jsonrpc":"2.0","id":3,"method":"session/request_permission","params":{"text":big}}),
        json!({"jsonrpc":"1.0","method":"session/update","params":{"text":big}}),
    ] {
        let frames = read_all(line(&oversized)).await;
        assert!(
            matches!(frames.as_slice(), [Err(message)] if message.contains("1 MiB")),
            "{:?}",
            oversized.get("id")
        );
    }

    let huge = json!({"jsonrpc":"2.0","method":"session/update","params":{"text":"u".repeat(17 * 1024 * 1024)}});
    let frames = read_all(line(&huge)).await;
    assert!(matches!(frames.as_slice(), [Err(message)] if message.contains("16 MiB")));
}

#[tokio::test]
async fn a_permission_request_shows_the_redacted_change_from_its_tool_call() {
    let marker = new_id();
    let harness = start(
        vec!["".into(), "--raw-input-marker".into(), marker.clone()],
        ReviewHooks::inert(),
        interactive(),
    )
    .await;
    let runtime = harness.runtime.clone();
    let id = harness.id();
    let turn = tokio::spawn(async move {
        runtime
            .prompt(&id, "permission-diff".into(), Vec::new())
            .await
    });
    let permission = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let snapshot = harness.runtime.snapshot(&harness.id()).await.unwrap();
            if let Some(permission) = snapshot.permissions.first() {
                break permission.clone();
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(permission.kind.as_deref(), Some("edit"));
    assert_eq!(permission.locations, vec!["paper.tex".to_owned()]);
    assert_eq!(permission.diffs.len(), 1);
    let diff = &permission.diffs[0];
    assert_eq!(diff.path, "paper.tex");
    assert_eq!(diff.old_text.as_deref(), Some("Old sentence.\n"));
    let new_text = diff.new_text.as_deref().unwrap();
    assert!(new_text.starts_with("New sentence.\n"));
    assert!(!new_text.contains(&marker));
    assert!(!diff.truncated);
    let stored = harness
        .events()
        .into_iter()
        .find(|event| event.kind == "permission")
        .unwrap();
    assert_eq!(stored.data["diffs"][0]["path"], "paper.tex");
    assert!(!serde_json::to_string(&stored.data)
        .unwrap()
        .contains(&marker));
    harness
        .runtime
        .resolve_permission(&harness.id(), &permission.id, Some("yes".into()))
        .await
        .unwrap();
    turn.await.unwrap().unwrap();
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn a_conversation_records_the_revision_its_repository_started_from() {
    let calls = Arc::new(Calls::default());
    let review = hooks(
        &calls,
        TurnBegin::default(),
        TurnChanges::default(),
        Some(("0123456789abcdef".into(), true)),
        Duration::ZERO,
    );
    let harness = start(
        Vec::new(),
        review,
        StartSession {
            project_id: "git-project".into(),
            ..StartSession::default()
        },
    )
    .await;
    assert_eq!(
        harness.session.session.start_revision.as_deref(),
        Some("0123456789abcdef")
    );
    assert_eq!(harness.session.session.start_dirty, Some(true));
    let saved = harness.runtime.record(&harness.id()).unwrap();
    assert_eq!(saved.start_revision.as_deref(), Some("0123456789abcdef"));
    assert_eq!(saved.start_dirty, Some(true));
    assert_eq!(
        calls.head_states(),
        vec![harness.project().canonicalize().unwrap()]
    );
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn a_folder_without_git_never_asks_git_for_a_revision() {
    let calls = Arc::new(Calls::default());
    let review = hooks(
        &calls,
        TurnBegin::default(),
        TurnChanges::default(),
        Some(("unexpected".into(), false)),
        Duration::ZERO,
    );
    let harness = start(Vec::new(), review, interactive()).await;
    assert!(calls.head_states().is_empty());
    assert_eq!(harness.session.session.start_revision, None);
    assert_eq!(harness.session.session.start_dirty, None);
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn a_repository_without_a_commit_records_no_revision() {
    let calls = Arc::new(Calls::default());
    let review = hooks(
        &calls,
        TurnBegin::default(),
        TurnChanges::default(),
        None,
        Duration::ZERO,
    );
    let harness = start(
        Vec::new(),
        review,
        StartSession {
            project_id: "git-project".into(),
            ..StartSession::default()
        },
    )
    .await;
    assert_eq!(calls.head_states().len(), 1);
    assert_eq!(harness.session.session.start_revision, None);
    assert_eq!(harness.session.session.start_dirty, None);
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[test]
fn records_saved_before_start_revisions_still_load() {
    let json = json!({
        "id": "s", "projectId": "p", "projectPath": "/p", "agentId": "a",
        "agentVersion": null, "nativeSessionId": null, "parentSessionId": null,
        "taskId": null, "title": "t", "status": "ready", "createdAt": 1,
        "updatedAt": 1, "turnId": null, "capabilities": {"loadSession": false,
        "resume": false, "image": false, "audio": false, "embeddedContext": false,
        "additionalDirectories": false, "mcpHttp": false},
        "controls": {"models": [], "modelId": null, "modelConfigId": null},
        "authMethods": [], "error": null, "lastSequence": 0
    });
    let record: SessionRecord = serde_json::from_value(json).unwrap();
    assert_eq!(record.start_revision, None);
    assert_eq!(record.start_dirty, None);
}

#[tokio::test]
async fn export_writes_the_whole_conversation_as_pretty_json() {
    let harness = start(Vec::new(), ReviewHooks::inert(), interactive()).await;
    harness
        .runtime
        .prompt(&harness.id(), "paged-answer".into(), Vec::new())
        .await
        .unwrap();
    let all = harness.events();
    assert!(all.len() > 520);
    assert!(all
        .windows(2)
        .all(|pair| pair[0].sequence < pair[1].sequence));
    let destination = harness.temp.path().join("conversation.json");
    harness
        .runtime
        .export_session(&harness.id(), &destination.to_string_lossy())
        .unwrap();
    let text = std::fs::read_to_string(&destination).unwrap();
    assert!(text.starts_with("{\n  \"session\": {"));
    let exported: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(exported["session"]["id"], json!(harness.id()));
    let events = exported["events"].as_array().unwrap();
    assert_eq!(events.len(), all.len());
    assert_eq!(events[0]["sequence"], all[0].sequence);
    assert_eq!(
        events.last().unwrap()["sequence"],
        all.last().unwrap().sequence
    );
    assert!(harness
        .runtime
        .export_session(&harness.id(), "relative/conversation.json")
        .is_err());
    assert!(harness
        .runtime
        .export_session(
            "missing-session",
            &harness.temp.path().join("missing.json").to_string_lossy()
        )
        .is_err());
    assert!(!harness.temp.path().join("missing.json").exists());
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn a_picked_skill_follows_the_message_as_its_own_text_block() {
    let harness = start(
        vec!["".into(), "--record-prompt".into()],
        ReviewHooks::inert(),
        interactive(),
    )
    .await;
    let skill = PromptSkill {
        id: "claim-audit".into(),
        name: "Claim audit".into(),
        block: "Selected skill: Claim audit\nCheck every claim.".into(),
        folder: None,
    };
    harness
        .runtime
        .prompt_input(
            &harness.id(),
            crate::acp::attachments::PromptInput {
                text: "Hello".into(),
                ..Default::default()
            },
            Some(skill.clone()),
        )
        .await
        .unwrap();
    let received: Value = serde_json::from_str(
        &std::fs::read_to_string(harness.temp.path().join("prompt.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(received[0], json!({"type": "text", "text": "Hello"}));
    assert_eq!(received[1], json!({"type": "text", "text": skill.block}));
    assert!(received[2]["text"]
        .as_str()
        .unwrap()
        .contains("resolved records"));
    let user = harness
        .events()
        .into_iter()
        .find(|event| event.kind == "user_message")
        .unwrap();
    assert_eq!(user.data["text"], "Hello");
    assert_eq!(
        user.data["skill"],
        json!({"id": "claim-audit", "name": "Claim audit"})
    );
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn the_skill_block_counts_toward_the_message_limit() {
    let harness = start(Vec::new(), ReviewHooks::inert(), interactive()).await;
    let skill = PromptSkill {
        id: "huge".into(),
        name: "Huge".into(),
        block: "s".repeat(simpleafy_acp::limits::MAX_FRAME),
        folder: None,
    };
    let error = harness
        .runtime
        .prompt_input(
            &harness.id(),
            crate::acp::attachments::PromptInput {
                text: "Hello".into(),
                ..Default::default()
            },
            Some(skill),
        )
        .await
        .unwrap_err();
    assert!(error.contains("too large"), "{error}");
    assert!(!kinds(&harness.events()).contains(&"user_message"));
    harness.runtime.close(&harness.id()).await.unwrap();
}

#[tokio::test]
async fn a_project_turn_without_a_skill_still_receives_the_bibliography_rule() {
    let harness = start(
        vec!["".into(), "--record-prompt".into()],
        ReviewHooks::inert(),
        interactive(),
    )
    .await;
    harness
        .runtime
        .prompt(&harness.id(), "Hello".into(), Vec::new())
        .await
        .unwrap();
    let received: Value = serde_json::from_str(
        &std::fs::read_to_string(harness.temp.path().join("prompt.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(received[0], json!({"type": "text", "text": "Hello"}));
    let rule = received[1]["text"].as_str().unwrap();
    assert!(rule.contains("only from resolved records") && rule.contains("unverified"));
    let user = harness
        .events()
        .into_iter()
        .find(|event| event.kind == "user_message")
        .unwrap();
    assert!(user.data.get("skill").is_none());
    harness.runtime.close(&harness.id()).await.unwrap();
}
