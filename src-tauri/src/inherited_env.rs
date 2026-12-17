//! Hands the login shell's environment to the code that reads variables on
//! the app's behalf, so a switch or a proxy exported in a shell profile counts
//! when Simpleafy starts from Finder, Dock or `open`.

pub(crate) fn install() {
    simpleafy_core::environment::install_login_env(|name| {
        crate::program_locator::wait_for_login_probe();
        crate::program_locator::host_env()(name)
    });
}

/// A login shell that exports every documented switch and one proxy, for the
/// tests that check what the app reads from it. Only the first install counts,
/// so every test shares this one reader.
#[cfg(test)]
pub(crate) fn install_fake_login_env() {
    for name in [
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "NO_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
        "no_proxy",
    ] {
        std::env::remove_var(name);
    }
    simpleafy_core::environment::install_login_env(|name| {
        let value = match name {
            "SIMPLEAFY_DOWNLOAD_MIRROR" => "https://login.example",
            "SIMPLEAFY_TEX_REPOSITORY" => "https://login.example/systems/texlive/tlnet",
            "SIMPLEAFY_TEX_BUNDLE_URL" => "https://login.example/bundle.tar",
            "SIMPLEAFY_AI_MODELS_URL" => "https://login.example/compat.json",
            "SIMPLEAFY_MODEL_METADATA_URL" => "https://login.example/models.json",
            "SIMPLEAFY_SKILLS_BASE_URL" => "https://login.example/skills/",
            "HTTP_PROXY" => "http://127.0.0.1:7890",
            _ => return None,
        };
        Some(std::ffi::OsString::from(value))
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_documented_switch_is_read_from_the_login_shell() {
        install_fake_login_env();
        assert_eq!(
            crate::skills_catalog::base_url().as_deref(),
            Some("https://login.example/skills")
        );
        assert_eq!(
            crate::ai_model_metadata::metadata_url().as_deref(),
            Some("https://login.example/models.json")
        );
        assert_eq!(
            crate::ai_model_registry::registry_url().as_deref(),
            Some("https://login.example/compat.json")
        );
        assert_eq!(
            simpleafy_core::engine_spec::tex_bundle_url(),
            "https://login.example/bundle.tar"
        );
        let downloads = simpleafy_core::download_sources::current();
        assert_eq!(
            downloads.tex_repository.as_deref(),
            Some("https://login.example/systems/texlive/tlnet")
        );
        let tinytex =
            "https://github.com/rstudio/tinytex-releases/releases/download/v2026.08/TinyTeX-v2026.08.zip";
        assert_eq!(
            downloads.arrange(&[tinytex], &std::collections::HashSet::new()),
            [
                "https://login.example/binaries/tinytex/v2026.08/TinyTeX-v2026.08.zip",
                tinytex,
            ]
        );
    }

    #[test]
    fn the_login_shell_is_asked_for_every_documented_switch() {
        for name in [
            "SIMPLEAFY_DOWNLOAD_MIRROR",
            "SIMPLEAFY_TEX_REPOSITORY",
            "SIMPLEAFY_TEX_BUNDLE_URL",
            "SIMPLEAFY_TEXLAB",
            "SIMPLEAFY_AI_MODELS_URL",
            "SIMPLEAFY_MODEL_METADATA_URL",
            "SIMPLEAFY_SKILLS_BASE_URL",
        ] {
            assert!(
                crate::program_locator::login_env_name(name, false),
                "{name}"
            );
        }
    }
}
