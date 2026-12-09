use super::*;

fn project(root: &Path, outputs: &str) -> String {
    std::fs::create_dir_all(root.join("src")).unwrap();
    let text = format!(
        "[doc]\nname='Test'\nbundle='{TEX_BUNDLE_MIRROR_URL}'\nextra_paths=['assets']\n{outputs}"
    );
    std::fs::write(root.join(MANIFEST), &text).unwrap();
    text
}

#[test]
fn auto_mode_requires_a_root_manifest_and_explicit_v1_bypasses_it() {
    let root = tempfile::tempdir().unwrap();
    assert!(TectonicProject::read(root.path(), None, false)
        .unwrap()
        .is_none());
    assert!(
        TectonicProject::read(root.path(), Some(TectonicMode::V2), false)
            .unwrap()
            .is_none()
    );
    std::fs::write(root.path().join(MANIFEST), "not TOML").unwrap();
    assert!(TectonicProject::read(root.path(), None, false).is_err());
    assert!(
        TectonicProject::read(root.path(), Some(TectonicMode::V1), false)
            .unwrap()
            .is_none()
    );
}

#[test]
fn the_default_pdf_profile_is_selected_without_mutating_the_authors_manifest() {
    let root = tempfile::tempdir().unwrap();
    let original = project(root.path(), "[[output]]\nname='other'\ntype='pdf'\ninputs='other.tex'\n[[output]]\nname='default'\ntype='pdf'\ninputs='index.tex'\nshell_escape_cwd='scripts'\n");
    let job = TectonicProject::read(root.path(), None, false)
        .unwrap()
        .unwrap();
    assert_eq!(job.target, "default");
    let config: toml::Value = toml::from_str(&job.config_text(false).unwrap()).unwrap();
    assert_eq!(config["output"][1]["synctex"].as_bool(), Some(true));
    assert_eq!(config["output"][1]["shell_escape"].as_bool(), Some(false));
    assert!(config["output"][1].get("shell_escape_cwd").is_none());
    assert_eq!(
        config["doc"]["extra_paths"][0].as_str(),
        root.path().join("src").to_str()
    );
    assert_eq!(
        std::fs::read_to_string(root.path().join(MANIFEST)).unwrap(),
        original
    );
    assert_eq!(
        job.args(EngineFlags {
            offline: true,
            ..EngineFlags::default()
        }),
        [
            "-X",
            "build",
            "--target=default",
            "--keep-logs",
            "--keep-intermediates",
            "--print",
            "--only-cached"
        ]
    );
}

#[test]
fn project_bundles_and_inline_toml_profiles_keep_their_meaning() {
    let root = tempfile::tempdir().unwrap();
    let config = "output=[{name='paper', type='pdf', inputs='index.tex'}]\n[doc]\nname='Paper'\nbundle='local.ttb'\n";
    std::fs::write(root.path().join(MANIFEST), config).unwrap();
    let job = TectonicProject::read(root.path(), None, false)
        .unwrap()
        .unwrap();
    let runtime: toml::Value = toml::from_str(&job.config_text(true).unwrap()).unwrap();
    assert_eq!(
        runtime["doc"]["bundle"].as_str(),
        root.path().join("local.ttb").to_str()
    );
    assert_eq!(job.target, "paper");
    assert!(!job.uses_mirror());
    std::fs::write(
        root.path().join(MANIFEST),
        config.replace("paper", "../outside"),
    )
    .unwrap();
    assert!(TectonicProject::read(root.path(), None, false).is_err());
}

#[test]
fn only_the_known_mirror_can_be_replaced_for_a_bundle_retry() {
    let root = tempfile::tempdir().unwrap();
    project(
        root.path(),
        "[[output]]\nname='paper'\ntype='pdf'\ninputs='index.tex'\n",
    );
    let job = TectonicProject::read(root.path(), None, false)
        .unwrap()
        .unwrap();
    let runtime: toml::Value = toml::from_str(&job.config_text(true).unwrap()).unwrap();
    assert_eq!(
        runtime["doc"]["bundle"].as_str(),
        Some(TEX_BUNDLE_UPSTREAM_URL)
    );
}

#[test]
fn failed_runs_update_logs_without_replacing_the_last_pdf_or_synctex() {
    let root = tempfile::tempdir().unwrap();
    let source = root.path().join("produced");
    let target = root.path().join("stable");
    std::fs::create_dir_all(&source).unwrap();
    std::fs::create_dir_all(&target).unwrap();
    for (name, content) in [
        ("paper.pdf", "new"),
        ("paper.synctex.gz", "new sync"),
        ("paper.log", "failure log"),
    ] {
        std::fs::write(source.join(name), content).unwrap();
    }
    std::fs::write(target.join("entry.pdf"), "previous").unwrap();
    stage_outputs(&source.join("paper.pdf"), &target.join("entry.pdf"), false).unwrap();
    assert_eq!(
        std::fs::read_to_string(target.join("entry.pdf")).unwrap(),
        "previous"
    );
    assert!(!target.join("entry.synctex.gz").exists());
    assert_eq!(
        std::fs::read_to_string(target.join("entry.log")).unwrap(),
        "failure log"
    );
    stage_outputs(&source.join("paper.pdf"), &target.join("entry.pdf"), true).unwrap();
    assert_eq!(
        std::fs::read_to_string(target.join("entry.pdf")).unwrap(),
        "new"
    );
}

#[test]
#[ignore = "requires the packaged Tectonic 0.17.0 sidecar and its warmed bundle cache"]
fn real_v2_build_keeps_author_source_and_emits_pdf_synctex_and_errors() {
    let root = tempfile::tempdir().unwrap();
    let run = tempfile::tempdir().unwrap();
    let original = project(
        root.path(),
        "[[output]]\nname='paper'\ntype='pdf'\ninputs='index.tex'\n",
    );
    std::fs::write(
        root.path().join("src/index.tex"),
        "\\documentclass{article}\n\\begin{document}\nProject test.\\end{document}\n",
    )
    .unwrap();
    let job = TectonicProject::read(root.path(), None, false)
        .unwrap()
        .unwrap();
    job.write_in(run.path(), false).unwrap();
    let binary = crate::sidecar::executable_dir()
        .unwrap()
        .join(crate::sidecar::exe_name("tectonic"));
    let build = || {
        std::process::Command::new(&binary)
            .args(job.args(EngineFlags {
                offline: true,
                ..EngineFlags::default()
            }))
            .current_dir(run.path())
            .output()
            .unwrap()
    };
    let output = build();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let pdf = job.pdf_in(run.path());
    assert!(std::fs::read(&pdf).unwrap().starts_with(b"%PDF-"));
    assert!(pdf.with_extension("synctex.gz").is_file());
    std::fs::write(root.path().join("src/index.tex"), "\\documentclass{article}\n\\begin{document}\n\\undefinedTectonicProjectCommand\n\\end{document}\n").unwrap();
    let failed = build();
    assert!(!failed.status.success());
    let log = std::fs::read_to_string(pdf.with_extension("log")).unwrap();
    assert!(!crate::tex_errors::parse_tectonic_log_errors(&log).is_empty());
    assert_eq!(
        std::fs::read_to_string(root.path().join(MANIFEST)).unwrap(),
        original
    );
}

#[test]
fn a_project_profile_selects_its_source_even_when_it_is_a_split_document() {
    let root = tempfile::tempdir().unwrap();
    project(root.path(), "[[output]]\nname='default'\ntype='pdf'\ninputs=['_preamble.tex','index.tex','_postamble.tex']\n");
    std::fs::write(
        root.path().join("src/_preamble.tex"),
        "\\documentclass{article}\n",
    )
    .unwrap();
    std::fs::write(
        root.path().join("src/index.tex"),
        "A split document body.\n",
    )
    .unwrap();
    std::fs::write(root.path().join("src/_postamble.tex"), "\\end{document}\n").unwrap();
    let workspace = crate::Workspace::detected(root.path(), None).unwrap();
    assert_eq!(workspace.manifest().main_doc, "src/index.tex");
}

#[test]
fn dotted_profile_names_follow_tectonics_output_file_rule() {
    let root = tempfile::tempdir().unwrap();
    project(
        root.path(),
        "[[output]]\nname='paper.final'\ntype='pdf'\ninputs='index.tex'\n",
    );
    let job = TectonicProject::read(root.path(), None, false)
        .unwrap()
        .unwrap();
    assert_eq!(
        job.pdf_in(root.path()),
        root.path().join("build/paper.final/paper.pdf")
    );
}

#[test]
fn project_configuration_fingerprints_track_changes_and_removal() {
    let root = tempfile::tempdir().unwrap();
    let original = project(
        root.path(),
        "[[output]]\nname='paper'\ntype='pdf'\ninputs='index.tex'\n",
    );
    let job = TectonicProject::read(root.path(), None, false)
        .unwrap()
        .unwrap();
    assert!(manifest_is_current(root.path(), job.manifest_hash));
    std::fs::write(
        root.path().join(MANIFEST),
        format!("{original}\n# changed\n"),
    )
    .unwrap();
    assert!(!manifest_is_current(root.path(), job.manifest_hash));
    std::fs::remove_file(root.path().join(MANIFEST)).unwrap();
    assert!(!manifest_is_current(root.path(), job.manifest_hash));
}

#[cfg(unix)]
#[test]
fn project_configuration_cannot_read_a_symbolic_link_outside_the_project() {
    let root = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    std::fs::write(outside.path().join("config"), "private outside content").unwrap();
    std::os::unix::fs::symlink(outside.path().join("config"), root.path().join(MANIFEST)).unwrap();
    let error = TectonicProject::read(root.path(), None, false).unwrap_err();
    assert!(!error.to_string().contains("private outside content"));
}
