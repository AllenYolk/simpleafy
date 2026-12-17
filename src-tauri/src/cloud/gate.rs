//! Cross-subsystem coordination between CLI agent turns (ADR-0004) and cloud sync (ADR-0007).
//!
//! # Guarantees
//! 1. **Turn-and-reconciliation-scoped busy tracking**: A primary CLI agent turn (`task_id.is_none()`)
//!    acquires an RAII [`AgentTurnGuard`] before `review::begin_turn`, and spawns detached
//!    `review::begin_turn` / `review::finish_turn` / `agent_turns::reconcile_scope` blocking
//!    tasks with their own owned [`AgentTurnGuard`] so cancelling the parent future or hitting
//!    the 10s hook timeout never releases busy while background disk work is still running.
//!    Each guard also covers the shared bibliography, so its sync waits for every primary turn.
//! 2. **Reconciliation quarantine with explicit recovery**: If frozen-region reconciliation
//!    fails, times out, leaves unresolved files, or a scoped turn is aborted before settling,
//!    `mark_reconcile_blocked` keeps the project quarantined from cloud sync even after
//!    `send_prompt` returns, until either a subsequent scoped turn reconciles cleanly or the
//!    user explicitly resumes sync (`cloud_project_set_mode(..., "sync")`).
//! 3. **Mutual exclusion on local filesystem I/O + epoch invalidation**:
//!    - Entering an agent turn atomically increments `active_turns` and `epoch`, then waits
//!      for all in-flight local filesystem reads/writes (`in_flight_io`) to drain to zero.
//!    - Cloud sync acquires an [`IoGuard`] via [`SyncLease::try_enter_io`] only across fast
//!      local file syscalls (never across network I/O). External callbacks are ALWAYS invoked
//!      outside `gate.state` so re-entrant predicates (like `runtime.is_project_busy`) can
//!      never self-deadlock.

use super::store::{StoreError, StoreResult};
use serde::Serialize;
use std::collections::HashMap;
use std::future::Future;
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, OnceLock, PoisonError};
use std::time::SystemTime;

const IO_SLICE: usize = 256 * 1024;

pub(crate) type SuspendCheck = Arc<dyn Fn() -> bool + Send + Sync>;

#[derive(Default)]
struct GateState {
    active_turns: usize,
    reconcile_blocked: bool,
    in_flight_io: usize,
    epoch: u64,
}

struct ProjectGate {
    state: Mutex<GateState>,
    drained: Condvar,
}

impl ProjectGate {
    fn new() -> Self {
        Self {
            state: Mutex::new(GateState::default()),
            drained: Condvar::new(),
        }
    }
}

fn gates() -> &'static Mutex<HashMap<String, Arc<ProjectGate>>> {
    static GATES: OnceLock<Mutex<HashMap<String, Arc<ProjectGate>>>> = OnceLock::new();
    GATES.get_or_init(|| Mutex::new(HashMap::new()))
}

fn gate_for(project_id: &str) -> Arc<ProjectGate> {
    let mut map = gates().lock().unwrap_or_else(PoisonError::into_inner);
    Arc::clone(
        map.entry(project_id.to_string())
            .or_insert_with(|| Arc::new(ProjectGate::new())),
    )
}

fn shared_gate() -> Arc<ProjectGate> {
    static SHARED: OnceLock<Arc<ProjectGate>> = OnceLock::new();
    Arc::clone(SHARED.get_or_init(|| Arc::new(ProjectGate::new())))
}

/// Why cloud sync is held for a project.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum BusyReason {
    /// A primary CLI agent turn or its post-turn reconciliation is in flight.
    Turn,
    /// Frozen-region reconciliation is unsettled: it failed, timed out, left
    /// unresolved files, or a scoped turn was aborted before settling. Sync
    /// stays paused until a later clean scoped reconciliation or an explicit
    /// resume by the author.
    Quarantine,
}

/// RAII guard held for the entire duration of a primary CLI agent turn or
/// detached post-turn diff/reconciliation blocking task.
pub(crate) struct AgentTurnGuard {
    gate: Arc<ProjectGate>,
    shared: Arc<ProjectGate>,
}

impl Drop for AgentTurnGuard {
    fn drop(&mut self) {
        for gate in [&self.gate, &self.shared] {
            let mut state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
            state.active_turns = state.active_turns.saturating_sub(1);
        }
    }
}

/// Marks `project_id` as having an active primary CLI agent turn, advances its
/// sync epoch so any in-flight sync round is invalidated, and drains all fast
/// local cloud filesystem reads/writes before returning.
pub(crate) fn enter_agent_turn(project_id: &str) -> AgentTurnGuard {
    let gate = gate_for(project_id);
    let shared = shared_gate();
    for gate in [&gate, &shared] {
        let mut state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
        state.active_turns = state.active_turns.saturating_add(1);
        state.epoch = state.epoch.wrapping_add(1);
        while state.in_flight_io > 0 {
            state = gate
                .drained
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
    }
    AgentTurnGuard { gate, shared }
}

/// Acquires an additional reference-counted turn guard for a child blocking
/// task (e.g. `review::finish_turn` or `reconcile_scope`) without blocking if
/// no in-flight cloud I/O exists.
pub(crate) fn acquire_turn_work_guard(project_id: &str) -> AgentTurnGuard {
    enter_agent_turn(project_id)
}

/// Marks `project_id` as quarantined from cloud sync because frozen-region
/// reconciliation failed, timed out, left unresolved files, or was aborted.
pub(crate) fn mark_reconcile_blocked(project_id: &str) {
    let gate = gate_for(project_id);
    let mut state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
    state.reconcile_blocked = true;
    state.epoch = state.epoch.wrapping_add(1);
}

/// Explicitly clears a project's reconciliation quarantine (called after a
/// subsequent clean scoped reconciliation or explicit user sync resume).
pub(crate) fn clear_reconcile_blocked(project_id: &str) {
    let gate = {
        let map = gates().lock().unwrap_or_else(PoisonError::into_inner);
        map.get(project_id).cloned()
    };
    if let Some(gate) = gate {
        let mut state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
        state.reconcile_blocked = false;
    }
}

/// Whether `project_id` is currently quarantined due to unsettled frozen-region
/// reconciliation.
#[cfg(test)]
pub(crate) fn is_reconcile_blocked(project_id: &str) -> bool {
    let gate = {
        let map = gates().lock().unwrap_or_else(PoisonError::into_inner);
        map.get(project_id).cloned()
    };
    gate.is_some_and(|gate| {
        gate.state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .reconcile_blocked
    })
}

/// Whether `project_id` currently has an active primary CLI agent turn,
/// unfinished background turn/reconciliation work, or unsettled frozen-region
/// reconciliation quarantine.
pub(crate) fn is_project_busy(project_id: &str) -> bool {
    project_busy_reason(project_id).is_some()
}

/// Why cloud sync is held for `project_id`, or `None` when it is not held.
/// An agent turn in flight outranks an older quarantine: the turn's own
/// reconciliation either clears the quarantine or leaves it in place.
pub(crate) fn project_busy_reason(project_id: &str) -> Option<BusyReason> {
    let gate = {
        let map = gates().lock().unwrap_or_else(PoisonError::into_inner);
        map.get(project_id).cloned()
    };
    gate.and_then(|gate| {
        let state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
        if state.active_turns > 0 {
            Some(BusyReason::Turn)
        } else if state.reconcile_blocked {
            Some(BusyReason::Quarantine)
        } else {
            None
        }
    })
}

/// RAII guard held by cloud sync across a single local filesystem read/write.
pub(crate) struct IoGuard {
    gate: Option<Arc<ProjectGate>>,
}

impl Drop for IoGuard {
    fn drop(&mut self) {
        let Some(gate) = self.gate.take() else {
            return;
        };
        let mut state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
        state.in_flight_io = state.in_flight_io.saturating_sub(1);
        if state.in_flight_io == 0 {
            gate.drained.notify_all();
        }
    }
}

/// Snapshot of a project's gate epoch at the start of a sync round, paired with
/// an optional external busy predicate.
#[derive(Clone)]
pub(crate) struct SyncLease {
    gate: Option<Arc<ProjectGate>>,
    start_epoch: u64,
    extra: Option<SuspendCheck>,
}

impl SyncLease {
    /// Starts a sync lease for `project_id`. Returns `None` if an agent turn is
    /// already active, reconciliation is quarantined, or `extra` reports busy.
    pub(crate) fn begin(project_id: &str, extra: Option<SuspendCheck>) -> Option<Self> {
        Self::begin_gate(gate_for(project_id), extra)
    }

    pub(crate) fn begin_shared_library() -> Option<Self> {
        let quarantined: SuspendCheck = Arc::new(|| {
            let entries: Vec<_> = gates()
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .values()
                .cloned()
                .collect();
            entries.iter().any(|gate| {
                gate.state
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .reconcile_blocked
            })
        });
        Self::begin_gate(shared_gate(), Some(quarantined))
    }

    fn begin_gate(gate: Arc<ProjectGate>, extra: Option<SuspendCheck>) -> Option<Self> {
        if extra.as_ref().is_some_and(|check| check()) {
            return None;
        }
        let start_epoch = {
            let state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
            if state.active_turns > 0 || state.reconcile_blocked {
                return None;
            }
            state.epoch
        };
        if extra.as_ref().is_some_and(|check| check()) {
            return None;
        }
        Some(Self {
            gate: Some(gate),
            start_epoch,
            extra,
        })
    }

    /// Creates a lease backed only by an external busy predicate (for unit tests
    /// that do not bind a project gate).
    pub(crate) fn from_check(extra: SuspendCheck) -> Self {
        Self {
            gate: None,
            start_epoch: 0,
            extra: Some(extra),
        }
    }

    /// Returns `true` if an agent turn is currently active on the project, if
    /// reconciliation is quarantined, if any agent turn started after this lease
    /// began (epoch changed), or if the external predicate reports busy.
    pub(crate) fn is_suspended(&self) -> bool {
        if let Some(gate) = &self.gate {
            let state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
            if state.active_turns > 0 || state.reconcile_blocked || state.epoch != self.start_epoch
            {
                return true;
            }
        }
        self.extra.as_ref().is_some_and(|check| check())
    }

    /// Atomically checks that this lease is still valid and acquires an
    /// [`IoGuard`] blocking any new agent turn from beginning until the guard is
    /// dropped. Never blocks and never calls `self.extra` while holding
    /// `gate.state` (preventing re-entrant mutex self-deadlock).
    pub(crate) fn try_enter_io(&self) -> Option<IoGuard> {
        if self.extra.as_ref().is_some_and(|check| check()) {
            return None;
        }
        if let Some(gate) = &self.gate {
            {
                let mut state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
                if state.active_turns > 0
                    || state.reconcile_blocked
                    || state.epoch != self.start_epoch
                {
                    return None;
                }
                state.in_flight_io = state.in_flight_io.saturating_add(1);
            }
            let guard = IoGuard {
                gate: Some(Arc::clone(gate)),
            };
            // Re-check external predicate OUTSIDE gate.state; dropping `guard` on
            // mismatch decrements `in_flight_io` and notifies `drained`.
            if self.extra.as_ref().is_some_and(|check| check()) {
                return None;
            }
            return Some(guard);
        }
        Some(IoGuard { gate: None })
    }
}

tokio::task_local! {
    static ACTIVE_LEASE: Option<SyncLease>;
}

pub(crate) async fn with_lease<F: Future>(lease: Option<SyncLease>, future: F) -> F::Output {
    ACTIVE_LEASE.scope(lease, future).await
}

pub(crate) fn current_lease() -> Option<SyncLease> {
    ACTIVE_LEASE.try_with(Clone::clone).ok().flatten()
}

pub(crate) fn is_suspended() -> bool {
    current_lease().is_some_and(|lease| lease.is_suspended())
}

/// Checks whether the task-local [`SyncLease`] is still active, returning
/// [`StoreError::Suspended`] once an agent turn has started or quarantined the
/// project.
///
/// Unlike [`SyncLease::try_enter_io`], this point check does not acquire an
/// [`IoGuard`], because network requests (`DropboxStore::send`, `S3Store::send`)
/// must not hold the local I/O gate across network latency. A CLI agent turn may
/// therefore start between `check_active()` returning `Ok(())` and the caller's
/// `request.send().await`. That known consistency window (documented in
/// ADR-0007) cannot upload agent edits or lose data: payload bytes were already
/// read under an [`IoGuard`] before `enter_agent_turn` drained `in_flight_io`
/// and took the pre-turn snapshot, and the invalidated lease epoch blocks all
/// subsequent retries, `version.json` publication, remote deletions, and
/// sync-timestamp updates.
pub(crate) fn check_active() -> StoreResult<()> {
    if is_suspended() {
        Err(StoreError::Suspended)
    } else {
        Ok(())
    }
}

pub(crate) async fn read_file_guarded(path: &Path) -> StoreResult<Vec<u8>> {
    let lease = current_lease();
    let path = path.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        let _io = match &lease {
            Some(lease) => Some(lease.try_enter_io().ok_or(StoreError::Suspended)?),
            None => None,
        };
        std::fs::read(&path).map_err(|error| StoreError::Io(error.to_string()))
    })
    .await
    .map_err(|error| StoreError::Io(error.to_string()))?
}

pub(crate) async fn read_unchanged_guarded(
    path: &Path,
    before: (u64, Option<SystemTime>),
) -> StoreResult<Vec<u8>> {
    let lease = current_lease();
    let path = path.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        let _io = match &lease {
            Some(lease) => Some(lease.try_enter_io().ok_or(StoreError::Suspended)?),
            None => None,
        };
        let bytes = std::fs::read(&path).map_err(|error| StoreError::Io(error.to_string()))?;
        let meta = std::fs::metadata(&path).map_err(|error| StoreError::Io(error.to_string()))?;
        if (meta.len(), meta.modified().ok()) != before {
            return Err(StoreError::Io("the file changed while it was read".into()));
        }
        Ok(bytes)
    })
    .await
    .map_err(|error| StoreError::Io(error.to_string()))?
}

pub(crate) async fn read_chunk_guarded(
    file: &mut tokio::fs::File,
    want: usize,
) -> StoreResult<Vec<u8>> {
    use tokio::io::AsyncReadExt as _;
    let lease = current_lease();
    let mut buffer = vec![0_u8; want];
    let mut filled = 0;
    while filled < want {
        let _io = match &lease {
            Some(lease) => Some(lease.try_enter_io().ok_or(StoreError::Suspended)?),
            None => None,
        };
        let end = (filled + IO_SLICE).min(want);
        let read = file
            .read(&mut buffer[filled..end])
            .await
            .map_err(|error| StoreError::Io(error.to_string()))?;
        drop(_io);
        if read == 0 {
            break;
        }
        filled += read;
    }
    buffer.truncate(filled);
    Ok(buffer)
}

#[cfg(test)]
mod tests {
    use super::{
        clear_reconcile_blocked, enter_agent_turn, is_project_busy, is_reconcile_blocked,
        mark_reconcile_blocked, project_busy_reason, BusyReason, SyncLease,
    };
    use std::sync::{Arc, Barrier};
    use std::time::Duration;

    #[test]
    fn agent_turn_drains_in_flight_io_and_invalidates_sync_epoch_with_reentrant_callback() {
        let project = format!("gate-test-{}", crate::cloud::engine::now_ms());
        // Mirror production commands.rs: extra callback calls gate::is_project_busy.
        let project_cb = project.clone();
        let reentrant: super::SuspendCheck = Arc::new(move || is_project_busy(&project_cb));
        let lease = SyncLease::begin(&project, Some(Arc::clone(&reentrant))).unwrap();
        let io = lease.try_enter_io().unwrap();
        let started = Arc::new(Barrier::new(2));
        let entered = Arc::new(std::sync::atomic::AtomicBool::new(false));

        let project_bg = project.clone();
        let started_bg = Arc::clone(&started);
        let entered_bg = Arc::clone(&entered);
        let handle = std::thread::spawn(move || {
            started_bg.wait();
            let guard = enter_agent_turn(&project_bg);
            entered_bg.store(true, std::sync::atomic::Ordering::SeqCst);
            assert!(is_project_busy(&project_bg));
            drop(guard);
        });

        started.wait();
        for _ in 0..200 {
            if lease.is_suspended() {
                break;
            }
            std::thread::sleep(Duration::from_millis(1));
        }
        assert!(lease.is_suspended());
        assert!(lease.try_enter_io().is_none());
        assert!(!entered.load(std::sync::atomic::Ordering::SeqCst));

        drop(io);
        handle.join().unwrap();
        assert!(entered.load(std::sync::atomic::Ordering::SeqCst));
        assert!(!is_project_busy(&project));
        assert!(lease.is_suspended());
        assert!(lease.try_enter_io().is_none());
        let fresh = SyncLease::begin(&project, Some(Arc::clone(&reentrant))).unwrap();
        assert!(!fresh.is_suspended());
        assert!(fresh.try_enter_io().is_some());

        // Quarantine keeps project busy until explicitly cleared.
        mark_reconcile_blocked(&project);
        assert!(is_reconcile_blocked(&project));
        assert!(is_project_busy(&project));
        assert!(fresh.is_suspended());
        assert!(SyncLease::begin(&project, Some(Arc::clone(&reentrant))).is_none());
        clear_reconcile_blocked(&project);
        assert!(!is_reconcile_blocked(&project));
        assert!(!is_project_busy(&project));
        assert!(SyncLease::begin(&project, Some(reentrant)).is_some());
    }

    #[test]
    fn a_busy_project_says_whether_a_turn_or_a_quarantine_holds_sync() {
        let project = format!("gate-reason-{}", crate::cloud::engine::now_ms());
        assert_eq!(project_busy_reason(&project), None);

        let turn = enter_agent_turn(&project);
        assert_eq!(project_busy_reason(&project), Some(BusyReason::Turn));
        // A turn that starts over an older quarantine is still the reason.
        mark_reconcile_blocked(&project);
        assert_eq!(project_busy_reason(&project), Some(BusyReason::Turn));
        drop(turn);
        assert_eq!(project_busy_reason(&project), Some(BusyReason::Quarantine));
        assert!(is_project_busy(&project));

        clear_reconcile_blocked(&project);
        assert_eq!(project_busy_reason(&project), None);
        assert!(!is_project_busy(&project));
    }
}
