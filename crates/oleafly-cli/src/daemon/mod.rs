pub mod acp_task;
pub mod client;
pub mod control;
pub mod hosts;
pub mod lock;
pub mod log;
pub mod login_item;
pub mod notify;
pub mod paths;
pub mod search_dirs;
pub mod serve;
pub mod state;

pub use client::{HelperStatus, HelperTask};
pub use paths::{helper_paths, HelperPaths};
pub use serve::{serve, AppLaunch, Localizer, ServeMode, ServeOptions};
pub use state::{HelperState, Phase};

pub fn reentry() -> Option<i32> {
    let config = crate::app_paths::data_root().map(|root| oleafly_sandbox::SandboxConfig {
        state_dir: root.join("sandbox"),
        launcher: None,
    });
    if let Some(code) = oleafly_sandbox::entry(|| config.clone()) {
        return Some(code);
    }
    if let Some(config) = config {
        oleafly_sandbox::configure(config);
    }
    if let Some(code) = oleafly_research::runs::supervisor::run_if_requested() {
        return Some(code);
    }
    if oleafly_research::mcp::stdio_bridge_requested() {
        return Some(oleafly_research::mcp::serve_stdio_bridge());
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn re_entry_ignores_ordinary_arguments() {
        assert_eq!(reentry(), None);
    }
}
