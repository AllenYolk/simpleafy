pub mod acp_task;
pub mod lock;
pub mod paths;
pub mod serve;

pub use paths::{helper_paths, HelperPaths};

pub fn reentry() -> Option<i32> {
    let config = crate::app_paths::data_root().map(|root| simpleafy_sandbox::SandboxConfig {
        state_dir: root.join("sandbox"),
        launcher: None,
    });
    if let Some(code) = simpleafy_sandbox::entry(|| config.clone()) {
        return Some(code);
    }
    if let Some(config) = config {
        simpleafy_sandbox::configure(config);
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
