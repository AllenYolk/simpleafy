use std::path::{Path, PathBuf};
use std::time::Duration;

use oleafly_core::process_probe::{probe_output, PROBE_TIMEOUT};
use oleafly_core::{DoctorCheck, DoctorReport, DoctorStatus, Engine};
use serde_json::{json, Value};

use super::common::{
    appimage_engines_note, assignments, engine_install_hint, listed, on_off, tectonic_fallback,
};
use super::CommandModule;
use crate::contract::{CliError, Context, Exit, Outcome};
use crate::engine::{
    build_tools, open_project, OpenedProject, ProjectOrigin,
};
use crate::human::{status_label, CheckStatus};
use crate::native::{rejected_override_message, BuildTools, Discovery};
use crate::version::{engine_reports, ToolReport, VERSION_LINE};

const MCP_PING: Duration = Duration::from_secs(1);

#[derive(Debug, clap::Subcommand)]
pub enum Commands {
    /// Check this computer's setup, and the project's when there is one
    Doctor,
}

impl CommandModule for Commands {
    fn name(&self) -> &'static str {
        "doctor"
    }

    async fn run(self, ctx: &Context) -> Result<Outcome, CliError> {
        run_doctor(ctx).await
    }
}

fn check(name: &str, status: DoctorStatus, message: impl Into<String>) -> DoctorCheck {
    DoctorCheck {
        name: name.to_string(),
        status,
        message: message.into(),
    }
}

fn project_scope(ctx: &Context) -> Result<Option<OpenedProject>, CliError> {
    match open_project(ctx.project(), None, None) {
        Ok(opened) => Ok(Some(opened)),
        Err(error)
            if !ctx.project_explicit()
                && matches!(
                    error.code.as_ref(),
                    "project.not_initialized" | "project.invalid_input"
                ) =>
        {
            Ok(None)
        }
        Err(error) => Err(error),
    }
}

async fn run_doctor(ctx: &Context) -> Result<Outcome, CliError> {
    let project = project_scope(ctx)?;
    let root = match &project {
        Some(opened) => opened.workspace.root().to_path_buf(),
        None => std::env::current_dir().unwrap_or_default(),
    };
    let (discovery, engine, tools, reports, mut report) = {
        let project = project.clone();
        let root = root.clone();
        tokio::task::spawn_blocking(move || {
            let discovery = Discovery::from_env(&root);
            let engine = project
                .as_ref()
                .and_then(|opened| opened.workspace.manifest().engine().ok());
            let mut tools = build_tools(&discovery);
            tools.resolve_pandoc(&discovery);
            let reports = engine_reports(&tools);
            let report = match &project {
                Some(opened) => project_checks(opened, &tools),
                None => DoctorReport {
                    ok: true,
                    checks: Vec::new(),
                },
            };
            (discovery, engine, tools, reports, report)
        })
        .await
        .map_err(|_| CliError::internal("The checks stopped before they finished."))?
    };
    report
        .checks
        .extend(global_checks(ctx, &discovery, &tools, &reports, engine, &root).await);
    report.ok = report
        .checks
        .iter()
        .all(|check| check.status != DoctorStatus::Fail);

    let mut fields = json!({
        "scope": if project.is_some() { "project" } else { "global" },
        "report": report,
    });
    if !ctx.json() {
        print_doctor(&report);
    }
    Ok(if report.ok {
        Outcome::success(fields)
    } else {
        Outcome::failure(Exit::Environment, fields)
    })
}

fn project_checks(
    opened: &OpenedProject,
    tools: &BuildTools,
) -> DoctorReport {
    let workspace = &opened.workspace;
    let mut report = workspace.doctor();
    match &opened.origin {
        ProjectOrigin::Detected => {
            if let Some(check) = report
                .checks
                .iter_mut()
                .find(|check| check.name == "manifest")
            {
                check.status = DoctorStatus::Warning;
                check.message = format!(
                    "No Oleafly project.json here, so these checks use {}",
                    workspace.manifest().main_doc
                );
            }
        }
        ProjectOrigin::Linked { .. } => {
            if let Some(check) = report
                .checks
                .iter_mut()
                .find(|check| check.name == "manifest")
            {
                if check.status != DoctorStatus::Pass {
                    check.status = DoctorStatus::Pass;
                    check.message = format!(
                        "The Oleafly app opened this folder; it builds {}",
                        workspace.manifest().main_doc
                    );
                }
            }
            report.checks.push(check(
                "build_directory",
                DoctorStatus::Pass,
                format!(
                    "Builds go to the app's folder {}",
                    workspace.build_dir_path().display()
                ),
            ));
        }
        ProjectOrigin::Manifest => {}
    }
    let Ok(engine) = workspace.manifest().engine() else {
        return report;
    };
    for (name, path) in tools.required_for_engine(engine) {
        let rejected = tools.rejected_override(name);
        if let (None, Some(message)) = (
            path,
            tools.pandoc_too_old_message().filter(|_| name == "pandoc"),
        ) {
            report.checks.push(check(
                &format!("compiler_{name}"),
                DoctorStatus::Fail,
                message,
            ));
            continue;
        }
        report.checks.push(match (path, rejected) {
            (Some(path), Some((variable, rejected))) => check(
                &format!("compiler_{name}"),
                DoctorStatus::Warning,
                format!(
                    "Using {}. {}",
                    path.display(),
                    rejected_override_message(variable, rejected)
                ),
            ),
            (Some(path), None) => check(
                &format!("compiler_{name}"),
                DoctorStatus::Pass,
                path.display().to_string(),
            ),
            (None, Some((variable, rejected))) => check(
                &format!("compiler_{name}"),
                DoctorStatus::Fail,
                rejected_override_message(variable, rejected),
            ),
            (None, None) => check(
                &format!("compiler_{name}"),
                DoctorStatus::Fail,
                match engine_install_hint(
                    name,
                    tools,
                    Some(tectonic_fallback(&opened.origin, false)),
                ) {
                    Some(hint) => format!("{name} was not found. {hint}"),
                    None => format!("{name} was not found"),
                },
            ),
        });
    }
    report
}

fn engine_check(
    name: &'static str,
    report: Option<&ToolReport>,
    tools: &BuildTools,
    engine: Option<Engine>,
) -> DoctorCheck {
    let check_name = format!("engine_{name}");
    if let Some(report) = report {
        let version = report.version.as_deref().unwrap_or("unknown version");
        return check(
            &check_name,
            DoctorStatus::Pass,
            format!("{version} at {} ({})", report.path.display(), report.source),
        );
    }
    if name == "pandoc" {
        if let Some(message) = tools.pandoc_too_old_message() {
            let status = DoctorStatus::Warning;
            return check(&check_name, status, message);
        }
    }
    let message = match engine_install_hint(name, tools, None) {
        Some(hint) => format!("{name} wasn't found. {hint}"),
        None => format!("{name} wasn't found."),
    };
    check(&check_name, DoctorStatus::Warning, message)
}

fn oleafly_on_path() -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    let name = crate::native::executable_name("oleafly");
    std::env::split_paths(&path)
        .filter(|folder| folder.is_absolute())
        .map(|folder| folder.join(&name))
        .find(|candidate| candidate.is_file())
}

fn cli_check(data_root: Option<&Path>) -> DoctorCheck {
    let own = crate::app_paths::own_executable();
    let own_text = own.as_deref().map_or_else(
        || "an unknown path".to_string(),
        |path| path.display().to_string(),
    );
    let shim = data_root.map(|root| {
        root.join("cli")
            .join("bin")
            .join(crate::native::executable_name("oleafly"))
    });
    match oleafly_on_path() {
        None => check(
            "cli",
            DoctorStatus::Pass,
            format!("oleafly {VERSION_LINE} at {own_text}. `oleafly` isn't on your PATH."),
        ),
        Some(found) => {
            let resolved = found.canonicalize().unwrap_or_else(|_| found.clone());
            let same = own.as_deref() == Some(resolved.as_path())
                || shim.as_deref().is_some_and(|shim| shim == found)
                || crate::launcher::is_this_command(&found, own.as_deref());
            if same {
                check(
                    "cli",
                    DoctorStatus::Pass,
                    format!("oleafly {VERSION_LINE} at {own_text}, the one on your PATH."),
                )
            } else {
                check(
                    "cli",
                    DoctorStatus::Warning,
                    format!(
                        "oleafly {VERSION_LINE} at {own_text}, but `oleafly` on your PATH is {}.",
                        found.display()
                    ),
                )
            }
        }
    }
}

fn data_root_check(data_root: Option<&Path>) -> DoctorCheck {
    let Some(root) = data_root else {
        return check(
            "data_root",
            DoctorStatus::Warning,
            "Oleafly couldn't find your home folder.",
        );
    };
    if !root.is_dir() {
        return check(
            "data_root",
            DoctorStatus::Warning,
            format!("Oleafly's data folder {} doesn't exist yet. The app creates it the first time it runs.", root.display()),
        );
    }
    let probe = root.join(format!(".oleafly-doctor-{}", std::process::id()));
    let writable = std::fs::write(&probe, b"").is_ok();
    let _ = std::fs::remove_file(&probe);
    if writable {
        check("data_root", DoctorStatus::Pass, root.display().to_string())
    } else {
        check(
            "data_root",
            DoctorStatus::Warning,
            format!("Oleafly can't write to its data folder {}.", root.display()),
        )
    }
}

fn git_check() -> DoctorCheck {
    match probe_output(Path::new("git"), &["--version"], PROBE_TIMEOUT, 4096) {
        Some(output) if output.success => check(
            "git",
            DoctorStatus::Pass,
            String::from_utf8_lossy(&output.stdout).trim().to_string(),
        ),
        _ => check(
            "git",
            DoctorStatus::Warning,
            "git wasn't found. Git sync and `oleafly context` need it.",
        ),
    }
}

async fn mcp_server_check(data_root: Option<&Path>) -> DoctorCheck {
    let Some(target) = data_root.and_then(crate::mcp::bridge::discover) else {
        return check("mcp_server", DoctorStatus::Pass, "off");
    };
    if crate::mcp::bridge::ping(&target, MCP_PING).await {
        check(
            "mcp_server",
            DoctorStatus::Pass,
            format!("running at {}", target.url),
        )
    } else {
        check(
            "mcp_server",
            DoctorStatus::Warning,
            format!(
                "The Oleafly app's MCP server didn't answer at {}. Is the app open?",
                target.url
            ),
        )
    }
}

fn mcp_clients_check(root: &Path) -> DoctorCheck {
    let env = crate::mcp::clients::ClientEnv::from_env();
    let configured = crate::mcp::clients::configured_clients(&env, Some(root));
    if configured.is_empty() {
        return check(
            "mcp_clients",
            DoctorStatus::Pass,
            "No AI client lists oleafly yet. Run `oleafly mcp config --client <name>` to add it.",
        );
    }
    let names: Vec<String> = configured
        .iter()
        .map(|(client, scope, _)| format!("{} ({})", client.label(), scope.label()))
        .collect();
    check(
        "mcp_clients",
        DoctorStatus::Pass,
        format!("oleafly is set up in {}", names.join(", ")),
    )
}

fn tinytex_check(tinytex: Option<&Path>, latexmk_found: bool) -> DoctorCheck {
    match (tinytex, latexmk_found) {
        (Some(folder), _) => check(
            "tinytex",
            DoctorStatus::Pass,
            format!("Oleafly's TinyTeX is at {}", folder.display()),
        ),
        (None, true) => check(
            "tinytex",
            DoctorStatus::Pass,
            "Oleafly's TinyTeX isn't installed; latexmk projects use your TeX distribution.",
        ),
        (None, false) => check(
            "tinytex",
            DoctorStatus::Warning,
            "Oleafly's TinyTeX isn't installed, and no other TeX distribution was found, so latexmk projects can't build.",
        ),
    }
}

async fn global_checks(
    ctx: &Context,
    discovery: &Discovery,
    tools: &BuildTools,
    reports: &std::collections::BTreeMap<&'static str, Option<ToolReport>>,
    engine: Option<Engine>,
    root: &Path,
) -> Vec<DoctorCheck> {
    let data_root = ctx.data_root().or(discovery.data_root.as_deref());
    let mut checks = vec![cli_check(data_root)];
    checks.push(match &discovery.app {
        Some(app) => check(
            "app",
            DoctorStatus::Pass,
            app.executable.display().to_string(),
        ),
        None => check(
            "app",
            DoctorStatus::Warning,
            "The Oleafly app wasn't found. Builds still work with the engines on this computer.",
        ),
    });
    checks.push(data_root_check(data_root));
    for name in ["tectonic", "latexmk", "pandoc"] {
        checks.push(engine_check(
            name,
            reports.get(name).and_then(Option::as_ref),
            tools,
            engine,
        ));
    }
    let tinytex = oleafly_core::tex_distro::TexSearch {
        data_root: data_root.map(Path::to_path_buf),
        ..oleafly_core::tex_distro::TexSearch::from_env()
    }
    .refusing_foreign_parent(oleafly_secrets::fsperm::owned_by_current_user)
    .managed_tinytex_root()
    .filter(|folder| folder.is_dir());
    checks.push(tinytex_check(tinytex.as_deref(), tools.latexmk.is_some()));
    checks.push(
        tokio::task::spawn_blocking(git_check)
            .await
            .unwrap_or_else(|_| check("git", DoctorStatus::Warning, "Git couldn't be checked.")),
    );
    checks.push(mcp_server_check(data_root).await);
    checks.push(mcp_clients_check(root));
    if cfg!(not(any(target_os = "macos", windows))) {
        if let Some(appimage) = crate::app_paths::recorded_appimage() {
            if tools.tectonic.is_none() {
                checks.push(check(
                    "appimage",
                    DoctorStatus::Warning,
                    appimage_engines_note(&appimage),
                ));
            }
        }
    }
    checks.extend(command_line_tool_check());
    checks
}

#[cfg(windows)]
fn command_line_tool_check() -> Option<DoctorCheck> {
    use crate::install::windows;
    let local_app_data = std::env::var_os("LOCALAPPDATA").filter(|value| !value.is_empty())?;
    let user_path = windows::RegistryUserPath;
    let env = windows::InstallEnv {
        local_app_data: std::path::PathBuf::from(local_app_data),
        data_root: crate::app_paths::data_root()?,
        bundled: None,
        user_path: &user_path,
        expand: &windows::expand_variables,
    };
    let status = windows::status(&env);
    Some(if status.on_path {
        check(
            "command_line_tool",
            DoctorStatus::Pass,
            format!("{} is on your PATH", status.directory.unwrap_or_default()),
        )
    } else {
        check(
            "command_line_tool",
            DoctorStatus::Warning,
            "`oleafly` isn't on your PATH. Turn on the terminal command in Oleafly's Settings › General.",
        )
    })
}

#[cfg(not(windows))]
fn command_line_tool_check() -> Option<DoctorCheck> {
    None
}

fn status_of(status: DoctorStatus) -> CheckStatus {
    match status {
        DoctorStatus::Pass => CheckStatus::Pass,
        DoctorStatus::Warning => CheckStatus::Warning,
        DoctorStatus::Fail => CheckStatus::Fail,
    }
}

fn print_doctor(report: &DoctorReport) {
    use crate::human::{out_line, plain};
    for check in &report.checks {
        out_line(&format!(
            "{} {}: {}",
            status_label(status_of(check.status)),
            check.name,
            plain(&check.message)
        ));
    }
}

pub(crate) async fn doctor_value(ctx: &Context) -> Result<Value, CliError> {
    match run_doctor(ctx).await {
        Ok(outcome) => Ok(Value::Object(outcome.fields)),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;


    #[test]
    fn the_tinytex_row_warns_only_when_no_tex_was_found() {
        let found = tinytex_check(None, true);
        assert_eq!(found.status, DoctorStatus::Pass);
        assert!(found.message.contains("use your TeX distribution"));
        let none = tinytex_check(None, false);
        assert_eq!(none.status, DoctorStatus::Warning);
        assert!(none.message.contains("no other TeX distribution"));
        let installed = tinytex_check(Some(Path::new("/data/tinytex")), false);
        assert_eq!(installed.status, DoctorStatus::Pass);
    }

    #[test]
    fn a_missing_latexmk_row_points_at_a_tex_install() {
        let tools = BuildTools::default();
        let missing = engine_check("latexmk", None, &tools, None);
        assert_eq!(missing.status, DoctorStatus::Warning);
        assert!(missing.message.contains("https://www.tug.org/texlive/"));
        assert!(
            !missing.message.contains("config set"),
            "{}",
            missing.message
        );
    }

    #[test]
    fn a_missing_engine_is_a_warning_outside_projects() {
        let tools = BuildTools::default();
        let missing = engine_check("tectonic", None, &tools, None);
        assert_eq!(missing.status, DoctorStatus::Warning);
        assert!(missing.message.contains("https://"));
    }
}
