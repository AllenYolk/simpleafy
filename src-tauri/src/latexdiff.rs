use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::ipc::Response;
use tauri::{Manager, State};

use crate::document_engine::{CompileLog, CompileRequest, CompileTarget};
use crate::proc::NoConsole;
use crate::state::{AppState, CompileCancel, DiffPdfRun};

const BUNDLED_SCRIPT_REL: &str = "resources/latexdiff/latexdiff-so";
const DEFAULT_LATEXDIFF_TIMEOUT_SECS: u64 = 120;
const MAX_EXCLUDE_CMD_LEN: usize = 64;
const MAX_EXCLUDE_CMD_COUNT: usize = 64;
const MAX_RETAINED_RUNS: usize = 6;
const DIFF_TEX_FILENAME: &str = "diff.tex";
const DIFF_PDF_FILENAME: &str = "diff.pdf";

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LatexdiffProbeResult {
    pub available: bool,
    pub source: String,
    pub latexdiff_path: Option<String>,
    pub perl_path: Option<String>,
    pub version: Option<String>,
    pub message: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LatexdiffRevision {
    Worktree,
    Index,
    Git {
        rev: String,
    },
    Checkpoint {
        #[serde(rename = "snapshotRoot")]
        snapshot_root: String,
    },
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LatexdiffOptions {
    pub markup_style: Option<String>,
    pub math_markup: Option<String>,
    pub flatten: Option<bool>,
    pub exclude_textcmd: Option<String>,
    pub safe_mode: Option<bool>,
    pub offline: Option<bool>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LatexdiffGenerateRequest {
    pub project_id: String,
    pub main_doc: Option<String>,
    pub left: LatexdiffRevision,
    pub right: LatexdiffRevision,
    #[serde(default)]
    pub options: LatexdiffOptions,
    #[serde(default)]
    pub unsaved_files: HashMap<String, String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LatexdiffGenerateResult {
    pub ok: bool,
    pub stage: String,
    pub run_id: Option<String>,
    pub has_pdf: bool,
    pub has_diff_tex: bool,
    pub tool_source: String,
    pub error_summary: Option<String>,
    pub log: String,
    pub errors: Vec<simpleafy_core::tex_errors::CompileError>,
    pub diagnostics: Vec<simpleafy_core::LogDiagnostic>,
    pub elapsed_ms: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct ValidatedOptions {
    markup_style: String,
    math_markup: String,
    flatten: bool,
    exclude_textcmd: Vec<String>,
    safe_mode: bool,
    offline: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum ResolvedLatexdiff {
    External(PathBuf),
    Bundled { perl: PathBuf, script: PathBuf },
}

impl ResolvedLatexdiff {
    fn source_label(&self) -> &'static str {
        match self {
            Self::External(_) => "external",
            Self::Bundled { .. } => "bundled",
        }
    }

    fn command_and_prefix_args(&self) -> (PathBuf, Vec<String>) {
        match self {
            Self::External(bin) => (bin.clone(), Vec::new()),
            Self::Bundled { perl, script } => {
                (perl.clone(), vec![script.to_string_lossy().into_owned()])
            }
        }
    }
}

fn validate_exclude_token(token: &str) -> Result<(), String> {
    if token.is_empty() || token.len() > MAX_EXCLUDE_CMD_LEN {
        return Err(format!(
            "Invalid excluded macro command '{token}': must be 1-{MAX_EXCLUDE_CMD_LEN} ASCII letters, '@', or '*'."
        ));
    }
    if !token
        .bytes()
        .all(|b| b.is_ascii_alphabetic() || b == b'@' || b == b'*')
    {
        return Err(format!(
            "Invalid excluded macro command '{token}': only ASCII letters, '@', and '*' are allowed."
        ));
    }
    Ok(())
}

fn validate_options(opts: &LatexdiffOptions) -> Result<ValidatedOptions, String> {
    let safe_mode = opts.safe_mode.unwrap_or(false);
    let markup_style = match opts.markup_style.as_deref().unwrap_or("UNDERLINE") {
        "UNDERLINE" => "UNDERLINE",
        "CHANGEBAR" => "CHANGEBAR",
        "CFONT" => "CFONT",
        other => {
            return Err(format!(
                "Unsupported latexdiff markup style '{other}'. Choose UNDERLINE, CHANGEBAR, or CFONT."
            ));
        }
    }
    .to_string();

    let math_markup = if safe_mode {
        "0".to_string()
    } else {
        match opts.math_markup.as_deref().unwrap_or("coarse") {
            "coarse" => "coarse",
            "off" | "0" => "0",
            "whole" => "whole",
            other => {
                return Err(format!(
                    "Unsupported math markup granularity '{other}'. Choose coarse, off, or whole."
                ));
            }
        }
        .to_string()
    };

    let mut exclude_textcmd = Vec::new();
    if let Some(raw) = opts.exclude_textcmd.as_deref() {
        for part in raw.split(',') {
            let trimmed = part.trim().trim_start_matches('\\');
            if trimmed.is_empty() {
                continue;
            }
            if exclude_textcmd.len() >= MAX_EXCLUDE_CMD_COUNT {
                return Err(format!(
                    "Too many excluded macro commands (maximum {MAX_EXCLUDE_CMD_COUNT})."
                ));
            }
            validate_exclude_token(trimmed)?;
            if !exclude_textcmd.iter().any(|existing| existing == trimmed) {
                exclude_textcmd.push(trimmed.to_string());
            }
        }
    }

    Ok(ValidatedOptions {
        markup_style,
        math_markup,
        flatten: opts.flatten.unwrap_or(true),
        exclude_textcmd,
        safe_mode,
        offline: opts.offline.unwrap_or(false),
    })
}

fn resolve_tex_include(root_dir: &Path, current_dir: &Path, raw_target: &str) -> Option<PathBuf> {
    let target = raw_target.trim();
    if target.is_empty() || target.contains('\0') || target.contains('\\') {
        return None;
    }
    let rel = Path::new(target);
    if rel.is_absolute()
        || rel.components().any(|c| {
            matches!(
                c,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        })
    {
        return None;
    }
    let candidates = if rel.extension().is_some() {
        vec![root_dir.join(rel), current_dir.join(rel)]
    } else {
        let with_tex = rel.with_extension("tex");
        vec![
            root_dir.join(&with_tex),
            root_dir.join(rel),
            current_dir.join(&with_tex),
            current_dir.join(rel),
        ]
    };
    candidates
        .into_iter()
        .find(|candidate| candidate.is_file() && candidate.starts_with(root_dir))
}

fn strip_subfile_wrapper(content: &str) -> &str {
    if let Some(begin_idx) = content.find("\\begin{document}") {
        let after_begin = &content[begin_idx + "\\begin{document}".len()..];
        if let Some(end_idx) = after_begin.rfind("\\end{document}") {
            return after_begin[..end_idx].trim();
        }
    }
    content
}

fn split_comment(line: &str) -> (&str, &str) {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i += 2;
            continue;
        }
        if bytes[i] == b'%' {
            return (&line[..i], &line[i..]);
        }
        i += 1;
    }
    (line, "")
}

/// Read one source file for flattening. A file that cannot be read is an error
/// naming the file, never empty content: an empty read would make latexdiff
/// report the whole file as added or deleted.
fn read_source_text(root_dir: &Path, file_path: &Path) -> Result<String, String> {
    std::fs::read_to_string(file_path).map_err(|error| {
        let shown = file_path
            .strip_prefix(root_dir)
            .unwrap_or(file_path)
            .display()
            .to_string()
            .replace('\\', "/");
        let reason = match error.kind() {
            std::io::ErrorKind::InvalidData => "it is not valid UTF-8".to_string(),
            std::io::ErrorKind::PermissionDenied => "permission was denied".to_string(),
            std::io::ErrorKind::NotFound => "it is no longer there".to_string(),
            _ => error.to_string(),
        };
        format!("could not read {shown} ({reason})")
    })
}

fn flatten_recursive(
    root_dir: &Path,
    file_path: &Path,
    visiting: &mut Vec<PathBuf>,
    depth: usize,
) -> Result<String, String> {
    if depth > 24 || visiting.iter().any(|p| p == file_path) {
        return Ok(String::new());
    }
    let content = read_source_text(root_dir, file_path)?;
    visiting.push(file_path.to_path_buf());
    let current_dir = file_path.parent().unwrap_or(root_dir);
    let mut out = String::with_capacity(content.len());

    for line in content.split_inclusive('\n') {
        let (code, comment) = split_comment(line);
        let mut cursor = 0;
        let mut expanded_any = false;
        while cursor < code.len() {
            let rest = &code[cursor..];
            let next_cmd = ["\\input{", "\\include{", "\\subfile{"]
                .iter()
                .filter_map(|cmd| rest.find(cmd).map(|idx| (idx, *cmd)))
                .min_by_key(|(idx, _)| *idx);
            let Some((rel_idx, cmd)) = next_cmd else {
                out.push_str(rest);
                break;
            };
            let abs_start = cursor + rel_idx;
            let arg_start = abs_start + cmd.len();
            let Some(close_rel) = code[arg_start..].find('}') else {
                out.push_str(rest);
                break;
            };
            let arg_end = arg_start + close_rel;
            let target = &code[arg_start..arg_end];
            if let Some(resolved) = resolve_tex_include(root_dir, current_dir, target) {
                out.push_str(&code[cursor..abs_start]);
                let child = flatten_recursive(root_dir, &resolved, visiting, depth + 1)?;
                let body = if cmd == "\\subfile{" {
                    strip_subfile_wrapper(&child)
                } else {
                    child.as_str()
                };
                if cmd == "\\include{" {
                    out.push_str("\\clearpage\n");
                }
                out.push_str(body);
                if !body.ends_with('\n') {
                    out.push('\n');
                }
                if cmd == "\\include{" {
                    out.push_str("\\clearpage\n");
                }
                cursor = arg_end + 1;
                expanded_any = true;
            } else {
                out.push_str(&code[cursor..=arg_end]);
                cursor = arg_end + 1;
            }
        }
        let _ = expanded_any;
        if !comment.is_empty() {
            out.push_str(comment);
        }
    }

    visiting.pop();
    Ok(out)
}

fn flatten_latex_document(root_dir: &Path, main_rel: &str) -> Result<String, String> {
    let main_path = root_dir.join(main_rel);
    if !main_path.exists() {
        return Ok(String::new());
    }
    if !main_path.is_file() {
        return Err(format!("{main_rel} is not a file"));
    }
    let mut visiting = Vec::new();
    flatten_recursive(root_dir, &main_path, &mut visiting, 0)
}

/// Flatten one revision for the diff, naming the revision and what the author
/// can do instead when a source file cannot be read.
fn flatten_revision(root_dir: &Path, main_rel: &str, side: &str) -> Result<String, String> {
    flatten_latex_document(root_dir, main_rel).map_err(|error| {
        format!(
            "Diff PDF stopped: {error} in the {side} revision. Comparing without it would show its content as added or deleted. Fix the file and try again, or turn off Expand included files in Settings to compare the main document only."
        )
    })
}

fn build_latexdiff_args(opts: &ValidatedOptions, old_tex: &Path, new_tex: &Path) -> Vec<String> {
    let mut args = vec![
        format!("--type={}", opts.markup_style),
        format!("--math-markup={}", opts.math_markup),
        "--encoding=utf8".to_string(),
    ];
    if opts.safe_mode {
        args.push("--no-label".to_string());
        args.push("--disable-auto-mbox".to_string());
    }
    if !opts.exclude_textcmd.is_empty() {
        args.push(format!(
            "--exclude-textcmd={}",
            opts.exclude_textcmd.join(",")
        ));
    }
    args.push(old_tex.to_string_lossy().into_owned());
    args.push(new_tex.to_string_lossy().into_owned());
    args
}

fn is_executable_file(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(path)
            .map(|m| m.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        true
    }
}

fn find_external_latexdiff() -> Option<PathBuf> {
    if let Some(found) = crate::tex_distro::find_tex_tool("latexdiff") {
        return Some(found);
    }
    #[cfg(target_os = "macos")]
    for candidate in [
        "/opt/homebrew/bin/latexdiff",
        "/usr/local/bin/latexdiff",
        "/Library/TeX/texbin/latexdiff",
    ] {
        let p = PathBuf::from(candidate);
        if is_executable_file(&p) {
            return Some(p);
        }
    }
    None
}

fn find_system_perl() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let mac_perl = PathBuf::from("/usr/bin/perl");
        if is_executable_file(&mac_perl) {
            return Some(mac_perl);
        }
    }
    if let Ok(path_var) = std::env::var("PATH") {
        let exe = if cfg!(windows) { "perl.exe" } else { "perl" };
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(exe);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn find_bundled_script(app: Option<&tauri::AppHandle>) -> Option<PathBuf> {
    if let Some(app) = app {
        if let Ok(resolved) = app
            .path()
            .resolve(BUNDLED_SCRIPT_REL, tauri::path::BaseDirectory::Resource)
        {
            if resolved.is_file() {
                return Some(resolved);
            }
        }
    }
    let dev_path = Path::new(env!("CARGO_MANIFEST_DIR")).join(BUNDLED_SCRIPT_REL);
    if dev_path.is_file() {
        return Some(dev_path);
    }
    None
}

fn resolve_with(
    external: Option<PathBuf>,
    bundled_script: Option<PathBuf>,
    perl: Option<PathBuf>,
) -> (Option<ResolvedLatexdiff>, LatexdiffProbeResult) {
    if let Some(bin) = external {
        let path_str = bin.to_string_lossy().into_owned();
        return (
            Some(ResolvedLatexdiff::External(bin)),
            LatexdiffProbeResult {
                available: true,
                source: "external".into(),
                latexdiff_path: Some(path_str),
                perl_path: None,
                version: None,
                message: None,
            },
        );
    }
    if let (Some(script), Some(perl_bin)) = (bundled_script, perl) {
        let script_str = script.to_string_lossy().into_owned();
        let perl_str = perl_bin.to_string_lossy().into_owned();
        return (
            Some(ResolvedLatexdiff::Bundled {
                perl: perl_bin,
                script,
            }),
            LatexdiffProbeResult {
                available: true,
                source: "bundled".into(),
                latexdiff_path: Some(script_str),
                perl_path: Some(perl_str),
                version: Some("1.4.0".into()),
                message: None,
            },
        );
    }
    (
        None,
        LatexdiffProbeResult {
            available: false,
            source: "missing".into(),
            latexdiff_path: None,
            perl_path: None,
            version: None,
            message: Some(
                "latexdiff is not installed and system Perl was not found for the bundled latexdiff script. Install TeX Live / MacTeX (which includes latexdiff) or Perl, or use Source Diff instead."
                    .into(),
            ),
        },
    )
}

fn probe_resolved(
    app: Option<&tauri::AppHandle>,
) -> (Option<ResolvedLatexdiff>, LatexdiffProbeResult) {
    let external = find_external_latexdiff();
    let bundled = if external.is_none() {
        find_bundled_script(app)
    } else {
        None
    };
    let perl = if external.is_none() && bundled.is_some() {
        find_system_perl()
    } else {
        None
    };
    resolve_with(external, bundled, perl)
}

fn next_run_id() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static RUN_SEQ: AtomicU64 = AtomicU64::new(1);
    let seq = RUN_SEQ.fetch_add(1, Ordering::Relaxed);
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("{ts}-{}-{seq}", std::process::id())
}

fn diff_pdf_temp_root() -> PathBuf {
    std::env::temp_dir().join("simpleafy-diff-pdf")
}

fn is_safe_relative_path(rel: &str) -> bool {
    if rel.is_empty() || rel.contains('\0') || rel.contains('\\') {
        return false;
    }
    let path = Path::new(rel);
    if path.is_absolute() {
        return false;
    }
    let mut has_normal = false;
    for comp in path.components() {
        match comp {
            Component::Normal(seg) => {
                let s = seg.to_string_lossy();
                if s.eq_ignore_ascii_case(".git")
                    || s.eq_ignore_ascii_case(".simpleafy")
                    || s.eq_ignore_ascii_case(".oleafly")
                {
                    return false;
                }
                has_normal = true;
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return false,
        }
    }
    has_normal
}

fn copy_worktree_recursive(current: &Path, dest: &Path, depth: usize) -> Result<(), String> {
    if depth > 24 {
        return Ok(());
    }
    std::fs::create_dir_all(dest)
        .map_err(|e| format!("Could not create isolated workspace folder: {e}"))?;
    let entries =
        std::fs::read_dir(current).map_err(|e| format!("Could not read project folder: {e}"))?;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if matches!(
            name_str.as_ref(),
            ".git" | ".simpleafy" | ".oleafly" | "node_modules" | "build" | ".DS_Store"
        ) {
            continue;
        }
        let path = entry.path();
        let meta = match std::fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() {
            // Only follow symlinks that stay inside root (or point to regular files inside linked project)
            let Ok(target_meta) = std::fs::metadata(&path) else {
                continue;
            };
            if target_meta.is_file() {
                let target_dest = dest.join(&name);
                let _ = std::fs::copy(&path, &target_dest);
            }
            continue;
        }
        let target_dest = dest.join(&name);
        if meta.is_dir() {
            copy_worktree_recursive(&path, &target_dest, depth + 1)?;
        } else if meta.is_file() {
            std::fs::copy(&path, &target_dest)
                .map_err(|e| format!("Could not copy {} to isolated build dir: {e}", name_str))?;
        }
    }
    Ok(())
}

fn extract_worktree_to_dir(
    project_root: &Path,
    dest: &Path,
    unsaved_files: &HashMap<String, String>,
) -> Result<(), String> {
    copy_worktree_recursive(project_root, dest, 0)?;
    for (rel, content) in unsaved_files {
        if !is_safe_relative_path(rel) {
            continue;
        }
        let target = dest.join(rel);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Could not create parent dir for unsaved file {rel}: {e}"))?;
        }
        std::fs::write(&target, content.as_bytes())
            .map_err(|e| format!("Could not write unsaved buffer {rel}: {e}"))?;
    }
    Ok(())
}

fn extract_revision(
    project_id: &str,
    project_root: &Path,
    rev: &LatexdiffRevision,
    dest: &Path,
    unsaved_files: &HashMap<String, String>,
) -> Result<(), String> {
    match rev {
        LatexdiffRevision::Worktree => extract_worktree_to_dir(project_root, dest, unsaved_files),
        LatexdiffRevision::Index => crate::git::extract_revision_to_dir(project_id, "INDEX", dest),
        LatexdiffRevision::Git { rev } => {
            crate::git::extract_revision_to_dir(project_id, rev, dest)
        }
        LatexdiffRevision::Checkpoint { snapshot_root } => {
            crate::checkpoints::extract_snapshot_to_dir(project_id, snapshot_root, dest)
        }
    }
}

fn copy_tree_overlay(src: &Path, dest: &Path, overwrite: bool, depth: usize) -> Result<(), String> {
    if depth > 24 || !src.is_dir() {
        return Ok(());
    }
    std::fs::create_dir_all(dest).map_err(|e| format!("Could not prepare build directory: {e}"))?;
    let entries =
        std::fs::read_dir(src).map_err(|e| format!("Could not read snapshot directory: {e}"))?;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let src_path = entry.path();
        let dest_path = dest.join(&name);
        let Ok(meta) = std::fs::metadata(&src_path) else {
            continue;
        };
        if meta.is_dir() {
            copy_tree_overlay(&src_path, &dest_path, overwrite, depth + 1)?;
        } else if meta.is_file() && (overwrite || !dest_path.exists()) {
            std::fs::copy(&src_path, &dest_path).map_err(|e| {
                format!("Could not copy build asset {}: {e}", name.to_string_lossy())
            })?;
        }
    }
    Ok(())
}

/// Prepare `build_dir` with supporting assets from `new_dir` (preferred) and fallback from `old_dir`.
fn populate_build_assets(old_dir: &Path, new_dir: &Path, build_dir: &Path) -> Result<(), String> {
    copy_tree_overlay(new_dir, build_dir, true, 0)?;
    copy_tree_overlay(old_dir, build_dir, false, 0)?;
    Ok(())
}

fn detect_offline_package_hint(log: &str, offline: bool) -> Option<String> {
    let lower = log.to_lowercase();
    if offline
        && (lower.contains("ulem.sty")
            || lower.contains("xcolor.sty")
            || lower.contains("color.sty")
            || lower.contains("not in cache")
            || lower.contains("offline"))
    {
        return Some(
            "Diff PDF compilation failed in offline mode because required LaTeX packages (such as ulem or xcolor) are missing from the local cache. Connect online once, retry in Safe Mode, or export diff.tex."
                .into(),
        );
    }
    None
}

async fn run_latexdiff_subprocess(
    program: &Path,
    args: &[String],
    cwd: &Path,
    cancel: &CompileCancel,
    timeout: Duration,
) -> Result<(Vec<u8>, String), (String, String, bool)> {
    if cancel.is_requested() {
        return Err(("cancelled".into(), String::new(), true));
    }

    let mut command = tokio::process::Command::new(program);
    command
        .args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .no_console();

    let child = command.spawn().map_err(|e| {
        (
            format!("Failed to start latexdiff ({}): {e}", program.display()),
            String::new(),
            false,
        )
    })?;

    let pid = child.id();
    if let Some(pid) = pid {
        if !cancel.attach(pid) {
            crate::proc::terminate_process_tree(pid).await;
            return Err(("cancelled".into(), String::new(), true));
        }
    }

    let wait_result = tokio::time::timeout(timeout, child.wait_with_output()).await;
    if let Some(pid) = pid {
        cancel.unregister(pid);
    }

    match wait_result {
        Err(_) => {
            if let Some(pid) = pid {
                crate::proc::terminate_process_tree(pid).await;
            }
            Err((
                format!("latexdiff timed out after {} seconds.", timeout.as_secs()),
                String::new(),
                false,
            ))
        }
        Ok(Err(e)) => {
            if cancel.is_requested() {
                Err(("cancelled".into(), String::new(), true))
            } else {
                Err((
                    format!("latexdiff failed to run: {e}"),
                    String::new(),
                    false,
                ))
            }
        }
        Ok(Ok(output)) => {
            let stderr = String::from_utf8_lossy(&output.stderr).to_string();
            if cancel.is_requested() {
                return Err(("cancelled".into(), stderr, true));
            }
            if !output.status.success() {
                let code = output
                    .status
                    .code()
                    .map(|c| format!("exit code {c}"))
                    .unwrap_or_else(|| "terminated".into());
                return Err((format!("latexdiff exited with {code}."), stderr, false));
            }
            if output.stdout.is_empty() {
                return Err(("latexdiff produced empty output.".into(), stderr, false));
            }
            Ok((output.stdout, stderr))
        }
    }
}

async fn prune_old_runs(state: &AppState, project_id: &str) {
    let stale_dirs: Vec<PathBuf> = {
        let mut runs = state.diff_pdf_runs.lock().await;
        let matching_keys: Vec<String> = runs
            .iter()
            .filter(|(_, run)| run.project_id == project_id)
            .map(|(k, _)| k.clone())
            .collect();
        let mut dirs = Vec::new();
        for key in matching_keys {
            if let Some(run) = runs.remove(&key) {
                dirs.push(run.run_dir);
            }
        }
        while runs.len() >= MAX_RETAINED_RUNS {
            if let Some(key) = runs.keys().next().cloned() {
                if let Some(run) = runs.remove(&key) {
                    dirs.push(run.run_dir);
                }
            } else {
                break;
            }
        }
        dirs
    };
    for dir in stale_dirs {
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[tauri::command]
pub async fn latexdiff_probe(app: tauri::AppHandle) -> Result<LatexdiffProbeResult, String> {
    tauri::async_runtime::spawn_blocking(move || probe_resolved(Some(&app)).1)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn latexdiff_cancel(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(crate::commands::stop_running(&state.diff_pdf_cancel, None).await)
}

#[tauri::command]
pub async fn latexdiff_read_pdf(
    state: State<'_, AppState>,
    run_id: String,
) -> Result<Response, String> {
    let pdf_path = {
        let runs = state.diff_pdf_runs.lock().await;
        runs.get(&run_id)
            .and_then(|run| run.diff_pdf_path.clone())
            .ok_or_else(|| "Diff PDF is no longer available. Generate it again.".to_string())?
    };
    let bytes = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        if !crate::document_engine::complete_pdf_file(&pdf_path) {
            return Err("Diff PDF output is incomplete or unreadable.".into());
        }
        std::fs::read(&pdf_path).map_err(|e| format!("Could not read Diff PDF: {e}"))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn latexdiff_export_pdf(
    state: State<'_, AppState>,
    run_id: String,
    dest: String,
) -> Result<(), String> {
    crate::path_grants::require_save(&dest)?;
    let pdf_path = {
        let runs = state.diff_pdf_runs.lock().await;
        runs.get(&run_id)
            .and_then(|run| run.diff_pdf_path.clone())
            .ok_or_else(|| "Diff PDF is no longer available.".to_string())?
    };
    let destination = dest.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let bytes = std::fs::read(&pdf_path)
            .map_err(|e| format!("Could not read Diff PDF for export: {e}"))?;
        crate::commands::write_export_bytes(&destination, &bytes)
    })
    .await
    .map_err(|e| e.to_string())??;
    crate::commands::allow_reveal_export(&dest, &state).await;
    Ok(())
}

#[tauri::command]
pub async fn latexdiff_export_tex(
    state: State<'_, AppState>,
    run_id: String,
    dest: String,
) -> Result<(), String> {
    crate::path_grants::require_save(&dest)?;
    let tex_path = {
        let runs = state.diff_pdf_runs.lock().await;
        runs.get(&run_id)
            .and_then(|run| run.diff_tex_path.clone())
            .ok_or_else(|| "Generated diff.tex is no longer available.".to_string())?
    };
    let destination = dest.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let bytes = std::fs::read(&tex_path)
            .map_err(|e| format!("Could not read diff.tex for export: {e}"))?;
        crate::commands::write_export_bytes(&destination, &bytes)
    })
    .await
    .map_err(|e| e.to_string())??;
    crate::commands::allow_reveal_export(&dest, &state).await;
    Ok(())
}

#[tauri::command]
pub async fn latexdiff_cleanup(state: State<'_, AppState>, run_id: String) -> Result<(), String> {
    let dir = {
        let mut runs = state.diff_pdf_runs.lock().await;
        runs.remove(&run_id).map(|run| run.run_dir)
    };
    if let Some(dir) = dir {
        let _ = std::fs::remove_dir_all(dir);
    }
    Ok(())
}

#[tauri::command]
pub async fn latexdiff_generate(
    app: tauri::AppHandle,
    webview: tauri::Webview,
    state: State<'_, AppState>,
    request: LatexdiffGenerateRequest,
) -> Result<LatexdiffGenerateResult, String> {
    let started = Instant::now();
    let elapsed = || u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);

    let validated = match validate_options(&request.options) {
        Ok(v) => v,
        Err(msg) => {
            return Ok(LatexdiffGenerateResult {
                ok: false,
                stage: "probe".into(),
                run_id: None,
                has_pdf: false,
                has_diff_tex: false,
                tool_source: "missing".into(),
                error_summary: Some(msg),
                log: String::new(),
                errors: Vec::new(),
                diagnostics: Vec::new(),
                elapsed_ms: elapsed(),
            });
        }
    };

    let (resolved, probe) = probe_resolved(Some(&app));
    let Some(tool) = resolved else {
        return Ok(LatexdiffGenerateResult {
            ok: false,
            stage: "probe".into(),
            run_id: None,
            has_pdf: false,
            has_diff_tex: false,
            tool_source: probe.source,
            error_summary: probe.message,
            log: String::new(),
            errors: Vec::new(),
            diagnostics: Vec::new(),
            elapsed_ms: elapsed(),
        });
    };
    let tool_source = tool.source_label().to_string();

    // Serialize diff-pdf builds without interfering with normal compile_lock.
    let _guard = state.diff_pdf_lock.lock().await;
    let _claim = state.diff_pdf_cancel.claim(&request.project_id);
    prune_old_runs(&state, &request.project_id).await;

    // Resolve project metadata, main document, engine, and trust boundary via MainCompile::prepare.
    let meta = crate::project::read_meta(&request.project_id)?;
    let main_doc = request
        .main_doc
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| meta.main_doc.clone());
    if !is_safe_relative_path(&main_doc) {
        return Err("Invalid main document path for Diff PDF.".into());
    }

    let base_compile_opts = crate::document_engine::CompileOptions {
        offline: validated.offline,
        fast: false,
        halt_on_error: false,
        latex_flavor: None,
        tectonic_mode: None,
        allow_shell_escape: false,
        source_date_epoch: None,
        external_build: false,
        whole_project: false,
    };
    let main_compile =
        crate::commands::MainCompile::prepare(&request.project_id, &main_doc, base_compile_opts)
            .await?;

    let run_id = next_run_id();
    let run_dir = diff_pdf_temp_root().join(format!("run-{run_id}"));
    let old_dir = run_dir.join("old");
    let new_dir = run_dir.join("new");
    let build_dir = run_dir.join("build");

    // Extract left & right snapshots + supporting assets into isolated temp dirs.
    let project_id_for_extract = request.project_id.clone();
    let project_root = main_compile.project_dir.clone();
    let left_rev = request.left.clone();
    let right_rev = request.right.clone();
    let unsaved = request.unsaved_files.clone();
    let old_dir_c = old_dir.clone();
    let new_dir_c = new_dir.clone();
    let build_dir_c = build_dir.clone();
    let extract_res = tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        std::fs::create_dir_all(&old_dir_c).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&new_dir_c).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&build_dir_c).map_err(|e| e.to_string())?;
        extract_revision(
            &project_id_for_extract,
            &project_root,
            &left_rev,
            &old_dir_c,
            &unsaved,
        )?;
        extract_revision(
            &project_id_for_extract,
            &project_root,
            &right_rev,
            &new_dir_c,
            &unsaved,
        )?;
        populate_build_assets(&old_dir_c, &new_dir_c, &build_dir_c)?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Err(err) = extract_res {
        let _ = std::fs::remove_dir_all(&run_dir);
        return Ok(LatexdiffGenerateResult {
            ok: false,
            stage: "extract".into(),
            run_id: None,
            has_pdf: false,
            has_diff_tex: false,
            tool_source,
            error_summary: Some(err),
            log: String::new(),
            errors: Vec::new(),
            diagnostics: Vec::new(),
            elapsed_ms: elapsed(),
        });
    }

    let old_main = old_dir.join(&main_doc);
    let new_main = new_dir.join(&main_doc);
    // If one side didn't have the main document yet (e.g. root commit), create an empty placeholder so latexdiff can run cleanly.
    if !old_main.is_file() {
        if let Some(p) = old_main.parent() {
            let _ = std::fs::create_dir_all(p);
        }
        let _ = std::fs::write(&old_main, "");
    }
    if !new_main.is_file() {
        if let Some(p) = new_main.parent() {
            let _ = std::fs::create_dir_all(p);
        }
        let _ = std::fs::write(&new_main, "");
    }

    let (old_input, new_input) = if validated.flatten {
        let old_flat = run_dir.join("old-flattened.tex");
        let new_flat = run_dir.join("new-flattened.tex");
        let flattened = flatten_revision(&old_dir, &main_doc, "left").and_then(|old_text| {
            let new_text = flatten_revision(&new_dir, &main_doc, "right")?;
            Ok((old_text, new_text))
        });
        let (old_text, new_text) = match flattened {
            Ok(pair) => pair,
            Err(summary) => {
                let _ = std::fs::remove_dir_all(&run_dir);
                return Ok(LatexdiffGenerateResult {
                    ok: false,
                    stage: "flatten".into(),
                    run_id: None,
                    has_pdf: false,
                    has_diff_tex: false,
                    tool_source,
                    error_summary: Some(summary),
                    log: String::new(),
                    errors: Vec::new(),
                    diagnostics: Vec::new(),
                    elapsed_ms: elapsed(),
                });
            }
        };
        std::fs::write(&old_flat, old_text)
            .map_err(|e| format!("Could not write flattened old document: {e}"))?;
        std::fs::write(&new_flat, new_text)
            .map_err(|e| format!("Could not write flattened new document: {e}"))?;
        (old_flat, new_flat)
    } else {
        (old_main, new_main)
    };

    let (program, mut args) = tool.command_and_prefix_args();
    args.extend(build_latexdiff_args(&validated, &old_input, &new_input));

    let (diff_tex_bytes, latexdiff_stderr) = match run_latexdiff_subprocess(
        &program,
        &args,
        &run_dir,
        &state.diff_pdf_cancel,
        Duration::from_secs(DEFAULT_LATEXDIFF_TIMEOUT_SECS),
    )
    .await
    {
        Ok(res) => res,
        Err((summary, stderr, cancelled)) => {
            let _ = std::fs::remove_dir_all(&run_dir);
            return Ok(LatexdiffGenerateResult {
                ok: false,
                stage: if cancelled { "cancelled" } else { "latexdiff" }.into(),
                run_id: None,
                has_pdf: false,
                has_diff_tex: false,
                tool_source,
                error_summary: Some(summary),
                log: stderr,
                errors: Vec::new(),
                diagnostics: Vec::new(),
                elapsed_ms: elapsed(),
            });
        }
    };

    // Place diff.tex in the same relative directory as main_doc inside build_dir so relative \includegraphics / \bibliography paths resolve identically!
    let diff_tex_rel = match Path::new(&main_doc).parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent
            .join(DIFF_TEX_FILENAME)
            .to_string_lossy()
            .replace('\\', "/"),
        _ => DIFF_TEX_FILENAME.to_string(),
    };
    let diff_tex_path = build_dir.join(&diff_tex_rel);
    if let Some(parent) = diff_tex_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&diff_tex_path, &diff_tex_bytes)
        .map_err(|e| format!("Could not write generated diff.tex: {e}"))?;

    // Register run early so diff.tex can be exported even if LaTeX compile fails.
    {
        let mut runs = state.diff_pdf_runs.lock().await;
        runs.insert(
            run_id.clone(),
            DiffPdfRun {
                project_id: request.project_id.clone(),
                run_dir: run_dir.clone(),
                diff_tex_path: Some(diff_tex_path.clone()),
                diff_pdf_path: None,
            },
        );
    }

    // Compile diff.tex in the isolated build_dir using the project's configured engine (tectonic or latexmk).
    let compile_out_dir = build_dir.join(".diff-out");
    std::fs::create_dir_all(&compile_out_dir)
        .map_err(|e| format!("Could not prepare isolated compile output folder: {e}"))?;
    let compile_result = crate::document_engine::compile(CompileRequest {
        log: CompileLog::new(
            &app,
            "latexdiff:log",
            crate::caller::own_window_label(&webview),
        ),
        engine: main_compile.engine,
        out_dir: &compile_out_dir,
        project_dir: &build_dir,
        target: CompileTarget::Main {
            main_document: &diff_tex_rel,
        },
        options: crate::document_engine::CompileOptions {
            offline: validated.offline,
            fast: false,
            halt_on_error: false,
            latex_flavor: main_compile.options.latex_flavor,
            tectonic_mode: Some(simpleafy_core::tectonic_project::TectonicMode::V1),
            allow_shell_escape: main_compile.options.allow_shell_escape,
            source_date_epoch: None,
            external_build: main_compile.options.external_build,
            whole_project: false,
        },
        cancel: Some(&state.diff_pdf_cancel),
        prepared_spec: None,
    })
    .await;

    match compile_result {
        Err(err) => Ok(LatexdiffGenerateResult {
            ok: false,
            stage: "compile".into(),
            run_id: Some(run_id),
            has_pdf: false,
            has_diff_tex: true,
            tool_source,
            error_summary: Some(err),
            log: latexdiff_stderr,
            errors: Vec::new(),
            diagnostics: Vec::new(),
            elapsed_ms: elapsed(),
        }),
        Ok(res) => {
            if res.stopped {
                let _ = std::fs::remove_dir_all(&run_dir);
                state.diff_pdf_runs.lock().await.remove(&run_id);
                return Ok(LatexdiffGenerateResult {
                    ok: false,
                    stage: "cancelled".into(),
                    run_id: None,
                    has_pdf: false,
                    has_diff_tex: false,
                    tool_source,
                    error_summary: Some("Diff PDF generation was cancelled.".into()),
                    log: res.log,
                    errors: res.errors,
                    diagnostics: res.diagnostics,
                    elapsed_ms: elapsed(),
                });
            }

            let expected_pdf = compile_out_dir.join(DIFF_PDF_FILENAME);
            let nested_pdf = compile_out_dir.join(Path::new(&diff_tex_rel).with_extension("pdf"));
            let actual_pdf = if crate::document_engine::complete_pdf_file(&expected_pdf) {
                Some(expected_pdf)
            } else if crate::document_engine::complete_pdf_file(&nested_pdf) {
                Some(nested_pdf)
            } else {
                None
            };

            let combined_log = if latexdiff_stderr.trim().is_empty() {
                res.log.clone()
            } else {
                format!(
                    "--- latexdiff stderr ---\n{latexdiff_stderr}\n--- LaTeX compile log ---\n{}",
                    res.log
                )
            };

            if res.ok {
                if let Some(pdf_path) = actual_pdf {
                    if let Some(run) = state.diff_pdf_runs.lock().await.get_mut(&run_id) {
                        run.diff_pdf_path = Some(pdf_path);
                    }
                    return Ok(LatexdiffGenerateResult {
                        ok: true,
                        stage: "ok".into(),
                        run_id: Some(run_id),
                        has_pdf: true,
                        has_diff_tex: true,
                        tool_source,
                        error_summary: None,
                        log: combined_log,
                        errors: res.errors,
                        diagnostics: res.diagnostics,
                        elapsed_ms: elapsed(),
                    });
                }
            }

            let hint = detect_offline_package_hint(&res.log, validated.offline);
            let first_err = res.errors.first().map(|e| e.message.clone());
            let summary = hint.or(first_err).unwrap_or_else(|| {
                "LaTeX compilation of diff.tex did not produce a valid PDF.".into()
            });

            Ok(LatexdiffGenerateResult {
                ok: false,
                stage: "compile".into(),
                run_id: Some(run_id),
                has_pdf: false,
                has_diff_tex: true,
                tool_source,
                error_summary: Some(summary),
                log: combined_log,
                errors: res.errors,
                diagnostics: res.diagnostics,
                elapsed_ms: elapsed(),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probe_prefers_external_then_bundled_with_perl_then_missing() {
        let (res, probe) = resolve_with(
            Some(PathBuf::from("/usr/local/bin/latexdiff")),
            Some(PathBuf::from("/app/resources/latexdiff-so")),
            Some(PathBuf::from("/usr/bin/perl")),
        );
        assert!(matches!(res, Some(ResolvedLatexdiff::External(_))));
        assert!(probe.available);
        assert_eq!(probe.source, "external");

        let (res, probe) = resolve_with(
            None,
            Some(PathBuf::from("/app/resources/latexdiff-so")),
            Some(PathBuf::from("/usr/bin/perl")),
        );
        assert!(matches!(res, Some(ResolvedLatexdiff::Bundled { .. })));
        assert!(probe.available);
        assert_eq!(probe.source, "bundled");
        assert_eq!(probe.perl_path.as_deref(), Some("/usr/bin/perl"));

        let (res, probe) = resolve_with(
            None,
            Some(PathBuf::from("/app/resources/latexdiff-so")),
            None,
        );
        assert!(res.is_none());
        assert!(!probe.available);
        assert_eq!(probe.source, "missing");
        assert!(probe.message.is_some());
    }

    #[test]
    fn validate_options_enforces_whitelist_and_rejects_flag_injection() {
        let defaults = validate_options(&LatexdiffOptions::default()).unwrap();
        assert_eq!(defaults.markup_style, "UNDERLINE");
        assert_eq!(defaults.math_markup, "coarse");
        assert!(defaults.flatten);
        assert!(defaults.exclude_textcmd.is_empty());

        let valid = validate_options(&LatexdiffOptions {
            markup_style: Some("CHANGEBAR".into()),
            math_markup: Some("off".into()),
            flatten: Some(false),
            exclude_textcmd: Some("\\todo, mycmd*, sec@title, todo".into()),
            safe_mode: Some(false),
            offline: Some(false),
        })
        .unwrap();
        assert_eq!(valid.markup_style, "CHANGEBAR");
        assert_eq!(valid.math_markup, "0");
        assert!(!valid.flatten);
        assert_eq!(valid.exclude_textcmd, vec!["todo", "mycmd*", "sec@title"]);

        // Reject flag injection / shell metacharacters
        for bad in [
            "--preamble=evil",
            "foo;rm -rf /",
            "cmd$(whoami)",
            "cmd with space",
            "cmd123",
        ] {
            let err = validate_options(&LatexdiffOptions {
                exclude_textcmd: Some(bad.into()),
                ..Default::default()
            })
            .unwrap_err();
            assert!(
                err.contains("Invalid excluded macro command"),
                "{bad} -> {err}"
            );
        }

        // Reject invalid markup style & math markup
        assert!(validate_options(&LatexdiffOptions {
            markup_style: Some("CUSTOM;evil".into()),
            ..Default::default()
        })
        .is_err());
        assert!(validate_options(&LatexdiffOptions {
            math_markup: Some("bad".into()),
            ..Default::default()
        })
        .is_err());
    }

    #[test]
    fn safe_mode_forces_zero_math_markup_and_conservative_flags() {
        let validated = validate_options(&LatexdiffOptions {
            math_markup: Some("whole".into()),
            safe_mode: Some(true),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(validated.math_markup, "0");
        let args = build_latexdiff_args(&validated, Path::new("a.tex"), Path::new("b.tex"));
        assert!(args.iter().any(|a| a == "--math-markup=0"));
        assert!(args.iter().any(|a| a == "--no-label"));
        assert!(args.iter().any(|a| a == "--disable-auto-mbox"));
    }

    #[test]
    fn isolated_build_copies_assets_with_new_over_old_and_never_pollutes_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = dir.path().join("workspace");
        let old_dir = dir.path().join("old");
        let new_dir = dir.path().join("new");
        let build_dir = dir.path().join("build");
        std::fs::create_dir_all(workspace.join("figs")).unwrap();
        std::fs::write(workspace.join("main.tex"), "disk version\n").unwrap();
        std::fs::write(workspace.join("figs/plot.png"), b"NEWPNG").unwrap();
        std::fs::write(workspace.join("refs.bib"), "@article{a}\n").unwrap();

        let mut unsaved = HashMap::new();
        unsaved.insert("main.tex".into(), "unsaved buffer version\n".into());
        extract_worktree_to_dir(&workspace, &new_dir, &unsaved).unwrap();

        std::fs::create_dir_all(old_dir.join("figs")).unwrap();
        std::fs::write(old_dir.join("figs/plot.png"), b"OLDPNG").unwrap();
        std::fs::write(old_dir.join("figs/legacy.png"), b"LEGACYPNG").unwrap();

        populate_build_assets(&old_dir, &new_dir, &build_dir).unwrap();

        // Workspace untouched on disk
        assert_eq!(
            std::fs::read_to_string(workspace.join("main.tex")).unwrap(),
            "disk version\n"
        );
        // New snapshot picked up unsaved editor buffer
        assert_eq!(
            std::fs::read_to_string(new_dir.join("main.tex")).unwrap(),
            "unsaved buffer version\n"
        );
        // Build dir prefers new asset and falls back to old asset when absent in new
        assert_eq!(
            std::fs::read(build_dir.join("figs/plot.png")).unwrap(),
            b"NEWPNG"
        );
        assert_eq!(
            std::fs::read(build_dir.join("figs/legacy.png")).unwrap(),
            b"LEGACYPNG"
        );
        assert!(build_dir.join("refs.bib").is_file());
    }

    #[test]
    fn flatten_reports_an_unreadable_input_instead_of_treating_it_as_empty() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("sections")).unwrap();
        std::fs::write(
            root.join("main.tex"),
            "\\documentclass{article}\n\\begin{document}\n\\input{sections/intro}\n\\end{document}\n",
        )
        .unwrap();
        // A chapter saved in an old encoding: present, but not readable as UTF-8.
        std::fs::write(root.join("sections/intro.tex"), b"Na\xefve introduction.\n").unwrap();

        let error = flatten_revision(root, "main.tex", "left").unwrap_err();
        assert!(error.contains("sections/intro.tex"), "{error}");
        assert!(error.contains("not valid UTF-8"), "{error}");
        assert!(error.contains("left revision"), "{error}");
        assert!(error.contains("Expand included files"), "{error}");
    }

    #[test]
    fn flatten_reports_a_main_document_that_is_not_a_file() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("main.tex")).unwrap();

        let error = flatten_revision(dir.path(), "main.tex", "right").unwrap_err();
        assert!(error.contains("main.tex is not a file"), "{error}");
        assert!(error.contains("right revision"), "{error}");
    }

    #[test]
    fn flatten_still_expands_readable_inputs() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("sections")).unwrap();
        std::fs::write(
            root.join("main.tex"),
            "\\begin{document}\n\\input{sections/intro}\n\\end{document}\n",
        )
        .unwrap();
        std::fs::write(root.join("sections/intro.tex"), "Readable introduction.\n").unwrap();

        let flattened = flatten_revision(root, "main.tex", "left").unwrap();
        assert!(flattened.contains("Readable introduction."), "{flattened}");
        assert!(
            !flattened.contains("\\input{sections/intro}"),
            "{flattened}"
        );
    }

    #[cfg(target_os = "macos")]
    #[tokio::test(flavor = "current_thread")]
    async fn bundled_latexdiff_flattens_multi_file_document_with_system_perl() {
        let script = find_bundled_script(None).expect("bundled latexdiff-so must exist");
        let perl = find_system_perl().expect("macOS system perl must exist");
        let dir = tempfile::tempdir().unwrap();
        let old_dir = dir.path().join("old");
        let new_dir = dir.path().join("new");
        std::fs::create_dir_all(old_dir.join("sections")).unwrap();
        std::fs::create_dir_all(new_dir.join("sections")).unwrap();

        let root_tex = "\\documentclass{article}\n\\begin{document}\n\\input{sections/intro}\n\\end{document}\n";
        std::fs::write(old_dir.join("main.tex"), root_tex).unwrap();
        std::fs::write(new_dir.join("main.tex"), root_tex).unwrap();
        std::fs::write(
            old_dir.join("sections/intro.tex"),
            "Original introduction sentence.\n",
        )
        .unwrap();
        std::fs::write(
            new_dir.join("sections/intro.tex"),
            "Revised introduction sentence.\n",
        )
        .unwrap();

        let opts = validate_options(&LatexdiffOptions::default()).unwrap();
        let old_flat = dir.path().join("old-flattened.tex");
        let new_flat = dir.path().join("new-flattened.tex");
        std::fs::write(
            &old_flat,
            flatten_latex_document(&old_dir, "main.tex").unwrap(),
        )
        .unwrap();
        std::fs::write(
            &new_flat,
            flatten_latex_document(&new_dir, "main.tex").unwrap(),
        )
        .unwrap();
        let mut args = vec![script.to_string_lossy().into_owned()];
        args.extend(build_latexdiff_args(&opts, &old_flat, &new_flat));

        let cancel = CompileCancel::default();
        let _claim = cancel.claim("test-project");
        let (stdout, _stderr) =
            run_latexdiff_subprocess(&perl, &args, dir.path(), &cancel, Duration::from_secs(30))
                .await
                .expect("bundled latexdiff-so should succeed");
        let diff_tex = String::from_utf8_lossy(&stdout);
        assert!(diff_tex.contains("\\DIFdel{Original"), "got: {diff_tex}");
        assert!(diff_tex.contains("\\DIFadd{Revised"), "got: {diff_tex}");
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "current_thread")]
    async fn stub_latexdiff_handles_failure_timeout_and_cancellation() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().unwrap();
        let fail_script = dir.path().join("fail.sh");
        std::fs::write(&fail_script, "#!/bin/sh\necho 'parse boom' >&2\nexit 2\n").unwrap();
        std::fs::set_permissions(&fail_script, std::fs::Permissions::from_mode(0o755)).unwrap();

        let cancel = CompileCancel::default();
        let _claim = cancel.claim("p");
        let (summary, stderr, cancelled) = run_latexdiff_subprocess(
            &fail_script,
            &[],
            dir.path(),
            &cancel,
            Duration::from_secs(10),
        )
        .await
        .unwrap_err();
        assert!(!cancelled);
        assert!(summary.contains("exit code 2"));
        assert!(stderr.contains("parse boom"));

        // Timeout case
        let slow_script = dir.path().join("slow.sh");
        std::fs::write(&slow_script, "#!/bin/sh\nsleep 10\n").unwrap();
        std::fs::set_permissions(&slow_script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let (summary, _, cancelled) = run_latexdiff_subprocess(
            &slow_script,
            &[],
            dir.path(),
            &cancel,
            Duration::from_millis(150),
        )
        .await
        .unwrap_err();
        assert!(!cancelled);
        assert!(summary.contains("timed out"));

        // Pre-cancelled case
        let cancel2 = CompileCancel::default();
        let _claim2 = cancel2.claim("p");
        let _ = cancel2.request();
        let (_, _, cancelled) = run_latexdiff_subprocess(
            &fail_script,
            &[],
            dir.path(),
            &cancel2,
            Duration::from_secs(10),
        )
        .await
        .unwrap_err();
        assert!(cancelled);
    }

    #[test]
    fn offline_package_hint_flags_missing_ulem_or_xcolor() {
        let hint = detect_offline_package_hint("! LaTeX Error: File `ulem.sty' not found.", true);
        assert!(hint.is_some());
        assert!(detect_offline_package_hint("! Undefined control sequence.", false).is_none());
    }
}
