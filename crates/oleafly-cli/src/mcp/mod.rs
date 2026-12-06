pub mod bridge;
pub mod clients;
pub mod protocol;
pub(crate) mod server;
pub mod tools;

pub use protocol::{ToolAnnotations, ToolMeta};
pub use tools::{McpToolSet, ToolContext, ToolError, ToolLimits};

use serde_json::Value;

/// The skills a session can list, load and read.
pub trait SkillSource: Send + Sync {
    fn list(&self, project_id: &str) -> Result<Vec<Value>, String>;
    fn load(&self, project_id: &str, id: &str) -> Result<Value, String>;
    fn read_file(&self, project_id: &str, id: &str, path: &str) -> Result<Value, String>;
}
