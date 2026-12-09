#[cfg(unix)]
use super::remove_links;
use super::{
    append_bounded, apply_tex_output_notes, biber_log_notes, detect_latexmk_flavor, dotted,
    executable_name, fingerprint_file, parse_errors, read_stream, relative_to, run_command,
    seed_staging, tlmgr_hint, tlmgr_program, with_bundle_fetch_notes, BuildCommand, BuildError,
    BuildOptions, BuildTools, CompilerLog, InPlaceOutputs, Launch, NativeCompiler,
    BUNDLE_FALLBACK_NOTE, LOG_TRUNCATION_MARKER, MAX_LOG_BYTES,
};
use crate::contract::ErrorKind as CliErrorKind;
use simpleafy_core::build_output::{BuildLock, OutputStaging};
#[cfg(unix)]
use simpleafy_core::engine_spec::compiler_crash_note;
use simpleafy_core::engine_spec::{self, is_bundle_fetch_failure, ENTRY_STEM, ENTRY_TEX};
use simpleafy_core::source_places::BuildBefore;
use simpleafy_core::tex_distro::find_tool_in_dir;
use simpleafy_core::{Engine, ErrorKind, InitOptions, ProjectManifest, TexFlavor, Workspace};
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tempfile::TempDir;
use tokio::io::AsyncReadExt;

fn workspace_for_engine(
    directory: &TempDir,
    engine: Engine,
    tex_flavor: Option<&str>,
) -> Workspace {
    let main_document = engine.default_main_document();
    std::fs::write(directory.path().join(main_document), "document").unwrap();
    Workspace::from_manifest(
        directory.path(),
        ProjectManifest {
            name: "Compiler contract".into(),
            main_doc: main_document.into(),
            engine: engine.manifest_name().into(),
            tex_flavor: tex_flavor.map(str::to_string),
            ..ProjectManifest::default()
        },
    )
    .unwrap()
}

fn arguments(command: &BuildCommand) -> Vec<String> {
    command
        .arguments
        .iter()
        .map(|value| value.to_string_lossy().into_owned())
        .collect()
}

fn environment(command: &BuildCommand) -> BTreeMap<&'static str, String> {
    command
        .environment
        .iter()
        .map(|(name, value)| (*name, value.to_string_lossy().into_owned()))
        .collect()
}

fn compiler_fixture(directory: &TempDir, failure: bool) -> PathBuf {
    crate::support::compiler_fixture(directory.path(), failure)
}

fn launch<'a>(
    executable: &'a Path,
    arguments: &'a [OsString],
    working_directory: &'a Path,
    environment: &'a [(&'static str, OsString)],
) -> Launch<'a> {
    Launch {
        executable,
        arguments,
        working_directory,
        environment,
        unset: &[],
        variables: &[],
    }
}

#[tokio::test]
async fn compiler_output_keeps_characters_split_between_reads() {
    let text = "kapitoly/úvod.typ:1:9: error: x";
    let bytes = text.as_bytes();
    let cut = text.find('ú').unwrap() + 1;
    let emitted = Arc::new(Mutex::new(String::new()));
    let sink_emitted = emitted.clone();
    let sink = CompilerLog::new(move |chunk| sink_emitted.lock().unwrap().push_str(chunk));
    let output = read_stream((&bytes[..cut]).chain(&bytes[cut..]), sink)
        .await
        .unwrap();
    assert_eq!(output, text);
    assert_eq!(*emitted.lock().unwrap(), text);
}

#[test]
fn debug_build_records_the_compilation_target() {
    assert!(option_env!("SIMPLEAFY_BUILD_TARGET").is_some_and(|target| !target.is_empty()));
}

#[test]
fn output_fingerprint_includes_length_and_contents() {
    let directory = TempDir::new().unwrap();
    let first = directory.path().join("first.pdf");
    let second = directory.path().join("second.pdf");
    std::fs::write(&first, "one").unwrap();
    std::fs::write(&second, "two").unwrap();
    let first_id = fingerprint_file(&first).unwrap();
    let second_id = fingerprint_file(&second).unwrap();
    assert!(first_id.starts_with("pdf-sha256:3:"));
    assert_ne!(first_id, second_id);
}

#[test]
fn latexmk_flavor_detects_unicode_documents() {
    let directory = TempDir::new().unwrap();
    let source = directory.path().join("main.tex");
    std::fs::write(&source, "\\usepackage{fontspec}").unwrap();
    assert_eq!(detect_latexmk_flavor(&source).unwrap(), TexFlavor::Xelatex);
}

#[test]
fn latexmk_flavor_honors_magic_comments_and_safe_default() {
    let directory = TempDir::new().unwrap();
    let source = directory.path().join("main.tex");
    for (content, expected) in [
        ("% !TeX program = xelatex", TexFlavor::Xelatex),
        ("% !TeX engine = lualatex", TexFlavor::Lualatex),
        ("% !TeX program = pdflatex", TexFlavor::Pdflatex),
        ("% !TeX program = uplatex", TexFlavor::Uplatex),
        ("% !TeX program = platex", TexFlavor::Platex),
        ("\\documentclass[uplatex]{jsarticle}", TexFlavor::Uplatex),
        ("\\documentclass{article}", TexFlavor::Pdflatex),
    ] {
        std::fs::write(&source, content).unwrap();
        assert_eq!(detect_latexmk_flavor(&source).unwrap(), expected);
    }
}

#[cfg(unix)]
#[test]
fn latexmk_finds_bibliographies_in_a_folder_named_with_a_colon() {
    let tools_directory = TempDir::new().unwrap();
    let latexmk = tools_directory.path().join(executable_name("latexmk"));
    std::fs::write(&latexmk, "tool").unwrap();
    let compiler = NativeCompiler::new(BuildTools {
        latexmk: Some(latexmk),
        ..BuildTools::default()
    });
    let parent = TempDir::new().unwrap();
    let search_paths = |folder: &str| -> BTreeMap<&'static str, String> {
        let project = parent.path().join(folder);
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(project.join("main.tex"), "document").unwrap();
        let workspace = Workspace::from_manifest(
            &project,
            ProjectManifest {
                name: folder.into(),
                main_doc: "main.tex".into(),
                engine: Engine::Latexmk.manifest_name().into(),
                ..ProjectManifest::default()
            },
        )
        .unwrap();
        let build = workspace.prepare_build().unwrap();
        environment(
            &compiler
                .command(&build, BuildOptions::default(), true)
                .unwrap(),
        )
        .into_iter()
        .filter(|(name, _)| simpleafy_core::BIBTEX_SEARCH_VARIABLES.contains(name))
        .collect()
    };
    let colon = search_paths("Thesis 2024:25");
    for name in simpleafy_core::BIBTEX_SEARCH_VARIABLES {
        assert!(colon[name].starts_with("../..:"), "{name} {colon:?}");
    }
    assert!(search_paths("Thesis 2024-25").is_empty());
}

fn tex_project(
    folder: &Path,
    main_doc: &str,
    engine: Engine,
    compile_dir: Option<&str>,
) -> Workspace {
    let main = folder.join(main_doc);
    std::fs::create_dir_all(main.parent().unwrap()).unwrap();
    std::fs::write(
        main,
        "\\documentclass{article}\n\\begin{document}\n\\bibliography{refs}\n\\end{document}\n",
    )
    .unwrap();
    Workspace::from_manifest(
        folder,
        ProjectManifest {
            name: "paper".into(),
            main_doc: main_doc.into(),
            engine: engine.manifest_name().into(),
            compile_dir: compile_dir.map(str::to_owned),
            ..ProjectManifest::default()
        },
    )
    .unwrap()
}

fn tool_in(folder: &Path, name: &str) -> PathBuf {
    let tool = folder.join(executable_name(name));
    std::fs::write(&tool, name).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tool, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    tool
}

#[cfg(target_os = "macos")]
fn universal_biber() -> Vec<u8> {
    use simpleafy_core::biber_env::{CPU_TYPE_ARM64, CPU_TYPE_X86_64, FAT_MAGIC};
    let mut file = Vec::new();
    file.extend_from_slice(&FAT_MAGIC.to_be_bytes());
    file.extend_from_slice(&2u32.to_be_bytes());
    for (cpu_type, offset) in [(CPU_TYPE_X86_64, 4096u32), (CPU_TYPE_ARM64, 8192)] {
        file.extend_from_slice(&cpu_type.to_be_bytes());
        file.extend_from_slice(&0u32.to_be_bytes());
        file.extend_from_slice(&offset.to_be_bytes());
        file.extend_from_slice(&8u32.to_be_bytes());
        file.extend_from_slice(&12u32.to_be_bytes());
    }
    file.resize(8200, 7);
    file
}

#[test]
fn latexmk_unpacks_for_the_biber_it_runs_and_tectonic_keeps_its_own() {
    let tools_directory = TempDir::new().unwrap();
    let data = TempDir::new().unwrap();
    let app = TempDir::new().unwrap();
    let latexmk = tool_in(tools_directory.path(), "latexmk");
    let tectonic = tool_in(app.path(), "tectonic");
    let system_biber = tool_in(tools_directory.path(), "biber");
    let tectonic_biber = tool_in(app.path(), "tectonic-biber");
    let compiler = NativeCompiler::new(BuildTools {
        latexmk: Some(latexmk),
        tectonic: Some(tectonic),
        tectonic_biber: Some(tectonic_biber.clone()),
        data_root: Some(data.path().to_path_buf()),
        ..BuildTools::default()
    });
    let unpack_for = |biber: &Path| {
        simpleafy_core::biber_env::unpack_dir_for(data.path(), biber)
            .unwrap()
            .to_string_lossy()
            .into_owned()
    };

    let project = TempDir::new().unwrap();
    let workspace = tex_project(project.path(), "main.tex", Engine::Latexmk, None);
    let build = workspace.prepare_build().unwrap();
    let command = compiler
        .command(&build, BuildOptions::default(), true)
        .unwrap();
    assert_eq!(
        environment(&command)[simpleafy_core::biber_env::UNPACK_ENV],
        unpack_for(&system_biber)
    );

    let project = TempDir::new().unwrap();
    let workspace = tex_project(project.path(), "main.tex", Engine::Tectonic, None);
    let build = workspace.prepare_build().unwrap();
    let command = compiler
        .command(&build, BuildOptions::default(), true)
        .unwrap();
    let variables = environment(&command);
    assert_eq!(
        variables[simpleafy_core::biber_env::UNPACK_ENV],
        unpack_for(&tectonic_biber)
    );
    let unpack_root = simpleafy_core::biber_env::unpack_root(data.path());
    assert!(!std::env::split_paths(&variables["PATH"]).any(|dir| dir.starts_with(&unpack_root)));
}

#[cfg(target_os = "macos")]
#[test]
fn a_universal_biber_runs_from_its_thin_copy_under_latexmk() {
    let tools_directory = TempDir::new().unwrap();
    let data = TempDir::new().unwrap();
    let latexmk = tool_in(tools_directory.path(), "latexmk");
    let biber = tools_directory.path().join("biber");
    std::fs::write(&biber, universal_biber()).unwrap();
    let compiler = NativeCompiler::new(BuildTools {
        latexmk: Some(latexmk),
        data_root: Some(data.path().to_path_buf()),
        ..BuildTools::default()
    });
    let project = TempDir::new().unwrap();
    let workspace = tex_project(project.path(), "main.tex", Engine::Latexmk, None);
    let build = workspace.prepare_build().unwrap();
    let command = compiler
        .command(&build, BuildOptions::default(), true)
        .unwrap();
    let variables = environment(&command);
    let unpack = simpleafy_core::biber_env::unpack_dir_for(data.path(), &biber).unwrap();
    assert_eq!(
        variables[simpleafy_core::biber_env::UNPACK_ENV],
        unpack.to_string_lossy()
    );
    let first = std::env::split_paths(&variables["PATH"]).next().unwrap();
    assert_eq!(first, unpack.join("bin"));
    assert_eq!(std::fs::read(first.join("biber")).unwrap().len(), 8);
}

#[test]
fn a_kept_bib_copy_goes_before_tectonic_runs() {
    let tools_directory = TempDir::new().unwrap();
    let tectonic = tool_in(tools_directory.path(), "tectonic");
    let compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(tectonic),
        ..BuildTools::default()
    });
    let project = TempDir::new().unwrap();
    let workspace = tex_project(project.path(), "main.tex", Engine::Tectonic, None);
    let build = workspace.prepare_build().unwrap();
    let copy = build.build_directory().join("refs.bib");
    let own = build
        .build_directory()
        .join(format!("{ENTRY_STEM}-blx.bib"));
    std::fs::write(&copy, "stale").unwrap();
    std::fs::write(&own, "keep").unwrap();
    compiler
        .command(&build, BuildOptions::default(), true)
        .unwrap();
    assert!(!copy.exists());
    assert!(own.exists());
}

#[test]
fn a_shipped_bbl_reaches_tectonic_through_the_entry_and_latexmk_through_the_build_folder() {
    let tools_directory = TempDir::new().unwrap();
    let tectonic = tool_in(tools_directory.path(), "tectonic");
    let latexmk = tool_in(tools_directory.path(), "latexmk");
    let compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(tectonic),
        latexmk: Some(latexmk),
        ..BuildTools::default()
    });

    let project = TempDir::new().unwrap();
    let workspace = tex_project(project.path(), "main.tex", Engine::Tectonic, None);
    std::fs::write(project.path().join("main.bbl"), "shipped").unwrap();
    let build = workspace.prepare_build().unwrap();
    compiler
        .command(&build, BuildOptions::default(), true)
        .unwrap();
    let entry = std::fs::read_to_string(build.build_directory().join(ENTRY_TEX)).unwrap();
    assert!(entry.contains("\\input{\\detokenize{main.bbl}}"), "{entry}");

    let project = TempDir::new().unwrap();
    let workspace = tex_project(project.path(), "main.tex", Engine::Latexmk, None);
    std::fs::write(project.path().join("main.bbl"), "shipped").unwrap();
    let build = workspace.prepare_build().unwrap();
    compiler
        .command(&build, BuildOptions::default(), true)
        .unwrap();
    let seeded = build.build_directory().join(format!("{ENTRY_STEM}.bbl"));
    assert_eq!(std::fs::read_to_string(&seeded).unwrap(), "shipped");

    std::fs::remove_file(&seeded).unwrap();
    std::fs::write(project.path().join("refs.bib"), "").unwrap();
    compiler
        .command(&build, BuildOptions::default(), true)
        .unwrap();
    assert!(!seeded.exists());
}

#[test]
fn latexmk_builds_start_with_a_build_folder_for_every_included_folder() {
    let tools_directory = TempDir::new().unwrap();
    let latexmk = tool_in(tools_directory.path(), "latexmk");
    let compiler = NativeCompiler::new(BuildTools {
        latexmk: Some(latexmk),
        ..BuildTools::default()
    });
    let project = TempDir::new().unwrap();
    let workspace = tex_project(project.path(), "main.tex", Engine::Latexmk, None);
    // Five or more included folders used to fail the first build with
    // "I can't write on file `Ch5/ch5.aux'".
    for index in 1..=7 {
        let folder = project.path().join(format!("Ch{index}"));
        std::fs::create_dir(&folder).unwrap();
        std::fs::write(folder.join(format!("ch{index}.tex")), "Text.").unwrap();
    }
    let build = workspace.prepare_build().unwrap();
    compiler
        .command(&build, BuildOptions::default(), true)
        .unwrap();
    for index in 1..=7 {
        let folder = build.build_directory().join(format!("Ch{index}"));
        assert!(folder.is_dir(), "{}", folder.display());
    }
}

#[test]
fn only_a_failed_latexmk_build_blames_a_bibliography_path_bibtex_cannot_follow() {
    for (engine, succeeded, expected) in [
        (Engine::Latexmk, false, true),
        (Engine::Latexmk, true, false),
        (Engine::Tectonic, false, false),
    ] {
        let project = TempDir::new().unwrap();
        let workspace = tex_project(project.path(), "paper/main.tex", engine, Some("paper"));
        let build = workspace.prepare_build().unwrap();
        let out = TempDir::new().unwrap();
        std::fs::write(
            out.path().join(format!("{ENTRY_STEM}.blg")),
            "I couldn't open database file ../refs.bib\n",
        )
        .unwrap();
        let (mut log, mut errors) = (String::new(), Vec::new());
        apply_tex_output_notes(
            &build,
            out.path(),
            &BuildBefore::default(),
            succeeded,
            true,
            &mut log,
            &mut errors,
        );
        assert_eq!(
            errors
                .iter()
                .any(|error| error.code.as_deref() == Some("tex.bibliography_above_main")),
            expected,
            "{engine:?} succeeded={succeeded}"
        );
        let (mut log, mut errors) = (String::new(), Vec::new());
        apply_tex_output_notes(
            &build,
            out.path(),
            &BuildBefore::default(),
            succeeded,
            false,
            &mut log,
            &mut errors,
        );
        assert!(
            errors.is_empty(),
            "a .blg from an earlier build blamed a run where TeX never started: {errors:?}"
        );
    }
}

#[test]
fn a_bibtex_error_points_at_the_bib_line_and_only_fails_a_latexmk_build() {
    let blg = concat!(
        "This is BibTeX, Version 0.99d (TeX Live 2025)\n",
        "Database file #1: refs.bib\n",
        "Repeated entry---line 2 of file refs.bib\n",
        " : @article{knuth84,\n",
        "I'm skipping whatever remains of this entry\n",
    );
    for (engine, kind) in [(Engine::Tectonic, "warning"), (Engine::Latexmk, "error")] {
        let project = TempDir::new().unwrap();
        let workspace = tex_project(project.path(), "main.tex", engine, None);
        std::fs::write(project.path().join("refs.bib"), "@article{knuth84,\n").unwrap();
        let build = workspace.prepare_build().unwrap();
        let out = TempDir::new().unwrap();
        std::fs::write(out.path().join(format!("{ENTRY_STEM}.blg")), blg).unwrap();
        let read = format!("(main.tex ({ENTRY_STEM}.bbl))\n");

        let (mut log, mut errors) = (read.clone(), Vec::new());
        let rows = apply_tex_output_notes(
            &build,
            out.path(),
            &BuildBefore::default(),
            true,
            true,
            &mut log,
            &mut errors,
        );
        assert_eq!(errors.len(), 1, "{engine:?}");
        assert_eq!(
            (
                errors[0].kind.as_str(),
                errors[0].file.as_deref(),
                errors[0].line,
                errors[0].code.as_deref()
            ),
            (
                kind,
                Some("refs.bib"),
                Some(2),
                Some("tex.bibtex_entry_skipped")
            ),
            "{engine:?}"
        );
        assert_eq!(rows.len(), 1, "{engine:?}");
        assert_eq!(
            (rows[0].file.as_deref(), rows[0].line),
            (Some("refs.bib"), Some(2))
        );

        let (mut log, mut errors) = (read, Vec::new());
        let rows = apply_tex_output_notes(
            &build,
            out.path(),
            &BuildBefore::default(),
            true,
            false,
            &mut log,
            &mut errors,
        );
        assert!(
            errors.is_empty() && rows.is_empty(),
            "a .blg from an earlier build was read for a run where TeX never started"
        );
    }
}

#[test]
fn a_latexmk_startup_failure_is_an_error_and_not_an_empty_list() {
    let errors = parse_errors(
        Engine::Latexmk,
        "Latexmk: Initialization file './.simpleafy/build/.simpleafy-latexmkrc' gave an error:\n     Unterminated \\g... pattern in regex\n\nLatexmk: Stopping because of problem with rc file\n",
    );
    assert_eq!(errors.len(), 1, "{errors:?}");
    assert_eq!(errors[0].code.as_deref(), Some("tex.latexmk_stopped"));
}

fn external_build(root: &Path, name: &str) -> PathBuf {
    let directory = root.join(name);
    std::fs::create_dir_all(&directory).unwrap();
    directory
}

#[test]
fn compiler_output_is_utf8_safe_and_bounded() {
    let mut output = "x".repeat(MAX_LOG_BYTES - 1);
    append_bounded(&mut output, "éclair".as_bytes());
    assert_eq!(output.len(), MAX_LOG_BYTES);
    assert!(output.ends_with(LOG_TRUNCATION_MARKER));
    assert!(!output.contains('é'));
    let length = output.len();
    append_bounded(&mut output, b"ignored");
    assert_eq!(output.len(), length);

    let mut exact = "x".repeat(MAX_LOG_BYTES);
    append_bounded(&mut exact, b"");
    assert!(!exact.ends_with(LOG_TRUNCATION_MARKER));
    append_bounded(&mut exact, b"overflow");
    assert_eq!(exact.len(), MAX_LOG_BYTES);
    assert!(exact.ends_with(LOG_TRUNCATION_MARKER));
}

#[tokio::test]
async fn native_builds_keep_the_last_good_pdf_when_a_build_fails() {
    let tools_directory = TempDir::new().unwrap();
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Tectonic, None);
    let success_compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(compiler_fixture(&tools_directory, false)),
        ..BuildTools::default()
    });

    let result = success_compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(result.ok, "{}", result.log);
    assert!(result.log.contains("fixture-ok:main.tex"), "{}", result.log);
    assert!(result.errors.is_empty());
    let pdf = result.output.clone().unwrap();
    assert!(pdf.ends_with("_simpleafy_entry.pdf") && pdf.is_file());
    assert!(result
        .output_id
        .as_deref()
        .is_some_and(|value| value.starts_with("pdf-sha256:")));
    assert!(result.fresh);
    let good = std::fs::read(&pdf).unwrap();

    let failed_compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(compiler_fixture(&tools_directory, true)),
        ..BuildTools::default()
    });
    let result = failed_compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(!result.ok);
    assert!(!result.fresh);
    assert_eq!(result.output, None);
    assert_eq!(result.output_id, None);
    assert_eq!(result.previous_output.as_deref(), Some(pdf.as_path()));
    assert_eq!(std::fs::read(&pdf).unwrap(), good);
    assert_eq!(result.errors.len(), 1);
    assert_eq!(result.errors[0].message, "Fixture failure");
    let leftovers: Vec<_> = std::fs::read_dir(workspace.build_dir_path())
        .unwrap()
        .filter_map(std::result::Result::ok)
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with(simpleafy_core::build_output::STAGING_PREFIX)
        })
        .collect();
    assert!(leftovers.is_empty());
}

fn latexmk_compiler(tools_directory: &TempDir, failure: bool) -> NativeCompiler {
    NativeCompiler::new(BuildTools {
        latexmk: Some(compiler_fixture(tools_directory, failure)),
        ..BuildTools::default()
    })
}

fn staging_leftovers(build_dir: &Path) -> Vec<String> {
    std::fs::read_dir(build_dir)
        .unwrap()
        .filter_map(std::result::Result::ok)
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with(simpleafy_core::build_output::STAGING_PREFIX))
        .collect()
}

#[cfg(unix)]
#[tokio::test]
async fn latexmk_never_writes_through_a_link_planted_in_the_build_folder() {
    use std::os::unix::fs::symlink;
    let tools_directory = TempDir::new().unwrap();
    let project = TempDir::new().unwrap();
    let outside = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Latexmk, Some("pdflatex"));
    let build = workspace.prepare_build().unwrap();
    let build_dir = build.build_directory().to_path_buf();
    let victim = outside.path().join("bashrc");
    std::fs::write(&victim, "export PATH=safe\n").unwrap();
    symlink(&victim, build_dir.join("_simpleafy_entry.pdf")).unwrap();
    symlink(&victim, build_dir.join("_simpleafy_entry.log")).unwrap();
    symlink(&victim, build_dir.join("_simpleafy_entry.synctex.gz")).unwrap();
    symlink(&victim, build_dir.join("_simpleafy_entry.aux")).unwrap();
    symlink(outside.path(), build_dir.join("chapters")).unwrap();
    std::fs::create_dir(build_dir.join("deeper")).unwrap();
    symlink(&victim, build_dir.join("deeper/part.aux")).unwrap();

    let result = latexmk_compiler(&tools_directory, false)
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();

    assert!(result.ok, "{}", result.log);
    assert_eq!(
        std::fs::read_to_string(&victim).unwrap(),
        "export PATH=safe\n"
    );
    let pdf = build_dir.join("_simpleafy_entry.pdf");
    assert!(std::fs::symlink_metadata(&pdf).unwrap().is_file());
    assert_eq!(std::fs::read(&pdf).unwrap(), b"%PDF-1.7\nfixture\n");
    for name in [
        "_simpleafy_entry.log",
        "_simpleafy_entry.synctex.gz",
        "_simpleafy_entry.aux",
        "chapters",
        "deeper/part.aux",
    ] {
        assert!(
            std::fs::symlink_metadata(build_dir.join(name)).is_err(),
            "{name} is still there"
        );
    }
    assert!(outside.path().join("bashrc").is_file());
}

#[cfg(unix)]
#[test]
fn the_link_sweep_removes_special_files_without_opening_them() {
    let build = TempDir::new().unwrap();
    let pipe = build.path().join("_simpleafy_entry.log");
    let c_path = std::ffi::CString::new(pipe.to_str().unwrap()).unwrap();
    assert_eq!(unsafe { libc::mkfifo(c_path.as_ptr(), 0o600) }, 0);
    std::fs::write(build.path().join("_simpleafy_entry.aux"), "aux").unwrap();
    let staging = build.path().join(format!(
        "{}1-abc",
        simpleafy_core::build_output::STAGING_PREFIX
    ));
    std::fs::create_dir(&staging).unwrap();
    std::os::unix::fs::symlink(build.path(), staging.join("loop")).unwrap();

    remove_links(build.path(), 0).unwrap();

    assert!(std::fs::symlink_metadata(&pipe).is_err());
    assert_eq!(
        std::fs::read_to_string(build.path().join("_simpleafy_entry.aux")).unwrap(),
        "aux"
    );
    assert!(std::fs::symlink_metadata(staging.join("loop")).is_ok());
}

#[tokio::test]
async fn a_failed_latexmk_build_keeps_the_last_good_pdf() {
    let tools_directory = TempDir::new().unwrap();
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Latexmk, Some("pdflatex"));
    let compiler = latexmk_compiler(&tools_directory, false);
    let good = compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(good.ok && good.fresh, "{}", good.log);
    let pdf = good.output.clone().unwrap();
    assert_eq!(std::fs::read(&pdf).unwrap(), b"%PDF-1.7\nfixture\n");
    let synctex = pdf.with_file_name("_simpleafy_entry.synctex.gz");
    std::fs::write(&synctex, b"good synctex").unwrap();
    let database = pdf.with_file_name("_simpleafy_entry.fdb_latexmk");
    std::fs::write(&database, b"good run").unwrap();
    let tex_log = pdf.with_file_name("_simpleafy_entry.log");
    std::fs::write(&tex_log, b"good log").unwrap();

    // latexmk -f writes a best-effort PDF over it, and fails.
    std::fs::write(project.path().join("main.tex"), "fixture-partial-pdf").unwrap();
    let failed = compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(!failed.ok, "{}", failed.log);
    assert!(!failed.fresh);
    assert_eq!(failed.output, None);
    assert_eq!(failed.output_id, None);
    assert_eq!(failed.previous_output.as_deref(), Some(pdf.as_path()));
    assert_eq!(std::fs::read(&pdf).unwrap(), b"%PDF-1.7\nfixture\n");
    assert_eq!(std::fs::read(&synctex).unwrap(), b"good synctex");
    assert!(staging_leftovers(&workspace.build_dir_path()).is_empty());
    assert!(!database.exists());
    assert!(!tex_log.exists());
}

#[tokio::test]
async fn a_good_latexmk_build_keeps_its_database_for_the_next_no_op() {
    let tools_directory = TempDir::new().unwrap();
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Latexmk, Some("pdflatex"));
    let compiler = latexmk_compiler(&tools_directory, false);
    let first = compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    let database = first
        .output
        .unwrap()
        .with_file_name("_simpleafy_entry.fdb_latexmk");
    std::fs::write(&database, b"good run").unwrap();
    let second = compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(second.ok, "{}", second.log);
    assert_eq!(std::fs::read(&database).unwrap(), b"good run");
}

#[test]
fn a_rebuild_after_a_failure_trusts_a_log_with_the_same_bytes() {
    let build = TempDir::new().unwrap();
    let log = build.path().join("_simpleafy_entry.log");
    std::fs::write(&log, "! Undefined control sequence.").unwrap();
    let mut failed = InPlaceOutputs::prepare(build.path()).unwrap();
    failed.finish(false);
    drop(failed);

    let rebuild = InPlaceOutputs::prepare(build.path()).unwrap();
    std::fs::write(&log, "! Undefined control sequence.").unwrap();
    assert!(rebuild.is_fresh(&log));
}

#[test]
fn an_interrupted_latexmk_build_keeps_the_earlier_database() {
    let build = TempDir::new().unwrap();
    let database = build.path().join("_simpleafy_entry.fdb_latexmk");
    std::fs::write(&database, b"good run").unwrap();
    drop(InPlaceOutputs::prepare(build.path()).unwrap());
    assert!(database.is_file());
}

#[tokio::test]
async fn a_failed_first_latexmk_build_leaves_no_pdf_behind() {
    let tools_directory = TempDir::new().unwrap();
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Latexmk, Some("pdflatex"));
    std::fs::write(project.path().join("main.tex"), "fixture-partial-pdf").unwrap();
    let failed = latexmk_compiler(&tools_directory, false)
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(!failed.ok);
    assert_eq!((failed.output, failed.previous_output), (None, None));
    assert!(!workspace
        .build_dir_path()
        .join("_simpleafy_entry.pdf")
        .exists());
    assert!(staging_leftovers(&workspace.build_dir_path()).is_empty());
}

#[test]
fn a_latexmk_build_that_never_finished_puts_the_last_good_outputs_back() {
    let build = TempDir::new().unwrap();
    let pdf = build.path().join("_simpleafy_entry.pdf");
    std::fs::write(&pdf, "good").unwrap();
    {
        let _running = InPlaceOutputs::prepare(build.path()).unwrap();
        std::fs::write(&pdf, "gar").unwrap();
        std::fs::write(build.path().join("_simpleafy_entry.log"), "log").unwrap();
    }
    assert_eq!(std::fs::read_to_string(&pdf).unwrap(), "good");
    assert!(build.path().join("_simpleafy_entry.log").is_file());
    assert!(staging_leftovers(build.path()).is_empty());

    let mut quiet = InPlaceOutputs::prepare(build.path()).unwrap();
    let before = std::fs::metadata(&pdf).unwrap().modified().unwrap();
    quiet.finish(false);
    assert_eq!(std::fs::metadata(&pdf).unwrap().modified().unwrap(), before);
    drop(quiet);

    let mut good = InPlaceOutputs::prepare(build.path()).unwrap();
    std::fs::write(&pdf, "new").unwrap();
    good.finish(true);
    drop(good);
    assert_eq!(std::fs::read_to_string(&pdf).unwrap(), "new");
}

#[tokio::test]
async fn the_bundle_fallback_retries_without_the_mirror() {
    let tools_directory = TempDir::new().unwrap();
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Tectonic, None);
    let compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(compiler_fixture(&tools_directory, false)),
        ..BuildTools::default()
    });
    let build = workspace.prepare_build().unwrap();
    let pinned = arguments(
        &compiler
            .command(&build, BuildOptions::default(), true)
            .unwrap(),
    );
    let unpinned = arguments(
        &compiler
            .command(&build, BuildOptions::default(), false)
            .unwrap(),
    );
    assert!(pinned.iter().any(|argument| argument == "--bundle"));
    assert!(!unpinned.iter().any(|argument| argument == "--bundle"));
    assert!(is_bundle_fetch_failure(
        "error: this bundle isn't cached, and we couldn't get it from the internet"
    ));
}

fn image_project(engine: Engine, main: &str) -> (TempDir, Workspace) {
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, engine, None);
    std::fs::write(project.path().join(engine.default_main_document()), main).unwrap();
    std::fs::create_dir_all(project.path().join("figures")).unwrap();
    std::fs::write(project.path().join("figures/plot.png"), b"").unwrap();
    std::fs::write(project.path().join("figures/unused.png"), b"").unwrap();
    (project, workspace)
}

const EMPTY_PLOT: &str =
    "The image figures/plot.png is empty. Export the image again or replace the file.";

#[tokio::test]
async fn failed_tex_builds_name_a_broken_image_in_the_log_errors_and_stream() {
    let (_project, workspace) = image_project(Engine::Tectonic, "document");
    let streamed = Arc::new(Mutex::new(String::new()));
    let sink = streamed.clone();
    let compiler =
        NativeCompiler::new(BuildTools::default()).with_log(CompilerLog::new(move |text| {
            sink.lock().unwrap().push_str(text)
        }));
    let build = workspace.prepare_build().unwrap();
    let mut log =
        "! Unable to load picture or PDF file 'figures/plot.png'.\nl.6 \\includegraphics{figures/plot.png}\n".to_string();
    let mut errors = parse_errors(Engine::Tectonic, &log);
    let original = errors.clone();
    compiler
        .explain_image_failures(&build, &mut log, &mut errors)
        .await;
    let note = format!("\n[Simpleafy] {EMPTY_PLOT}\n");
    assert_eq!(errors[0], BuildError::plain(EMPTY_PLOT.into()));
    assert_eq!(errors[1..], original[..]);
    assert!(log.ends_with(&note));
    assert_eq!(*streamed.lock().unwrap(), note);
}

#[tokio::test]
async fn failures_without_image_evidence_keep_their_log_and_errors() {
    let (_project, workspace) =
        image_project(Engine::Tectonic, "\\includegraphics{figures/plot.png}");
    let compiler = NativeCompiler::new(BuildTools::default());
    let build = workspace.prepare_build().unwrap();
    for original in [
        "! Fixture failure",
        "! Undefined control sequence.\nl.4 \\foo\nlibpng warning: iCCP: known incorrect sRGB profile\n",
    ] {
        let mut log = original.to_string();
        let mut errors = parse_errors(Engine::Tectonic, &log);
        let before = errors.clone();
        compiler.explain_image_failures(&build, &mut log, &mut errors).await;
        assert_eq!(log, original);
        assert_eq!(errors, before);
    }
}

#[tokio::test]
async fn failed_tex_builds_with_no_tex_error_still_name_a_reason() {
    for engine in [Engine::Tectonic, Engine::Latexmk] {
        let tools_directory = TempDir::new().unwrap();
        let project = TempDir::new().unwrap();
        let workspace = workspace_for_engine(&project, engine, None);
        std::fs::write(
            project.path().join(engine.default_main_document()),
            "fixture-silent-failure",
        )
        .unwrap();
        let fixture = compiler_fixture(&tools_directory, true);
        let tools = match engine {
            Engine::Tectonic => BuildTools {
                tectonic: Some(fixture),
                ..BuildTools::default()
            },
            _ => BuildTools {
                latexmk: Some(fixture),
                ..BuildTools::default()
            },
        };
        let result = NativeCompiler::new(tools)
            .build(&workspace, BuildOptions::default())
            .await
            .unwrap();
        assert!(!result.ok, "{}", result.log);
        let errors: Vec<&BuildError> = result
            .errors
            .iter()
            .filter(|error| error.kind == "error")
            .collect();
        assert_eq!(errors.len(), 1, "{:?}", result.errors);
        assert_eq!(errors[0].message, "Can't open `refs.bib`");
    }
}

#[tokio::test]
async fn a_refused_shell_command_is_explained_on_latexmk_only() {
    let tools_directory = TempDir::new().unwrap();
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Latexmk, Some("pdflatex"));
    std::fs::write(project.path().join("main.tex"), "fixture-shell-refusal").unwrap();
    let streamed = Arc::new(Mutex::new(String::new()));
    let sink = streamed.clone();
    let compiler =
        latexmk_compiler(&tools_directory, true).with_log(CompilerLog::new(move |text| {
            sink.lock().unwrap().push_str(text)
        }));
    let result = compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(!result.ok, "{}", result.log);
    let first = &result.errors[0];
    assert_eq!(first.kind, "error");
    assert_eq!(
        first.code.as_deref(),
        Some("tex.shell_escape_denied_command")
    );
    assert!(
        first
            .message
            .starts_with("This document runs a shell command"),
        "{}",
        first.message
    );
    assert!(
        first.message.contains("Allow external commands"),
        "{}",
        first.message
    );
    assert!(first.message.contains("-shell-escape"), "{}", first.message);
    assert!(result
        .log
        .contains("[Simpleafy] This document runs a shell command"));
    assert!(streamed
        .lock()
        .unwrap()
        .contains("[Simpleafy] This document runs a shell command"));

    let tectonic = NativeCompiler::new(BuildTools {
        tectonic: Some(compiler_fixture(&tools_directory, true)),
        ..BuildTools::default()
    });
    let workspace = workspace_for_engine(&project, Engine::Tectonic, None);
    std::fs::write(project.path().join("main.tex"), "fixture-shell-refusal").unwrap();
    let result = tectonic
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(!result.ok, "{}", result.log);
    assert!(result
        .errors
        .iter()
        .all(|error| error.code.as_deref() != Some("tex.shell_escape_denied_command")));
}

#[test]
fn shell_escape_notes_need_evidence_in_the_log() {
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Latexmk, Some("pdflatex"));
    std::fs::write(project.path().join("main.tex"), "\\usepackage{minted}").unwrap();
    let build = workspace.prepare_build().unwrap();
    let compiler = NativeCompiler::new(BuildTools::default());

    let original = "! Undefined control sequence.\nl.4 \\foo\n";
    let mut log = original.to_string();
    let mut errors = parse_errors(Engine::Latexmk, &log);
    let before = errors.clone();
    compiler.explain_blocked_shell_escape(&build, &mut log, &mut errors);
    assert_eq!(log, original);
    assert_eq!(errors, before);

    let mut log =
        "! Package minted Error: You must invoke LaTeX with the -shell-escape flag.\n".to_string();
    let mut errors = parse_errors(Engine::Latexmk, &log);
    compiler.explain_blocked_shell_escape(&build, &mut log, &mut errors);
    assert_eq!(
        errors[0].code.as_deref(),
        Some("tex.shell_escape_denied_minted")
    );
    assert!(errors[0]
        .message
        .starts_with("minted needs to run another program"));
    assert!(errors.len() >= 2);
}

fn explained_errors(source: &str, log: &str) -> Vec<BuildError> {
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Latexmk, Some("pdflatex"));
    std::fs::write(project.path().join("main.tex"), source).unwrap();
    let build = workspace.prepare_build().unwrap();
    let compiler = NativeCompiler::new(BuildTools::default());
    let mut log = log.to_string();
    let mut errors = parse_errors(Engine::Latexmk, &log);
    compiler.explain_blocked_shell_escape(&build, &mut log, &mut errors);
    errors
}

#[test]
fn a_blocked_command_comes_first_only_when_it_explains_the_failure() {
    let refused = "runsystem(echo x > gen.tex)...disabled (restricted).\n";
    for (source, failure, code) in [
        (
            "\\ShellEscape{echo x > gen.tex}\\input{gen.tex}",
            "! LaTeX Error: File `gen.tex' not found.\n",
            "tex.shell_escape_denied_command",
        ),
        (
            "\\input{|\"echo hi\"}",
            "! I can't find file `\"|echo hi\"'.\n",
            "tex.shell_escape_denied_command",
        ),
        (
            "\\usepackage{minted}",
            "! Package minted Error: You must invoke LaTeX with the -shell-escape flag.\n",
            "tex.shell_escape_denied_minted",
        ),
        (
            "\\usepackage{minted}",
            "! Package minted Error: minted v3+ executable is not installed.\n",
            "tex.shell_escape_denied_minted",
        ),
    ] {
        let errors = explained_errors(source, &format!("{refused}{failure}"));
        assert_eq!(
            errors[0].code.as_deref(),
            Some(code),
            "{failure}: {errors:?}"
        );
        assert!(errors.len() >= 2, "{errors:?}");
    }

    let errors = explained_errors(
        "\\immediate\\write18{ls > /dev/null}\n\\undefinedmacro\n",
        "runsystem(ls > /dev/null)...disabled (restricted).\n! Undefined control sequence.\nl.4 \\undefinedmacro\n",
    );
    assert_eq!(errors.len(), 2, "{errors:?}");
    assert_eq!(errors[0].message, "Undefined control sequence.");
    assert_eq!(
        errors[1].code.as_deref(),
        Some("tex.shell_escape_denied_command")
    );
}

fn package_errors() -> Vec<BuildError> {
    vec![
        BuildError::plain("LaTeX Error: File `algorithm2e.sty' not found.".into()),
        BuildError::plain("LaTeX Error: File `gen.tex' not found.".into()),
        BuildError::plain("Emergency stop.".into()),
    ]
}

#[test]
fn a_missing_package_gets_a_tlmgr_hint_from_the_tex_beside_latexmk() {
    let folder = TempDir::new().unwrap();
    let bin = folder.path().join("texlive/2026/bin");
    std::fs::create_dir_all(&bin).unwrap();
    let latexmk = bin.join(executable_name("latexmk"));
    std::fs::write(&latexmk, "latexmk").unwrap();
    let compiler = |latexmk: Option<PathBuf>| {
        let tools = BuildTools {
            latexmk,
            ..Default::default()
        };
        NativeCompiler::new(tools)
    };

    let mut errors = package_errors();
    compiler(Some(latexmk.clone())).add_tlmgr_hints(&mut errors);
    assert_eq!(errors, package_errors(), "no tlmgr beside this latexmk");

    let mut tlmgr = executable_name("tlmgr");
    if cfg!(windows) {
        tlmgr = "tlmgr.bat".to_string();
    }
    std::fs::write(bin.join(tlmgr), "#!/usr/bin/env perl\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        for tool in ["latexmk", "tlmgr"] {
            std::fs::set_permissions(bin.join(tool), std::fs::Permissions::from_mode(0o755))
                .unwrap();
        }
    }
    let mut errors = package_errors();
    compiler(Some(latexmk)).add_tlmgr_hints(&mut errors);
    let tlmgr = find_tool_in_dir(&bin, "tlmgr").unwrap();
    let tlmgr = tlmgr.to_str().unwrap();
    assert_eq!(errors[0].hints.len(), 1);
    let hint = &errors[0].hints[0];
    assert!(
        hint.starts_with("Find the package that has it with `"),
        "{hint}"
    );
    assert!(
        hint.contains(tlmgr),
        "not on PATH, so the hint names the full path: {hint}"
    );
    assert!(
        hint.contains(" search --global --file /algorithm2e.sty`"),
        "{hint}"
    );
    assert!(hint.ends_with(" install <package>`."), "{hint}");
    assert_eq!(hint.matches(tlmgr).count(), 2, "{hint}");
    assert!(errors[1].hints.is_empty());
    assert!(errors[2].hints.is_empty());

    let mut errors = package_errors();
    compiler(None).add_tlmgr_hints(&mut errors);
    assert_eq!(errors, package_errors());
}

#[test]
fn the_tlmgr_command_is_bare_only_when_the_shell_finds_that_tlmgr() {
    let folder = TempDir::new().unwrap();
    let bin = folder.path().join("TinyTeX/bin");
    let other = folder.path().join("other");
    std::fs::create_dir_all(&bin).unwrap();
    std::fs::create_dir_all(&other).unwrap();
    let file = executable_name("tlmgr");
    std::fs::write(bin.join(&file), "").unwrap();
    std::fs::write(other.join(&file), "").unwrap();
    let tlmgr = bin.join(&file);
    let tlmgr = tlmgr.to_str().unwrap();
    let on_path =
        |folders: &[&Path]| tlmgr_program(tlmgr, Some(&std::env::join_paths(folders).unwrap()));

    assert_eq!(on_path(&[&bin]), "tlmgr");
    assert_eq!(on_path(&[&bin, &other]), "tlmgr");
    assert!(
        on_path(&[&other, &bin]).contains(tlmgr),
        "a different tlmgr comes first"
    );
    assert!(on_path(&[&other]).contains(tlmgr));
    assert!(tlmgr_program(tlmgr, None).contains(tlmgr));
}

#[test]
fn the_tlmgr_command_quotes_a_path_only_when_it_has_to() {
    assert_eq!(
        tlmgr_program("/opt/tex/bin/tlmgr", None),
        "/opt/tex/bin/tlmgr"
    );
    assert_eq!(
        tlmgr_program("/home/josé/tex/bin/tlmgr", None),
        "/home/josé/tex/bin/tlmgr"
    );
    assert_eq!(
        tlmgr_program(r"C:\Users\a\TinyTeX\bin\windows\tlmgr.bat", None),
        r"C:\Users\a\TinyTeX\bin\windows\tlmgr.bat"
    );
    assert_eq!(
        tlmgr_program(r"C:\Users\Jo Smith\TinyTeX\tlmgr.bat", None),
        r#""C:\Users\Jo Smith\TinyTeX\tlmgr.bat""#
    );
    assert_eq!(
        tlmgr_program("/home/o'brien/bin/tlmgr", None),
        "\"/home/o'brien/bin/tlmgr\""
    );
}

#[test]
fn only_a_mactex_tlmgr_install_needs_sudo() {
    assert_eq!(
        tlmgr_hint("tlmgr", "mactex", "a.sty"),
        "Find the package that has it with `tlmgr search --global --file /a.sty`, then run `sudo tlmgr install <package>`."
    );
    assert_eq!(
        tlmgr_hint("/opt/tlmgr", "tinytex", "a.sty"),
        "Find the package that has it with `/opt/tlmgr search --global --file /a.sty`, then run `/opt/tlmgr install <package>`."
    );
}

#[test]
fn a_file_name_that_is_not_plain_never_reaches_a_command() {
    let folder = TempDir::new().unwrap();
    let bin = folder.path().join("texlive/2026/bin");
    std::fs::create_dir_all(&bin).unwrap();
    let latexmk = bin.join(executable_name("latexmk"));
    for tool in [&latexmk, &bin.join(executable_name("tlmgr"))] {
        std::fs::write(tool, "#!/usr/bin/env perl\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(tool, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    let tools = BuildTools {
        latexmk: Some(latexmk),
        ..Default::default()
    };
    let compiler = NativeCompiler::new(tools);
    for name in [
        "x$(id).sty",
        "a;b.cls",
        "`id`.sty",
        "a b.sty",
        "../a.sty",
        "a|b.cls",
        "a&b.sty",
        "a\"b.sty",
        "a\\b.sty",
    ] {
        let mut errors = vec![BuildError::plain(format!(
            "LaTeX Error: File `{name}' not found."
        ))];
        compiler.add_tlmgr_hints(&mut errors);
        assert!(errors[0].hints.is_empty(), "{name}: {:?}", errors[0].hints);
    }
    let mut errors = vec![BuildError::plain(
        "LaTeX Error: File `tikz-cd_1.0+x.sty' not found.".into(),
    )];
    compiler.add_tlmgr_hints(&mut errors);
    assert_eq!(errors[0].hints.len(), 1);
}

#[cfg(unix)]
#[test]
fn a_distro_managed_tlmgr_gets_no_hint() {
    use std::os::unix::fs::PermissionsExt;
    let folder = TempDir::new().unwrap();
    let bin = folder.path().join("texlive/bin");
    std::fs::create_dir_all(&bin).unwrap();
    std::fs::write(bin.join("latexmk"), "latexmk").unwrap();
    std::fs::write(
        bin.join("tlmgr"),
        "#!/usr/bin/perl\n# would destroy the Fedora TeXLive install\n",
    )
    .unwrap();
    for tool in ["latexmk", "tlmgr"] {
        std::fs::set_permissions(bin.join(tool), std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let tools = BuildTools {
        latexmk: Some(bin.join("latexmk")),
        ..Default::default()
    };
    let mut errors = package_errors();
    NativeCompiler::new(tools).add_tlmgr_hints(&mut errors);
    assert_eq!(errors, package_errors());
}

#[test]
fn a_missing_latexmk_names_the_tex_distribution_it_needs() {
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Latexmk, None);
    let build = workspace.prepare_build().unwrap();
    let error = NativeCompiler::new(BuildTools::default())
        .command(&build, BuildOptions::default(), true)
        .err()
        .expect("no latexmk");
    assert_eq!(error.kind(), ErrorKind::MissingTool);
    assert_eq!(
        error.message(),
        "latexmk was not found. The latexmk engine needs a TeX distribution. Install one or set SIMPLEAFY_LATEXMK"
    );
    let other = workspace_for_engine(&project, Engine::Tectonic, None);
    let build = other.prepare_build().unwrap();
    let error = NativeCompiler::new(BuildTools::default())
        .command(&build, BuildOptions::default(), true)
        .err()
        .expect("no tectonic");
    assert_eq!(
        error.message(),
        serde_json::from_str::<serde_json::Value>(include_str!(
            "../../../src/i18n/locales/en/errors.json"
        ))
        .unwrap()["compile"]["tool_missing"]
            .as_str()
            .unwrap()
            .replace("{{tool}}", "tectonic")
    );
}

#[tokio::test]
async fn native_builds_explain_broken_images_only_when_a_tex_build_fails() {
    let tools = TempDir::new().unwrap();
    let success = NativeCompiler::new(BuildTools {
        tectonic: Some(compiler_fixture(&tools, false)),
        ..BuildTools::default()
    });
    let failure = NativeCompiler::new(BuildTools {
        tectonic: Some(compiler_fixture(&tools, true)),
        ..BuildTools::default()
    });
    let with_evidence = "\\includegraphics{figures/plot.png}\n% fixture-libpng-error\n";
    let (_project, workspace) = image_project(Engine::Tectonic, with_evidence);

    let result = success
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(result.ok);
    assert!(result.log.contains("libpng error: IHDR: CRC error"));
    assert!(!result.log.contains("[Simpleafy]"));
    assert!(result.errors.is_empty());

    let result = failure
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(!result.ok);
    assert_eq!(
        result
            .errors
            .iter()
            .map(|error| error.message.as_str())
            .collect::<Vec<_>>(),
        [EMPTY_PLOT]
    );
    assert!(result
        .log
        .ends_with(&format!("\n[Simpleafy] {EMPTY_PLOT}\n")));

    let (_project, workspace) =
        image_project(Engine::Tectonic, "\\includegraphics{figures/plot.png}\n");
    let result = failure
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(!result.ok);
    assert_eq!(result.errors.len(), 1);
    assert_eq!(result.errors[0].message, "Fixture failure");
    assert!(!result.log.contains("[Simpleafy]"));
}

#[tokio::test]
async fn native_compiler_rejects_missing_tools() {
    let directory = TempDir::new().unwrap();
    let workspace = Workspace::init(directory.path(), InitOptions::default()).unwrap();
    let compiler = NativeCompiler::new(BuildTools::default());
    let error = compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap_err();
    assert_eq!(error.kind, CliErrorKind::MissingTool);
}

#[tokio::test]
async fn a_second_build_of_a_project_waits_and_then_times_out() {
    let tools = TempDir::new().unwrap();
    let project = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&project, Engine::Tectonic, None);
    let build_dir = workspace
        .prepare_build()
        .unwrap()
        .build_directory()
        .to_path_buf();
    let held = BuildLock::try_acquire(&build_dir).unwrap().unwrap();
    let waited = Arc::new(Mutex::new(0));
    let counter = waited.clone();
    let compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(compiler_fixture(&tools, false)),
        ..BuildTools::default()
    })
    .with_timeout(Duration::from_millis(300))
    .with_lock_wait(Some(Arc::new(move || *counter.lock().unwrap() += 1)));
    let error = compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap_err();
    assert_eq!(error.code, "conflict.build_running");
    assert!(error.retryable);
    assert_eq!(*waited.lock().unwrap(), 1);
    drop(held);
    let result = compiler
        .with_timeout(Duration::from_secs(60))
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(result.ok);
}

#[tokio::test]
async fn contained_command_captures_output() {
    let executable = std::env::current_exe().unwrap();
    let arguments = [
        OsString::from("--exact"),
        OsString::from("native::tests::contained_command_child"),
        OsString::from("--nocapture"),
    ];
    let working_directory = TempDir::new().unwrap();
    let captured = Arc::new(Mutex::new(String::new()));
    let captured_output = Arc::clone(&captured);
    let sink = CompilerLog::new(move |value| {
        captured_output.lock().unwrap().push_str(value);
    });
    let (output, status) = run_command(
        &launch(&executable, &arguments, working_directory.path(), &[]),
        Duration::from_secs(60),
        &sink,
    )
    .await
    .unwrap();
    assert!(status.success());
    assert!(output.contains("core-ok"));
    assert!(captured.lock().unwrap().contains("core-ok"));
}

#[test]
fn contained_command_child() {
    print!("core-ok");
}

#[test]
fn a_latexmk_biber_failure_keeps_the_bib_error_and_the_real_file_name() {
    let directory = TempDir::new().unwrap();
    let blg = directory.path().join("_simpleafy_entry.blg");
    std::fs::write(
        &blg,
        "[5] Biber.pm:1> INFO - Found BibTeX data source 'refs.bib'\n[6] Utils.pm:1> ERROR - BibTeX subsystem: /tmp/biber_tmp/a.utf8, line 3, syntax error: found \"}\"\n",
    )
    .unwrap();
    let notes = biber_log_notes(&blg);
    assert!(notes.starts_with("\n[Simpleafy] Biber messages (_simpleafy_entry.blg):\n"));
    let errors = parse_errors(Engine::Latexmk, &notes);
    assert_eq!(errors.len(), 1);
    assert_eq!(errors[0].code.as_deref(), Some("tex.bib_syntax"));
    assert_eq!(errors[0].file.as_deref(), Some("refs.bib"));
    assert_eq!(errors[0].line, Some(3));
    assert_eq!(biber_log_notes(&directory.path().join("missing.blg")), "");
}

#[test]
fn the_file_log_keeps_warm_cache_fetch_lines_and_the_fallback_note_after_a_clean_exit() {
    let fetch = "warning: failure fetching \"biblatex.sty\" from network (1/3)\ncaused by: failed to download \"biblatex.sty\"; please check your network connection.\n";
    let kept = with_bundle_fetch_notes("file log".into(), fetch, true);
    assert!(kept.starts_with("file log"));
    assert!(kept.contains("please check your network connection"));
    let retried = with_bundle_fetch_notes(
        "file log".into(),
        &format!("\n{BUNDLE_FALLBACK_NOTE}\nnote: Running TeX ...\n"),
        true,
    );
    assert!(retried.contains(BUNDLE_FALLBACK_NOTE));
    assert!(!retried.contains("Running TeX"));
    assert_eq!(
        with_bundle_fetch_notes("file log".into(), "note: fine\n", true),
        "file log"
    );
    assert_eq!(
        with_bundle_fetch_notes("file log".into(), fetch, false),
        "file log"
    );
}

#[tokio::test]
async fn download_progress_extends_the_compiler_deadline() {
    let directory = TempDir::new().unwrap();
    let arguments = [
        OsString::from("-e"),
        OsString::from(
            "console.log('note: downloading f0.sty');let n=1;const t=setInterval(()=>{console.log('note: downloading f'+n+'.sty');if(++n===6){clearInterval(t)}},1000)",
        ),
    ];
    let (output, status) = run_command(
        &launch(Path::new("node"), &arguments, directory.path(), &[]),
        Duration::from_secs(3),
        &CompilerLog::default(),
    )
    .await
    .unwrap();
    assert!(status.success());
    assert!(output.contains("f5.sty"), "{output}");
}

#[tokio::test]
async fn output_that_is_not_a_download_does_not_extend_the_compiler_deadline() {
    let directory = TempDir::new().unwrap();
    let arguments = [
        OsString::from("-e"),
        OsString::from("setInterval(()=>console.log('note: Running TeX ...'),50)"),
    ];
    let error = run_command(
        &launch(Path::new("node"), &arguments, directory.path(), &[]),
        Duration::from_millis(300),
        &CompilerLog::default(),
    )
    .await
    .unwrap_err();
    assert!(error.to_string().contains("timed out"));
    assert!(!error.to_string().contains("downloading"));
}

#[tokio::test]
async fn compiler_deadline_covers_a_process_with_closed_output_on_windows_too() {
    let directory = TempDir::new().unwrap();
    let started = Instant::now();
    let arguments = [
        OsString::from("-e"),
        OsString::from(
            "require('fs').closeSync(1);require('fs').closeSync(2);setInterval(()=>{},1000)",
        ),
    ];
    let error = run_command(
        &launch(Path::new("node"), &arguments, directory.path(), &[]),
        Duration::from_millis(250),
        &CompilerLog::default(),
    )
    .await
    .unwrap_err();
    assert!(error.to_string().contains("timed out"));
    assert!(started.elapsed() < Duration::from_secs(5));
}

#[tokio::test]
async fn compiler_completion_stops_descendants_holding_log_pipes() {
    let directory = TempDir::new().unwrap();
    let arguments = [OsString::from("-e"), OsString::from(
        "require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:['ignore',1,2]});process.stdout.write('compiled');process.exit(0)")];
    let (output, status) = run_command(
        &launch(Path::new("node"), &arguments, directory.path(), &[]),
        Duration::from_secs(60),
        &CompilerLog::default(),
    )
    .await
    .unwrap();
    assert!(status.success());
    assert_eq!(output, "compiled");
}

#[cfg(unix)]
#[tokio::test]
async fn contained_command_times_out() {
    let shell = PathBuf::from("/bin/sh").canonicalize().unwrap();
    let arguments = [OsString::from("-c"), OsString::from("sleep 30")];
    let error = run_command(
        &launch(&shell, &arguments, Path::new("/"), &[]),
        Duration::from_millis(50),
        &CompilerLog::default(),
    )
    .await
    .unwrap_err();
    assert_eq!(error.kind(), ErrorKind::Build);
    assert!(error.to_string().contains("timed out"));
}

#[cfg(unix)]
#[tokio::test]
async fn compiler_crashes_are_named_in_the_log() {
    let shell = PathBuf::from("/bin/sh").canonicalize().unwrap();
    let arguments = [OsString::from("-c"), OsString::from("kill -ABRT $$")];
    let (_, status) = run_command(
        &launch(&shell, &arguments, Path::new("/"), &[]),
        Duration::from_secs(10),
        &CompilerLog::default(),
    )
    .await
    .unwrap();
    assert!(!status.success());
    assert!(compiler_crash_note(&status).unwrap().contains("SIGABRT"));
}

#[tokio::test]
async fn unset_variables_never_reach_the_compiler() {
    let executable = std::env::current_exe().unwrap();
    let arguments = [
        OsString::from("--exact"),
        OsString::from("native::tests::print_openin_any"),
        OsString::from("--nocapture"),
    ];
    let directory = TempDir::new().unwrap();
    let run = |unset: &'static [&'static str]| {
        let executable = executable.clone();
        let arguments = arguments.clone();
        let directory = directory.path().to_path_buf();
        async move {
            run_command(
                &Launch {
                    executable: &executable,
                    arguments: &arguments,
                    working_directory: &directory,
                    environment: &[],
                    unset,
                    variables: &[],
                },
                Duration::from_secs(60),
                &CompilerLog::default(),
            )
            .await
            .unwrap()
            .0
        }
    };
    assert!(run(&[]).await.contains("openin_any=p"));
    assert!(run(&["openin_any"]).await.contains("openin_any=unset"));
}

#[test]
fn print_openin_any() {
    match std::env::var("openin_any") {
        Ok(value) => print!("openin_any={value}"),
        Err(_) => print!("openin_any=unset"),
    }
}

#[tokio::test]
async fn compilers_run_with_findtexmf_off_the_miktex_allow_list() {
    let executable = std::env::current_exe().unwrap();
    let arguments = [
        OsString::from("--exact"),
        OsString::from("native::tests::print_miktex_shell_commands"),
        OsString::from("--nocapture"),
    ];
    let directory = TempDir::new().unwrap();
    let (output, _) = run_command(
        &launch(&executable, &arguments, directory.path(), &[]),
        Duration::from_secs(60),
        &CompilerLog::default(),
    )
    .await
    .unwrap();
    assert!(
        output.contains(&engine_spec::restricted_miktex_shell_commands()),
        "{output}"
    );
}

#[test]
fn print_miktex_shell_commands() {
    print!(
        "{}",
        std::env::var(engine_spec::MIKTEX_SHELL_COMMANDS_VARIABLE).unwrap_or_default()
    );
}

#[test]
fn latexmk_runs_in_the_compile_directory_and_writes_to_the_build_directory() {
    let tools_directory = TempDir::new().unwrap();
    let latexmk = tools_directory.path().join(executable_name("latexmk"));
    std::fs::write(&latexmk, "tool").unwrap();
    let compiler = NativeCompiler::new(BuildTools {
        latexmk: Some(latexmk),
        ..BuildTools::default()
    });
    let directory = TempDir::new().unwrap();
    std::fs::create_dir(directory.path().join("paper")).unwrap();
    std::fs::write(directory.path().join("paper/main.tex"), "document").unwrap();
    let manifest = ProjectManifest {
        main_doc: "paper/main.tex".into(),
        engine: "latexmk".into(),
        tex_flavor: Some("pdflatex".into()),
        ..ProjectManifest::default()
    };
    let root = Workspace::from_manifest(directory.path(), manifest.clone()).unwrap();
    let root_command = compiler
        .command(
            &root.prepare_build().unwrap(),
            BuildOptions::default(),
            true,
        )
        .unwrap();
    let root_arguments = arguments(&root_command);
    assert!(root_arguments.contains(&"-outdir=./.simpleafy/build".to_string()));
    assert_eq!(root_arguments.last().unwrap(), "./paper/main.tex");
    assert_eq!(root_command.working_directory, root.root());
    assert!(!environment(&root_command).contains_key("TEXMFOUTPUT"));

    let nested = Workspace::from_manifest(
        directory.path(),
        ProjectManifest {
            compile_dir: Some("paper".into()),
            ..manifest
        },
    )
    .unwrap();
    let nested_command = compiler
        .command(
            &nested.prepare_build().unwrap(),
            BuildOptions::default(),
            true,
        )
        .unwrap();
    let nested_arguments = arguments(&nested_command);
    assert!(nested_arguments.contains(&"-outdir=../.simpleafy/build".to_string()));
    assert_eq!(nested_arguments.last().unwrap(), "./main.tex");
    assert_eq!(
        nested_command.working_directory,
        nested.root().join("paper")
    );
}

#[cfg(unix)]
#[test]
fn latexmk_writes_a_linked_folders_build_through_texmfoutput() {
    let tools_directory = TempDir::new().unwrap();
    let latexmk = tools_directory.path().join(executable_name("latexmk"));
    std::fs::write(&latexmk, "tool").unwrap();
    let compiler = NativeCompiler::new(BuildTools {
        latexmk: Some(latexmk),
        ..BuildTools::default()
    });
    let root = TempDir::new().unwrap();
    let project = root.path().join("thesis");
    std::fs::create_dir(&project).unwrap();
    std::fs::write(project.join("main.tex"), "document").unwrap();
    let workspace = Workspace::from_manifest_with_build(
        &project,
        ProjectManifest {
            main_doc: "main.tex".into(),
            engine: "latexmk".into(),
            tex_flavor: Some("pdflatex".into()),
            ..ProjectManifest::default()
        },
        simpleafy_core::BuildLocation::External(external_build(root.path(), "linked-build")),
    )
    .unwrap();
    let build = workspace.prepare_build().unwrap();
    let command = compiler
        .command(&build, BuildOptions::default(), true)
        .unwrap();
    let absolute = build.build_directory().display().to_string();
    assert!(arguments(&command).contains(&format!("-outdir={absolute}")));
    assert_eq!(environment(&command).get("TEXMFOUTPUT"), Some(&absolute));
}

#[test]
fn relative_paths_climb_out_of_the_compile_directory() {
    assert_eq!(
        relative_to(Path::new("/p/paper/sub"), Path::new("/p/.simpleafy/build")),
        Some(PathBuf::from("../../.simpleafy/build"))
    );
    assert_eq!(
        relative_to(Path::new("/p"), Path::new("/p/.simpleafy/build")),
        Some(PathBuf::from(".simpleafy/build"))
    );
    assert_eq!(dotted(Path::new(".simpleafy/build")), "./.simpleafy/build");
    assert_eq!(
        dotted(Path::new("../.simpleafy/build")),
        "../.simpleafy/build"
    );
}

#[test]
fn intermediate_files_seed_a_fresh_staging_folder() {
    let build = TempDir::new().unwrap();
    for name in [
        "_simpleafy_entry.aux",
        "_simpleafy_entry.toc",
        "chapter.aux",
        "_simpleafy_entry.pdf",
        "_simpleafy_entry.log",
    ] {
        std::fs::write(build.path().join(name), name).unwrap();
    }
    let staging = OutputStaging::create(build.path()).unwrap();
    seed_staging(build.path(), staging.path());
    let mut seeded: Vec<String> = std::fs::read_dir(staging.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    seeded.sort();
    assert_eq!(
        seeded,
        [
            "_simpleafy_entry.aux",
            "_simpleafy_entry.toc",
            "chapter.aux"
        ]
    );
}

#[cfg(unix)]
#[tokio::test]
async fn a_lock_file_that_is_a_link_stops_the_build() {
    let folder = TempDir::new().unwrap();
    std::fs::write(folder.path().join("main.tex"), "\\documentclass{article}").unwrap();
    let workspace = simpleafy_core::Workspace::detected(folder.path(), None).unwrap();
    let build = workspace.build_dir_path();
    std::fs::create_dir_all(&build).unwrap();
    let target = folder.path().join("elsewhere");
    std::fs::write(&target, "").unwrap();
    std::os::unix::fs::symlink(
        &target,
        simpleafy_core::build_output::build_lock_path(&build),
    )
    .unwrap();
    let compiler = NativeCompiler::new(BuildTools::default());
    let error = compiler
        .build(
            &workspace,
            simpleafy_core::engine_spec::EngineFlags::default(),
        )
        .await
        .unwrap_err();
    assert_eq!(error.code, "build.lock_failed", "{error:?}");
}

#[test]
fn tectonic_uses_only_its_bundle_and_paired_biber_while_latexmk_keeps_its_override() {
    let project = TempDir::new().unwrap();
    let bundle = TempDir::new().unwrap();
    let external = TempDir::new().unwrap();
    let bundled = tool_in(bundle.path(), "tectonic");
    let biber = tool_in(bundle.path(), "tectonic-biber");
    let outside = tool_in(external.path(), "tectonic");
    let latexmk = tool_in(external.path(), "latexmk");
    let discovery = super::Discovery {
        workspace_root: project.path().canonicalize().unwrap(),
        app: Some(crate::app_paths::InstalledApp {
            executable: bundle.path().join("simpleafy-desktop"),
            bin_dir: bundle.path().to_path_buf(),
            resources_dir: None,
        }),
        path: Some(external.path().as_os_str().to_owned()),
        overrides: BTreeMap::from([
            ("SIMPLEAFY_TECTONIC", outside),
            ("SIMPLEAFY_LATEXMK", latexmk.clone()),
        ]),
        ..super::Discovery::default()
    };
    let tools = BuildTools::discover_with(&discovery);
    assert_eq!(tools.tectonic, Some(bundled.canonicalize().unwrap()));
    assert_eq!(tools.tectonic_biber, Some(biber.canonicalize().unwrap()));
    assert_eq!(tools.sources.get("tectonic"), Some(&"bundled"));
    assert_eq!(tools.latexmk, Some(latexmk));
    let without_app = super::Discovery {
        app: None,
        ..discovery.clone()
    };
    assert!(BuildTools::discover_with(&without_app).tectonic.is_none());
    std::fs::remove_file(bundled).unwrap();
    let missing = BuildTools::discover_with(&discovery);
    assert!(missing.tectonic.is_none());
    assert!(missing.tectonic_biber.is_none());
    assert!(missing.rejected_override("tectonic").is_none());
}

#[cfg(unix)]
#[test]
fn a_non_executable_bundled_tectonic_never_falls_back_to_path() {
    use std::os::unix::fs::PermissionsExt;
    let bundle = TempDir::new().unwrap();
    let external = TempDir::new().unwrap();
    let tool = tool_in(bundle.path(), "tectonic");
    tool_in(external.path(), "tectonic");
    std::fs::set_permissions(tool, std::fs::Permissions::from_mode(0o644)).unwrap();
    let tools = BuildTools::discover_with(&super::Discovery {
        app: Some(crate::app_paths::InstalledApp {
            executable: bundle.path().join("simpleafy-desktop"),
            bin_dir: bundle.path().to_path_buf(),
            resources_dir: None,
        }),
        path: Some(external.path().as_os_str().to_owned()),
        ..super::Discovery::default()
    });
    assert!(tools.tectonic.is_none());
}

#[test]
fn v2_commands_use_the_selected_profile_and_v1_remains_an_explicit_project_choice() {
    let root = TempDir::new().unwrap();
    let tools = TempDir::new().unwrap();
    std::fs::create_dir_all(root.path().join("src")).unwrap();
    let config = "[doc]\nname='Paper'\nbundle='local.ttb'\n[[output]]\nname='paper'\ntype='pdf'\ninputs='index.tex'\n";
    std::fs::write(root.path().join("Tectonic.toml"), config).unwrap();
    let workspace = workspace_for_engine(&root, Engine::Tectonic, None);
    let compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(compiler_fixture(&tools, false)),
        ..BuildTools::default()
    });
    let command = compiler
        .command(
            &workspace.prepare_build().unwrap(),
            BuildOptions {
                offline: true,
                ..BuildOptions::default()
            },
            true,
        )
        .unwrap();
    assert_eq!(&arguments(&command)[..3], ["-X", "build", "--target=paper"]);
    assert!(arguments(&command).contains(&"--only-cached".into()));
    assert!(!arguments(&command).contains(&"--bundle".into()));
    assert_ne!(command.working_directory, workspace.root());
    assert!(!workspace.build_dir_path().join(ENTRY_TEX).exists());
    assert_eq!(
        std::fs::read_to_string(root.path().join("Tectonic.toml")).unwrap(),
        config
    );
    let mut manifest = workspace.manifest().clone();
    manifest.tectonic_mode = Some(simpleafy_core::tectonic_project::TectonicMode::V1);
    let pinned = Workspace::from_manifest(root.path(), manifest).unwrap();
    let v1 = compiler
        .command(
            &pinned.prepare_build().unwrap(),
            BuildOptions::default(),
            true,
        )
        .unwrap();
    assert_eq!(&arguments(&v1)[..2], ["-X", "compile"]);
}

#[tokio::test]
#[ignore = "requires bundled Tectonic and Biber with a warmed package cache"]
async fn real_v2_cli_build_publishes_outputs_and_keeps_last_pdf_after_failure() {
    let root = TempDir::new().unwrap();
    std::fs::create_dir_all(root.path().join("src")).unwrap();
    let config = format!("[doc]\nname='Paper'\nbundle='{}'\n[[output]]\nname='paper'\ntype='pdf'\ninputs='index.tex'\n", engine_spec::TEX_BUNDLE_MIRROR_URL);
    std::fs::write(root.path().join("Tectonic.toml"), &config).unwrap();
    let source = root.path().join("src/index.tex");
    std::fs::write(
        &source,
        "\\documentclass{article}\n\\begin{document}\nCLI project test.\\end{document}\n",
    )
    .unwrap();
    let workspace = Workspace::detected(root.path(), None).unwrap();
    let bin = simpleafy_core::sidecar::executable_dir().unwrap();
    let compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(bin.join(executable_name("tectonic"))),
        tectonic_biber: Some(bin.join(executable_name("tectonic-biber"))),
        data_root: Some(root.path().join("data")),
        ..BuildTools::default()
    });
    let good = compiler
        .build(
            &workspace,
            BuildOptions {
                offline: true,
                ..BuildOptions::default()
            },
        )
        .await
        .unwrap();
    assert!(good.ok, "{}", good.log);
    let output = good.output.unwrap();
    let previous = std::fs::read(&output).unwrap();
    assert!(output.with_extension("synctex.gz").is_file());
    assert!(good.output_id.is_some());
    std::fs::write(
        &source,
        "\\documentclass{article}\n\\begin{document}\n\\undefinedProjectCLI\n\\end{document}\n",
    )
    .unwrap();
    let failed = compiler
        .build(
            &workspace,
            BuildOptions {
                offline: true,
                ..BuildOptions::default()
            },
        )
        .await
        .unwrap();
    assert!(!failed.ok);
    assert!(!failed.errors.is_empty());
    assert_eq!(failed.previous_output.as_ref(), Some(&output));
    assert_eq!(std::fs::read(&output).unwrap(), previous);
    assert_eq!(
        std::fs::read_to_string(root.path().join("Tectonic.toml")).unwrap(),
        config
    );
}

#[tokio::test]
#[ignore = "requires the bundled Tectonic and Biber sidecars and network on a cold cache"]
async fn real_v2_biber_rebuilds_changed_bibliography_online_and_offline() {
    let root = TempDir::new().unwrap();
    std::fs::create_dir_all(root.path().join("src")).unwrap();
    std::fs::write(root.path().join("Tectonic.toml"), format!("[doc]\nname='Paper'\nbundle='{}'\n[[output]]\nname='paper.final'\ntype='pdf'\ninputs='index.tex'\n", engine_spec::TEX_BUNDLE_MIRROR_URL)).unwrap();
    std::fs::write(root.path().join("src/index.tex"), "\\documentclass{article}\n\\usepackage[backend=biber]{biblatex}\n\\addbibresource{references.bib}\n\\begin{document}\n\\cite{a}\\printbibliography\n\\end{document}\n").unwrap();
    let bib = "@article{a,author={Alice Example},title={Project bibliography},journal={Journal},year={2004}}\n";
    let references = root.path().join("src/references.bib");
    std::fs::write(&references, bib).unwrap();
    let workspace = Workspace::detected(root.path(), None).unwrap();
    let bin = simpleafy_core::sidecar::executable_dir().unwrap();
    let compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(bin.join(executable_name("tectonic"))),
        tectonic_biber: Some(bin.join(executable_name("tectonic-biber"))),
        data_root: Some(root.path().join("data")),
        ..BuildTools::default()
    });
    let first = compiler
        .build(&workspace, BuildOptions::default())
        .await
        .unwrap();
    assert!(first.ok, "{}", first.log);
    let bbl = workspace.build_dir_path().join(format!("{ENTRY_STEM}.bbl"));
    assert!(std::fs::read_to_string(&bbl).unwrap().contains("2004"));
    std::fs::write(references, bib.replace("2004", "2019")).unwrap();
    let updated = compiler
        .build(
            &workspace,
            BuildOptions {
                offline: true,
                ..BuildOptions::default()
            },
        )
        .await
        .unwrap();
    assert!(updated.ok, "{}", updated.log);
    assert!(std::fs::read_to_string(bbl).unwrap().contains("2019"));
    assert_ne!(first.output_id, updated.output_id);
}

#[tokio::test]
async fn a_project_configuration_changed_during_build_cannot_replace_the_successful_pdf() {
    let root = TempDir::new().unwrap();
    let tools = TempDir::new().unwrap();
    let workspace = workspace_for_engine(&root, Engine::Tectonic, None);
    let config = "[doc]\nname='Paper'\nbundle='local.ttb'\n[[output]]\nname='paper'\ntype='pdf'\ninputs='index.tex'\n";
    let manifest = root.path().join("Tectonic.toml");
    std::fs::write(&manifest, config).unwrap();
    let pdf = workspace
        .build_dir()
        .unwrap()
        .join(format!("{ENTRY_STEM}.pdf"));
    std::fs::write(&pdf, b"previous successful PDF").unwrap();
    let compiler = NativeCompiler::new(BuildTools {
        tectonic: Some(compiler_fixture(&tools, false)),
        ..BuildTools::default()
    })
    .with_log(CompilerLog::new(move |_| {
        std::fs::write(&manifest, format!("{config}\n# changed\n")).unwrap();
    }));
    let result = compiler
        .build(
            &workspace,
            BuildOptions {
                offline: true,
                ..BuildOptions::default()
            },
        )
        .await
        .unwrap();
    assert!(!result.ok);
    assert!(result
        .errors
        .iter()
        .any(|error| error.file.as_deref() == Some("Tectonic.toml")));
    assert_eq!(std::fs::read(pdf).unwrap(), b"previous successful PDF");
}
