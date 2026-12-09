//! Cross-subsystem coordination between CLI agent turns (ADR-0004) and cloud sync (ADR-0007).
//!
//! # Guarantees
//! 1. **Turn-scoped busy tracking**: A primary CLI agent turn (`task_id.is_none()`)
//!    acquires an RAII [`AgentTurnGuard`] before `review::begin_turn` and holds it until
//!    after `review::finish_turn` and `review::reconcile_scope` complete — including on
//!    disconnect, cancel timeout, or transcript write failure.
//! 2. **Mutual exclusion on local filesystem I/O + epoch invalidation**:
//!    - Entering an agent turn atomically increments `active_turns` and `epoch`, then waits
//!      for all in-flight local filesystem reads/writes (`in_flight_io`) to drain to zero.
//!    - Cloud sync acquires an [`IoGuard`] via [`SyncLease::try_enter_io`] only across fast
//!      local file syscalls (never across network I/O). Once an agent turn begins,
//!      `try_enter_io` immediately returns `None` without blocking, and any later queued
//!      upload/copy/delete/retire/publish sees `is_suspended() == true` (both while
//!      `active_turns > 0` and even after the turn ends via `epoch != start_epoch`).
//! 3. **Deadlock freedom**:
//!    - `try_enter_io` and `is_suspended` never wait on any condition variable or ACP lock.
//!    - `IoGuard` never acquires `AcpRuntime` locks or performs network I/O.
//!    - `AgentTurnGuard` is acquired before `review::begin_turn` (not holding
//!      `ProjectWorktreeLock` or `project_metadata_lock`) and released unconditionally on drop.

use super::store::{StoreError, StoreResult};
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

/// RAII guard held for the entire duration of a primary CLI agent turn,
/// including post-turn diffing and frozen-region scope reconciliation.
pub(crate) struct AgentTurnGuard {
    gate: Arc<ProjectGate>,
}

impl Drop for AgentTurnGuard {
    fn drop(&mut self) {
        let mut state = self
            .gate
            .state
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        state.active_turns = state.active_turns.saturating_sub(1);
    }
}

/// Marks `project_id` as having an active primary CLI agent turn, advances its
/// sync epoch so any in-flight sync round is invalidated, and drains all fast
/// local cloud filesystem reads/writes before returning.
pub(crate) fn enter_agent_turn(project_id: &str) -> AgentTurnGuard {
    let gate = gate_for(project_id);
    let mut state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
    state.active_turns = state.active_turns.saturating_add(1);
    state.epoch = state.epoch.wrapping_add(1);
    while state.in_flight_io > 0 {
        state = gate
            .drained
            .wait(state)
            .unwrap_or_else(PoisonError::into_inner);
    }
    drop(state);
    AgentTurnGuard { gate }
}

/// Whether `project_id` currently has an active primary CLI agent turn or
/// unfinished post-turn scope reconciliation.
pub(crate) fn is_project_busy(project_id: &str) -> bool {
    let gate = {
        let map = gates().lock().unwrap_or_else(PoisonError::into_inner);
        map.get(project_id).cloned()
    };
    gate.is_some_and(|gate| {
        gate.state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .active_turns
            > 0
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
    /// already active or `extra` reports the project busy.
    pub(crate) fn begin(project_id: &str, extra: Option<SuspendCheck>) -> Option<Self> {
        let gate = gate_for(project_id);
        let state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
        if state.active_turns > 0 {
            return None;
        }
        let start_epoch = state.epoch;
        drop(state);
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

    /// Returns `true` if an agent turn is currently active on the project, if any
    /// agent turn started after this lease began (epoch changed), or if the
    /// external predicate reports busy.
    pub(crate) fn is_suspended(&self) -> bool {
        if let Some(gate) = &self.gate {
            let state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
            if state.active_turns > 0 || state.epoch != self.start_epoch {
                return true;
            }
        }
        self.extra.as_ref().is_some_and(|check| check())
    }

    /// Atomically checks that this lease is still valid and acquires an
    /// [`IoGuard`] blocking any new agent turn from beginning until the guard is
    /// dropped. Never blocks.
    pub(crate) fn try_enter_io(&self) -> Option<IoGuard> {
        if let Some(gate) = &self.gate {
            let mut state = gate.state.lock().unwrap_or_else(PoisonError::into_inner);
            if state.active_turns > 0 || state.epoch != self.start_epoch {
                return None;
            }
            if self.extra.as_ref().is_some_and(|check| check()) {
                return None;
            }
            state.in_flight_io = state.in_flight_io.saturating_add(1);
            return Some(IoGuard {
                gate: Some(Arc::clone(gate)),
            });
        }
        if self.extra.as_ref().is_some_and(|check| check()) {
            return None;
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
    use super::{enter_agent_turn, is_project_busy, SyncLease};
    use std::sync::{Arc, Barrier};
    use std::time::Duration;

    #[test]
    fn agent_turn_drains_in_flight_io_and_invalidates_sync_epoch() {
        let project = format!("gate-test-{}", crate::cloud::engine::now_ms());
        let lease = SyncLease::begin(&project, None).unwrap();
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
        // Even after the turn finishes, the old lease remains invalidated by epoch.
        assert!(lease.is_suspended());
        assert!(lease.try_enter_io().is_none());
        let fresh = SyncLease::begin(&project, None).unwrap();
        assert!(!fresh.is_suspended());
        assert!(fresh.try_enter_io().is_some());
    }
}
