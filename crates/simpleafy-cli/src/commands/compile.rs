use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use clap::Args;
use serde_json::{json, Value};
use simpleafy_core::engine_spec::EngineFlags;

use super::common::{build_json, print_build, CliCompiler};
use super::CommandModule;
use crate::contract::{event_line, path_arg, CliError, Context, Exit, LogMode, Outcome};
use crate::engine::{build_opened, open_project, BuildRequest, OpenedProject};
use crate::native::{ignored_flags, CompilerLog};

const DEFAULT_TIMEOUT_SECONDS: u64 = 300;

#[derive(Debug, clap::Subcommand)]
pub enum Commands {
    /// Compile the project PDF
    Compile(CompileArgs),
}

#[derive(Clone, Debug, Args)]
pub struct CompileArgs {
    #[arg(long, help = "Do not download compiler resources")]
    pub offline: bool,
    #[arg(long, help = "Use the engine's fastest supported build mode")]
    pub fast: bool,
    #[arg(long, help = "Stop after the first document error")]
    pub halt_on_error: bool,
    #[arg(
        long = "timeout",
        default_value_t = DEFAULT_TIMEOUT_SECONDS,
        value_name = "SECONDS",
        value_parser = clap::value_parser!(u64).range(1..),
        help = "Stop a compiler that exceeds this duration"
    )]
    pub timeout_seconds: u64,
    #[arg(
        long,
        value_name = "FILE",
        help = "Build this file instead of the project's main document"
    )]
    pub main: Option<String>,
    #[arg(
        long,
        value_enum,
        value_name = "COMPILER",
        help = "The LaTeX compiler latexmk runs"
    )]
    pub compiler: Option<CliCompiler>,
    #[arg(short = 'o', long = "output", value_name = "PATH", value_parser = path_arg, help = "Copy the PDF here after a good build (a .pdf file or a folder)")]
    pub output: Option<PathBuf>,
}

impl CompileArgs {
    pub fn flags(&self) -> EngineFlags {
        EngineFlags {
            offline: self.offline,
            fast: self.fast,
            halt_on_error: self.halt_on_error,
        }
    }
}

impl CommandModule for Commands {
    fn name(&self) -> &'static str {
        match self {
            Self::Compile(_) => "compile",
        }
    }

    async fn run(self, ctx: &Context) -> Result<Outcome, CliError> {
        match self {
            Self::Compile(args) => run_compile(ctx, args).await,
        }
    }
}

fn streams_compiler_output(ctx: &Context) -> bool {
    !ctx.json() && !ctx.quiet() && ctx.log_mode() == LogMode::Full
}

fn request_for(ctx: &Context, args: &CompileArgs) -> BuildRequest {
    let log = if streams_compiler_output(ctx) {
        CompilerLog::new(crate::human::stream)
    } else {
        CompilerLog::default()
    };
    let on_lock_wait: Arc<dyn Fn() + Send + Sync> = {
        let json = ctx.json();
        let events = ctx.events();
        let quiet = ctx.quiet();
        let command = ctx.command();
        Arc::new(move || {
            if events {
                crate::human::out_line(&event_line(command, "lock_wait", Value::Null));
            } else if !json && !quiet {
                crate::human::note(
                    "Waiting for another Simpleafy build of this project to finish.",
                );
            }
        })
    };
    BuildRequest {
        flags: args.flags(),
        timeout: Duration::from_secs(args.timeout_seconds),
        main: args.main.clone(),
        compiler: args.compiler.map(Into::into),
        output: args.output.clone(),
        log,
        on_lock_wait: Some(on_lock_wait),
    }
}

fn warn_ignored_flags(ctx: &Context, opened: &OpenedProject, args: &CompileArgs) {
    let Ok(engine) = opened.workspace.manifest().engine() else {
        return;
    };
    if args.fast
        && engine == simpleafy_core::Engine::Tectonic
        && opened.workspace.manifest().tectonic_mode
            != Some(simpleafy_core::tectonic_project::TectonicMode::V1)
        && opened
            .workspace
            .root()
            .join(simpleafy_core::tectonic_project::MANIFEST)
            .is_file()
    {
        ctx.warn("build.flag_ignored", "--fast is ignored for Tectonic V2 project builds, which run the complete project profile.");
    }
    for flag in ignored_flags(args.flags(), engine) {
        ctx.warn(
            "build.flag_ignored",
            format!(
                "{flag} is ignored for {} projects.",
                engine.canonical_name()
            ),
        );
    }
}

fn open(ctx: &Context, args: &CompileArgs) -> Result<OpenedProject, CliError> {
    let opened = open_project(
        ctx.project(),
        args.main.as_deref(),
        args.compiler.map(Into::into),
    )?;
    for warning in &opened.warnings {
        ctx.warn(warning.code.clone(), warning.message.clone());
    }
    warn_ignored_flags(ctx, &opened, args);
    Ok(opened)
}

async fn run_compile(ctx: &Context, args: CompileArgs) -> Result<Outcome, CliError> {
    let opened = open(ctx, &args)?;
    let request = request_for(ctx, &args);
    ctx.event(
        "build_started",
        json!({
            "main_document": opened.workspace.manifest().main_doc,
            "build_directory": opened.workspace.build_dir_path(),
        }),
    )?;
    let result = build_opened(&opened, &request).await?;
    for warning in &result.warnings {
        ctx.warn(warning.code.clone(), warning.message.clone());
    }
    print_build(ctx, &result, streams_compiler_output(ctx));
    let fields = json!({"build": build_json(&result, ctx.log_mode())});
    Ok(if result.ok {
        Outcome::success(fields)
    } else {
        Outcome::failure(Exit::BuildFailed, fields)
    })
}
