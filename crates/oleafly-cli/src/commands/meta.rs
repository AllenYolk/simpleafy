use serde_json::json;

use super::CommandModule;
use crate::contract::{CliError, Context, Outcome};

#[derive(Debug, clap::Subcommand)]
pub enum Commands {
    /// Commands the app's installer runs
    #[command(hide = true, subcommand)]
    Internal(InternalCommand),
}

#[derive(Debug, clap::Subcommand)]
pub enum InternalCommand {
    /// Remove the Windows terminal command if this app installed it
    RemoveCommandLineTool,
}

impl CommandModule for Commands {
    fn name(&self) -> &'static str {
        match self {
            Self::Internal(InternalCommand::RemoveCommandLineTool) => {
                "internal remove-command-line-tool"
            }
        }
    }

    async fn run(self, _ctx: &Context) -> Result<Outcome, CliError> {
        match self {
            Self::Internal(InternalCommand::RemoveCommandLineTool) => {
                crate::install::remove_command_line_tool();
                Ok(Outcome::success(json!({})))
            }
        }
    }
}
