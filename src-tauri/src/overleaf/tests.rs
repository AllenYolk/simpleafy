use std::sync::{Arc, Mutex};

use oleafly_online::realtime::project::settings_from_project;
use oleafly_online::test_support::{
    dashboard_page, remote_project_json as remote, socket_handler, zip_bytes, FixtureServer,
    Handler, Reply, Request,
};
use serde_json::json;

use super::client;
use super::import::{self, ImportEvent};
use super::session::{self, Session};
use super::signin;

async fn serve(handler: Handler) -> FixtureServer {
    FixtureServer::start(handler).await
}

#[test]
fn dashboard_urls_match_only_the_project_list() {
    let url = |text: &str| tauri::Url::parse(text).unwrap();
    assert!(session::is_dashboard(
        &url("https://www.overleaf.com/project"),
        "https://www.overleaf.com"
    ));
    assert!(session::is_dashboard(
        &url("https://www.overleaf.com/project/"),
        "https://www.overleaf.com"
    ));
    assert!(!session::is_dashboard(
        &url("https://www.overleaf.com/project/abc"),
        "https://www.overleaf.com"
    ));
    assert!(!session::is_dashboard(
        &url("https://evil.example/project"),
        "https://www.overleaf.com"
    ));
    assert!(session::is_dashboard(
        &url("https://latex.uni.edu/sl/project"),
        "https://latex.uni.edu/sl"
    ));
    assert!(!session::is_dashboard(
        &url("https://latex.uni.edu/project"),
        "https://latex.uni.edu/sl"
    ));
    assert!(signin::cancelled().contains("\"overleaf.sign_in_cancelled\""));
}

#[test]
fn browser_sign_in_failures_become_coded_errors() {
    use oleafly_online::browser_signin::BrowserSignInError;
    for closed in [BrowserSignInError::Cancelled, BrowserSignInError::TimedOut] {
        assert!(
            signin::browser_error(&closed, "Firefox").contains("\"overleaf.sign_in_cancelled\"")
        );
    }
    for broken in [
        BrowserSignInError::Launch("not found".into()),
        BrowserSignInError::Protocol("the browser stopped answering".into()),
    ] {
        let error = signin::browser_error(&broken, "Chromium (Snap)");
        assert!(
            error.contains("\"overleaf.browser_unavailable\""),
            "{error}"
        );
        assert!(error.contains("Chromium (Snap)"), "{error}");
    }
}

#[test]
fn only_an_e2e_build_lists_the_scripted_sign_in_browser() {
    let program = std::ffi::OsString::from("/opt/e2e/fake_browser");
    assert_eq!(
        signin::scripted_sign_in_browser(false, Some(program.clone())),
        None
    );
    assert_eq!(signin::scripted_sign_in_browser(true, None), None);
    assert_eq!(
        signin::scripted_sign_in_browser(true, Some(std::ffi::OsString::new())),
        None
    );
    let scripted = signin::scripted_sign_in_browser(true, Some(program)).unwrap();
    assert_eq!(
        scripted.path,
        std::path::PathBuf::from("/opt/e2e/fake_browser")
    );
    assert_eq!(
        (scripted.key(), scripted.name()),
        ("chrome".to_string(), "Google Chrome".to_string())
    );
    assert_eq!(
        scripted.engine,
        oleafly_online::browser_signin::Engine::Chromium
    );
}

#[test]
fn browser_sign_in_answers_only_project_windows() {
    let app = tauri::test::mock_builder()
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    let main = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let pane = main
        .as_ref()
        .window()
        .add_child(
            tauri::webview::WebviewBuilder::new("oleafly-browser-pane-test", Default::default()),
            tauri::LogicalPosition::new(0, 0),
            tauri::LogicalSize::new(400, 600),
        )
        .unwrap();
    let refused = |error: String| assert!(error.contains("\"overleaf.sign_in_failed\""), "{error}");
    refused(
        tauri::async_runtime::block_on(super::overleaf_sign_in_browsers(pane.clone())).unwrap_err(),
    );
    refused(
        tauri::async_runtime::block_on(super::overleaf_browser_icons(pane.clone())).unwrap_err(),
    );
    refused(
        tauri::async_runtime::block_on(super::overleaf_sign_in_with_browser(
            pane.clone(),
            None,
            "chrome".into(),
        ))
        .unwrap_err(),
    );
    let missing = tauri::async_runtime::block_on(super::overleaf_sign_in_with_browser(
        main.as_ref().clone(),
        None,
        "no-such-browser".into(),
    ))
    .unwrap_err();
    assert!(
        missing.contains("\"overleaf.browser_missing\""),
        "{missing}"
    );
    let invalid = tauri::async_runtime::block_on(super::overleaf_sign_in_with_browser(
        main.as_ref().clone(),
        Some("http://evil.example".into()),
        "chrome".into(),
    ))
    .unwrap_err();
    assert!(invalid.contains("\"overleaf.invalid_server\""), "{invalid}");
    let browsers =
        tauri::async_runtime::block_on(super::overleaf_sign_in_browsers(main.as_ref().clone()))
            .unwrap();
    let icons =
        tauri::async_runtime::block_on(super::overleaf_browser_icons(main.as_ref().clone()))
            .unwrap();
    assert!(icons.iter().all(|(key, icon)| {
        browsers.iter().any(|browser| browser.key == *key) && icon.starts_with("data:image/")
    }));
    let window = |label: &str| {
        tauri::WebviewWindowBuilder::new(&app, label, Default::default())
            .build()
            .unwrap()
            .as_ref()
            .clone()
    };
    let missing = tauri::async_runtime::block_on(super::overleaf_sign_in_with_browser(
        window("project-2"),
        None,
        "no-such-browser".into(),
    ))
    .unwrap_err();
    assert!(
        missing.contains("\"overleaf.browser_missing\""),
        "{missing}"
    );
    refused(
        tauri::async_runtime::block_on(super::overleaf_sign_in_browsers(window("preview")))
            .unwrap_err(),
    );
}

#[test]
fn a_main_file_the_file_list_does_not_hold_is_noticed_and_one_it_holds_is_used() {
    let project = |id: &str| {
        json!({
            "rootDoc_id": id,
            "rootFolder": [{ "_id": "root", "docs": [{ "_id": id, "name": "main.tex" }], "folders": [] }],
        })
    };
    let refused = project("doc-main");
    assert!(import::names_a_main_file(&refused));
    assert_eq!(settings_from_project(&refused).main_doc, None);
    let kept = project("6f1e2d3c4b5a69788796a501");
    assert_eq!(
        settings_from_project(&kept).main_doc.as_deref(),
        Some("main.tex")
    );
    assert!(!import::names_a_main_file(&json!({ "rootDoc_id": null })));
    assert!(!import::names_a_main_file(&json!({ "rootDoc_id": " " })));
}

#[test]
fn importing_downloads_each_project_and_carries_its_settings() {
    let _guard = crate::paths::data_dir_env_lock();
    let data = tempfile::tempdir().unwrap();
    std::env::set_var("OLEAFLY_DATA_DIR", data.path());
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .unwrap();
    let result = runtime.block_on(async {
        let page = dashboard_page(&json!({ "totalSize": 2, "projects": [remote("a1", "Thesis"), remote("b2", "Broken")] }));
        let archive = zip_bytes(&[
            ("thesis/main.tex", "\\documentclass{book}\\begin{document}x\\end{document}"),
            ("notes.tex", "\\documentclass{article}\\begin{document}y\\end{document}"),
        ]);
        let project = json!({
            "compiler": "xelatex",
            "imageName": "texlive-full:2025.1",
            "rootDoc_id": "m",
            "rootFolder": [{ "_id": "root", "docs": [{ "_id": "n", "name": "notes.tex" }], "folders": [{ "_id": "t", "name": "thesis", "docs": [{ "_id": "m", "name": "main.tex" }] }] }]
        });
        let socket = socket_handler(project, Arc::new(Mutex::new(0)));
        let fixture = serve(Arc::new(move |request: &Request| {
            if let Some(reply) = socket(request) {
                return reply;
            }
            match request.path.as_str() {
                "/project" => Reply::ok(page.clone()),
                "/project/a1/download/zip" => Reply::ok(archive.clone()),
                _ => Reply::status(404),
            }
        }))
        .await;
        let base = fixture.base.clone();
        session::save(&base, &Session { cookie: "overleaf_session2=good".into(), user_id: "user-1".into(), email: "ada@uni.edu".into(), saved_by: None }).unwrap();
        let events: Mutex<Vec<ImportEvent>> = Mutex::new(Vec::new());
        let emit = |event: ImportEvent| events.lock().unwrap().push(event);
        let outcomes = import::import(&base, None, &["a1".to_string(), "b2".to_string(), "a1".to_string(), "zz".to_string()], &emit)
            .await
            .unwrap();
        (base, outcomes, events.into_inner().unwrap())
    });
    let (base, outcomes, events) = result;
    assert_eq!(outcomes.len(), 3);
    let imported = outcomes
        .iter()
        .find(|outcome| outcome.remote_id == "a1")
        .unwrap();
    let project_id = imported.project_id.clone().unwrap();
    for failed in ["b2", "zz"] {
        let outcome = outcomes
            .iter()
            .find(|outcome| outcome.remote_id == failed)
            .unwrap();
        assert!(
            outcome
                .error
                .as_deref()
                .unwrap()
                .contains("overleaf.project_unavailable"),
            "{failed}"
        );
    }
    let meta_path = crate::paths::projects_root()
        .unwrap()
        .join(&project_id)
        .join("project.json");
    let meta: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(meta_path).unwrap()).unwrap();
    assert_eq!(meta["name"], "Thesis");
    assert_eq!(meta["main_doc"], "thesis/main.tex");
    assert_eq!(meta["engine"], "latexmk");
    assert_eq!(meta["tex_flavor"], "xelatex");
    assert_eq!(meta["importedFrom"]["projectId"], "a1");
    assert_eq!(meta["importedFrom"]["server"], base.as_str());
    assert_eq!(meta["importedFrom"]["texLive"], "2025");
    assert_eq!(meta["importedFrom"]["userId"], "user-1");
    assert_eq!(meta["importedFrom"]["email"], "ada@uni.edu");
    assert!(events.iter().any(
        |event| matches!(event, ImportEvent::Downloading { remote_id, .. } if remote_id == "a1")
    ));
    assert!(events
        .iter()
        .any(|event| matches!(event, ImportEvent::Importing { remote_id } if remote_id == "a1")));
    assert!(events.iter().any(|event| matches!(event, ImportEvent::Done { remote_id, main_doc, .. } if remote_id == "a1" && main_doc.as_deref() == Some("thesis/main.tex"))));
    assert_eq!(
        import::imported_projects(&base).get("a1"),
        Some(&project_id)
    );
    let leftovers: Vec<_> = std::fs::read_dir(crate::paths::projects_root().unwrap())
        .unwrap()
        .flatten()
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with(".oleafly-online-import")
        })
        .collect();
    assert!(leftovers.is_empty());
    std::env::remove_var("OLEAFLY_DATA_DIR");
}

#[test]
fn importing_keeps_a_project_whose_files_all_sit_in_one_folder_as_it_is_online() {
    let _guard = crate::paths::data_dir_env_lock();
    let data = tempfile::tempdir().unwrap();
    std::env::set_var("OLEAFLY_DATA_DIR", data.path());
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .unwrap();
    let outcomes = runtime.block_on(async {
        let page = dashboard_page(&json!({ "totalSize": 1, "projects": [remote("a1", "Thesis")] }));
        let archive = zip_bytes(&[
            ("thesis/main.tex", "\\documentclass{book}\\begin{document}\\input{thesis/chapters/intro}\\end{document}"),
            ("thesis/chapters/intro.tex", "Hello."),
        ]);
        let project = json!({
            "compiler": "pdflatex",
            "rootDoc_id": "m",
            "rootFolder": [{ "_id": "root", "docs": [], "folders": [{ "_id": "t", "name": "thesis", "docs": [{ "_id": "m", "name": "main.tex" }], "folders": [{ "_id": "c", "name": "chapters", "docs": [{ "_id": "i", "name": "intro.tex" }] }] }] }]
        });
        let socket = socket_handler(project, Arc::new(Mutex::new(0)));
        let fixture = serve(Arc::new(move |request: &Request| {
            if let Some(reply) = socket(request) {
                return reply;
            }
            match request.path.as_str() {
                "/project" => Reply::ok(page.clone()),
                "/project/a1/download/zip" => Reply::ok(archive.clone()),
                _ => Reply::status(404),
            }
        }))
        .await;
        let base = fixture.base.clone();
        session::save(&base, &Session { cookie: "overleaf_session2=good".into(), user_id: "user-1".into(), email: "ada@uni.edu".into(), saved_by: None }).unwrap();
        import::import(&base, None, &["a1".to_string()], &|_| {}).await.unwrap()
    });
    let project_id = outcomes[0].project_id.clone().unwrap();
    let dir = crate::paths::projects_root().unwrap().join(&project_id);
    let meta: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(dir.join("project.json")).unwrap()).unwrap();
    assert_eq!(meta["main_doc"], "thesis/main.tex");
    assert!(dir.join("thesis/main.tex").is_file());
    assert!(dir.join("thesis/chapters/intro.tex").is_file());
    assert!(!dir.join("main.tex").exists());
    std::env::remove_var("OLEAFLY_DATA_DIR");
}

#[test]
fn listing_through_the_shim_still_says_signed_out_in_the_app_format() {
    let _guard = crate::paths::data_dir_env_lock();
    let data = tempfile::tempdir().unwrap();
    std::env::set_var("OLEAFLY_DATA_DIR", data.path());
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()
        .unwrap();
    runtime.block_on(async {
        let fixture = serve(Arc::new(|_: &Request| {
            Reply::status(302).header("Location", "/login")
        }))
        .await;
        let base = fixture.base.clone();
        let error = import::list(&base, None).await.err().unwrap();
        assert!(error.contains("\"overleaf.signed_out\""), "{error}");
        session::save(
            &base,
            &Session {
                cookie: "s=old".into(),
                user_id: "u".into(),
                email: String::new(),
                saved_by: None,
            },
        )
        .unwrap();
        let error = import::list(&base, None).await.err().unwrap();
        assert!(client::is_expired(&error), "{error}");
        assert!(session::load(&base, None).unwrap().is_none());
    });
    std::env::remove_var("OLEAFLY_DATA_DIR");
}


fn app_cookie(
    name: &str,
    value: &str,
    domain: Option<&str>,
    path: Option<&str>,
    secure: bool,
) -> super::AppCookie {
    (
        name.into(),
        value.into(),
        domain.map(str::to_string),
        path.map(str::to_string),
        secure,
    )
}

#[test]
fn app_cookie_header_keeps_only_cookies_for_the_service_host() {
    let cookies = vec![
        app_cookie("session2", "abc", Some(".latex.example"), Some("/"), true),
        app_cookie("other", "x", Some("evil-latex.example"), Some("/"), false),
        app_cookie(
            "scoped",
            "y",
            Some("www.latex.example"),
            Some("/admin"),
            false,
        ),
    ];
    assert_eq!(
        super::app_cookie_header(&cookies, "https://www.latex.example").unwrap(),
        "session2=abc"
    );
}

#[test]
fn app_cookie_header_refuses_when_nothing_matches() {
    let error = super::app_cookie_header(&[], "https://www.latex.example").unwrap_err();
    assert!(
        error.contains("\"code\":\"overleaf.browser_sign_in_missing\""),
        "{error}"
    );
    assert!(error.contains("www.latex.example"), "{error}");
}

#[test]
fn secure_cookies_never_go_to_plain_http() {
    let cookies = vec![app_cookie("s", "v", Some("127.0.0.1"), None, true)];
    assert!(super::app_cookie_header(&cookies, "http://192.168.1.5:8080").is_err());
    let local = vec![app_cookie("s", "v", Some("192.168.1.5"), None, true)];
    assert!(super::app_cookie_header(&local, "http://192.168.1.5:8080").is_err());
}

#[test]
fn a_missing_cookie_error_never_carries_cookie_values() {
    let cookies = vec![app_cookie(
        "session2",
        "secret-cookie-value",
        Some("elsewhere.example"),
        Some("/"),
        true,
    )];
    let error = super::app_cookie_header(&cookies, "https://www.latex.example").unwrap_err();
    assert!(!error.contains("secret-cookie-value"), "{error}");
}

#[test]
fn a_linked_project_uses_the_git_token_of_its_own_account() {
    let _guard = crate::paths::data_dir_env_lock();
    let data = tempfile::tempdir().unwrap();
    std::env::set_var("OLEAFLY_DATA_DIR", data.path());
    let base = "https://www.overleaf.com";
    let project_id = crate::project::create_blank_project("Linked".into()).unwrap();
    let mut meta = crate::project::read_meta(&project_id).unwrap();
    meta.extra.insert(
        "importedFrom".to_string(),
        json!({ "service": "overleaf", "server": base, "projectId": "a1", "userId": "u-bea" }),
    );
    crate::project::write_meta(&project_id, &meta).unwrap();
    session::save_git_token(base, Some("u-ada"), "olp_ada_12345").unwrap();
    assert!(!super::sync_status(&project_id).unwrap().token_saved);
    session::save_git_token(base, Some("u-bea"), "olp_bea_12345").unwrap();
    assert!(super::sync_status(&project_id).unwrap().token_saved);
    assert_eq!(
        super::required_token(base, Some("u-bea")).unwrap(),
        "olp_bea_12345"
    );
    session::forget_git_token(base, Some("u-bea")).unwrap();
    assert!(!super::sync_status(&project_id).unwrap().token_saved);
    let link = super::overleaf_link_of(&project_id).unwrap().unwrap();
    assert_eq!(link.user_id.as_deref(), Some("u-bea"));
    std::env::remove_var("OLEAFLY_DATA_DIR");
}

#[test]
fn signing_in_for_rest_uses_the_chosen_account_and_forgets_only_it_on_expiry() {
    let _guard = crate::paths::data_dir_env_lock();
    let data = tempfile::tempdir().unwrap();
    std::env::set_var("OLEAFLY_DATA_DIR", data.path());
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()
        .unwrap();
    runtime.block_on(async {
        let page = dashboard_page(&json!({ "projects": [] }));
        let fixture = serve(Arc::new(move |request: &Request| {
            let cookie = request.headers.get("cookie").cloned().unwrap_or_default();
            if cookie.contains("bea=1") {
                Reply::ok(page.clone()).header("Set-Cookie", "bea=2; Path=/")
            } else {
                Reply::status(302).header("Location", "/login")
            }
        }))
        .await;
        let base = fixture.base.clone();
        let account = |cookie: &str, user: &str| Session {
            cookie: cookie.into(),
            user_id: user.into(),
            email: format!("{user}@uni.edu"),
            saved_by: None,
        };
        session::save(&base, &account("bea=1", "u-bea")).unwrap();
        session::save(&base, &account("ada=1", "u-ada")).unwrap();
        let signed = session::signed_in(&base, Some("u-bea")).await.unwrap();
        assert_eq!(signed.session.user_id, "u-bea");
        assert_eq!(signed.session.cookie, "bea=2");
        assert_eq!(signed.csrf, "csrf-123");
        assert_eq!(
            session::load(&base, Some("u-bea")).unwrap().unwrap().cookie,
            "bea=2"
        );
        let error = session::signed_in(&base, None).await.err().unwrap();
        assert!(client::is_expired(&error), "{error}");
        assert!(session::load(&base, Some("u-ada")).unwrap().is_none());
        assert_eq!(
            session::load(&base, None).unwrap().unwrap().user_id,
            "u-bea"
        );
        let missing = session::signed_in(&base, Some("u-ada"))
            .await
            .err()
            .unwrap();
        assert!(missing.contains("\"overleaf.signed_out\""), "{missing}");
    });
    std::env::remove_var("OLEAFLY_DATA_DIR");
}

#[test]
fn a_crash_leftover_import_download_is_swept_at_startup() {
    let _guard = crate::paths::data_dir_env_lock();
    let data = tempfile::tempdir().unwrap();
    std::env::set_var("OLEAFLY_DATA_DIR", data.path());
    let root = crate::paths::projects_root().unwrap();
    std::fs::create_dir_all(&root).unwrap();
    let old = root.join(format!("{}-1-0", import::IMPORT_STAGING));
    let fresh = root.join(format!("{}-1-1", import::IMPORT_STAGING));
    std::fs::write(&old, b"PK").unwrap();
    std::fs::write(&fresh, b"PK").unwrap();
    std::fs::File::options()
        .write(true)
        .open(&old)
        .unwrap()
        .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(2 * 60 * 60))
        .unwrap();
    super::sweep_import_staging();
    assert!(!old.exists());
    assert!(fresh.exists());
    std::env::remove_var("OLEAFLY_DATA_DIR");
}
