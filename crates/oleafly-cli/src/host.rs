use std::ffi::OsString;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A boxed future that a background tool returns to its caller.
pub type TaskRuntimeFuture<T> = Pin<Box<dyn Future<Output = Result<T, String>> + Send>>;

/// The Git program, the inherited variables to clear before running it, and
/// other changes to its environment: `None` removes a variable. The app sets
/// these inside its AppImage, whose library paths would break the system Git.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GitEnv {
    pub program: OsString,
    pub clear: &'static [&'static str],
    pub env: Vec<(&'static str, Option<OsString>)>,
}

/// Variables that point Git at another repository. A task's Git commands
/// never inherit them (the same list the app clears).
pub const GIT_REPOSITORY_ENV: [&str; 16] = [
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GIT_OBJECT_DIRECTORY",
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_IMPLICIT_WORK_TREE",
    "GIT_GRAFT_FILE",
    "GIT_INDEX_FILE",
    "GIT_NO_REPLACE_OBJECTS",
    "GIT_REPLACE_REF_BASE",
    "GIT_PREFIX",
    "GIT_SHALLOW_FILE",
    "GIT_COMMON_DIR",
    // Older Git, such as 2.34, still lists it in `rev-parse --local-env-vars`.
    "GIT_INTERNAL_SUPER_PREFIX",
];

pub fn default_git_env() -> Option<GitEnv> {
    let names: &[&str] = if cfg!(windows) {
        &["git.exe", "git.cmd"]
    } else {
        &["git"]
    };
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .flat_map(|folder| names.iter().map(move |name| folder.join(name)))
        .find(|candidate| candidate.is_file())
        .map(|program| GitEnv {
            program: program.into_os_string(),
            clear: &GIT_REPOSITORY_ENV,
            env: Vec::new(),
        })
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileSummary {
    pub ok: bool,
    pub errors: u32,
    pub warnings: u32,
    pub log_tail: String,
    pub skipped: Option<String>,
}

pub trait WorkspaceTools: Send + Sync {
    fn compile(&self, root: PathBuf, source: Option<PathBuf>) -> TaskRuntimeFuture<CompileSummary>;
    fn project_map(&self, root: PathBuf) -> TaskRuntimeFuture<Value>;
}

/// An MCP tool the agent can call, with the schema it advertises.
pub struct TaskMcpTool {
    pub schema: oleafly_agent::ToolSchema,
    pub call: Arc<dyn Fn(Value) -> TaskRuntimeFuture<Value> + Send + Sync>,
}

pub trait ConnectorSecrets: Send + Sync {
    fn get(&self, name: &str) -> Option<zeroize::Zeroizing<String>>;
}

pub struct NoSecrets;

impl ConnectorSecrets for NoSecrets {
    fn get(&self, _name: &str) -> Option<zeroize::Zeroizing<String>> {
        None
    }
}
