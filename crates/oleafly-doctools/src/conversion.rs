use std::path::Path;

use oleafly_core::engine_spec::{DEFAULT_FONTS_FILTER, DEFAULT_FONTS_FILTER_NAME};

pub struct ImportPlan {
    pub source_name: &'static str,
    pub args: Vec<String>,
    pub main_doc: &'static str,
    pub engine: &'static str,
}

pub struct AdHocPlan {
    pub source_name: &'static str,
    pub output_name: &'static str,
    pub args: Vec<String>,
    pub binary_output: bool,
    pub media_type: &'static str,
    pub references_filter: bool,
    pub local_bibliography: bool,
    pub ocr_filter: bool,
}

impl AdHocPlan {
    pub fn add_bibliographies(&mut self, names: &[String]) {
        add_bibliography_args(&mut self.args, names);
    }
}

pub const NO_BIBLIOGRAPHY: &str = "--metadata=bibliography=false";

/// The filter that turns HTML tables and LaTeX blocks in OCR Markdown into
/// pandoc elements. Staged in the conversion folder and passed by bare file
/// name, so a temporary folder outside the ANSI code page (a Windows profile
/// such as `C:\Users\Zoë Müller`) never reaches pandoc's argv.
pub const OCR_FILTER_NAME: &str = "oleafly-ocr.lua";
const OCR_FILTER: &str = include_str!("../../../src-tauri/resources/pandoc/oleafly-ocr.lua");
/// Markdown as OCR models write it: HTML blocks stay whole (the filter reads
/// them as HTML) and `\(x\)` / `\[x\]` count as math.
const OCR_READER: &str = "--from=markdown-markdown_in_html_blocks+tex_math_single_backslash";
const OCR_FRAGMENT_METADATA: &str = "--metadata=oleafly-fragment=true";
const NOTE_FRAGMENT_READER: &str = "--from=markdown";

pub fn stage_ocr_filter(dir: &Path) -> Result<(), String> {
    std::fs::write(dir.join(OCR_FILTER_NAME), OCR_FILTER)
        .map_err(|error| format!("Could not prepare the OCR filter: {error}"))
}

fn ocr_args(source: &str, writer: &str, output_name: &str, source_name: &str) -> Vec<String> {
    let reader = if source == "markdown-fragment" {
        NOTE_FRAGMENT_READER
    } else {
        OCR_READER
    };
    let mut args = vec![reader.to_string(), format!("--to={writer}")];
    if source == "ocr-markdown" && writer == "latex" {
        args.push("--standalone".into());
    }
    if matches!(source, "ocr-fragment" | "markdown-fragment") {
        args.push(OCR_FRAGMENT_METADATA.into());
    }
    args.extend([
        "--wrap=preserve".to_string(),
        "--sandbox".to_string(),
        format!("--lua-filter={OCR_FILTER_NAME}"),
        "-o".to_string(),
        output_name.to_string(),
        "--".to_string(),
        source_name.to_string(),
    ]);
    args
}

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
fn writes_natbib(reader: &str, writer: &str) -> bool {
    writer == "latex" && reader == "markdown"
}

fn writes_source_bibliography(reader: &str, writer: &str) -> bool {
    reader == "markdown" && writer == "latex"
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

pub fn ad_hoc_plan(source: &str, target: &str) -> Option<AdHocPlan> {
    let (reader, source_name) = match source {
        "latex" => ("latex", "source.tex"),
        "markdown-note" => ("markdown", "source.md"),
        "html" => ("html", "source.html"),
        "docx" => ("docx", "source.docx"),
        "ocr-markdown" | "ocr-fragment" | "markdown-fragment" => ("markdown", "source.md"),
        _ => return None,
    };
    let (writer, output_name, binary_output, media_type) = match target {
        "latex" => ("latex", "converted.tex", false, "application/x-tex"),
        "markdown" => ("markdown", "converted.md", false, "text/markdown"),
        "html" => ("html5", "converted.html", false, "text/html"),
        "docx" => (
            "docx",
            "converted.docx",
            true,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
        _ => return None,
    };
    if matches!(
        source,
        "ocr-markdown" | "ocr-fragment" | "markdown-fragment"
    ) {
        if !matches!(target, "latex" | "markdown") {
            return None;
        }
        return Some(AdHocPlan {
            source_name,
            output_name,
            args: ocr_args(source, writer, output_name, source_name),
            binary_output,
            media_type,
            references_filter: false,
            local_bibliography: false,
            ocr_filter: true,
        });
    }
    if reader == writer {
        return None;
    }
    let supported = matches!(
        (source, target),
        ("latex", "html")
            | ("latex", "markdown")
            | ("latex", "docx")
            | ("markdown-note", "latex" | "docx" | "html")
            | ("html", "latex")
            | ("docx", "latex")
    );
    if !supported {
        return None;
    }

    let mut args = vec![format!("--from={reader}"), format!("--to={writer}")];
    args.push("--standalone".into());
    if source != "html" {
        args.push("--sandbox".into());
    }
    if target == "html" {
        args.push("--mathml".into());
    }
    if source == "docx" || source == "html" {
        args.push("--extract-media=assets".into());
    }
    if writes_natbib(reader, writer) {
        args.push("--natbib".into());
    }
    // LaTeX into Word or HTML: citations and \ref numbers become text.
    let references_filter = source == "latex" && matches!(target, "docx" | "html");
    if references_filter {
        args.extend([
            format!("--lua-filter={}", crate::pandoc_citations::FILTER_NAME),
            "--citeproc".into(),
        ]);
    }
    args.extend([
        "-o".into(),
        output_name.into(),
        "--".into(),
        source_name.into(),
    ]);
    Some(AdHocPlan {
        source_name,
        output_name,
        args,
        binary_output,
        media_type,
        references_filter,
        local_bibliography: writes_source_bibliography(reader, writer),
        ocr_filter: false,
    })
}

pub const MAX_REPORT_LINES: usize = 200;
const MAX_REPORT_LINE_CHARS: usize = 240;

fn report_line(text: &str) -> String {
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(MAX_REPORT_LINE_CHARS).collect()
}

fn skipped_location(text: &str) -> Option<(&str, &str)> {
    let (head, location) = text.rsplit_once(" at ")?;
    let (_, position) = location.split_once(" line ")?;
    let (line, column) = position.split_once(" column ")?;
    let numeric =
        |value: &str| !value.is_empty() && value.bytes().all(|byte| byte.is_ascii_digit());
    (numeric(line) && numeric(column.trim_end())).then_some((head, position.trim_end()))
}

fn skipped_report(head: &str, position: Option<&str>) -> String {
    match position {
        Some(position) => report_line(&format!("Skipped {head} at line {position}")),
        None => report_line(&format!("Skipped {head}")),
    }
}

fn push_report_entry(entry: String, entries: &mut Vec<String>) {
    if !entry.is_empty() && !entries.contains(&entry) && entries.len() < MAX_REPORT_LINES {
        entries.push(entry);
    }
}

pub fn pandoc_report(log: &str) -> Vec<String> {
    let mut entries: Vec<String> = Vec::new();
    let mut warning: Option<String> = None;
    let mut warning_closed = false;
    let mut skipped: Option<String> = None;
    for line in log.lines() {
        if let Some(head) = skipped.as_ref() {
            if !line.starts_with('[') {
                if let Some((_, position)) = skipped_location(line) {
                    let head = format!("{head} ...'");
                    push_report_entry(skipped_report(&head, Some(position)), &mut entries);
                    skipped = None;
                }
                continue;
            }
            let head = format!("{head} ...'");
            push_report_entry(skipped_report(&head, None), &mut entries);
            skipped = None;
        }
        let continuation = line.starts_with(char::is_whitespace) && !line.trim().is_empty();
        if continuation {
            if let Some(current) = warning.as_mut().filter(|_| !warning_closed) {
                current.push(' ');
                current.push_str(line.trim());
                warning_closed = line.trim_end().ends_with(':');
            }
            continue;
        }
        if let Some(done) = warning.take() {
            push_report_entry(report_line(&done), &mut entries);
        }
        if let Some(rest) = line.strip_prefix("[WARNING] ") {
            warning_closed = rest.trim_end().ends_with(':');
            warning = Some(rest.trim().to_string());
        } else if let Some(rest) = line.strip_prefix("[INFO] Skipped ") {
            match skipped_location(rest.trim_end()) {
                Some((head, position)) => {
                    push_report_entry(skipped_report(head, Some(position)), &mut entries)
                }
                None => skipped = Some(rest.trim_end().to_string()),
            }
        }
    }
    if let Some(done) = warning.take() {
        push_report_entry(report_line(&done), &mut entries);
    }
    if let Some(head) = skipped.take() {
        push_report_entry(skipped_report(&format!("{head} ...'"), None), &mut entries);
    }
    entries
}

fn pandoc_reader(extension: &str) -> Option<&'static str> {
    match extension {
        "docx" => Some("docx"),
        "html" | "htm" => Some("html"),
        _ => None,
    }
}

fn import_writer(target: &str) -> Option<(&'static str, &'static str, &'static str)> {
    match target {
        "latex" => Some(("latex", "main.tex", "xetex")),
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
        "html" | "htm" => "source.html",
        _ => "source.bin",
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir()
            .join(format!("oleafly-conversion-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn docx_imports_into_a_latex_project() {
        let plan = import_plan("docx", "latex").unwrap();
        assert_eq!(plan.main_doc, "main.tex");
        assert_eq!(plan.engine, "xetex");
        assert_eq!(plan.source_name, "source.docx");
        assert!(plan.args.contains(&"--from=docx".to_string()));
        assert!(plan.args.contains(&"--to=latex".to_string()));
    }

    #[test]
    fn html_imports_into_a_latex_project() {
        let plan = import_plan("html", "latex").unwrap();
        assert_eq!(plan.main_doc, "main.tex");
        assert!(plan.args.contains(&"--extract-media=assets".to_string()));
    }

    #[test]
    fn only_docx_and_html_import_into_latex() {
        assert!(import_plan("md", "latex").is_none());
        assert!(import_plan("typ", "latex").is_none());
        assert!(import_plan("docx", "docx").is_none());
        assert!(import_plan("docx", "typst").is_none());
        assert!(import_plan("docx", "markdown").is_none());
        assert!(import_plan("pdf", "latex").is_none());
    }

    #[test]
    fn the_import_filter_picks_the_fonts_the_scripts_need() {
        let dir = temp_dir("import-fonts");
        stage_import_filter(&dir).unwrap();
        let staged = std::fs::read_to_string(dir.join(DEFAULT_FONTS_FILTER_NAME)).unwrap();
        assert_eq!(staged, DEFAULT_FONTS_FILTER);
    }

    #[test]
    fn latex_converts_to_word_and_html_with_the_references_filter() {
        let plan = ad_hoc_plan("latex", "docx").unwrap();
        assert!(plan.references_filter);
        assert!(plan.args.contains(&"--citeproc".to_string()));
        let html = ad_hoc_plan("latex", "html").unwrap();
        assert!(html.references_filter);
        assert!(html.args.contains(&"--mathml".to_string()));
    }

    #[test]
    fn the_typst_and_markdown_routes_are_gone() {
        assert!(ad_hoc_plan("typst", "latex").is_none());
        assert!(ad_hoc_plan("latex", "typst").is_none());
        assert!(ad_hoc_plan("markdown", "latex").is_none());
        assert!(ad_hoc_plan("docx", "typst").is_none());
    }

    #[test]
    fn ocr_markdown_becomes_latex() {
        let plan = ad_hoc_plan("ocr-markdown", "latex").unwrap();
        assert!(plan.ocr_filter);
        assert!(plan.args.contains(&"--lua-filter=oleafly-ocr.lua".to_string()));
        assert!(ad_hoc_plan("ocr-markdown", "docx").is_none());
    }

    #[test]
    fn the_ocr_filter_is_staged_from_the_app_resources() {
        let dir = temp_dir("ocr-filter");
        stage_ocr_filter(&dir).unwrap();
        assert!(dir.join(OCR_FILTER_NAME).is_file());
    }
}
