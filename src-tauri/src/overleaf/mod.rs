pub(crate) mod client;
pub(crate) mod create;
mod errors;
mod html;
mod import;
pub(crate) mod links;
mod session;
mod settings;
mod signin;
pub(crate) mod template;

#[cfg(test)]
mod tests;

use oleafly_online::projects::ImportedFrom;
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Runtime};

pub(crate) use import::sweep_import_staging;
pub use import::{ImportEvent, ImportOutcome, OpenedLive, RemoteProject};
pub(crate) use oleafly_online::projects::OverleafLink;
pub(crate) use signin::sweep_browser_profiles;
pub(crate) use signin::LABEL_PREFIX as SIGN_IN_LABEL_PREFIX;

use std::collections::BTreeMap;

use crate::app_error::AppError;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OverleafStatus {
    pub server: String,
    pub signed_in: bool,
    pub email: Option<String>,
    pub user_id: Option<String>,
    pub accounts: Vec<OverleafAccount>,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OverleafAccount {
    pub user_id: String,
    pub email: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OverleafSignIn {
    pub server: String,
    pub user_id: String,
    pub email: Option<String>,
    pub current: bool,
    pub signed_in_at: Option<i64>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OverleafProjects {
    pub status: OverleafStatus,
    pub projects: Vec<RemoteProject>,
    pub invites: Vec<oleafly_online::client::ProjectInvite>,
}

fn email_of(session: &session::Session) -> Option<String> {
    known_email(&session.email)
}

fn known_email(email: &str) -> Option<String> {
    Some(email.to_owned()).filter(|email| !email.is_empty())
}

fn status_for(base: &str, accounts: &[session::Session]) -> OverleafStatus {
    let current = accounts.first();
    OverleafStatus {
        server: base.to_string(),
        signed_in: current.is_some(),
        email: current.and_then(email_of),
        user_id: current.map(|session| session.user_id.clone()),
        accounts: accounts
            .iter()
            .map(|session| OverleafAccount {
                user_id: session.user_id.clone(),
                email: email_of(session),
            })
            .collect(),
    }
}

async fn stored_status(base: &str) -> Result<OverleafStatus, String> {
    let base = base.to_owned();
    blocking(move || Ok(status_for(&base, &session::accounts(&base)?))).await
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}

async fn keep_session(base: String, signed_in: session::Session) -> Result<OverleafStatus, String> {
    blocking(move || {
        session::save(&base, &signed_in)?;
        Ok(status_for(&base, &session::accounts(&base)?))
    })
    .await
}

#[tauri::command]
pub async fn overleaf_status(server: Option<String>) -> Result<OverleafStatus, String> {
    let base = session::normalize_server(server.as_deref())?;
    stored_status(&base).await
}

#[tauri::command]
pub async fn overleaf_sign_ins() -> Result<Vec<OverleafSignIn>, String> {
    blocking(|| {
        Ok(session::sign_ins()?
            .into_iter()
            .map(|sign_in| OverleafSignIn {
                email: known_email(&sign_in.email),
                server: sign_in.server,
                user_id: sign_in.user_id,
                current: sign_in.current,
                signed_in_at: sign_in.signed_in_at,
            })
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn overleaf_use_account(
    server: Option<String>,
    account: String,
) -> Result<OverleafStatus, String> {
    let base = session::normalize_server(server.as_deref())?;
    blocking(move || {
        if !session::use_account(&base, &account)? {
            return Err(AppError::new("overleaf.signed_out").into());
        }
        Ok(status_for(&base, &session::accounts(&base)?))
    })
    .await
}

#[tauri::command]
pub async fn overleaf_sign_in<R: Runtime>(
    app: AppHandle<R>,
    server: Option<String>,
    title: String,
) -> Result<OverleafStatus, String> {
    let base = session::normalize_server(server.as_deref())?;
    let signed_in = signin::sign_in_with_window(&app, &base, &title).await?;
    keep_session(base, signed_in).await
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SignInBrowser {
    pub key: String,
    pub name: String,
    pub product: String,
    pub packaging: Option<String>,
}

fn project_window_only<R: Runtime>(webview: &tauri::Webview<R>) -> Result<(), String> {
    if crate::project_windows::is_project_webview(webview) {
        Ok(())
    } else {
        Err(AppError::new("overleaf.sign_in_failed").into())
    }
}

#[tauri::command]
pub async fn overleaf_sign_in_browsers<R: Runtime>(
    webview: tauri::Webview<R>,
) -> Result<Vec<SignInBrowser>, String> {
    project_window_only(&webview)?;
    blocking(|| {
        Ok(signin::sign_in_browsers()
            .iter()
            .map(|browser| SignInBrowser {
                key: browser.key(),
                name: browser.name(),
                product: browser.id.name().to_string(),
                packaging: browser.packaging.label().map(str::to_string),
            })
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn overleaf_browser_icons<R: Runtime>(
    webview: tauri::Webview<R>,
) -> Result<BTreeMap<String, String>, String> {
    project_window_only(&webview)?;
    blocking(|| Ok(signin::browser_icons())).await
}

#[tauri::command]
pub async fn overleaf_sign_in_with_browser<R: Runtime>(
    webview: tauri::Webview<R>,
    server: Option<String>,
    browser: String,
) -> Result<OverleafStatus, String> {
    project_window_only(&webview)?;
    let base = session::normalize_server(server.as_deref())?;
    let chosen = blocking(move || {
        signin::sign_in_browsers()
            .into_iter()
            .find(|installed| installed.key() == browser)
            .ok_or_else(|| AppError::new("overleaf.browser_missing").into())
    })
    .await?;
    let signed_in = signin::sign_in_with_browser(&base, chosen).await?;
    keep_session(base, signed_in).await
}

pub(crate) type AppCookie = (String, String, Option<String>, Option<String>, bool);

const KEPT_SIGN_IN_ERRORS: &[&str] = &[
    "\"overleaf.unreachable\"",
    "\"overleaf.rate_limited\"",
    "\"overleaf.invalid_server\"",
];

/// Signs in to the online LaTeX service with the cookies the browser sign-in
/// copy put in the main webview's cookie store, without opening a window.
/// Async because reading cookies deadlocks in sync commands on Windows.
#[tauri::command]
pub async fn overleaf_sign_in_with_app_cookies<R: Runtime>(
    webview: tauri::Webview<R>,
    server: Option<String>,
) -> Result<OverleafStatus, String> {
    project_window_only(&webview)?;
    let base = session::normalize_server(server.as_deref())?;
    let stored = webview
        .cookies()
        .map_err(|_| String::from(AppError::new("overleaf.sign_in_failed")))?;
    let cookies: Vec<AppCookie> = stored
        .iter()
        .map(|cookie| {
            (
                cookie.name().to_string(),
                cookie.value().to_string(),
                cookie.domain().map(str::to_string),
                cookie.path().map(str::to_string),
                cookie.secure().unwrap_or(false),
            )
        })
        .collect();
    let header = app_cookie_header(&cookies, &base);
    if let Ok(url) = tauri::Url::parse(&base) {
        crate::browser_cookie_import::clear_site_cookies(&webview, &url);
    }
    let header = header?;
    let signed_in = signin::session_from_cookie(&base, header)
        .await
        .map_err(|error| {
            if KEPT_SIGN_IN_ERRORS.iter().any(|code| error.contains(code)) {
                error
            } else {
                String::from(AppError::new("overleaf.browser_sign_in_failed"))
            }
        })?;
    keep_session(base, signed_in).await
}

fn app_cookie_header(cookies: &[AppCookie], base: &str) -> Result<String, String> {
    let url = tauri::Url::parse(base).map_err(|_| {
        String::from(AppError::new("overleaf.invalid_server").param("server", base))
    })?;
    let header = session::cookie_header(
        cookies
            .iter()
            .filter(|(_, _, domain, path, secure)| {
                session::cookie_applies(domain.as_deref(), path.as_deref(), *secure, &url)
            })
            .map(|(name, value, _, _, _)| (name.clone(), value.clone())),
    );
    if header.is_empty() {
        let host = url.host_str().unwrap_or(base).to_string();
        return Err(AppError::new("overleaf.browser_sign_in_missing")
            .param("server", host)
            .into());
    }
    Ok(header)
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OverleafSignOut {
    #[serde(flatten)]
    pub status: OverleafStatus,
}

pub(crate) async fn sign_out_within(
    base: String,
    account: Option<String>,
) -> Result<OverleafSignOut, String> {
    let account = account.as_deref();
    let (forget_base, forget_account) = (base.clone(), account.map(str::to_owned));
    blocking(move || session::forget(&forget_base, forget_account.as_deref())).await?;
    Ok(OverleafSignOut {
        status: stored_status(&base).await?,
    })
}

#[tauri::command]
pub async fn overleaf_sign_out(
    server: Option<String>,
    account: Option<String>,
    keep_local_copy: Option<bool>,
) -> Result<OverleafSignOut, String> {
    let base = session::normalize_server(server.as_deref())?;
    let _ = keep_local_copy;
    sign_out_within(base, account).await
}

#[tauri::command]
pub async fn overleaf_list_projects(
    server: Option<String>,
    account: Option<String>,
) -> Result<OverleafProjects, String> {
    let base = session::normalize_server(server.as_deref())?;
    let listing = import::list(&base, account.as_deref()).await?;
    Ok(OverleafProjects {
        status: stored_status(&base).await?,
        projects: listing.projects,
        invites: listing.invites,
    })
}

#[tauri::command]
pub async fn overleaf_import_projects<R: Runtime>(
    app: AppHandle<R>,
    server: Option<String>,
    account: Option<String>,
    ids: Vec<String>,
    on_event: Channel<ImportEvent>,
) -> Result<Vec<ImportOutcome>, String> {
    let base = session::normalize_server(server.as_deref())?;
    let emit = move |event: ImportEvent| {
        let _ = on_event.send(event);
    };
    let outcomes = import::import(&base, account.as_deref(), &ids, &emit).await?;
    for project_id in outcomes
        .iter()
        .filter_map(|outcome| outcome.project_id.as_deref())
    {
        crate::project::record_tex_spec_for_new_project(&app, project_id);
    }
    Ok(outcomes)
}

#[tauri::command]
pub async fn overleaf_open_live<R: Runtime>(
    app: AppHandle<R>,
    server: Option<String>,
    account: Option<String>,
    remote_id: String,
) -> Result<OpenedLive, String> {
    let base = session::normalize_server(server.as_deref())?;
    let opened = import::open_live(&base, account.as_deref(), &remote_id).await?;
    if !opened.reused {
        crate::project::record_tex_spec_for_new_project(&app, &opened.project_id);
    }
    Ok(opened)
}

fn imported_from(project_id: &str) -> Option<ImportedFrom> {
    let meta = crate::project::read_meta(project_id).ok()?;
    oleafly_online::projects::imported_from(meta.extra.get("importedFrom")?)
}

pub(crate) fn overleaf_link_of(project_id: &str) -> Result<Option<OverleafLink>, String> {
    Ok(oleafly_online::projects::live_link(
        None,
        imported_from(project_id),
    ))
}

