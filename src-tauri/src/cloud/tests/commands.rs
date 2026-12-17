#![allow(clippy::await_holding_lock)]

use crate::cloud::commands::{
    cloud_connect_begin, cloud_connect_cancel, cloud_connect_credentials, cloud_connect_paste,
    cloud_connect_wait, cloud_details, cloud_disconnect, cloud_download_project,
    cloud_project_dismiss_conflicts, cloud_project_remove, cloud_project_replace_remote,
    cloud_project_resolve_hold, cloud_project_set_mode, cloud_remove_remote, cloud_set_device_name,
    cloud_set_enabled, cloud_settings_applied, cloud_settings_defer, cloud_settings_download,
    cloud_settings_keep_local, cloud_settings_sync, cloud_state, cloud_sync_suspension,
    cloud_wait_for_changes, sync_now_inner, DirtyFile,
};
use crate::cloud::engine::{now_ms, project_remote, tombstone_remote, version_remote};
use crate::cloud::provider::ProviderKind;
use crate::cloud::settings::SETTINGS_REMOTE;
use crate::cloud::state::ProjectState;
use crate::cloud::store::{Endpoints, StoreError};
use crate::cloud::tests::fake_dropbox::{
    black_hole, point_at, FakeDropbox, Pointed, Reply, DISPLAY_NAME, EMAIL,
};
use crate::cloud::tests::fake_s3::{FakeS3, KEY_ID, SECRET};
use serde_json::{json, Value};
use simpleafy_core::content::ContentHash;
use simpleafy_core::hlc::{Hlc, Stamp};
use simpleafy_core::ids::{DeviceId, ProjectId};
use std::path::{Path, PathBuf};
use std::sync::MutexGuard;
use tauri::Manager as _;

struct Harness {
    pointed: Pointed,
    fake: FakeDropbox,
    _dir: tempfile::TempDir,
    _env: MutexGuard<'static, ()>,
}

impl Harness {
    async fn new() -> Self {
        let env = crate::paths::data_dir_env_lock();
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("SIMPLEAFY_DATA_DIR", dir.path());
        let fake = FakeDropbox::start().await;
        let pointed = point_at(fake.endpoints());
        Self {
            pointed,
            fake,
            _dir: dir,
            _env: env,
        }
    }

    async fn connect(&self) {
        let begin = view(cloud_connect_begin(None, true).await.unwrap());
        assert_eq!(begin["paste"], true);
        let done = cloud_connect_paste(text(&begin["flowId"]), "code-1".into())
            .await
            .unwrap();
        assert_eq!(view(done)["email"], EMAIL);
    }

    fn project(&self, id: &str, name: &str, files: &[(&str, &str)]) -> PathBuf {
        let root = crate::paths::create_project_dir(id).unwrap();
        write(
            &root,
            "project.json",
            &json!({"name": name, "main_doc": "main.tex"}).to_string(),
        );
        for (path, content) in files {
            write(&root, path, content);
        }
        root
    }

    fn remote(&self, path: &str) -> Option<String> {
        self.fake
            .with(|dropbox| dropbox.read(path))
            .map(|bytes| String::from_utf8(bytes).unwrap())
    }
}

impl Drop for Harness {
    fn drop(&mut self) {
        std::env::remove_var("SIMPLEAFY_DATA_DIR");
    }
}

fn view<T: serde::Serialize>(value: T) -> Value {
    serde_json::to_value(value).unwrap()
}

fn text(value: &Value) -> String {
    value.as_str().unwrap().to_string()
}

fn code(error: &str) -> String {
    let body = error
        .strip_prefix(crate::app_error::PREFIX)
        .unwrap_or(error);
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|value| value["code"].as_str().map(str::to_string))
        .unwrap_or_else(|| error.to_string())
}

fn code_of(value: &Value) -> String {
    value.as_str().map(code).unwrap_or_default()
}

fn write(root: &Path, path: &str, content: &str) {
    let mut target = root.to_path_buf();
    for part in path.split('/') {
        target.push(part);
    }
    std::fs::create_dir_all(target.parent().unwrap()).unwrap();
    std::fs::write(target, content).unwrap();
}

fn read(root: &Path, path: &str) -> String {
    let mut target = root.to_path_buf();
    for part in path.split('/') {
        target.push(part);
    }
    std::fs::read_to_string(target).unwrap()
}

fn entry(local_id: &str) -> ProjectState {
    crate::cloud::state::snapshot()
        .unwrap()
        .projects
        .get(local_id)
        .cloned()
        .unwrap_or_default()
}

fn cloud_of(local_id: &str) -> ProjectId {
    entry(local_id).cloud.unwrap()
}

fn report_for(report: &Value, local_id: &str) -> Value {
    report["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|project| project["localId"] == local_id)
        .cloned()
        .unwrap_or(Value::Null)
}

fn listed(state: &Value, local_id: &str) -> Value {
    state["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|project| project["localId"] == local_id)
        .cloned()
        .unwrap_or(Value::Null)
}

fn fresh_stamp() -> Value {
    serde_json::to_value(Stamp::new(
        Hlc::from_raw((now_ms() + 1_000) << 16),
        DeviceId::new(),
    ))
    .unwrap()
}

async fn sync_now(
    dirty: Option<Vec<DirtyFile>>,
) -> Result<crate::cloud::commands::SyncReport, String> {
    sync_now_inner(dirty, &std::collections::BTreeSet::new(), None).await
}

async fn sync() -> Value {
    view(sync_now(None).await.unwrap())
}

async fn state() -> Value {
    view(cloud_state().await.unwrap())
}

fn edit_remote(fake: &FakeDropbox, cloud: ProjectId, path: &str, content: &str) {
    fake.with(|dropbox| {
        let rev = dropbox.write(
            &format!("{}/files/{path}", project_remote(cloud)),
            content.as_bytes().to_vec(),
        );
        let mut version: Value =
            serde_json::from_slice(&dropbox.read(&version_remote(cloud)).unwrap()).unwrap();
        let files = version["files"].as_array_mut().unwrap();
        files.retain(|file| file["path"] != path);
        files.push(json!({
            "path": path,
            "hash": ContentHash::digest(content.as_bytes()).to_hex(),
            "size": content.len(),
            "rev": rev,
        }));
        version["stamp"] = fresh_stamp();
        version["device"] = json!("Laptop");
        dropbox.write(
            &version_remote(cloud),
            serde_json::to_vec(&version).unwrap(),
        );
    });
}

fn seed_remote(fake: &FakeDropbox, name: &str, tex: &str) -> ProjectId {
    let cloud = ProjectId::new();
    let meta = json!({"name": name, "main_doc": "main.tex"}).to_string();
    fake.with(|dropbox| {
        let base = project_remote(cloud);
        let tex_rev = dropbox.write(
            &format!("{base}/files/main.tex"),
            tex.as_bytes().to_vec(),
        );
        let meta_rev = dropbox.write(
            &format!("{base}/files/project.json"),
            meta.as_bytes().to_vec(),
        );
        let version = json!({
            "v": 1,
            "project": cloud,
            "name": name,
            "manifest": {"name": name, "main_doc": "main.tex"},
            "stamp": fresh_stamp(),
            "device": "Laptop",
            "files": [
                {"path": "main.tex", "hash": ContentHash::digest(tex.as_bytes()).to_hex(), "size": tex.len(), "rev": tex_rev},
                {"path": "project.json", "hash": ContentHash::digest(meta.as_bytes()).to_hex(), "size": meta.len(), "rev": meta_rev}
            ]
        });
        dropbox.write(&version_remote(cloud), serde_json::to_vec(&version).unwrap());
    });
    cloud
}

fn write_settings(fake: &FakeDropbox, blob: &Value) {
    fake.with(|dropbox| dropbox.write(SETTINGS_REMOTE, serde_json::to_vec(blob).unwrap()));
}

fn mock_app() -> tauri::App<tauri::test::MockRuntime> {
    tauri::test::mock_builder()
        .manage(crate::state::AppState::default())
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap()
}

async fn loopback_flow() -> Option<(String, String)> {
    let begin = view(cloud_connect_begin(None, false).await.unwrap());
    if begin["paste"] == true {
        cloud_connect_cancel(text(&begin["flowId"]));
        return None;
    }
    let url = reqwest::Url::parse(&text(&begin["authUrl"])).unwrap();
    let redirect = url
        .query_pairs()
        .find(|(key, _)| key == "redirect_uri")
        .map(|(_, value)| value.into_owned())
        .unwrap();
    Some((text(&begin["flowId"]), redirect))
}

async fn visit(url: String) -> u16 {
    reqwest::Client::new()
        .get(url)
        .send()
        .await
        .unwrap()
        .status()
        .as_u16()
}

#[tokio::test]
async fn connecting_by_pasted_code_or_by_the_loopback_page_stores_the_account() {
    let harness = Harness::new().await;

    let begin = view(cloud_connect_begin(None, true).await.unwrap());
    let flow = text(&begin["flowId"]);
    let auth_url = text(&begin["authUrl"]);
    assert!(auth_url.contains("code_challenge_method=S256"));
    assert!(!auth_url.contains("redirect_uri"));
    for (pasted, expected) in [
        ("two words", "cloud.code_invalid"),
        ("bad", "cloud.code_invalid"),
        ("denied", "cloud.sign_in_cancelled"),
    ] {
        let error = cloud_connect_paste(flow.clone(), pasted.into())
            .await
            .err()
            .unwrap();
        assert_eq!(code(&error), expected, "pasting {pasted}");
    }
    assert_eq!(
        code(&cloud_connect_wait(flow.clone()).await.err().unwrap()),
        "cloud.sign_in_cancelled"
    );
    let pasted = format!("http://127.0.0.1:53171/oauth/dropbox?state={flow}&code=code-1");
    let done = view(cloud_connect_paste(flow.clone(), pasted).await.unwrap());
    assert_eq!(done["email"], EMAIL);
    let form = harness
        .fake
        .with(|dropbox| dropbox.token_forms.last().cloned().unwrap());
    assert_eq!(form["code"], "code-1");
    assert_eq!(form["grant_type"], "authorization_code");
    assert_eq!(form["code_verifier"].len(), 86);
    assert!(!form.contains_key("redirect_uri"));
    assert!(!form.contains_key("client_secret"));
    assert_eq!(
        code(
            &cloud_connect_paste(flow, "code-2".into())
                .await
                .err()
                .unwrap()
        ),
        "cloud.code_invalid"
    );
    let connected = state().await;
    assert_eq!(connected["status"], "connected");
    assert_eq!(connected["email"], EMAIL);
    assert_eq!(connected["displayName"], DISPLAY_NAME);
    assert_eq!(connected["enabled"], true);
    assert_eq!(connected["lastEmail"], EMAIL);
    assert_eq!(connected["lastProvider"], "dropbox");

    harness.fake.with(|dropbox| dropbox.omit_refresh = true);
    let begin = view(cloud_connect_begin(None, true).await.unwrap());
    assert_eq!(
        code(
            &cloud_connect_paste(text(&begin["flowId"]), "code-3".into())
                .await
                .err()
                .unwrap()
        ),
        "cloud.code_invalid"
    );
    harness.fake.with(|dropbox| dropbox.omit_refresh = false);
    cloud_connect_cancel(text(&begin["flowId"]));
    cloud_connect_cancel("no-such-flow".into());

    let stale = text(&view(cloud_connect_begin(None, true).await.unwrap())["flowId"]);
    let flow = text(&view(cloud_connect_begin(None, true).await.unwrap())["flowId"]);
    assert_eq!(
        code(
            &cloud_connect_paste(stale, "code-5".into())
                .await
                .err()
                .unwrap()
        ),
        "cloud.code_invalid"
    );
    let huge = "x".repeat(2 * 1024 * 1024);
    for reply in [
        Reply::Status(500),
        Reply::Raw("not json"),
        Reply::Json(json!({"access_token": "", "expires_in": 60})),
        Reply::Json(json!({"padding": huge})),
    ] {
        harness
            .fake
            .with(|dropbox| dropbox.fault("oauth2/token", None, reply, 1));
        let error = cloud_connect_paste(flow.clone(), "code-6".into())
            .await
            .err()
            .unwrap();
        assert_eq!(code(&error), "cloud.network");
    }
    cloud_connect_cancel(flow);
    for (reply, expected) in [
        (Reply::Status(401), "cloud.revoked"),
        (Reply::Status(500), "cloud.network"),
        (Reply::Raw("not json"), "cloud.network"),
    ] {
        harness
            .fake
            .with(|dropbox| dropbox.fault("users/get_current_account", None, reply, 1));
        let flow = text(&view(cloud_connect_begin(None, true).await.unwrap())["flowId"]);
        let error = cloud_connect_paste(flow, "code-7".into())
            .await
            .err()
            .unwrap();
        assert_eq!(code(&error), expected);
    }

    if let Some((flow, _)) = loopback_flow().await {
        assert_eq!(
            code(
                &cloud_connect_paste(flow.clone(), "code-4".into())
                    .await
                    .err()
                    .unwrap()
            ),
            "cloud.code_invalid"
        );
        assert_eq!(
            code(&cloud_connect_wait(flow).await.err().unwrap()),
            "cloud.sign_in_cancelled"
        );
    }
    if let Some((flow, redirect)) = loopback_flow().await {
        assert_eq!(visit(format!("{redirect}?state={flow}")).await, 400);
        let (done, status) = tokio::join!(
            cloud_connect_wait(flow.clone()),
            visit(format!("{redirect}?state={flow}&code=loop%2Dcode+%zz"))
        );
        assert_eq!(status, 200);
        assert_eq!(view(done.unwrap())["email"], EMAIL);
        let form = harness
            .fake
            .with(|dropbox| dropbox.token_forms.last().cloned().unwrap());
        assert_eq!(form["code"], "loop-code %zz");
        assert_eq!(form["redirect_uri"], redirect);
    }
    if let Some((flow, redirect)) = loopback_flow().await {
        let (done, status) = tokio::join!(
            cloud_connect_wait(flow.clone()),
            visit(format!("{redirect}?state={flow}&error=access_denied"))
        );
        assert_eq!(status, 200);
        assert_eq!(code(&done.err().unwrap()), "cloud.sign_in_cancelled");
    }
    if let Some((flow, _)) = loopback_flow().await {
        cloud_connect_cancel(flow.clone());
        assert_eq!(
            code(&cloud_connect_wait(flow).await.err().unwrap()),
            "cloud.sign_in_cancelled"
        );
    }
    if let Some((flow, _)) = loopback_flow().await {
        let (done, ()) = tokio::join!(cloud_connect_wait(flow.clone()), async {
            tokio::task::yield_now().await;
            cloud_connect_cancel(flow.clone());
        });
        assert_eq!(code(&done.err().unwrap()), "cloud.sign_in_cancelled");
    }
    assert_eq!(state().await["status"], "connected");
}

#[tokio::test]
async fn the_state_follows_the_account_from_disconnected_to_revoked() {
    let harness = Harness::new().await;
    let record = crate::paths::simpleafy_root()
        .unwrap()
        .join("cloud")
        .join("connection.json");
    std::fs::create_dir_all(&record).unwrap();
    assert_eq!(code(&cloud_state().await.err().unwrap()), "cloud.local_io");
    std::fs::remove_dir(&record).unwrap();
    std::fs::write(&record, vec![b' '; 1024 * 1024 + 1]).unwrap();
    assert_eq!(state().await["status"], "disconnected");
    assert!(!record.exists());
    std::fs::write(&record, b"{not json").unwrap();
    assert_eq!(state().await["status"], "disconnected");
    let aside = std::fs::read_dir(record.parent().unwrap())
        .unwrap()
        .flatten()
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with("connection.json.unreadable-")
        })
        .count();
    assert!(aside >= 1);
    let empty = state().await;
    assert_eq!(empty["status"], "disconnected");
    assert_eq!(empty["projects"], json!([]));
    assert_eq!(
        code(&cloud_details().await.err().unwrap()),
        "cloud.not_connected"
    );
    assert_eq!(
        code(&sync_now(None).await.err().unwrap()),
        "cloud.not_connected"
    );
    cloud_set_device_name("Desk".into()).unwrap();
    let named = state().await;
    assert_eq!(named["status"], "disconnected");
    assert_eq!(named["deviceName"], "Desk");

    let root = harness.project("thesis", "Thesis", &[("main.tex", "\\section{One}")]);
    harness.connect().await;
    let connected = state().await;
    assert_eq!(connected["linkedCount"], 0);
    let thesis = listed(&connected, "thesis");
    assert_eq!(thesis["name"], "Thesis");
    assert_eq!(thesis["mode"], "sync");
    assert_eq!(thesis["lastSyncedMs"], 0);
    assert_eq!(thesis["cloudId"], "");
    let binding = crate::project_ids::ensure("thesis", &root).unwrap();
    assert_eq!(
        listed(&state().await, "thesis")["cloudId"],
        binding.project.to_string()
    );

    let first = sync().await;
    assert_eq!(first["error"], Value::Null);
    assert_eq!(report_for(&first, "thesis")["uploaded"], 2);
    let synced = state().await;
    let thesis = listed(&synced, "thesis");
    assert_eq!(thesis["cloudId"], cloud_of("thesis").to_string());
    assert!(thesis["sizeBytes"].as_u64().unwrap() > 0);
    assert!(thesis["lastSyncedMs"].as_u64().unwrap() > 0);
    assert!(synced["lastSyncedMs"].as_u64().unwrap() > 0);

    harness.fake.with(|dropbox| {
        dropbox.refresh_revoked = true;
        dropbox.expire_tokens();
    });
    write(&root, "main.tex", "\\section{One, revised}");
    let revoked = sync().await;
    assert_eq!(code_of(&revoked["error"]), "cloud.revoked");
    let after = state().await;
    assert_eq!(after["status"], "revoked");
    assert_eq!(code_of(&after["lastError"]), "cloud.revoked");
    assert_eq!(code(&sync_now(None).await.err().unwrap()), "cloud.revoked");
    let details = view(cloud_details().await.unwrap());
    assert_eq!(details["space"], Value::Null);
    assert_eq!(code_of(&details["error"]), "cloud.revoked");

    cloud_disconnect().await.unwrap();
    assert!(harness.fake.with(|dropbox| dropbox.revoked.is_empty()));
    let gone = state().await;
    assert_eq!(gone["status"], "disconnected");
    assert_eq!(gone["lastEmail"], EMAIL);
    assert_eq!(gone["lastProvider"], "dropbox");
    assert_eq!(gone["deviceName"], "Desk");
}

#[tokio::test]
async fn details_show_the_space_and_the_projects_that_live_only_in_dropbox() {
    let harness = Harness::new().await;
    harness.connect().await;
    harness.project("kept", "Kept", &[("main.tex", "kept")]);
    harness.project("binned", "Binned", &[("main.tex", "binned")]);
    assert_eq!(sync().await["error"], Value::Null);
    let binned = cloud_of("binned");
    let laptop = seed_remote(&harness.fake, "From the laptop", "laptop text");
    harness.fake.with(|dropbox| {
        dropbox.write("/projects/not-a-project/version.json", b"{}".to_vec());
        dropbox.page_size = 1;
    });
    let app = mock_app();
    crate::project::recycle_project_synchronized(
        app.state::<crate::state::AppState>().inner(),
        "binned".into(),
    )
    .await
    .unwrap();

    let details = view(cloud_details().await.unwrap());
    assert_eq!(details["error"], Value::Null);
    assert_eq!(
        details["space"]["used"],
        harness.fake.with(|dropbox| dropbox.used())
    );
    assert_eq!(details["space"]["allocated"], 2_u64 * 1024 * 1024 * 1024);
    let remote = details["remote"].as_array().unwrap();
    assert_eq!(remote.len(), 2);
    let find = |cloud: ProjectId| {
        remote
            .iter()
            .find(|project| project["cloudId"] == cloud.to_string())
            .cloned()
            .unwrap()
    };
    let from_laptop = find(laptop);
    assert_eq!(from_laptop["name"], "From the laptop");
    assert_eq!(from_laptop["mode"], "download");
    assert_eq!(from_laptop["recycled"], false);
    assert_eq!(from_laptop["localId"], Value::Null);
    assert!(from_laptop["sizeBytes"].as_u64().unwrap() > 0);
    let recycled = find(binned);
    assert_eq!(recycled["name"], "Binned");
    assert_eq!(recycled["recycled"], true);

    harness.fake.with(|dropbox| {
        dropbox.fault("users/get_space_usage", None, Reply::Status(500), 1);
        dropbox.fault("users/get_space_usage", None, Reply::Raw("not json"), 1);
    });
    for _ in 0..2 {
        let without_space = view(cloud_details().await.unwrap());
        assert_eq!(without_space["space"], Value::Null);
        assert_eq!(without_space["remote"].as_array().unwrap().len(), 2);
    }

    harness.fake.with(|dropbox| {
        dropbox.fault("files/list_folder", None, Reply::Status(429), 4);
    });
    let limited = view(cloud_details().await.unwrap());
    assert_eq!(code_of(&limited["error"]), "cloud.rate_limited");
    assert_eq!(limited["remote"], json!([]));

    harness.fake.with(|dropbox| dropbox.expire_tokens());
    let refreshed = view(cloud_details().await.unwrap());
    assert_eq!(refreshed["error"], Value::Null);
    assert_eq!(refreshed["space"]["allocated"], 2_u64 * 1024 * 1024 * 1024);
    assert_eq!(view(cloud_state().await.unwrap())["status"], "connected");
}

#[tokio::test]
async fn sync_uploads_then_downloads_what_another_computer_changed() {
    let harness = Harness::new().await;
    harness.connect().await;
    let alpha = harness.project(
        "alpha",
        "Alpha",
        &[("main.tex", "alpha v1"), ("refs.bib", "@book{a}")],
    );
    harness.project("beta", "Beta", &[("main.tex", "beta v1")]);

    let first = sync().await;
    assert_eq!(first["error"], Value::Null);
    assert_eq!(report_for(&first, "alpha")["uploaded"], 3);
    assert_eq!(report_for(&first, "beta")["uploaded"], 2);
    let alpha_cloud = cloud_of("alpha");
    let main_remote = format!("{}/files/main.tex", project_remote(alpha_cloud));
    assert_eq!(harness.remote(&main_remote).as_deref(), Some("alpha v1"));

    assert_eq!(sync().await["projects"], json!([]));
    harness.fake.with(|dropbox| dropbox.clear_calls());
    let quiet = sync().await;
    assert_eq!(quiet["projects"], json!([]));
    assert_eq!(quiet["error"], Value::Null);
    harness.fake.with(|dropbox| {
        assert_eq!(dropbox.file_calls(), 0);
        assert_eq!(dropbox.calls("files/list_folder/continue"), 1);
    });

    edit_remote(
        &harness.fake,
        alpha_cloud,
        "main.tex",
        "alpha v2 from the laptop",
    );
    let pulled = sync().await;
    assert_eq!(report_for(&pulled, "alpha")["downloaded"], 1);
    assert_eq!(report_for(&pulled, "beta"), Value::Null);
    assert_eq!(read(&alpha, "main.tex"), "alpha v2 from the laptop");

    edit_remote(
        &harness.fake,
        alpha_cloud,
        "main.tex",
        "alpha v3 while the file is open",
    );
    let open: DirtyFile =
        serde_json::from_value(json!({"localId": "alpha", "path": "/main.tex"})).unwrap();
    let kept = view(sync_now(Some(vec![open])).await.unwrap());
    assert_eq!(report_for(&kept, "alpha")["downloaded"], 0);
    assert_eq!(read(&alpha, "main.tex"), "alpha v2 from the laptop");
    assert!(entry("alpha").remote_dirty);
    let caught_up = sync().await;
    assert_eq!(report_for(&caught_up, "alpha")["downloaded"], 1);
    assert_eq!(read(&alpha, "main.tex"), "alpha v3 while the file is open");

    harness.fake.with(|dropbox| {
        dropbox.reset_cursors();
        dropbox.clear_calls();
    });
    let reset = sync().await;
    assert_eq!(reset["error"], Value::Null);
    assert_eq!(reset["projects"], json!([]));
    harness.fake.with(|dropbox| {
        assert_eq!(dropbox.calls("files/list_folder/get_latest_cursor"), 1);
        // Cursor reset rechecks both project manifests and the shared bibliography.
        assert_eq!(dropbox.calls("files/get_metadata"), 3);
    });

    let forms = harness.fake.with(|dropbox| {
        dropbox.expire_tokens();
        dropbox.token_forms.len()
    });
    write(&alpha, "main.tex", "alpha v4, edited on this computer");
    let pushed = sync().await;
    assert_eq!(pushed["error"], Value::Null);
    assert_eq!(report_for(&pushed, "alpha")["uploaded"], 1);
    assert_eq!(
        harness.remote(&main_remote).as_deref(),
        Some("alpha v4, edited on this computer")
    );
    let refreshes = harness.fake.with(|dropbox| dropbox.token_forms.len()) - forms;
    assert_eq!(refreshes, 1);
}

#[tokio::test]
async fn a_full_dropbox_stops_uploads_until_space_returns() {
    let harness = Harness::new().await;
    harness.connect().await;
    let alpha = harness.project("alpha", "Alpha", &[("main.tex", "small")]);
    assert_eq!(sync().await["error"], Value::Null);

    harness
        .fake
        .with(|dropbox| dropbox.quota = Some(dropbox.used() + 4));
    write(&alpha, "main.tex", "a much longer edit that no longer fits");
    let full = sync().await;
    assert_eq!(code_of(&full["error"]), "cloud.quota_full");
    let after = state().await;
    assert_eq!(after["quotaFull"], true);
    assert_eq!(code_of(&after["lastError"]), "cloud.quota_full");
    assert_eq!(
        code_of(&listed(&after, "alpha")["error"]),
        "cloud.quota_full"
    );

    harness.fake.with(|dropbox| dropbox.clear_calls());
    let still = sync().await;
    assert_eq!(code_of(&still["error"]), "cloud.quota_full");
    harness.fake.with(|dropbox| {
        assert_eq!(dropbox.calls("files/upload_session/start"), 0);
        assert_eq!(dropbox.calls("users/get_space_usage"), 1);
        dropbox.fault("users/get_space_usage", None, Reply::Status(500), 1);
        dropbox.clear_calls();
    });
    let unknown = sync().await;
    assert_eq!(code_of(&unknown["error"]), "cloud.quota_full");
    harness.fake.with(|dropbox| {
        assert_eq!(dropbox.calls("files/upload_session/start"), 1);
        assert_eq!(dropbox.calls("files/upload_session/finish_batch_v2"), 1);
        dropbox.quota = None;
    });

    let freed = sync().await;
    assert_eq!(freed["error"], Value::Null);
    assert_eq!(report_for(&freed, "alpha")["uploaded"], 1);
    assert_eq!(state().await["quotaFull"], false);
}

#[tokio::test]
async fn server_errors_conflicts_rate_limits_and_busy_projects_are_reported() {
    let harness = Harness::new().await;
    harness.connect().await;
    let alpha = harness.project("alpha", "Alpha", &[("main.tex", "alpha")]);
    harness.project("beta", "Beta", &[("main.tex", "beta")]);
    assert_eq!(sync().await["error"], Value::Null);
    assert_eq!(sync().await["error"], Value::Null);

    write(&alpha, "main.tex", "alpha, second draft");
    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/download",
            Some("version.json"),
            Reply::Status(500),
            4,
        );
    });
    let failed = sync().await;
    assert_eq!(failed["error"], Value::Null);
    assert_eq!(
        code_of(&report_for(&failed, "alpha")["error"]),
        "cloud.server"
    );
    assert_eq!(
        code(entry("alpha").last_error.as_deref().unwrap()),
        "cloud.server"
    );
    assert!(entry("alpha").remote_dirty);

    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/upload",
            Some("version.json"),
            Reply::Refuse("path/conflict/file/.."),
            1,
        );
    });
    let retried = sync().await;
    assert_eq!(report_for(&retried, "alpha")["error"], Value::Null);
    assert_eq!(report_for(&retried, "alpha")["uploaded"], 1);

    write(&alpha, "main.tex", "alpha, third draft with more words");
    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/upload",
            Some("version.json"),
            Reply::Refuse("path/conflict/file/.."),
            3,
        );
    });
    let busy = sync().await;
    assert_eq!(
        code_of(&report_for(&busy, "alpha")["error"]),
        "cloud.remote_busy"
    );

    harness.fake.with(|dropbox| {
        dropbox.fault("files/list_folder/continue", None, Reply::Status(429), 4);
    });
    let limited = sync().await;
    assert_eq!(code_of(&limited["error"]), "cloud.rate_limited");
    assert_eq!(limited["projects"], json!([]));
    assert_eq!(limited["lastSyncedMs"], 0);
    assert_eq!(code_of(&state().await["lastError"]), "cloud.rate_limited");

    harness.fake.with(|dropbox| {
        dropbox.fault("files/list_folder/continue", None, Reply::Status(500), 4);
    });
    let recovered = sync().await;
    assert_eq!(recovered["error"], Value::Null);
    assert_eq!(report_for(&recovered, "alpha")["uploaded"], 1);
    assert!(crate::cloud::state::snapshot().unwrap().cursor.is_none());

    write(
        &alpha,
        "main.tex",
        "alpha, a fourth draft that meets a busy dropbox",
    );
    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/upload_session/finish_batch_v2",
            None,
            Reply::Status(429),
            4,
        );
    });
    let throttled = sync().await;
    assert_eq!(code_of(&throttled["error"]), "cloud.rate_limited");
    assert_eq!(
        code_of(&report_for(&throttled, "alpha")["error"]),
        "cloud.rate_limited"
    );

    let lock = crate::worktree_lock::ProjectWorktreeLock::exclusive("beta").unwrap();
    let locked = view(
        cloud_project_resolve_hold("beta".into(), "restore".into(), None)
            .await
            .unwrap(),
    );
    assert_eq!(code_of(&locked["error"]), "cloud.project_busy");
    drop(lock);
    assert_eq!(
        code(
            &cloud_project_resolve_hold("beta".into(), "maybe".into(), None)
                .await
                .err()
                .unwrap()
        ),
        "cloud.server"
    );
}

#[tokio::test]
async fn an_unreachable_dropbox_reports_network_errors_and_keeps_the_account() {
    let harness = Harness::new().await;
    harness.connect().await;
    harness.project("alpha", "Alpha", &[("main.tex", "alpha")]);
    assert_eq!(sync().await["error"], Value::Null);

    let hole = black_hole().await;
    harness.pointed.repoint(Endpoints {
        token: hole.endpoints.token.clone(),
        ..harness.fake.endpoints()
    });
    harness.fake.with(|dropbox| dropbox.expire_tokens());
    let refused = sync().await;
    assert_eq!(code_of(&refused["error"]), "cloud.network");
    assert_eq!(state().await["status"], "connected");

    harness.pointed.repoint(hole.endpoints.clone());
    let offline = sync().await;
    assert_eq!(code_of(&offline["error"]), "cloud.network");
    assert_eq!(offline["projects"], json!([]));
    let details = view(cloud_details().await.unwrap());
    assert_eq!(code_of(&details["error"]), "cloud.network");
    assert_eq!(details["space"], Value::Null);
    let after = state().await;
    assert_eq!(after["status"], "connected");
    assert_eq!(code_of(&after["lastError"]), "cloud.network");

    cloud_disconnect().await.unwrap();
    assert_eq!(state().await["status"], "disconnected");
}

#[tokio::test]
async fn pausing_removing_and_resuming_projects() {
    let harness = Harness::new().await;
    harness.connect().await;
    let alpha = harness.project("alpha", "Alpha", &[("main.tex", "alpha")]);
    harness.project("beta", "Beta", &[("main.tex", "beta")]);
    assert_eq!(sync().await["error"], Value::Null);
    let alpha_cloud = cloud_of("alpha");
    let main_remote = format!("{}/files/main.tex", project_remote(alpha_cloud));

    cloud_project_set_mode("alpha".into(), "pause".into())
        .await
        .unwrap();
    assert_eq!(listed(&state().await, "alpha")["mode"], "pause");
    write(&alpha, "main.tex", "alpha, written while paused");
    let paused = sync().await;
    assert_eq!(report_for(&paused, "alpha"), Value::Null);
    assert_eq!(harness.remote(&main_remote).as_deref(), Some("alpha"));

    cloud_project_set_mode("alpha".into(), "sync".into())
        .await
        .unwrap();
    assert_eq!(listed(&state().await, "alpha")["mode"], "sync");
    assert_eq!(report_for(&sync().await, "alpha")["uploaded"], 1);
    assert_eq!(
        harness.remote(&main_remote).as_deref(),
        Some("alpha, written while paused")
    );
    assert_eq!(
        code(
            &cloud_project_set_mode("alpha".into(), "later".into())
                .await
                .unwrap_err()
        ),
        "cloud.server"
    );

    let tombstone_name = format!("{alpha_cloud}.json");
    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/upload",
            Some(&tombstone_name),
            Reply::Refuse("path/insufficient_space/.."),
            1,
        );
    });
    assert_eq!(
        code(&cloud_project_remove("alpha".into()).await.unwrap_err()),
        "cloud.quota_full"
    );
    harness.fake.with(|dropbox| {
        dropbox.fault("files/delete_v2", None, Reply::Status(400), 1);
    });
    cloud_project_remove("alpha".into()).await.unwrap();
    assert!(harness.remote(&tombstone_remote(alpha_cloud)).is_some());
    assert!(harness.remote(&version_remote(alpha_cloud)).is_some());
    assert!(crate::cloud::state::snapshot().unwrap().projects["alpha"].remove_pending);
    assert_eq!(listed(&state().await, "alpha")["mode"], "removed");
    sync().await;
    assert!(harness.remote(&version_remote(alpha_cloud)).is_none());
    assert!(!crate::cloud::state::snapshot().unwrap().projects["alpha"].remove_pending);
    let removed = state().await;
    assert_eq!(listed(&removed, "alpha")["mode"], "removed");
    assert_eq!(
        listed(&removed, "alpha")["removedBy"],
        removed["deviceName"]
    );
    assert_eq!(report_for(&sync().await, "alpha"), Value::Null);
    assert!(harness.remote(&version_remote(alpha_cloud)).is_none());
    harness.fake.with(|dropbox| {
        dropbox.fault("files/delete_v2", None, Reply::Status(400), 1);
    });
    assert_eq!(
        code(
            &cloud_project_set_mode("alpha".into(), "sync".into())
                .await
                .unwrap_err()
        ),
        "cloud.server"
    );
    assert_eq!(listed(&state().await, "alpha")["mode"], "removed");

    cloud_project_set_mode("alpha".into(), "sync".into())
        .await
        .unwrap();
    assert!(harness.remote(&tombstone_remote(alpha_cloud)).is_none());
    assert_eq!(report_for(&sync().await, "alpha")["uploaded"], 2);
    assert!(harness.remote(&version_remote(alpha_cloud)).is_some());

    let beta_cloud = cloud_of("beta");
    harness.fake.with(|dropbox| {
        dropbox.remove(&project_remote(beta_cloud));
        dropbox.write(
            &tombstone_remote(beta_cloud),
            json!({"device": "Laptop", "at_ms": now_ms()})
                .to_string()
                .into_bytes(),
        );
    });
    sync().await;
    let elsewhere = listed(&state().await, "beta");
    assert_eq!(elsewhere["mode"], "removed");
    assert_eq!(elsewhere["removedBy"], "Laptop");
}

#[tokio::test]
async fn mass_deletions_wait_for_a_choice_to_restore_or_delete() {
    let harness = Harness::new().await;
    harness.connect().await;
    let chapters: Vec<(String, String)> = (1..=22)
        .map(|number| {
            (
                format!("chapters/ch{number:02}.tex"),
                format!("chapter {number}"),
            )
        })
        .collect();
    let mut files: Vec<(&str, &str)> = vec![("main.tex", "\\input{chapters}")];
    files.extend(
        chapters
            .iter()
            .map(|(path, content)| (path.as_str(), content.as_str())),
    );
    let book = harness.project("book", "Book", &files);
    assert_eq!(report_for(&sync().await, "book")["uploaded"], 24);
    let cloud = cloud_of("book");
    let remove_chapters = || {
        for number in 1..=21 {
            std::fs::remove_file(book.join("chapters").join(format!("ch{number:02}.tex"))).unwrap();
        }
    };

    remove_chapters();
    let held = sync().await;
    assert_eq!(report_for(&held, "book")["held"], true);
    let waiting = listed(&state().await, "book");
    assert_eq!(waiting["mode"], "held");
    assert_eq!(
        waiting["hold"],
        json!({"kind": "massDelete", "count": 21, "total": 24})
    );

    let restored = view(
        cloud_project_resolve_hold("book".into(), "restore".into(), None)
            .await
            .unwrap(),
    );
    assert_eq!(restored["downloaded"], 21);
    assert_eq!(restored["error"], Value::Null);
    assert_eq!(read(&book, "chapters/ch01.tex"), "chapter 1");
    assert_eq!(listed(&state().await, "book")["mode"], "sync");

    remove_chapters();
    assert_eq!(report_for(&sync().await, "book")["held"], true);
    let deleted = view(
        cloud_project_resolve_hold("book".into(), "delete".into(), None)
            .await
            .unwrap(),
    );
    assert_eq!(deleted["deletedRemote"], 21);
    let files = format!("{}/files/chapters", project_remote(cloud));
    assert!(harness.remote(&format!("{files}/ch01.tex")).is_none());
    assert_eq!(
        harness.remote(&format!("{files}/ch22.tex")).as_deref(),
        Some("chapter 22")
    );
    assert_eq!(listed(&state().await, "book")["mode"], "sync");
}

#[tokio::test]
async fn downloads_create_find_or_restore_library_projects() {
    let harness = Harness::new().await;
    harness.connect().await;
    let app = mock_app();
    let projects = crate::paths::projects_root().unwrap();
    let laptop = seed_remote(&harness.fake, "Laptop Paper", "\\section{Laptop}");

    let done = view(
        cloud_download_project(laptop.to_string(), app.state())
            .await
            .unwrap(),
    );
    assert_eq!(done["restored"], false);
    let local = text(&done["localId"]);
    assert_eq!(
        read(&projects.join(&local), "main.tex"),
        "\\section{Laptop}"
    );
    assert_eq!(entry(&local).cloud, Some(laptop));
    assert_eq!(listed(&state().await, &local)["name"], "Laptop Paper");

    let again = view(
        cloud_download_project(laptop.to_string(), app.state())
            .await
            .unwrap(),
    );
    assert_eq!(again["localId"], local.as_str());
    assert_eq!(again["restored"], false);

    crate::project::recycle_project_synchronized(
        app.state::<crate::state::AppState>().inner(),
        local.clone(),
    )
    .await
    .unwrap();
    assert!(!projects.join(&local).exists());
    let back = view(
        cloud_download_project(laptop.to_string(), app.state())
            .await
            .unwrap(),
    );
    assert_eq!(back["restored"], true);
    assert_eq!(back["localId"], local.as_str());
    assert!(projects.join(&local).join("main.tex").is_file());
    assert!(entry(&local).remote_dirty);

    std::fs::remove_dir_all(projects.join(&local)).unwrap();
    let fresh = view(
        cloud_download_project(laptop.to_string(), app.state())
            .await
            .unwrap(),
    );
    assert_eq!(fresh["restored"], false);
    let fresh_id = text(&fresh["localId"]);
    assert_eq!(
        read(&projects.join(&fresh_id), "main.tex"),
        "\\section{Laptop}"
    );

    for missing in [ProjectId::new().to_string(), "not-an-id".to_string()] {
        assert_eq!(
            code(
                &cloud_download_project(missing, app.state())
                    .await
                    .err()
                    .unwrap()
            ),
            "cloud.not_found"
        );
    }

    let limited = seed_remote(&harness.fake, "Limited", "\\section{Limited}");
    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/download",
            Some("version.json"),
            Reply::Status(429),
            4,
        );
    });
    assert_eq!(
        code(
            &cloud_download_project(limited.to_string(), app.state())
                .await
                .err()
                .unwrap()
        ),
        "cloud.rate_limited"
    );

    let broken = seed_remote(&harness.fake, "Broken", "\\section{Broken}");
    harness.fake.with(|dropbox| {
        let mut version: Value =
            serde_json::from_slice(&dropbox.read(&version_remote(broken)).unwrap()).unwrap();
        version["files"][0]["hash"] = json!(ContentHash::digest(b"other bytes").to_hex());
        dropbox.write(
            &version_remote(broken),
            serde_json::to_vec(&version).unwrap(),
        );
    });
    assert_eq!(
        code(
            &cloud_download_project(broken.to_string(), app.state())
                .await
                .err()
                .unwrap()
        ),
        "cloud.download_missing"
    );
}

#[tokio::test]
async fn switching_off_renaming_and_disconnecting() {
    let harness = Harness::new().await;
    cloud_disconnect().await.unwrap();
    assert_eq!(
        code(&cloud_set_enabled(true).await.unwrap_err()),
        "cloud.not_connected"
    );
    assert_eq!(
        code(&cloud_set_device_name("bad/name".into()).unwrap_err()),
        "cloud.device_name_invalid"
    );
    assert_eq!(
        code(&cloud_set_device_name("   ".into()).unwrap_err()),
        "cloud.device_name_empty"
    );

    harness.connect().await;
    cloud_set_device_name("Desk Mac".into()).unwrap();
    cloud_set_enabled(false).await.unwrap();
    let off = state().await;
    assert_eq!(off["enabled"], false);
    assert_eq!(off["deviceName"], "Desk Mac");
    assert_eq!(code(&sync_now(None).await.err().unwrap()), "cloud.disabled");
    assert_eq!(
        code(&cloud_settings_sync(json!({})).await.err().unwrap()),
        "cloud.disabled"
    );
    cloud_set_enabled(true).await.unwrap();
    assert_eq!(state().await["enabled"], true);

    harness.fake.with(|dropbox| {
        dropbox.fault("auth/token/revoke", None, Reply::Status(500), 1);
    });
    let done = serde_json::to_value(cloud_disconnect().await.unwrap()).unwrap();
    assert_eq!(done["remoteRevoked"], false);
    assert_eq!(
        harness
            .fake
            .with(|dropbox| dropbox.calls("auth/token/revoke")),
        1
    );
    let gone = state().await;
    assert_eq!(gone["status"], "disconnected");
    assert_eq!(gone["lastEmail"], EMAIL);
    assert_eq!(gone["deviceName"], "Desk Mac");
    assert!(crate::secrets::get_cloud_secret(
        "cloud/dropbox/refresh",
        crate::secrets::SecretBackend::Keychain
    )
    .unwrap()
    .is_none());
    cloud_disconnect().await.unwrap();
    assert_eq!(
        code(&cloud_details().await.err().unwrap()),
        "cloud.not_connected"
    );
}

#[tokio::test]
async fn settings_push_apply_choose_and_keep_local() {
    let harness = Harness::new().await;
    harness.connect().await;
    assert_eq!(
        view(cloud_settings_download().await.unwrap()),
        json!({"values": null, "stamp": "0"})
    );

    let mine = json!({"appearance": {"theme": "dark"}, "experimentation": {"webBrowser": true}});
    let dark = json!({"appearance": {"theme": "dark"}});
    assert_eq!(
        view(cloud_settings_sync(mine.clone()).await.unwrap()),
        json!({"outcome": "pushed"})
    );
    let stored: Value = serde_json::from_str(&harness.remote(SETTINGS_REMOTE).unwrap()).unwrap();
    assert_eq!(stored["values"], dark);
    assert_eq!(
        view(cloud_settings_sync(mine.clone()).await.unwrap()),
        json!({"outcome": "current"})
    );

    let light = json!({"appearance": {"theme": "light"}});
    write_settings(
        &harness.fake,
        &json!({"stamp": fresh_stamp(), "device": "Laptop", "values": light}),
    );
    let apply = view(cloud_settings_sync(mine.clone()).await.unwrap());
    assert_eq!(apply["outcome"], "apply");
    assert_eq!(apply["values"], light);
    let stamp = text(&apply["stamp"]);
    cloud_settings_applied("1".into(), light.clone()).unwrap();
    let offered = crate::cloud::state::snapshot().unwrap().settings;
    assert_eq!(offered.offered, Some(stamp.parse().unwrap()));
    assert_ne!(offered.stamp, stamp.parse::<u64>().unwrap());
    assert_eq!(
        code(&cloud_settings_applied("soon".into(), light.clone()).unwrap_err()),
        "cloud.server"
    );
    cloud_settings_applied(stamp.clone(), light.clone()).unwrap();
    assert_eq!(
        view(cloud_settings_sync(light.clone()).await.unwrap()),
        json!({"outcome": "current"})
    );
    assert_eq!(
        view(cloud_settings_download().await.unwrap()),
        json!({"values": light, "stamp": stamp})
    );

    let sepia = json!({"appearance": {"theme": "sepia"}});
    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/upload",
            Some("settings.json"),
            Reply::Refuse("path/conflict/file/.."),
            1,
        );
    });
    assert_eq!(
        view(cloud_settings_sync(sepia.clone()).await.unwrap()),
        json!({"outcome": "pushed"})
    );

    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/upload",
            Some("settings.json"),
            Reply::Refuse("path/conflict/file/.."),
            1,
        );
    });
    cloud_settings_keep_local(mine.clone()).await.unwrap();
    let kept: Value = serde_json::from_str(&harness.remote(SETTINGS_REMOTE).unwrap()).unwrap();
    assert_eq!(kept["values"], dark);

    cloud_disconnect().await.unwrap();
    assert_eq!(harness.fake.with(|dropbox| dropbox.revoked.len()), 1);
    harness
        .fake
        .with(|dropbox| dropbox.account_id = "dbid:AAOtherAccount".into());
    harness.connect().await;
    let choose = view(cloud_settings_sync(sepia.clone()).await.unwrap());
    assert_eq!(choose["outcome"], "choose");
    assert_eq!(choose["values"], dark);
    assert_eq!(
        view(cloud_settings_sync(dark.clone()).await.unwrap()),
        json!({"outcome": "current"})
    );

    write_settings(
        &harness.fake,
        &json!({"v": 1, "stamp": fresh_stamp(), "values": [1]}),
    );
    assert_eq!(
        code(&cloud_settings_sync(sepia.clone()).await.err().unwrap()),
        "cloud.remote_unreadable"
    );

    write_settings(
        &harness.fake,
        &json!({"v": 99, "stamp": fresh_stamp(), "values": {}}),
    );
    assert_eq!(
        code(&cloud_settings_sync(sepia.clone()).await.err().unwrap()),
        "cloud.newer_version"
    );
    harness
        .fake
        .with(|dropbox| dropbox.write(SETTINGS_REMOTE, b"not json".to_vec()));
    assert_eq!(
        code(&cloud_settings_download().await.err().unwrap()),
        "cloud.remote_unreadable"
    );
    cloud_settings_keep_local(sepia.clone()).await.unwrap();
    let replaced: Value = serde_json::from_str(&harness.remote(SETTINGS_REMOTE).unwrap()).unwrap();
    assert_eq!(replaced["values"], sepia);
    assert_eq!(
        code(&cloud_settings_sync(json!([1, 2])).await.err().unwrap()),
        "cloud.local_io"
    );
}

#[tokio::test]
async fn a_missing_sign_in_secret_shows_that_access_ended() {
    let harness = Harness::new().await;
    harness.connect().await;
    harness.project("alpha", "Alpha", &[("main.tex", "alpha")]);
    let backend = crate::secrets::cloud_secret_backend().backend;
    let _ = crate::secrets::delete_cloud_secret("cloud/dropbox/refresh", backend);
    harness.fake.with(|dropbox| dropbox.expire_tokens());
    let report = sync().await;
    assert_eq!(code_of(&report["error"]), "cloud.revoked");
    assert_eq!(state().await["status"], "revoked");
}

#[tokio::test]
async fn keys_for_a_bucket_connect_only_once_the_bucket_can_hold_sync() {
    let harness = Harness::new().await;
    let bucket = FakeS3::start().await;
    let connect = |provider| {
        cloud_connect_credentials(
            provider,
            bucket.config("simpleafy"),
            format!(" {KEY_ID} "),
            SECRET.into(),
        )
    };
    assert_eq!(
        code(&connect(ProviderKind::Dropbox).await.err().unwrap()),
        "cloud.server"
    );
    bucket.with(|bucket| bucket.ignore_conditions = true);
    assert_eq!(
        code(&connect(ProviderKind::S3).await.err().unwrap()),
        "cloud.s3_no_conditional_writes"
    );
    assert_eq!(state().await["status"], "disconnected");

    bucket.with(|bucket| bucket.ignore_conditions = false);
    let done = view(connect(ProviderKind::S3).await.unwrap());
    let host = bucket.base.trim_start_matches("http://");
    assert_eq!(done["email"], format!("sync/simpleafy on {host}"));
    harness.project("alpha", "Alpha", &[("main.tex", "alpha v1")]);
    let first = sync().await;
    assert_eq!(first["error"], Value::Null);
    assert_eq!(report_for(&first, "alpha")["uploaded"], 2);
    let main = format!(
        "simpleafy{}/files/main.tex~",
        project_remote(cloud_of("alpha"))
    );
    assert_eq!(
        bucket.with(|bucket| {
            bucket
                .objects
                .iter()
                .filter(|(key, _)| key.starts_with(&main))
                .map(|(_, (bytes, _))| bytes.clone())
                .collect::<Vec<_>>()
        }),
        vec![b"alpha v1".to_vec()]
    );

    let backend = crate::secrets::cloud_secret_backend().backend;
    crate::secrets::delete_cloud_secret(ProviderKind::S3.secret_account(), backend).unwrap();
    let report = sync().await;
    assert_eq!(code_of(&report["error"]), "cloud.revoked");
    assert_eq!(state().await["status"], "revoked");
}

#[tokio::test]
async fn details_for_a_bucket_read_a_manifest_again_only_once_it_changed() {
    let _harness = Harness::new().await;
    let bucket = FakeS3::start().await;
    cloud_connect_credentials(
        ProviderKind::S3,
        bucket.config("simpleafy"),
        KEY_ID.into(),
        SECRET.into(),
    )
    .await
    .unwrap();
    let cloud = ProjectId::new();
    let key = format!("simpleafy{}", version_remote(cloud));
    let publish = |name: &str| {
        let version = json!({
            "v": 1,
            "project": cloud,
            "name": name,
            "manifest": {"name": name, "main_doc": "main.tex"},
            "stamp": fresh_stamp(),
            "device": "Laptop",
            "files": []
        });
        bucket.with(|bucket| bucket.put(&key, &serde_json::to_vec(&version).unwrap()));
    };
    let reads = || {
        bucket.with(|bucket| {
            (
                bucket.count(&format!("GET {key}")),
                bucket.count(&format!("HEAD {key}")),
            )
        })
    };
    publish("From the laptop");

    let first = view(cloud_details().await.unwrap());
    assert_eq!(first["remote"][0]["name"], "From the laptop");
    assert_eq!(reads(), (1, 0));

    let again = view(cloud_details().await.unwrap());
    assert_eq!(again["remote"][0]["name"], "From the laptop");
    assert_eq!(reads(), (1, 1));

    publish("Renamed on the laptop");
    let renamed = view(cloud_details().await.unwrap());
    assert_eq!(renamed["remote"][0]["name"], "Renamed on the laptop");
    assert_eq!(reads(), (2, 2));
}

#[tokio::test]
async fn a_round_never_refreshes_into_another_account() {
    let harness = Harness::new().await;
    harness.connect().await;
    let refresh = crate::cloud::commands::refresher("dbid:someone-else");
    let error = refresh(String::new()).await.unwrap_err();
    assert!(matches!(error, StoreError::Network(_)));
    assert_eq!(state().await["status"], "connected");
    drop(harness);
}

#[tokio::test]
async fn projects_only_in_dropbox_can_be_removed_from_dropbox() {
    let harness = Harness::new().await;
    harness.connect().await;
    let laptop = seed_remote(&harness.fake, "From the laptop", "laptop text");
    let before = view(cloud_details().await.unwrap());
    assert_eq!(before["remote"].as_array().unwrap().len(), 1);
    let id = laptop.to_string();
    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/delete_v2",
            Some(&id),
            Reply::Refuse("too_many_files/.."),
            1,
        );
    });
    cloud_remove_remote(id).await.unwrap();
    assert!(harness.remote(&version_remote(laptop)).is_none());
    assert!(harness.remote(&tombstone_remote(laptop)).is_some());
    assert_eq!(view(cloud_details().await.unwrap())["remote"], json!([]));
    harness.project("alpha", "Alpha", &[("main.tex", "alpha")]);
    sync().await;
    assert_eq!(
        code(
            &cloud_remove_remote(cloud_of("alpha").to_string())
                .await
                .unwrap_err()
        ),
        "cloud.server"
    );
    assert_eq!(
        code(&cloud_remove_remote("nope".into()).await.unwrap_err()),
        "cloud.not_found"
    );
}

#[tokio::test]
async fn details_reuse_what_they_read_until_a_project_changes() {
    let harness = Harness::new().await;
    harness.connect().await;
    let laptop = seed_remote(&harness.fake, "From the laptop", "laptop text");
    let first = view(cloud_details().await.unwrap());
    assert_eq!(first["remote"][0]["name"], "From the laptop");
    harness.fake.with(|dropbox| dropbox.clear_calls());
    let again = view(cloud_details().await.unwrap());
    assert_eq!(again["remote"][0]["name"], "From the laptop");
    assert_eq!(
        harness.fake.with(|dropbox| dropbox.calls("files/download")),
        0
    );
    harness.fake.with(|dropbox| {
        let mut version: Value =
            serde_json::from_slice(&dropbox.read(&version_remote(laptop)).unwrap()).unwrap();
        version["name"] = json!("Renamed on the laptop");
        dropbox.write(
            &version_remote(laptop),
            serde_json::to_vec(&version).unwrap(),
        );
    });
    let renamed = view(cloud_details().await.unwrap());
    assert_eq!(renamed["remote"][0]["name"], "Renamed on the laptop");
}

#[tokio::test]
async fn quiet_rounds_still_mark_projects_as_checked() {
    let harness = Harness::new().await;
    harness.connect().await;
    harness.project("alpha", "Alpha", &[("main.tex", "alpha")]);
    sync().await;
    crate::cloud::state::update(|state| {
        state.projects.get_mut("alpha").unwrap().last_synced_ms = 1;
    })
    .unwrap();
    assert_eq!(sync().await["projects"], json!([]));
    assert!(entry("alpha").last_synced_ms > 1);
    drop(harness);
}

#[tokio::test]
async fn a_postponed_settings_choice_stays_postponed() {
    let harness = Harness::new().await;
    harness.connect().await;
    write_settings(
        &harness.fake,
        &json!({"v": 1, "stamp": fresh_stamp(), "device": "Laptop", "values": {"appearance": {"theme": "dark"}}}),
    );
    let mine = json!({"appearance": {"theme": "light"}});
    let choose = view(cloud_settings_sync(mine.clone()).await.unwrap());
    assert_eq!(choose["outcome"], "choose");
    assert_eq!(choose["deferred"], false);
    cloud_settings_defer(text(&choose["stamp"])).unwrap();
    let later = view(cloud_settings_sync(mine.clone()).await.unwrap());
    assert_eq!(later["outcome"], "choose");
    assert_eq!(later["deferred"], true);
    assert!(cloud_settings_defer("later".into()).is_err());
    cloud_settings_keep_local(mine.clone()).await.unwrap();
    assert_eq!(
        view(cloud_settings_sync(mine).await.unwrap()),
        json!({"outcome": "current"})
    );
}

#[tokio::test]
async fn reports_name_changed_files_and_conflict_copies_wait_to_be_dismissed() {
    let harness = Harness::new().await;
    harness.connect().await;
    let alpha = harness.project("alpha", "Alpha", &[("main.tex", "alpha v1")]);
    sync().await;
    let alpha_cloud = cloud_of("alpha");
    edit_remote(&harness.fake, alpha_cloud, "main.tex", "from the laptop");
    let pulled = sync().await;
    assert_eq!(report_for(&pulled, "alpha")["changed"], json!(["main.tex"]));
    assert_eq!(report_for(&pulled, "alpha")["changedTruncated"], false);

    write(&alpha, "main.tex", "edited here");
    edit_remote(&harness.fake, alpha_cloud, "main.tex", "edited there");
    let conflicted = sync().await;
    assert_eq!(report_for(&conflicted, "alpha")["conflicts"], 1);
    let copies = listed(&state().await, "alpha")["conflictCopies"].clone();
    assert_eq!(copies.as_array().unwrap().len(), 1);
    sync().await;
    assert_eq!(listed(&state().await, "alpha")["conflictCopies"], copies);
    cloud_project_dismiss_conflicts("alpha".into()).unwrap();
    let dismissed = state().await;
    assert_eq!(listed(&dismissed, "alpha")["conflictCopies"], json!([]));
    assert_eq!(listed(&dismissed, "alpha")["conflicts"], 0);

    harness
        .fake
        .with(|dropbox| dropbox.write(&version_remote(alpha_cloud), b"not json".to_vec()));
    write(&alpha, "main.tex", "after the damage");
    let broken = sync().await;
    assert_eq!(
        code_of(&report_for(&broken, "alpha")["error"]),
        "cloud.remote_unreadable"
    );
    let replaced = view(
        cloud_project_replace_remote("alpha".into(), None)
            .await
            .unwrap(),
    );
    assert_eq!(replaced["error"], Value::Null);
    let version: Value =
        serde_json::from_str(&harness.remote(&version_remote(alpha_cloud)).unwrap()).unwrap();
    assert!(version["files"]
        .as_array()
        .unwrap()
        .iter()
        .any(|file| file["path"] == "main.tex"));
    assert_eq!(
        code(&cloud_project_remove("ghost".into()).await.unwrap_err()),
        "cloud.not_found"
    );
    assert_eq!(
        code(
            &cloud_project_replace_remote("ghost".into(), None)
                .await
                .err()
                .unwrap()
        ),
        "cloud.not_found"
    );
}

#[cfg(unix)]
#[tokio::test]
async fn an_unreadable_file_never_blocks_the_first_sync() {
    use std::os::unix::fs::PermissionsExt as _;
    let harness = Harness::new().await;
    harness.connect().await;
    let root = harness.project(
        "alpha",
        "Alpha",
        &[("main.tex", "alpha"), ("secret.tex", "locked")],
    );
    let secret = root.join("secret.tex");
    std::fs::set_permissions(&secret, std::fs::Permissions::from_mode(0o000)).unwrap();
    let readable = std::fs::read(&secret).is_ok();
    let first = sync().await;
    std::fs::set_permissions(&secret, std::fs::Permissions::from_mode(0o644)).unwrap();
    assert_eq!(report_for(&first, "alpha")["error"], Value::Null);
    if !readable {
        assert_eq!(report_for(&first, "alpha")["uploaded"], 2);
        assert_eq!(
            listed(&state().await, "alpha")["skippedFiles"],
            json!([{"path": "secret.tex", "reason": "unreadable"}])
        );
    }
}

#[tokio::test]
async fn waiting_for_changes_follows_the_change_cursor_and_what_dropbox_asks() {
    let harness = Harness::new().await;
    harness.connect().await;
    assert_eq!(
        view(cloud_wait_for_changes().await.unwrap()),
        json!({"changes": false, "retryAfterMs": 60000})
    );
    harness.project("alpha", "Alpha", &[("main.tex", "alpha v1")]);
    sync().await;
    sync().await;
    assert_eq!(
        view(cloud_wait_for_changes().await.unwrap()),
        json!({"changes": false, "retryAfterMs": null})
    );
    edit_remote(
        &harness.fake,
        cloud_of("alpha"),
        "main.tex",
        "from the laptop",
    );
    assert_eq!(
        view(cloud_wait_for_changes().await.unwrap())["changes"],
        true
    );
    harness.fake.with(|dropbox| dropbox.reset_cursors());
    assert_eq!(
        view(cloud_wait_for_changes().await.unwrap()),
        json!({"changes": true, "retryAfterMs": null})
    );
    harness.fake.with(|dropbox| {
        dropbox.fault(
            "files/list_folder/longpoll",
            None,
            Reply::Json(json!({"changes": false, "backoff": 30})),
            1,
        );
        dropbox.fault("files/list_folder/longpoll", None, Reply::Status(429), 1);
    });
    assert_eq!(
        view(cloud_wait_for_changes().await.unwrap()),
        json!({"changes": false, "retryAfterMs": 30000})
    );
    assert_eq!(
        code(&cloud_wait_for_changes().await.err().unwrap()),
        "cloud.rate_limited"
    );
    assert_eq!(
        harness
            .fake
            .with(|dropbox| dropbox.calls("files/list_folder/longpoll")),
        5
    );
    cloud_set_enabled(false).await.unwrap();
    assert_eq!(
        code(&cloud_wait_for_changes().await.err().unwrap()),
        "cloud.disabled"
    );
}

#[tokio::test]
async fn files_from_dropbox_keep_the_permission_to_run_code() {
    let harness = Harness::new().await;
    harness.connect().await;
    harness.project("alpha", "Alpha", &[("main.tex", "alpha v1")]);
    sync().await;
    crate::project::write_shell_escape_trust("alpha").unwrap();
    sync().await;
    assert!(crate::project::shell_escape_trusted("alpha").unwrap());
    edit_remote(
        &harness.fake,
        cloud_of("alpha"),
        "main.tex",
        "alpha v2 with \\write18",
    );
    let pulled = sync().await;
    assert_eq!(report_for(&pulled, "alpha")["downloaded"], 1);
    assert!(crate::project::shell_escape_trusted("alpha").unwrap());
}

#[tokio::test]
async fn requests_refused_together_share_one_new_token() {
    let harness = Harness::new().await;
    harness.connect().await;
    let refreshes = || {
        harness.fake.with(|dropbox| {
            dropbox
                .token_forms
                .iter()
                .filter(|form| form.get("grant_type").map(String::as_str) == Some("refresh_token"))
                .count()
        })
    };
    let refresh = crate::cloud::commands::refresher(crate::cloud::tests::fake_dropbox::ACCOUNT_ID);
    let current = refresh(String::new()).await.unwrap();
    assert_eq!(refreshes(), 0);
    let (one, two) = tokio::join!(refresh(current.clone()), refresh(current.clone()));
    assert_eq!(refreshes(), 1);
    assert_eq!(one.unwrap(), two.unwrap());
}

#[tokio::test]
async fn only_dropbox_and_s3_are_exposed_and_switching_requires_disconnect_first() {
    let harness = Harness::new().await;
    let bucket = FakeS3::start().await;

    let providers = view(crate::cloud::commands::cloud_providers());
    let kinds: Vec<&str> = providers
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| entry["kind"].as_str().unwrap())
        .collect();
    assert_eq!(kinds, vec!["dropbox", "s3"]);

    // Connect Dropbox first.
    harness.connect().await;
    assert_eq!(state().await["provider"], "dropbox");

    // Attempting to connect S3 while Dropbox is active must be rejected.
    let err = cloud_connect_credentials(
        ProviderKind::S3,
        bucket.config("simpleafy"),
        KEY_ID.into(),
        SECRET.into(),
    )
    .await
    .err()
    .unwrap();
    assert_eq!(code(&err), "cloud.already_connected");
    assert_eq!(state().await["status"], "connected");
    assert_eq!(state().await["provider"], "dropbox");
    let backend = crate::secrets::cloud_secret_backend().backend;
    assert!(
        crate::secrets::get_cloud_secret(ProviderKind::S3.secret_account(), backend)
            .unwrap()
            .is_none()
    );

    // Explicit disconnect allows switching to S3.
    cloud_disconnect().await.unwrap();
    assert_eq!(state().await["status"], "disconnected");
    cloud_connect_credentials(
        ProviderKind::S3,
        bucket.config("simpleafy"),
        KEY_ID.into(),
        SECRET.into(),
    )
    .await
    .unwrap();
    assert_eq!(state().await["status"], "connected");
    assert_eq!(state().await["provider"], "s3");

    // Attempting to start Dropbox OAuth while S3 is active must be rejected.
    let err = cloud_connect_begin(Some(ProviderKind::Dropbox), true)
        .await
        .err()
        .unwrap();
    assert_eq!(code(&err), "cloud.already_connected");
    assert_eq!(state().await["status"], "connected");
    assert_eq!(state().await["provider"], "s3");

    // Explicit disconnect allows switching back to Dropbox.
    cloud_disconnect().await.unwrap();
    harness.connect().await;
    assert_eq!(state().await["status"], "connected");
    assert_eq!(state().await["provider"], "dropbox");
}

#[tokio::test]
async fn cloud_credentials_use_keychain_only_and_never_write_app_secrets_file() {
    let harness = Harness::new().await;
    let bucket = FakeS3::start().await;
    let app_secrets = crate::paths::simpleafy_root()
        .unwrap()
        .join("app-secrets.json");

    // 1. Simulated keychain failure refuses both Dropbox and S3 connections and
    //    never falls back to app-secrets.json.
    {
        let _fail = crate::secrets::fail_cloud_keychain_for_test("keychain is locked");

        let s3_err = cloud_connect_credentials(
            ProviderKind::S3,
            bucket.config("simpleafy"),
            KEY_ID.into(),
            SECRET.into(),
        )
        .await
        .err()
        .unwrap();
        assert_eq!(code(&s3_err), "cloud.keychain_unavailable");
        assert_eq!(state().await["status"], "disconnected");
        assert!(!app_secrets.exists());

        let begin = view(cloud_connect_begin(None, true).await.unwrap());
        let dbx_err = cloud_connect_paste(text(&begin["flowId"]), "code-1".into())
            .await
            .err()
            .unwrap();
        assert_eq!(code(&dbx_err), "cloud.keychain_unavailable");
        assert_eq!(state().await["status"], "disconnected");
        assert!(!app_secrets.exists());
    }

    // 2. When keychain succeeds, Dropbox stores refresh token in keychain only.
    harness.connect().await;
    assert!(
        !app_secrets.exists(),
        "cloud refresh token must never be written to app-secrets.json"
    );
    let conn: Value = serde_json::from_str(
        &std::fs::read_to_string(
            crate::paths::simpleafy_root()
                .unwrap()
                .join("cloud/connection.json"),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(conn["account"]["backend"], "keychain");

    // 3. Reading with SecretBackend::File is refused for cloud secrets.
    assert!(crate::secrets::get_cloud_secret(
        "cloud/dropbox/refresh",
        crate::secrets::SecretBackend::File,
    )
    .is_err());

    // 4. Switching to S3 after disconnect also stores keys in keychain only.
    cloud_disconnect().await.unwrap();
    cloud_connect_credentials(
        ProviderKind::S3,
        bucket.config("simpleafy"),
        KEY_ID.into(),
        SECRET.into(),
    )
    .await
    .unwrap();
    assert!(!app_secrets.exists());
    let conn_s3: Value = serde_json::from_str(
        &std::fs::read_to_string(
            crate::paths::simpleafy_root()
                .unwrap()
                .join("cloud/connection.json"),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(conn_s3["account"]["backend"], "keychain");
}

#[tokio::test]
async fn conflicting_settings_wait_for_choice_and_support_remote_local_and_defer() {
    let harness = Harness::new().await;
    harness.connect().await;

    // Establish shared baseline.
    let base = json!({"appearance": {"theme": "dark", "fontSize": 14}});
    assert_eq!(
        view(cloud_settings_sync(base.clone()).await.unwrap()),
        json!({"outcome": "pushed"})
    );

    // Another machine edits theme to "light", while local edits theme to "solarized".
    let remote_values = json!({"appearance": {"theme": "light", "fontSize": 14}});
    let local_values = json!({"appearance": {"theme": "solarized", "fontSize": 14}});
    write_settings(
        &harness.fake,
        &json!({"stamp": fresh_stamp(), "device": "Laptop", "values": remote_values}),
    );
    let remote_before = harness.remote(SETTINGS_REMOTE).unwrap();

    // Syncing returns Choose without touching remote.
    let choice = view(cloud_settings_sync(local_values.clone()).await.unwrap());
    assert_eq!(choice["outcome"], "choose");
    assert_eq!(choice["values"], remote_values);
    assert_eq!(choice["deferred"], false);
    assert_eq!(harness.remote(SETTINGS_REMOTE).unwrap(), remote_before);
    let stamp = text(&choice["stamp"]);

    // Defer works on an established-baseline conflict and preserves remote.
    cloud_settings_defer(stamp.clone()).unwrap();
    let deferred = view(cloud_settings_sync(local_values.clone()).await.unwrap());
    assert_eq!(deferred["outcome"], "choose");
    assert_eq!(deferred["deferred"], true);
    assert_eq!(deferred["stamp"], stamp);
    assert_eq!(harness.remote(SETTINGS_REMOTE).unwrap(), remote_before);

    // Author chooses "use remote": settles baseline to remote without overwriting remote.
    cloud_settings_applied(stamp, remote_values.clone()).unwrap();
    assert_eq!(
        view(cloud_settings_sync(remote_values.clone()).await.unwrap()),
        json!({"outcome": "current"})
    );

    // Trigger another conflict and resolve via "keep local".
    let remote_v2 = json!({"appearance": {"theme": "high-contrast", "fontSize": 14}});
    let local_v2 = json!({"appearance": {"theme": "nord", "fontSize": 14}});
    write_settings(
        &harness.fake,
        &json!({"stamp": fresh_stamp(), "device": "Laptop", "values": remote_v2}),
    );
    let choice2 = view(cloud_settings_sync(local_v2.clone()).await.unwrap());
    assert_eq!(choice2["outcome"], "choose");
    assert_eq!(choice2["values"], remote_v2);
    cloud_settings_keep_local(local_v2.clone()).await.unwrap();
    let stored: Value = serde_json::from_str(&harness.remote(SETTINGS_REMOTE).unwrap()).unwrap();
    assert_eq!(stored["values"], local_v2);
    assert_eq!(
        view(cloud_settings_sync(local_v2).await.unwrap()),
        json!({"outcome": "current"})
    );
}

#[tokio::test]
async fn suspended_projects_are_skipped_while_idle_siblings_sync_and_resume_when_cleared() {
    let harness = Harness::new().await;
    harness.connect().await;
    harness.project(
        "busy",
        "Busy Paper",
        &[("main.tex", "unreconciled agent edit")],
    );
    harness.project("idle", "Idle Paper", &[("main.tex", "clean local edit")]);

    let suspended = std::collections::BTreeSet::from(["busy".to_string()]);
    let first = view(sync_now_inner(None, &suspended, None).await.unwrap());
    assert_eq!(first["error"], Value::Null);
    assert_eq!(first["suspended"], json!(["busy"]));
    assert_eq!(report_for(&first, "idle")["uploaded"], 2);
    assert!(first["projects"]
        .as_array()
        .unwrap()
        .iter()
        .all(|entry| entry["localId"] != "busy"));
    let busy_state = state().await;
    let busy_row = busy_state["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["localId"] == "busy")
        .unwrap();
    assert_eq!(busy_row["lastSyncedMs"], 0);

    // Once the AI turn settles and suspension clears, the project uploads normally.
    let second = view(
        sync_now_inner(None, &std::collections::BTreeSet::new(), None)
            .await
            .unwrap(),
    );
    assert_eq!(second["error"], Value::Null);
    assert!(second.get("suspended").is_none());
    assert_eq!(report_for(&second, "busy")["uploaded"], 2);
}

#[tokio::test]
async fn a_project_held_from_sync_says_why_and_can_be_resumed() {
    let harness = Harness::new().await;
    harness.connect().await;
    harness.project("alpha", "Alpha", &[("main.tex", "alpha v1")]);
    let id = "alpha";

    assert_eq!(view(cloud_sync_suspension(id.into()).await), Value::Null);

    let turn = crate::cloud::gate::enter_agent_turn(id);
    let during = view(cloud_sync_suspension(id.into()).await.unwrap());
    assert_eq!(during["reason"], "turn");
    assert_eq!(during["resumable"], false);
    drop(turn);

    crate::cloud::gate::mark_reconcile_blocked(id);
    let held = view(cloud_sync_suspension(id.into()).await.unwrap());
    assert_eq!(held["reason"], "unsettledReconciliation");
    assert_eq!(held["resumable"], true);

    // A round leaves the held project alone, and says nothing that would
    // suggest it synced.
    let round = sync().await;
    assert_eq!(round["error"], Value::Null, "{round}");
    assert_eq!(round["suspended"], json!([id]), "{round}");
    assert_eq!(report_for(&round, id), Value::Null, "{round}");

    // Resuming is the author's explicit choice, and lifts the quarantine.
    cloud_project_set_mode(id.into(), "sync".into())
        .await
        .unwrap();
    assert_eq!(view(cloud_sync_suspension(id.into()).await), Value::Null);
    let resumed = sync().await;
    assert_eq!(resumed["error"], Value::Null, "{resumed}");
    assert_eq!(report_for(&resumed, id)["uploaded"], 2, "{resumed}");
}

#[tokio::test]
async fn a_project_with_an_interrupted_turn_cannot_resume_sync_yet() {
    let harness = Harness::new().await;
    harness.connect().await;
    harness.project("alpha", "Alpha", &[("main.tex", "alpha v1")]);
    let id = "alpha";

    // A turn an earlier process left open: nothing is known about it yet, so
    // its edits must not reach cloud sync.
    let began = crate::agent_turns::begin(id, "Test agent");
    assert!(began.snapshot_id.is_some());
    assert!(crate::agent_turns::quarantine_interrupted_turns().contains(&id.to_string()));

    let held = view(cloud_sync_suspension(id.into()).await.unwrap());
    assert_eq!(held["reason"], "interruptedTurn");
    assert_eq!(held["resumable"], false);

    let error = cloud_project_set_mode(id.into(), "sync".into())
        .await
        .unwrap_err();
    assert!(error.contains("interrupted turn"), "{error}");
    assert_eq!(
        view(cloud_sync_suspension(id.into()).await.unwrap())["reason"],
        "interruptedTurn"
    );
}

#[tokio::test]
async fn production_acp_runtime_callback_does_not_deadlock_normal_sync() {
    use std::sync::Arc;
    use std::time::Duration;

    let harness = Harness::new().await;
    harness.connect().await;
    harness.project("alpha", "Alpha Paper", &[("main.tex", "hello world")]);

    let acp_dir = tempfile::tempdir().unwrap();
    let runtime = crate::acp::AcpRuntime::new(acp_dir.path().to_path_buf()).unwrap();
    let checker: crate::cloud::commands::ProjectBusyChecker = {
        let runtime = Arc::clone(&runtime);
        Arc::new(move |project_id: &str| runtime.is_project_busy(project_id))
    };

    let report = tokio::time::timeout(
        Duration::from_secs(5),
        sync_now_inner(None, &std::collections::BTreeSet::new(), Some(checker)),
    )
    .await
    .expect("normal sync with production AcpRuntime callback must not deadlock")
    .unwrap();
    let report = view(report);
    assert_eq!(report["error"], Value::Null);
    assert!(report.get("suspended").is_none());
    assert_eq!(report_for(&report, "alpha")["uploaded"], 2);
}

#[tokio::test]
async fn mid_batch_dropbox_upload_suspension_blocks_unreconciled_bytes_and_manifest_while_sibling_syncs(
) {
    use crate::cloud::gate::{enter_agent_turn, AgentTurnGuard};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};

    let harness = Harness::new().await;
    harness.connect().await;

    let mut alpha_files = Vec::new();
    for index in 0..20 {
        alpha_files.push((format!("f{index:02}.tex"), format!("clean alpha {index}")));
    }
    let alpha_refs: Vec<(&str, &str)> = alpha_files
        .iter()
        .map(|(p, c)| (p.as_str(), c.as_str()))
        .collect();
    let alpha = harness.project("alpha", "Alpha Paper", &alpha_refs);
    harness.project("beta", "Beta Paper", &[("main.tex", "beta clean v1")]);

    let guard_holder: Arc<Mutex<Option<AgentTurnGuard>>> = Arc::new(Mutex::new(None));
    let guard_hook = Arc::clone(&guard_holder);
    let alpha_root = alpha.clone();
    let entered = Arc::new(AtomicBool::new(false));
    harness.fake.with(|dropbox| {
        dropbox.on_route_async.insert(
            "files/upload_session/start".into(),
            Arc::new(move |_| {
                let guard_hook = Arc::clone(&guard_hook);
                let alpha_root = alpha_root.clone();
                let entered = Arc::clone(&entered);
                Box::pin(async move {
                    if entered.swap(true, Ordering::SeqCst) {
                        return;
                    }
                    // enter_agent_turn blocks until in-flight local cloud I/O
                    // drains, and that I/O needs this runtime to finish, so it
                    // must not run on the runtime thread: a synchronous hook
                    // here deadlocks against the very reads it waits for.
                    let guard = tokio::task::spawn_blocking(|| enter_agent_turn("alpha"))
                        .await
                        .expect("the agent turn guard task must not panic");
                    *guard_hook.lock().unwrap() = Some(guard);
                    write(&alpha_root, "f19.tex", "AGENT_UNRECONCILED_SECRET");
                })
            }),
        );
    });

    let first = view(
        sync_now_inner(None, &std::collections::BTreeSet::new(), None)
            .await
            .unwrap(),
    );
    harness
        .fake
        .with(|dropbox| dropbox.on_route_async.remove("files/upload_session/start"));
    assert_eq!(first["error"], Value::Null);
    assert_eq!(first["suspended"], json!(["alpha"]));
    assert!(guard_holder.lock().unwrap().is_some());

    let beta_cloud = cloud_of("beta");
    let beta_prefix = format!("{}/", project_remote(beta_cloud));
    // Whatever alpha uploaded before the turn began is pre-turn content: a turn
    // can only stop what has not been sent yet (ADR-0007). Which round the hook
    // lands in depends on the order the library is enumerated in, so the check
    // holds for both: alpha has no manifest, and every object it does have is
    // byte-for-byte what the author wrote before the turn.
    let mut pre_turn: std::collections::BTreeMap<String, String> =
        std::collections::BTreeMap::new();
    pre_turn.insert(
        "project.json".into(),
        json!({"name": "Alpha Paper", "main_doc": "main.tex"}).to_string(),
    );
    for (path, content) in &alpha_files {
        pre_turn.insert(path.clone(), content.clone());
    }
    harness.fake.with(|dropbox| {
        for (path, bytes) in dropbox.all_files() {
            if !path.starts_with("/projects/") || path.starts_with(&beta_prefix) {
                continue;
            }
            assert!(
                !path.ends_with("/version.json"),
                "alpha must not publish a manifest while its agent turn is active, found: {path}"
            );
            let name = path.rsplit('/').next().unwrap_or_default();
            let content = String::from_utf8(bytes).unwrap();
            assert_eq!(
                pre_turn.get(name),
                Some(&content),
                "alpha uploaded {path} with content the turn never reconciled"
            );
        }
        for bytes in dropbox.all_sessions() {
            assert!(
                !bytes
                    .windows(b"AGENT_UNRECONCILED_SECRET".len())
                    .any(|w| w == b"AGENT_UNRECONCILED_SECRET"),
                "agent edit leaked into open Dropbox upload session"
            );
        }
    });

    let mid_state = state().await;
    let alpha_row = listed(&mid_state, "alpha");
    assert_eq!(alpha_row["lastSyncedMs"], 0);
    assert_eq!(alpha_row["error"], Value::Null);
    assert_eq!(report_for(&first, "beta")["uploaded"], 2);
    assert!(listed(&mid_state, "beta")["lastSyncedMs"].as_u64().unwrap() > 0);

    write(&alpha, "f19.tex", "reconciled alpha 19");
    drop(guard_holder.lock().unwrap().take());
    let second = sync().await;
    assert_eq!(second["error"], Value::Null);
    assert!(second.get("suspended").is_none());
    assert_eq!(report_for(&second, "alpha")["uploaded"], 21);
    let remote_f19 = harness
        .remote(&format!(
            "{}/files/f19.tex",
            project_remote(cloud_of("alpha"))
        ))
        .unwrap();
    assert_eq!(remote_f19, "reconciled alpha 19");
}

#[tokio::test]
async fn mid_flight_download_apply_aborts_before_disk_overwrite_on_agent_turn() {
    use crate::cloud::gate::{enter_agent_turn, AgentTurnGuard};
    use std::sync::{Arc, Mutex};

    let harness = Harness::new().await;
    harness.connect().await;
    let alpha = harness.project("alpha", "Alpha Paper", &[("main.tex", "local v1")]);
    sync().await;
    let synced_before = listed(&state().await, "alpha")["lastSyncedMs"]
        .as_u64()
        .unwrap();
    assert!(synced_before > 0);

    let cloud = cloud_of("alpha");
    let file_path = format!("{}/files/main.tex", project_remote(cloud));
    let next_bytes = b"remote v2 from other mac".to_vec();
    let rev = harness
        .fake
        .with(|dropbox| dropbox.write(&file_path, next_bytes.clone()));
    let mut version: Value =
        serde_json::from_str(&harness.remote(&version_remote(cloud)).unwrap()).unwrap();
    version["stamp"] = json!(fresh_stamp());
    version["device"] = json!("Mini");
    for entry in version["files"].as_array_mut().unwrap() {
        if entry["path"] == "main.tex" {
            entry["hash"] = json!(ContentHash::digest(&next_bytes).to_hex());
            entry["size"] = json!(next_bytes.len());
            entry["rev"] = json!(rev);
        }
    }
    harness.fake.with(|dropbox| {
        dropbox.write(
            &version_remote(cloud),
            serde_json::to_vec(&version).unwrap(),
        );
    });

    // Filter strictly for content download (ignoring version.json manifest download!).
    let guard_holder: Arc<Mutex<Option<AgentTurnGuard>>> = Arc::new(Mutex::new(None));
    let guard_hook = Arc::clone(&guard_holder);
    let rev_for_hook = rev.clone();
    let hook: Arc<dyn Fn(&str) + Send + Sync> = Arc::new(move |arg: &str| {
        if arg.contains("version.json") {
            return;
        }
        if !arg.contains(&rev_for_hook) && !arg.contains("/files") {
            return;
        }
        let mut slot = guard_hook.lock().unwrap();
        if slot.is_none() {
            *slot = Some(enter_agent_turn("alpha"));
        }
    });
    harness.fake.with(|dropbox| {
        dropbox
            .after_route
            .insert("files/download".into(), Arc::clone(&hook));
        dropbox
            .after_route
            .insert("files/download_zip".into(), hook);
    });

    let suspended_round = view(
        sync_now_inner(None, &std::collections::BTreeSet::new(), None)
            .await
            .unwrap(),
    );
    harness.fake.with(|dropbox| {
        dropbox.after_route.remove("files/download");
        dropbox.after_route.remove("files/download_zip");
    });
    assert!(
        guard_holder.lock().unwrap().is_some(),
        "hook must fire on content download (not manifest download)"
    );
    assert_eq!(suspended_round["error"], Value::Null);
    assert_eq!(suspended_round["suspended"], json!(["alpha"]));
    assert_eq!(read(&alpha, "main.tex"), "local v1");
    assert_eq!(
        listed(&state().await, "alpha")["lastSyncedMs"]
            .as_u64()
            .unwrap(),
        synced_before
    );

    drop(guard_holder.lock().unwrap().take());
    let resumed = sync().await;
    assert_eq!(resumed["error"], Value::Null);
    assert!(resumed.get("suspended").is_none());
    assert_eq!(report_for(&resumed, "alpha")["downloaded"], 1);
    assert_eq!(read(&alpha, "main.tex"), "remote v2 from other mac");
}

#[tokio::test]
async fn late_delete_remote_suspension_never_deletes_remote_or_advances_sync_time() {
    use crate::cloud::gate::{enter_agent_turn, AgentTurnGuard};
    use std::sync::{Arc, Mutex};

    let harness = Harness::new().await;
    harness.connect().await;

    let gamma = harness.project(
        "gamma",
        "Gamma Paper",
        &[("keep.tex", "keep"), ("remove.tex", "bye")],
    );
    sync().await;
    let synced_g = listed(&state().await, "gamma")["lastSyncedMs"]
        .as_u64()
        .unwrap();
    assert!(synced_g > 0);
    let gamma_cloud = cloud_of("gamma");
    let remote_removed = format!("{}/files/remove.tex", project_remote(gamma_cloud));
    assert!(harness.remote(&remote_removed).is_some());

    std::fs::remove_file(gamma.join("remove.tex")).unwrap();
    harness.fake.with(|dropbox| dropbox.clear_calls());
    let guard_g: Arc<Mutex<Option<AgentTurnGuard>>> = Arc::new(Mutex::new(None));
    let hook_g = Arc::clone(&guard_g);
    harness.fake.with(|dropbox| {
        dropbox.after_route.insert(
            "files/upload".into(),
            Arc::new(move |arg: &str| {
                if !arg.contains("version.json") {
                    return;
                }
                let mut slot = hook_g.lock().unwrap();
                if slot.is_none() {
                    *slot = Some(enter_agent_turn("gamma"));
                }
            }),
        );
    });
    let round_g = view(
        sync_now_inner(None, &std::collections::BTreeSet::new(), None)
            .await
            .unwrap(),
    );
    harness
        .fake
        .with(|dropbox| dropbox.after_route.remove("files/upload"));
    assert_eq!(round_g["error"], Value::Null);
    assert_eq!(round_g["suspended"], json!(["gamma"]));
    assert!(guard_g.lock().unwrap().is_some());
    assert_eq!(
        harness
            .fake
            .with(|dropbox| dropbox.calls("files/delete_v2")),
        0
    );
    assert!(harness.remote(&remote_removed).is_some());
    let gamma_after = listed(&state().await, "gamma");
    assert_eq!(gamma_after["lastSyncedMs"].as_u64().unwrap(), synced_g);
    assert_eq!(gamma_after["error"], Value::Null);
    drop(guard_g.lock().unwrap().take());
}

#[tokio::test]
async fn project_a_starting_agent_while_sibling_b_syncs_does_not_advance_a_sync_time() {
    use crate::cloud::gate::{enter_agent_turn, AgentTurnGuard};
    use std::sync::{Arc, Mutex};

    let harness = Harness::new().await;
    harness.connect().await;
    let alpha = harness.project("alpha", "Alpha Paper", &[("main.tex", "alpha v1")]);
    let beta = harness.project("beta", "Beta Paper", &[("main.tex", "beta v1")]);
    sync().await;
    let prev_state = state().await;
    let alpha_synced_before = listed(&prev_state, "alpha")["lastSyncedMs"]
        .as_u64()
        .unwrap();
    let beta_synced_before = listed(&prev_state, "beta")["lastSyncedMs"]
        .as_u64()
        .unwrap();
    assert!(alpha_synced_before > 0 && beta_synced_before > 0);
    let beta_cloud = cloud_of("beta").to_string();

    tokio::time::sleep(std::time::Duration::from_millis(15)).await;
    let _ = alpha;
    write(&beta, "main.tex", "beta v2");
    let guard_alpha: Arc<Mutex<Option<AgentTurnGuard>>> = Arc::new(Mutex::new(None));
    let hook_alpha = Arc::clone(&guard_alpha);
    harness.fake.with(|dropbox| {
        dropbox.on_route.insert(
            "files/upload".into(),
            Arc::new(move |arg: &str| {
                if !arg.contains(&beta_cloud) {
                    return;
                }
                let mut slot = hook_alpha.lock().unwrap();
                if slot.is_none() {
                    *slot = Some(enter_agent_turn("alpha"));
                }
            }),
        );
    });

    let round = view(
        sync_now_inner(None, &std::collections::BTreeSet::new(), None)
            .await
            .unwrap(),
    );
    harness
        .fake
        .with(|dropbox| dropbox.on_route.remove("files/upload"));
    assert!(
        guard_alpha.lock().unwrap().is_some(),
        "hook must fire while beta is syncing after alpha checked"
    );
    assert_eq!(round["error"], Value::Null);
    assert_eq!(round["suspended"], json!(["alpha"]));
    let after = state().await;
    assert_eq!(
        listed(&after, "alpha")["lastSyncedMs"].as_u64().unwrap(),
        alpha_synced_before,
        "alpha started an agent turn while beta was syncing; alpha's lastSyncedMs must not advance"
    );
    assert!(
        listed(&after, "beta")["lastSyncedMs"].as_u64().unwrap() > beta_synced_before,
        "idle sibling beta must still advance lastSyncedMs"
    );

    let global_before = after["lastSyncedMs"].as_u64().unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(15)).await;
    let _guard_beta = enter_agent_turn("beta");
    let all_suspended = view(
        sync_now_inner(None, &std::collections::BTreeSet::new(), None)
            .await
            .unwrap(),
    );
    assert_eq!(all_suspended["error"], Value::Null);
    assert_eq!(
        all_suspended["lastSyncedMs"].as_u64().unwrap(),
        global_before
    );
    assert_eq!(
        state().await["lastSyncedMs"].as_u64().unwrap(),
        global_before
    );
    drop(guard_alpha.lock().unwrap().take());
}

#[tokio::test]
async fn shared_bibliography_uses_the_active_backend_and_waits_for_agent_turns() {
    use crate::cloud::store::CloudStore;
    let harness = Harness::new().await;
    let path = crate::paths::simpleafy_root().unwrap().join("library.bib");
    let original = "@misc{shared,title={Original}}";
    std::fs::write(&path, original).unwrap();
    assert_eq!(state().await["status"], "disconnected");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
    assert!(sync_now(None).await.is_err());
    assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
    harness.connect().await;
    let first = view(sync_now(None).await.unwrap());
    assert!(first["error"].is_null(), "{first}");
    assert_eq!(
        harness.remote("/bibliography/library.bib").as_deref(),
        Some(original)
    );
    let turn = crate::cloud::gate::enter_agent_turn("shared-library-command-test");
    let changed = "@misc{shared,title={Changed}}";
    std::fs::write(&path, changed).unwrap();
    let held = view(sync_now(None).await.unwrap());
    assert_eq!(held["sharedBibliography"]["suspended"], true);
    assert_eq!(
        harness.remote("/bibliography/library.bib").as_deref(),
        Some(original)
    );
    drop(turn);
    let finished = view(sync_now(None).await.unwrap());
    assert!(finished["error"].is_null(), "{finished}");
    assert_eq!(
        harness.remote("/bibliography/library.bib").as_deref(),
        Some(changed)
    );

    let changed = "@misc{shared,title={Updated by another machine}}";
    harness
        .fake
        .with(|dropbox| dropbox.write("/bibliography/library.bib", changed.as_bytes().to_vec()));
    let pulled = view(sync_now(None).await.unwrap());
    assert!(pulled["error"].is_null(), "{pulled}");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), changed);
    harness.fake.with(|dropbox| dropbox.clear_calls());
    let quiet = view(sync_now(None).await.unwrap());
    assert!(quiet["error"].is_null(), "{quiet}");
    harness
        .fake
        .with(|dropbox| assert_eq!(dropbox.file_calls(), 0));

    cloud_disconnect().await.unwrap();
    let bucket = FakeS3::start().await;
    cloud_connect_credentials(
        ProviderKind::S3,
        bucket.config("simpleafy"),
        KEY_ID.into(),
        SECRET.into(),
    )
    .await
    .unwrap();
    let s3 = view(sync_now(None).await.unwrap());
    assert!(s3["error"].is_null(), "{s3}");
    let (remote, _) = bucket
        .store("simpleafy")
        .get("/bibliography/library.bib", 1024)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(remote, changed.as_bytes());
}
