extern crate self as simpleafy_cli;

pub mod daemon;

pub mod aliases;
pub mod app_config;
pub mod app_paths;
pub mod check;
pub mod citation;
pub mod commands;
pub mod contract;
mod desktop_link;
pub mod engine;
pub mod host;
pub mod human;
pub mod install;
mod launcher;
pub mod lint;
pub mod literature;
pub mod mcp;
mod native;
mod process;
pub mod record;
pub mod similarity;
pub mod task_files;
pub mod version;

#[cfg(test)]
#[path = "../tests/support/mod.rs"]
mod support;

use clap::{CommandFactory, FromArgMatches, Parser};
use contract::{CliError, Context, Exit, GlobalArgs, Outcome};
use std::ffi::OsString;
use std::io::Write;
use std::process::ExitCode;

pub use commands::registry::Command;
pub use native::executable_name;

const EXIT_WAIT: std::time::Duration = std::time::Duration::from_secs(2);

const CONTRACT_NOTICE: &str = "\
With --json, a command prints one JSON result and nothing else. Its exit code
says what went wrong.";

#[derive(Debug, Parser)]
#[command(
    name = "simpleafy",
    bin_name = "simpleafy",
    version = crate::version::VERSION_LINE,
    about = "Build and manage Simpleafy projects",
    disable_help_subcommand = true,
    after_help = CONTRACT_NOTICE,
    after_long_help = CONTRACT_NOTICE
)]
pub struct Cli {
    #[command(flatten)]
    pub global: GlobalArgs,
    #[command(subcommand)]
    pub command: Command,
}

pub fn main() -> ExitCode {
    crate::mcp::protocol::set_server_version(crate::version::APP_VERSION);
    if let Some(code) = daemon::reentry() {
        return ExitCode::from(u8::try_from(code).unwrap_or(1));
    }
    let arguments = std::env::args_os().collect::<Vec<OsString>>();
    let matches = match Cli::command().try_get_matches_from(&arguments) {
        Ok(matches) => matches,
        Err(error) => return parse_failure(error, &arguments),
    };
    let project_explicit =
        matches.value_source("project") == Some(clap::parser::ValueSource::CommandLine);
    let cli = match Cli::from_arg_matches(&matches) {
        Ok(cli) => cli,
        Err(error) => return parse_failure(error, &arguments),
    };
    let bounded_exit = cli.command.bounded_exit();
    match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
    {
        Ok(runtime) => {
            let code = runtime.block_on(run(cli, project_explicit));
            if bounded_exit {
                runtime.shutdown_timeout(EXIT_WAIT);
            }
            ExitCode::from(code)
        }
        Err(error) => {
            human::error(&format!("Simpleafy couldn't start: {error}"));
            ExitCode::from(Exit::Internal as u8)
        }
    }
}

fn wants_json(arguments: &[OsString]) -> bool {
    arguments
        .iter()
        .skip(1)
        .take_while(|argument| argument.as_os_str() != "--")
        .any(|argument| argument == "--json" || argument == "--events")
}

/// clap's message without colour, the `error: ` label or usage lines.
fn clap_message(error: &clap::Error) -> String {
    let rendered = error.render().to_string();
    let first = rendered
        .lines()
        .find(|line| !line.trim().is_empty())
        .unwrap_or_default()
        .trim();
    first.strip_prefix("error: ").unwrap_or(first).to_string()
}

fn parse_failure(error: clap::Error, arguments: &[OsString]) -> ExitCode {
    use clap::error::ErrorKind as Kind;
    if matches!(error.kind(), Kind::DisplayHelp | Kind::DisplayVersion) {
        let _ = error.print();
        return ExitCode::SUCCESS;
    }
    if wants_json(arguments) && error.kind() != Kind::DisplayHelpOnMissingArgumentOrSubcommand {
        let envelope = contract::error_envelope(None, &CliError::usage(clap_message(&error)), &[]);
        let mut stdout = std::io::stdout().lock();
        let _ = writeln!(stdout, "{envelope}");
        return ExitCode::from(Exit::Usage as u8);
    }
    error.exit()
}

async fn interrupted(stop: impl std::future::Future<Output = ()>) -> CliError {
    stop.await;
    contract::exit_error(Exit::Interrupted)
}

fn panic_error(payload: &(dyn std::any::Any + Send)) -> CliError {
    let said = payload
        .downcast_ref::<&str>()
        .map(|text| (*text).to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "no reason given".to_string());
    CliError::internal(format!("Simpleafy stopped on a bug: {said}"))
        .hint("Run the command again with RUST_BACKTRACE=1 and report the output as a bug.")
}

async fn guarded(
    work: impl std::future::Future<Output = Result<Outcome, CliError>>,
) -> Result<Outcome, CliError> {
    use futures_util::FutureExt;
    match std::panic::AssertUnwindSafe(work).catch_unwind().await {
        Ok(result) => result,
        Err(payload) => Err(panic_error(payload.as_ref())),
    }
}

pub async fn run(cli: Cli, project_explicit: bool) -> u8 {
    human::init_color(cli.global.color);
    let ctx = Context::from_global(&cli.global, project_explicit, cli.command.name());
    if let Some(config) = ctx.data_root().and_then(app_config::read_app_config) {
        simpleafy_core::download_sources::configure(
            simpleafy_core::download_sources::DownloadSettings::from_config(&config),
        );
    }
    let result = guarded(async {
        if cli.command.handles_interrupt() {
            cli.command.run(&ctx).await
        } else {
            let stop = daemon::serve::termination();
            tokio::select! {
                result = cli.command.run(&ctx) => result,
                error = interrupted(stop) => Err(error),
            }
        }
    })
    .await;
    finish(&ctx, result)
}

fn print_json(value: &serde_json::Value) {
    let mut stdout = std::io::stdout().lock();
    let _ = serde_json::to_writer(&mut stdout, value);
    let _ = writeln!(stdout);
    let _ = stdout.flush();
}

fn finish(ctx: &Context, result: Result<Outcome, CliError>) -> u8 {
    let warnings = ctx.warnings();
    match result {
        Ok(outcome) => {
            if ctx.json() && outcome.print_envelope {
                print_json(&contract::envelope(ctx.command(), &outcome, &warnings));
            }
            outcome.exit as u8
        }
        Err(error) => {
            if ctx.json() {
                print_json(&contract::error_envelope(
                    Some(ctx.command()),
                    &error,
                    &warnings,
                ));
            } else {
                human::error(&error.message);
                if let Some(hint) = &error.hint {
                    human::hint(hint);
                }
            }
            error.exit() as u8
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use commands::compile::Commands as CompileCommands;
    use contract::ErrorKind;

    #[tokio::test]
    async fn a_panic_in_a_command_is_an_internal_error_not_a_crash() {
        let error = guarded(async { panic!("the index is out of range") })
            .await
            .unwrap_err();
        assert_eq!(error.kind, ErrorKind::Internal);
        assert_eq!(error.exit(), Exit::Internal);
        assert!(error.message.contains("the index is out of range"));
        let reason = String::from("byte index 9 is not a char boundary");
        let error = guarded(async move { panic!("{reason}") })
            .await
            .unwrap_err();
        assert!(error.message.contains("byte index 9"));
        assert!(error.hint.is_some());
        let envelope = contract::error_envelope(Some("check"), &error, &[]);
        assert_eq!(envelope["ok"], false);
        assert_eq!(envelope["error"]["code"], "internal");
        assert!(guarded(async { Ok(Outcome::printed()) }).await.is_ok());
    }

    #[test]
    fn compile_timeout_is_explicit_and_nonzero() {
        let cli = Cli::try_parse_from(["simpleafy", "compile", "--timeout", "900"]).unwrap();
        let Command::Compile(CompileCommands::Compile(command)) = cli.command else {
            panic!("expected compile command");
        };
        assert_eq!(command.timeout_seconds, 900);
        assert!(Cli::try_parse_from(["simpleafy", "compile", "--timeout", "0"]).is_err());
    }

    #[test]
    fn command_names_preserve_the_public_cli_contract() {
        for (arguments, name) in [
            (vec!["simpleafy", "check"], "check"),
            (vec!["simpleafy", "lint"], "lint"),
            (vec!["simpleafy", "mcp"], "mcp"),
            (vec!["simpleafy", "compile"], "compile"),
        ] {
            assert_eq!(Cli::try_parse_from(arguments).unwrap().command.name(), name);
        }
    }

    #[test]
    fn global_options_parse_anywhere() {
        let cli = Cli::try_parse_from([
            "simpleafy",
            "compile",
            "--json",
            "-q",
            "--log",
            "none",
            "--color",
            "never",
            "--no-input",
        ])
        .unwrap();
        assert!(cli.global.json && cli.global.quiet && cli.global.no_input);
        assert_eq!(cli.global.log, Some(contract::LogMode::None));
        assert!(Cli::try_parse_from(["simpleafy", "-C", "a\u{7}b", "compile"]).is_err());
    }

    #[test]
    fn json_usage_errors_are_detected_before_the_separator() {
        let arguments = |values: &[&str]| values.iter().map(OsString::from).collect::<Vec<_>>();
        assert!(wants_json(&arguments(&[
            "simpleafy",
            "--json",
            "compile",
            "--timeout",
            "0"
        ])));
        assert!(wants_json(&arguments(&[
            "simpleafy",
            "compile",
            "--events"
        ])));
        assert!(!wants_json(&arguments(&[
            "simpleafy",
            "compile",
            "--",
            "--json"
        ])));
    }
}
