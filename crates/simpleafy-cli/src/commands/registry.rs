crate::command_modules! {
    Compile => crate::commands::compile::Commands,
    Mcp => crate::commands::mcp_cmd::Commands,
    VerifyBib => crate::citation::batch::Commands,
    Check => crate::check::Commands,
    Lint => crate::lint::Commands,
    Meta => crate::commands::meta::Commands,
}
