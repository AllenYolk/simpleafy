use std::path::{Path, PathBuf};

use oleafly_core::engine_spec::{DEFAULT_FONTS_FILTER, DEFAULT_FONTS_FILTER_NAME};

pub struct ImportPlan {
    pub source_name: &'static str,
    pub args: Vec<String>,
    pub main_doc: &'static str,
    pub engine: &'static str,
}

pub const NO_BIBLIOGRAPHY: &str = "--metadata=bibliography=false";

fn add_bibliography_args(args: &mut Vec<String>, names: &[String]) {
    let separator = args
        .iter()
        .position(|argument| argument == "--")
        .unwrap_or(args.len());
    let extra: Vec<String> = if names.is_empty() {
        vec![NO_BIBLIOGRAPHY.into()]
    } else {
        names
            .iter()
            .map(|name| format!("--bibliography={name}"))
            .collect()
    };
    args.splice(separator..separator, extra);
}

/// LaTeX output from Markdown or Typst keeps citations as natbib commands
/// (`\citep`, `\citet`) and writes `\bibliography`. Without this pandoc
/// prints `[@key]` as literal text.
fn writes_natbib(reader: &str, writer: &str) -> bool {
    writer == "latex" && matches!(reader, "markdown" | "typst")
}

pub fn drop_false_bibliography(markdown: &str) -> String {
    let mut lines = markdown.split_inclusive('\n');
    let Some(opening) = lines.next().filter(|line| line.trim_end() == "---") else {
        return markdown.to_string();
    };
    let mut kept = Vec::new();
    let mut closing = None;
    for line in lines.by_ref() {
        if matches!(line.trim_end(), "---" | "...") {
            closing = Some(line);
            break;
        }
        if line.trim_end() != "bibliography: false" {
            kept.push(line);
        }
    }
    let Some(closing) = closing else {
        return markdown.to_string();
    };
    let body: String = lines.collect();
    if kept.is_empty() {
        return body.trim_start_matches(['\r', '\n']).to_string();
    }
    format!("{opening}{}{closing}{body}", kept.concat())
}

fn pandoc_reader(extension: &str) -> Option<&'static str> {
    match extension {
        "docx" => Some("docx"),
        "md" | "markdown" => Some("markdown"),
        "html" | "htm" => Some("html"),
        "typ" => Some("typst"),
        _ => None,
    }
}

fn import_writer(target: &str) -> Option<(&'static str, &'static str, &'static str)> {
    match target {
        "latex" => Some(("latex", "main.tex", "xetex")),
        "markdown" => Some(("markdown", "main.md", "markdown")),
        "typst" => Some(("typst", "main.typ", "typst")),
        _ => None,
    }
}

pub fn import_plan(extension: &str, target: &str) -> Option<ImportPlan> {
    let reader = pandoc_reader(extension)?;
    let (writer, main_doc, engine) = import_writer(target)?;
    if reader == writer {
        return None;
    }
    let mut args = vec![
        format!("--from={reader}"),
        format!("--to={writer}"),
        "--standalone".into(),
    ];
    if extension == "docx" || extension == "html" || extension == "htm" {
        args.push("--extract-media=assets".into());
    }
    if writes_natbib(reader, writer) {
        args.push("--natbib".into());
    }
    if writer == "latex" {
        args.push(format!("--lua-filter={DEFAULT_FONTS_FILTER_NAME}"));
    }
    args.extend(["-o".into(), main_doc.to_string()]);
    args.extend(["--".into(), source_name_for(extension).to_string()]);
    Some(ImportPlan {
        source_name: source_name_for(extension),
        args,
        main_doc,
        engine,
    })
}

impl ImportPlan {
    pub fn add_bibliographies(&mut self, names: &[String]) {
        add_bibliography_args(&mut self.args, names);
    }
}

pub fn stage_import_filter(dir: &Path) -> Result<(), String> {
    std::fs::write(dir.join(DEFAULT_FONTS_FILTER_NAME), DEFAULT_FONTS_FILTER)
        .map_err(|error| format!("Could not prepare the font filter: {error}"))
}

fn source_name_for(extension: &str) -> &'static str {
    match extension {
        "docx" => "source.docx",
        "md" | "markdown" => "source.md",
        "html" | "htm" => "source.html",
        "typ" => "source.typ",
        _ => "source.bin",
    }
}

/// Pandoc's Typst writer emits `font: (),`, which current Typst rejects.
/// Substitute a real font stack until upstream stops emitting the empty list.
/// A References heading right before `#bibliography(...)` becomes the
/// bibliography's title, since Typst adds its own heading.
pub fn fixup_typst_source(source: &str) -> String {
    let fixed = source.replace("font: (),", "font: (\"New Computer Modern\",),");
    title_bibliography_from_heading(&fixed).unwrap_or(fixed)
}

fn typst_call_end(text: &str, open: usize) -> Option<usize> {
    let mut depth = 1_usize;
    let mut in_string = false;
    let mut escaped = false;
    for (offset, character) in text[open..].char_indices() {
        if in_string {
            match character {
                _ if escaped => escaped = false,
                '\\' => escaped = true,
                '"' => in_string = false,
                _ => {}
            }
            continue;
        }
        match character {
            '"' => in_string = true,
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Some(open + offset);
                }
            }
            _ => {}
        }
    }
    None
}

fn title_bibliography_from_heading(source: &str) -> Option<String> {
    let call = source.find("#bibliography(")?;
    let open = call + "#bibliography(".len();
    let close = typst_call_end(source, open)?;
    if source[open..close].contains("title:") {
        return None;
    }
    let mut before = source[..call].trim_end();
    // pandoc labels the heading: `= References` then `<references>`.
    if let Some(line_start) = before.rfind('\n') {
        let last = before[line_start + 1..].trim();
        if last.starts_with('<') && last.ends_with('>') {
            before = before[..line_start].trim_end();
        }
    }
    let line_start = before.rfind('\n').map_or(0, |at| at + 1);
    let heading = before[line_start..].trim();
    let title = heading.trim_start_matches('=');
    if title.len() == heading.len() || !title.starts_with(' ') || title.trim().is_empty() {
        return None;
    }
    Some(format!(
        "{}{}, title: [{}]{}",
        &source[..line_start],
        &source[call..close],
        title.trim(),
        &source[close..]
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn docx_to_latex_keeps_the_historical_flags() {
        let plan = import_plan("docx", "latex").unwrap();
        assert_eq!(plan.source_name, "source.docx");
        assert_eq!(plan.main_doc, "main.tex");
        assert_eq!(plan.engine, "xetex");
        assert!(plan.args.contains(&"--extract-media=assets".to_string()));
        assert!(plan.args.contains(&"--from=docx".to_string()));
        assert!(plan.args.contains(&"--to=latex".to_string()));
    }

    #[test]
    fn every_reader_pairs_with_every_foreign_writer() {
        let extensions = ["docx", "md", "html", "typ"];
        let targets = ["latex", "markdown", "typst"];
        for ext in &extensions {
            for target in &targets {
                let plan = import_plan(ext, target);
                let reader = pandoc_reader(ext).unwrap();
                let (writer, _, _) = import_writer(target).unwrap();
                if reader == writer {
                    assert!(plan.is_none(), "{ext} -> {target} should be identity");
                } else {
                    let plan = plan.unwrap_or_else(|| panic!("{ext} -> {target} missing"));
                    assert!(plan.main_doc.ends_with(writer_ext(writer)));
                }
            }
        }
    }

    fn writer_ext(writer: &str) -> &'static str {
        match writer {
            "latex" => "tex",
            "markdown" => "md",
            "typst" => "typ",
            _ => "docx",
        }
    }

    #[test]
    fn identity_routes_are_rejected() {
        assert!(import_plan("md", "markdown").is_none());
        assert!(import_plan("typ", "typst").is_none());
        assert!(import_plan("docx", "latex").is_some());
    }

    #[test]
    fn unknown_extensions_and_targets_are_rejected() {
        assert!(import_plan("pdf", "latex").is_none());
        assert!(import_plan("docx", "docx").is_none());
        assert!(import_plan("html", "bibtex").is_none());
    }

    #[test]
    fn typst_fixup_replaces_the_empty_font_list() {
        let source = "// Document setup\n#set text(font: (),)\n= Title\n";
        let fixed = fixup_typst_source(source);
        assert!(fixed.contains("font: (\"New Computer Modern\",),"));
        assert!(!fixed.contains("font: (),"));
        assert_eq!(fixed, fixup_typst_source(&fixed));
    }

    #[test]
    fn latex_from_markdown_or_word_picks_fonts_for_the_scripts_it_finds() {
        for (extension, target, fonts) in [
            ("docx", "latex", true),
            ("md", "latex", true),
            ("html", "latex", true),
            ("md", "typst", false),
            ("docx", "markdown", false),
        ] {
            let plan = import_plan(extension, target).unwrap();
            assert_eq!(
                plan.args
                    .contains(&format!("--lua-filter={DEFAULT_FONTS_FILTER_NAME}")),
                fonts,
                "{extension} -> {target}"
            );
        }
        let directory = tempfile::tempdir().unwrap();
        stage_import_filter(directory.path()).unwrap();
        assert_eq!(
            std::fs::read_to_string(directory.path().join(DEFAULT_FONTS_FILTER_NAME)).unwrap(),
            DEFAULT_FONTS_FILTER
        );

    #[test]
    fn imports_point_the_bibliography_at_local_files() {
        let mut plan = import_plan("md", "latex").unwrap();
        plan.add_bibliographies(&["My-Library.bib".into(), "refs.bib".into()]);
        let separator = plan.args.iter().position(|arg| arg == "--").unwrap();
        assert_eq!(
            plan.args[separator - 2..separator],
            ["--bibliography=My-Library.bib", "--bibliography=refs.bib"]
        );
        let mut none = import_plan("md", "latex").unwrap();
        none.add_bibliographies(&[]);
        assert!(none
            .args
            .contains(&"--metadata=bibliography=false".to_string()));
        assert_eq!(none.args.last().unwrap(), "source.md");
    }

    #[test]
    fn a_dropped_bibliography_leaves_no_front_matter_entry() {
        assert_eq!(
            drop_false_bibliography("---\nbibliography: false\n---\n\n# Method\n"),
            "# Method\n"
        );
        assert_eq!(
            drop_false_bibliography(
                "---\r\nbibliography: false\r\ntitle: Paper\r\n---\r\n\r\nText\r\n"
            ),
            "---\r\ntitle: Paper\r\n---\r\n\r\nText\r\n"
        );
        for untouched in [
            "# Method\n\nbibliography: false\n",
            "---\nbibliography: refs.bib\n---\n\nText\n",
            "---\nbibliography: false\n",
        ] {
            assert_eq!(drop_false_bibliography(untouched), untouched);
        }
    }

    #[test]
    fn typst_bibliography_keeps_one_heading() {
        let source =
            "See @smith2020.\n\n= References\n<references>\n\n\n#bibliography((\"refs.bib\"))\n";
        let fixed = fixup_typst_source(source);
        assert!(
            fixed.contains("#bibliography((\"refs.bib\"), title: [References])"),
            "{fixed}"
        );
        assert!(!fixed.contains("= References"), "{fixed}");
        assert_eq!(fixed, fixup_typst_source(&fixed));
        let kept = "= References\n\nSome text.\n\n#bibliography(\"refs.bib\")\n";
        assert_eq!(fixup_typst_source(kept), kept);
    }

    #[test]
    fn conversion_routes_cover_the_registry_matrix() {
        let expected: &[(&str, &str)] = &[
            ("docx", "latex"),
            ("docx", "markdown"),
            ("docx", "typst"),
            ("md", "latex"),
            ("md", "typst"),
            ("html", "latex"),
            ("html", "markdown"),
            ("html", "typst"),
            ("typ", "latex"),
            ("typ", "markdown"),
        ];
        for (ext, target) in expected {
            assert!(
                import_plan(ext, target).is_some(),
                "registry route {ext} -> {target} has no backend plan"
            );
        }
    }

}
