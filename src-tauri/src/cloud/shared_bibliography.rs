use std::path::{Path, PathBuf};

use serde::Serialize;
use sha2::{Digest, Sha256};

use super::engine::{conflict_path, local_date, sanitize_label, RoundError, Slot};
use super::gate::{self, SyncLease};
use super::state::SharedBibliographyState;
use super::store::{CloudStore, StoreError, WriteMode};

const REMOTE: &str = "/bibliography/library.bib";
const CAP: usize = crate::shared_bibliography::MAX_LIBRARY_BYTES as usize;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SharedSyncReport {
    pub(crate) changed: bool,
    pub(crate) conflicts: Vec<String>,
    pub(crate) suspended: bool,
}

fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn read(path: &Path) -> Result<Option<Vec<u8>>, RoundError> {
    match std::fs::symlink_metadata(path) {
        Ok(_) => {
            crate::commands::read_regular_file_limited(path, "shared bibliography", CAP as u64)
                .map(Some)
                .map_err(RoundError::Local)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(RoundError::Local(error.to_string())),
    }
}

fn validate(bytes: &[u8]) -> Result<(), RoundError> {
    let text = std::str::from_utf8(bytes).map_err(|e| RoundError::Unreadable(e.to_string()))?;
    simpleafy_doctools::bib_parse::parse_library(text).map_err(RoundError::Unreadable)?;
    Ok(())
}

async fn snapshot(path: &Path, lease: &SyncLease) -> Result<Option<Vec<u8>>, RoundError> {
    let path = path.to_owned();
    let lease = lease.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _io = lease.try_enter_io().ok_or(RoundError::Suspended)?;
        read(&path)
    })
    .await
    .map_err(|e| RoundError::Local(e.to_string()))?
}

async fn apply(
    path: &Path,
    expected: Option<&[u8]>,
    bytes: Vec<u8>,
    lease: &SyncLease,
) -> Result<(), RoundError> {
    let path = path.to_owned();
    let expected = expected.map(<[u8]>::to_vec);
    let lease = lease.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _io = lease.try_enter_io().ok_or(RoundError::Suspended)?;
        let _lock = crate::shared_bibliography::lock_library(
            path.parent()
                .ok_or_else(|| RoundError::Local("Missing library directory.".into()))?,
        )
        .map_err(RoundError::Local)?;
        if read(&path)? != expected {
            return Err(RoundError::Busy);
        }
        simpleafy_core::atomic::write_atomic(&path, &bytes)
            .map_err(|e| RoundError::Local(e.to_string()))
    })
    .await
    .map_err(|e| RoundError::Local(e.to_string()))?
}

async fn preserve_local<S: CloudStore>(
    store: &S,
    path: &Path,
    bytes: &[u8],
    label: &str,
    lease: &SyncLease,
) -> Result<String, RoundError> {
    let root = path
        .parent()
        .ok_or_else(|| RoundError::Local("Missing library directory.".into()))?;
    let label = format!("{} {}", sanitize_label(label), hash(bytes));
    let directory = root.to_owned();
    let compared = bytes.to_vec();
    let naming_lease = lease.clone();
    let name = tauri::async_runtime::spawn_blocking(move || {
        let _io = naming_lease.try_enter_io().ok_or(RoundError::Suspended)?;
        Ok::<_, RoundError>(
            conflict_path("library.bib", &label, &local_date(), &|name| match read(
                &directory.join(name),
            ) {
                Ok(None) => Slot::Free,
                Ok(Some(existing)) if existing == compared => Slot::Same,
                _ => Slot::Taken,
            })
            .0,
        )
    })
    .await
    .map_err(|error| RoundError::Local(error.to_string()))??;
    let remote = format!("/bibliography/{name}");
    gate::check_active()?;
    match store.put(&remote, bytes.to_vec(), WriteMode::Add).await {
        Ok(_) => {}
        Err(StoreError::Conflict) => {
            let existing = store.get(&remote, CAP).await?.ok_or(StoreError::Conflict)?;
            if existing.0 != bytes {
                return Err(StoreError::Conflict.into());
            }
        }
        Err(error) => return Err(error.into()),
    }
    let local = root.join(&name);
    let current = snapshot(&local, lease).await?;
    if current.as_deref() != Some(bytes) {
        if current.is_some() {
            return Err(RoundError::Busy);
        }
        apply(&local, None, bytes.to_vec(), lease).await?;
    }
    Ok(name)
}

async fn pull_conflicts<S: CloudStore>(
    store: &S,
    path: &Path,
    lease: &SyncLease,
) -> Result<Vec<String>, RoundError> {
    let root = path
        .parent()
        .ok_or_else(|| RoundError::Local("Missing library directory.".into()))?;
    let mut copied = Vec::new();
    for entry in store.list("/bibliography").await? {
        if entry.folder
            || !entry.name.starts_with("library (")
            || !entry.name.ends_with(").bib")
            || entry.name.contains(['/', '\\'])
            || entry.name.len() > 240
        {
            continue;
        }
        let local = root.join(&entry.name);
        if snapshot(&local, lease).await?.is_some() {
            continue;
        }
        if let Some((bytes, _)) = store
            .get(&format!("/bibliography/{}", entry.name), CAP)
            .await?
        {
            validate(&bytes)?;
            apply(&local, None, bytes, lease).await?;
            copied.push(entry.name);
        }
    }
    Ok(copied)
}

pub(crate) async fn sync<S: CloudStore>(
    store: &S,
    path: PathBuf,
    previous: &SharedBibliographyState,
    label: &str,
    lease: SyncLease,
) -> Result<(SharedBibliographyState, SharedSyncReport), RoundError> {
    gate::with_lease(Some(lease.clone()), async {
        let local = snapshot(&path, &lease).await?;
        if let Some(bytes) = &local {
            validate(bytes)?;
        }
        let local_hash = local.as_deref().map(hash);
        if !previous.remote_dirty && local_hash == previous.base_hash {
            gate::check_active()?;
            return Ok((previous.clone(), SharedSyncReport::default()));
        }
        let meta = store.metadata(REMOTE).await?;
        let mut report = SharedSyncReport::default();
        if meta.is_some() {
            report.conflicts = pull_conflicts(store, &path, &lease).await?;
        }
        if local_hash == previous.base_hash
            && meta.as_ref().map(|meta| &meta.rev) == previous.remote_rev.as_ref()
        {
            gate::check_active()?;
            return Ok((
                SharedBibliographyState {
                    remote_dirty: false,
                    ..previous.clone()
                },
                report,
            ));
        }
        let remote = if meta.is_some() {
            store.get(REMOTE, CAP).await?
        } else {
            None
        };
        if let Some((bytes, _)) = &remote {
            validate(bytes)?;
        }
        let remote_hash = remote.as_ref().map(|(bytes, _)| hash(bytes));
        let remote_rev = remote.as_ref().map(|(_, rev)| rev.clone());
        if local_hash == remote_hash {
            gate::check_active()?;
            return Ok((
                SharedBibliographyState {
                    remote_dirty: false,
                    base_hash: local_hash,
                    remote_rev,
                },
                report,
            ));
        }
        if let Some((bytes, rev)) = remote {
            if local_hash == previous.base_hash || local.is_none() {
                apply(&path, local.as_deref(), bytes, &lease).await?;
                report.changed = true;
                return Ok((
                    SharedBibliographyState {
                        remote_dirty: false,
                        base_hash: remote_hash,
                        remote_rev: Some(rev),
                    },
                    report,
                ));
            }
            if remote_hash != previous.base_hash {
                let name = preserve_local(
                    store,
                    &path,
                    local.as_deref().ok_or(RoundError::Busy)?,
                    label,
                    &lease,
                )
                .await?;
                report.conflicts.push(name);
                apply(&path, local.as_deref(), bytes, &lease).await?;
                report.changed = true;
                return Ok((
                    SharedBibliographyState {
                        remote_dirty: false,
                        base_hash: remote_hash,
                        remote_rev: Some(rev),
                    },
                    report,
                ));
            }
        }
        if let Some(bytes) = local {
            gate::check_active()?;
            let mode = remote_rev.map_or(WriteMode::Add, WriteMode::Update);
            let rev = store.put(REMOTE, bytes, mode).await?;
            gate::check_active()?;
            return Ok((
                SharedBibliographyState {
                    remote_dirty: false,
                    base_hash: local_hash,
                    remote_rev: Some(rev),
                },
                report,
            ));
        }
        Ok((previous.clone(), report))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cloud::tests::memory::MemoryStore;

    async fn round(
        store: &MemoryStore,
        path: &Path,
        state: &mut SharedBibliographyState,
        name: &str,
    ) -> SharedSyncReport {
        state.remote_dirty = true;
        let lease = SyncLease::begin_shared_library().unwrap();
        let (next, report) = sync(store, path.to_owned(), state, name, lease)
            .await
            .unwrap();
        *state = next;
        report
    }

    #[tokio::test]
    async fn two_machines_sync_deduplicate_and_keep_both_conflicting_libraries() {
        let store = MemoryStore::default();
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let a = first.path().join("library.bib");
        let b = second.path().join("library.bib");
        let mut state_a = SharedBibliographyState::default();
        let mut state_b = SharedBibliographyState::default();
        let original = b"@misc{base,title={Base}}";
        std::fs::write(&a, original).unwrap();
        round(&store, &a, &mut state_a, "mini").await;
        assert!(round(&store, &b, &mut state_b, "mbp").await.changed);
        assert_eq!(std::fs::read(&b).unwrap(), original);
        let uploads = store.with(|state| state.upload_bytes);
        let downloads = store.with(|state| state.downloads);
        round(&store, &a, &mut state_a, "mini").await;
        assert_eq!(store.with(|state| state.upload_bytes), uploads);
        assert_eq!(store.with(|state| state.downloads), downloads);
        let local = b"@misc{local,title={Mini}}";
        let remote = b"@misc{remote,title={MBP}}";
        std::fs::write(&a, local).unwrap();
        std::fs::write(&b, remote).unwrap();
        round(&store, &a, &mut state_a, "mini").await;
        let conflict = round(&store, &b, &mut state_b, "mbp").await;
        assert_eq!(conflict.conflicts.len(), 1);
        assert_eq!(std::fs::read(&b).unwrap(), local);
        assert_eq!(
            std::fs::read(second.path().join(&conflict.conflicts[0])).unwrap(),
            remote
        );
        let incoming = round(&store, &a, &mut state_a, "mini").await;
        assert_eq!(incoming.conflicts, conflict.conflicts);
        assert_eq!(
            std::fs::read(first.path().join(&incoming.conflicts[0])).unwrap(),
            remote
        );
    }

    #[tokio::test]
    async fn any_project_turn_suspends_the_library_and_a_new_lease_resumes() {
        let store = MemoryStore::default();
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("library.bib");
        std::fs::write(&path, b"@misc{key,title={A paper}}").unwrap();
        let before = SyncLease::begin_shared_library().unwrap();
        let turn = gate::enter_agent_turn("shared-library-turn");
        assert!(SyncLease::begin_shared_library().is_none());
        let result = sync(
            &store,
            path.clone(),
            &SharedBibliographyState::default(),
            "mini",
            before.clone(),
        )
        .await;
        assert!(matches!(result, Err(RoundError::Suspended)));
        assert!(store.read(REMOTE).is_none());
        drop(turn);
        assert!(before.is_suspended());
        round(
            &store,
            &path,
            &mut SharedBibliographyState::default(),
            "mini",
        )
        .await;
        assert!(store.read(REMOTE).is_some());
    }

    #[tokio::test]
    async fn a_local_edit_during_download_is_preserved_for_the_next_round() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("library.bib");
        let old = b"@misc{old,title={Old}}";
        let edited = b"@misc{edited,title={Edited locally}}";
        std::fs::write(&path, old).unwrap();
        let lease = SyncLease::begin_shared_library().unwrap();
        let captured = snapshot(&path, &lease).await.unwrap();
        std::fs::write(&path, edited).unwrap();
        let result = apply(
            &path,
            captured.as_deref(),
            b"@misc{remote,title={Remote}}".to_vec(),
            &lease,
        )
        .await;
        assert!(matches!(result, Err(RoundError::Busy)));
        assert_eq!(std::fs::read(&path).unwrap(), edited);
    }

    #[test]
    fn a_new_turn_waits_for_shared_library_io_to_finish() {
        let lease = SyncLease::begin_shared_library().unwrap();
        let io = lease.try_enter_io().unwrap();
        let (send, receive) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            let turn = gate::enter_agent_turn("shared-library-io");
            send.send(()).unwrap();
            drop(turn);
        });
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        while !lease.is_suspended() {
            assert!(
                std::time::Instant::now() < deadline,
                "agent turn did not reach the shared gate"
            );
            std::thread::yield_now();
        }
        assert!(matches!(
            receive.try_recv(),
            Err(std::sync::mpsc::TryRecvError::Empty)
        ));
        drop(io);
        receive
            .recv_timeout(std::time::Duration::from_secs(2))
            .unwrap();
        worker.join().unwrap();
        assert!(lease.is_suspended());
    }
}
