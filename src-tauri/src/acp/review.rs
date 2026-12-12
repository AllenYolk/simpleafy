use crate::agent_turns::{
    BeginTicket, ResolvedScope, ScopeReconciliation, TurnBegin, TurnChanges, TurnScope,
    TurnUnavailable,
};
use serde_json::{json, Value};
use std::{future::Future, pin::Pin};
use std::{path::Path, sync::Arc, time::Duration};

const HOOK_DEADLINE: Duration = Duration::from_secs(10);

type BeginHook = dyn Fn(&str, &str, &BeginTicket) -> TurnBegin + Send + Sync;
type FinishHook = dyn Fn(&str, &str) -> TurnChanges + Send + Sync;
type HeadStateHook = dyn Fn(&Path) -> Option<(String, bool)> + Send + Sync;
type ReconcileHook = dyn Fn(
        String,
        String,
        ResolvedScope,
    ) -> Pin<Box<dyn Future<Output = Result<ScopeReconciliation, String>> + Send>>
    + Send
    + Sync;

type CleanupHook = dyn Fn(
        String,
        TurnChanges,
        Option<ResolvedScope>,
    ) -> Pin<Box<dyn Future<Output = Result<TurnChanges, String>> + Send>>
    + Send
    + Sync;

#[derive(Clone)]
pub(crate) struct ReviewHooks {
    pub turn_begin: Arc<BeginHook>,
    pub turn_finish: Arc<FinishHook>,
    pub head_state: Arc<HeadStateHook>,
    pub cleanup: Option<Arc<CleanupHook>>,
    pub scope_reconcile: Option<Arc<ReconcileHook>>,
}

impl ReviewHooks {
    #[cfg_attr(test, allow(dead_code))]
    pub(crate) fn production() -> Self {
        Self {
            turn_begin: Arc::new(crate::agent_turns::begin_for),
            turn_finish: Arc::new(|project_id, snapshot_id| {
                crate::agent_turns::finish(project_id, snapshot_id, None)
            }),
            head_state: Arc::new(crate::git::head_state),
            cleanup: None,
            scope_reconcile: None,
        }
    }

    pub(crate) fn for_app<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Self {
        use tauri::Manager as _;
        let cleanup_app = app.clone();
        Self {
            cleanup: Some(Arc::new(move |project, changes, scope| {
                let app = cleanup_app.clone();
                Box::pin(async move {
                    crate::bib_clean::clean_after_turn(
                        &app,
                        &app.state::<crate::state::AppState>(),
                        &project,
                        changes,
                        scope,
                    )
                    .await
                })
            })),
            scope_reconcile: Some(Arc::new(move |project, snapshot, scope| {
                let app = app.clone();
                Box::pin(async move {
                    crate::agent_turns::reconcile_scope(
                        &app,
                        &app.state::<crate::state::AppState>(),
                        project,
                        snapshot,
                        scope,
                    )
                    .await
                })
            })),
            ..Self::production()
        }
    }

    #[cfg(test)]
    pub(crate) fn inert() -> Self {
        Self {
            turn_begin: Arc::new(|_, _, _| TurnBegin::default()),
            turn_finish: Arc::new(|_, _| TurnChanges::default()),
            head_state: Arc::new(|_| None),
            cleanup: None,
            scope_reconcile: None,
        }
    }
}

pub(super) async fn prepare_scope(
    hooks: &ReviewHooks,
    project: &str,
    begin: Option<&TurnBegin>,
    scope: TurnScope,
) -> Result<ResolvedScope, String> {
    if hooks.scope_reconcile.is_none() {
        return Err("Frozen-region reconciliation is not available. No prompt was sent.".into());
    }
    let begin = begin
        .cloned()
        .ok_or("Scoped edits require a primary project turn. No prompt was sent.")?;
    let project = project.to_owned();
    tokio::task::spawn_blocking(move || crate::agent_turns::validate_scope(&project, &begin, scope))
        .await
        .map_err(|_| "Could not validate the frozen-region snapshot.".to_string())?
}

pub(super) async fn reconcile_scope(
    hooks: &ReviewHooks,
    project: &str,
    begin: &TurnBegin,
    changes: Option<&TurnChanges>,
    scope: ResolvedScope,
) -> Result<ScopeReconciliation, String> {
    let changes = changes.ok_or("Frozen-region comparison did not complete.")?;
    if changes.unavailable.is_some() {
        return Err(
            "Frozen-region comparison did not complete. Review the project before continuing."
                .into(),
        );
    }
    let snapshot = begin
        .snapshot_id
        .clone()
        .ok_or("The frozen-region snapshot is unavailable.")?;
    let reconcile = hooks
        .scope_reconcile
        .as_ref()
        .ok_or("Frozen-region reconciliation is unavailable.")?;
    // Await every write before completing the turn or allowing the next prompt.
    reconcile(project.to_owned(), snapshot, scope).await
}

pub(super) fn takes_turn_copy(is_task: bool, parent_session_id: Option<&str>) -> bool {
    !is_task && parent_session_id.is_none()
}

pub(super) async fn begin_turn(hooks: &ReviewHooks, project_id: &str, label: &str) -> TurnBegin {
    begin_turn_within(hooks, project_id, label, HOOK_DEADLINE).await
}

pub(super) async fn begin_turn_within(
    hooks: &ReviewHooks,
    project_id: &str,
    label: &str,
    deadline: Duration,
) -> TurnBegin {
    let hook = hooks.turn_begin.clone();
    let project_id = project_id.to_owned();
    let label = label.to_owned();
    let ticket = Arc::new(BeginTicket::default());
    let waiting = AbandonUnlessKept(Some(ticket.clone()));
    let work_guard = crate::cloud::gate::acquire_turn_work_guard(&project_id);
    let task = tokio::task::spawn_blocking(move || {
        let _work_guard = work_guard;
        hook(&project_id, &label, &ticket)
    });
    match tokio::time::timeout(deadline, task).await {
        Ok(Ok(begin)) => {
            waiting.keep();
            begin
        }
        Ok(Err(_)) => unavailable_begin(TurnUnavailable::Error),
        Err(_) => unavailable_begin(TurnUnavailable::Timeout),
    }
}

struct AbandonUnlessKept(Option<Arc<BeginTicket>>);

impl AbandonUnlessKept {
    fn keep(mut self) {
        self.0 = None;
    }
}

impl Drop for AbandonUnlessKept {
    fn drop(&mut self) {
        if let Some(ticket) = self.0.take() {
            ticket.abandon();
        }
    }
}

fn unavailable_begin(reason: TurnUnavailable) -> TurnBegin {
    TurnBegin {
        snapshot_id: None,
        unavailable: Some(reason),
    }
}

pub(super) async fn finish_turn(
    hooks: &ReviewHooks,
    project_id: &str,
    begin: &TurnBegin,
) -> Option<TurnChanges> {
    finish_turn_within(hooks, project_id, begin, HOOK_DEADLINE).await
}

pub(super) async fn finish_turn_within(
    hooks: &ReviewHooks,
    project_id: &str,
    begin: &TurnBegin,
    deadline: Duration,
) -> Option<TurnChanges> {
    let Some(snapshot_id) = begin.snapshot_id.clone() else {
        return begin.unavailable.map(|reason| TurnChanges {
            unavailable: Some(reason),
            ..TurnChanges::default()
        });
    };
    let hook = hooks.turn_finish.clone();
    let project_id = project_id.to_owned();
    let expected = snapshot_id.clone();
    // Acquire a child turn guard BEFORE spawning the blocking task and move it
    // into the closure so timeout/abort detachment keeps project busy until
    // the background finish work actually exits.
    let work_guard = crate::cloud::gate::acquire_turn_work_guard(&project_id);
    let task = tokio::task::spawn_blocking(move || {
        let _work_guard = work_guard;
        hook(&project_id, &expected)
    });
    let reason = match tokio::time::timeout(deadline, task).await {
        Ok(Ok(changes)) => return Some(changes),
        Ok(Err(_)) => TurnUnavailable::Error,
        Err(_) => TurnUnavailable::Timeout,
    };
    Some(TurnChanges {
        snapshot_id: Some(snapshot_id),
        unavailable: Some(reason),
        ..TurnChanges::default()
    })
}

pub(super) fn worth_reporting(changes: &TurnChanges) -> bool {
    !changes.files.is_empty() || changes.more_files > 0 || changes.unavailable.is_some()
}

pub(super) fn turn_changes_event(turn_id: Option<&str>, changes: &TurnChanges) -> Value {
    let mut value = serde_json::to_value(changes).unwrap_or_else(|_| json!({}));
    if let Some(object) = value.as_object_mut() {
        object.insert("turnId".into(), json!(turn_id));
    }
    value
}

pub(super) async fn start_revision(
    hooks: &ReviewHooks,
    root: &Path,
) -> (Option<String>, Option<bool>) {
    if !root.join(".git").exists() {
        return (None, None);
    }
    let hook = hooks.head_state.clone();
    let root = root.to_path_buf();
    let task = tokio::task::spawn_blocking(move || hook(&root));
    match tokio::time::timeout(HOOK_DEADLINE, task).await {
        Ok(Ok(Some((revision, dirty)))) => (Some(revision), Some(dirty)),
        _ => (None, None),
    }
}
