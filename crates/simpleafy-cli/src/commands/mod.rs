use crate::contract::{CliError, Context, Outcome};

pub mod common;
pub mod compile;
pub mod mcp_cmd;
pub mod meta;
pub mod registry;

pub trait CommandModule: clap::Subcommand + std::fmt::Debug + Send + Sized + 'static {
    fn name(&self) -> &'static str;

    fn run(
        self,
        ctx: &Context,
    ) -> impl std::future::Future<Output = Result<Outcome, CliError>> + Send;

    fn handles_interrupt(&self) -> bool {
        false
    }

    fn bounded_exit(&self) -> bool {
        false
    }
}

#[macro_export]
macro_rules! command_modules {
    ($( $(#[$attr:meta])* $variant:ident => $ty:ty ),* $(,)?) => {
        #[derive(Debug, clap::Subcommand)]
        pub enum Command {
            $( $(#[$attr])* #[command(flatten)] $variant($ty), )*
        }

        impl Command {
            pub fn name(&self) -> &'static str {
                match self {
                    $( $(#[$attr])* Self::$variant(command) => $crate::commands::CommandModule::name(command), )*
                }
            }

            pub fn handles_interrupt(&self) -> bool {
                match self {
                    $( $(#[$attr])* Self::$variant(command) => $crate::commands::CommandModule::handles_interrupt(command), )*
                }
            }

            pub fn bounded_exit(&self) -> bool {
                match self {
                    $( $(#[$attr])* Self::$variant(command) => $crate::commands::CommandModule::bounded_exit(command), )*
                }
            }

            pub async fn run(
                self,
                ctx: &$crate::contract::Context,
            ) -> Result<$crate::contract::Outcome, $crate::contract::CliError> {
                match self {
                    $( $(#[$attr])* Self::$variant(command) => $crate::commands::CommandModule::run(command, ctx).await, )*
                }
            }
        }
    };
}

#[cfg(test)]
mod tests {
    #[test]
    fn registry_names_every_command_uniquely_and_publicly() {
        let cli = <crate::Cli as clap::CommandFactory>::command();
        let names: Vec<_> = cli
            .get_subcommands()
            .map(|command| command.get_name().to_string())
            .collect();
        let unique: std::collections::BTreeSet<_> = names.iter().collect();
        assert_eq!(unique.len(), names.len(), "{names:?}");
        assert!(names.iter().all(|name| !name.contains("simpleafy")));
        for expected in ["compile", "check", "lint", "mcp"] {
            assert!(names.iter().any(|name| name == expected), "{expected}");
        }
    }

    fn visible_commands() -> Vec<String> {
        let cli = <crate::Cli as clap::CommandFactory>::command();
        cli.get_subcommands()
            .filter(|command| !command.is_hide_set())
            .map(|command| command.get_name().to_string())
            .collect()
    }

    #[test]
    fn docs_cli_md_covers_every_command_and_exit_code() {
        let docs = include_str!("../../../../docs/cli.md");
        for name in visible_commands() {
            assert!(
                docs.contains(&format!("`simpleafy {name}")),
                "docs/cli.md doesn't cover `simpleafy {name}`"
            );
        }
        for code in ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "130"] {
            assert!(
                docs.contains(&format!("| {code} |")),
                "docs/cli.md has no row for exit code {code}"
            );
        }
        for line in docs.lines().filter(|line| line.contains("--bin")) {
            assert!(
                line.contains("cargo run") || line.contains("binary target"),
                "{line}"
            );
        }
    }

    const BUNDLED_SKILLS: [&str; 6] = [
        include_str!("../../../../src-tauri/resources/skills/simpleafy-bib-entries/SKILL.md"),
        include_str!("../../../../src-tauri/resources/skills/simpleafy-latex-build/SKILL.md"),
        include_str!("../../../../src-tauri/resources/skills/simpleafy-literature-sweep/SKILL.md"),
        include_str!("../../../../src-tauri/resources/skills/simpleafy-pre-submission/SKILL.md"),
        include_str!("../../../../src-tauri/resources/skills/simpleafy-review-manuscript/SKILL.md"),
        include_str!("../../../../src-tauri/resources/skills/simpleafy-verify-claims/SKILL.md"),
    ];

    #[test]
    fn the_bundled_skills_name_only_real_commands() {
        let commands = visible_commands();
        for text in BUNDLED_SKILLS {
            for piece in text.split('`').skip(1).step_by(2) {
                let Some(rest) = piece.strip_prefix("simpleafy ") else {
                    continue;
                };
                let word = rest
                    .split_whitespace()
                    .find(|word| !word.starts_with('-'))
                    .unwrap_or("");
                assert!(
                    commands.iter().any(|name| name == word),
                    "a bundled skill names `simpleafy {word}`, which isn't a command"
                );
            }
        }
    }

    /// A quoted front-matter value, without its quotes.
    fn unquote(value: &str) -> &str {
        for quote in ['"', '\''] {
            if value.len() >= 2 && value.starts_with(quote) && value.ends_with(quote) {
                return &value[1..value.len() - 1];
            }
        }
        value
    }

    /// The front matter of a skill file: the fields before the second `---`.
    fn frontmatter(text: &str) -> std::collections::BTreeMap<String, String> {
        let mut fields = std::collections::BTreeMap::new();
        let normalized = text.replace("\r\n", "\n");
        let mut lines = normalized.lines();
        if lines.next().map(str::trim_end) != Some("---") {
            return fields;
        }
        for line in lines {
            if line.trim_end() == "---" {
                break;
            }
            if line.starts_with([' ', '\t']) || line.trim_start().starts_with('#') {
                continue;
            }
            let Some((key, value)) = line.split_once(':') else {
                continue;
            };
            let key = key.trim();
            let value = value.trim();
            if key.is_empty() || key.contains(' ') {
                continue;
            }
            fields.insert(key.to_string(), unquote(value).to_string());
        }
        fields
    }

    #[test]
    fn the_bundled_skills_follow_the_agent_skills_name_rules() {
        for text in BUNDLED_SKILLS {
            let fields = frontmatter(text);
            let name = fields.get("name").cloned().unwrap_or_default();
            assert!(!name.is_empty(), "a bundled skill has no name");
            assert!(
                name.len() <= 64
                    && name
                        .chars()
                        .all(|character| character.is_ascii_lowercase() || character == '-'),
                "{name}"
            );
            let description = fields.get("description").cloned().unwrap_or_default();
            assert!(!description.is_empty(), "{name} has no description");
            assert!(description.chars().count() <= 1024, "{name}");
            let compatibility = fields.get("compatibility").cloned().unwrap_or_default();
            assert!(!compatibility.is_empty(), "{name} has no compatibility");
            assert!(compatibility.chars().count() <= 500, "{name}");
        }
    }

    #[test]
    fn every_command_has_help_text() {
        let cli = <crate::Cli as clap::CommandFactory>::command();
        for command in cli
            .get_subcommands()
            .filter(|command| !command.is_hide_set())
        {
            assert!(
                command.get_about().is_some(),
                "{} has no help text",
                command.get_name()
            );
        }
    }
}
