use std::sync::LazyLock;

use serde::{Deserialize, Serialize};

use crate::jsre::JsRegex;
use crate::text::{is_js_space, js_trim};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SubmissionProfileId {
    Generic,
    Arxiv,
    Neurips,
    Iclr,
    Icml,
    Ieee,
    Acm,
}

pub const SUBMISSION_PROFILE_IDS: [SubmissionProfileId; 7] = [
    SubmissionProfileId::Generic,
    SubmissionProfileId::Arxiv,
    SubmissionProfileId::Neurips,
    SubmissionProfileId::Iclr,
    SubmissionProfileId::Icml,
    SubmissionProfileId::Ieee,
    SubmissionProfileId::Acm,
];

impl SubmissionProfileId {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Generic => "generic",
            Self::Arxiv => "arxiv",
            Self::Neurips => "neurips",
            Self::Iclr => "iclr",
            Self::Icml => "icml",
            Self::Ieee => "ieee",
            Self::Acm => "acm",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        SUBMISSION_PROFILE_IDS
            .into_iter()
            .find(|id| id.as_str() == value)
    }
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceRequirements {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub portable_file_names: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exact_case_paths: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allowed_figure_extensions: Option<&'static [&'static str]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recommended_document_classes: Option<&'static [&'static str]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub require_abstract: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub require_keywords: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub require_checklist: Option<bool>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfRequirements {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minimum_version: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub require_embedded_fonts: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forbid_bookmarks: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forbid_links: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forbid_attachments: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forbid_restrictions: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_main_pages: Option<u32>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmissionProfile {
    pub id: SubmissionProfileId,
    pub label: &'static str,
    pub description: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anonymous_by_default: Option<bool>,
    pub source: SourceRequirements,
    pub pdf: PdfRequirements,
}

static PROFILES: LazyLock<Vec<SubmissionProfile>> = LazyLock::new(|| {
    vec![
        SubmissionProfile {
            id: SubmissionProfileId::Generic,
            label: "General publication",
            description:
                "Portable source, clean output, complete metadata, and common publication risks.",
            anonymous_by_default: None,
            source: SourceRequirements {
                exact_case_paths: Some(true),
                require_abstract: Some(true),
                ..SourceRequirements::default()
            },
            pdf: PdfRequirements::default(),
        },
        SubmissionProfile {
            id: SubmissionProfileId::Arxiv,
            label: "arXiv",
            description:
                "Portable source that can be rebuilt on arXiv's case-sensitive submission system.",
            anonymous_by_default: None,
            source: SourceRequirements {
                portable_file_names: Some(true),
                exact_case_paths: Some(true),
                allowed_figure_extensions: Some(&[
                    ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".ps", ".eps",
                ]),
                require_abstract: Some(true),
                ..SourceRequirements::default()
            },
            pdf: PdfRequirements::default(),
        },
        SubmissionProfile {
            id: SubmissionProfileId::Neurips,
            label: "NeurIPS (anonymous submission)",
            description:
                "Double-blind NeurIPS checks: 9-page main-body cap, paper checklist, embedded fonts, and clean source packaging.",
            anonymous_by_default: Some(true),
            source: SourceRequirements {
                portable_file_names: Some(true),
                exact_case_paths: Some(true),
                require_abstract: Some(true),
                require_checklist: Some(true),
                ..SourceRequirements::default()
            },
            pdf: PdfRequirements {
                require_embedded_fonts: Some(true),
                max_main_pages: Some(9),
                ..PdfRequirements::default()
            },
        },
        SubmissionProfile {
            id: SubmissionProfileId::Iclr,
            label: "ICLR (anonymous submission)",
            description:
                "Double-blind ICLR checks: 10-page main-body cap, embedded fonts, portable source, and blind-review hygiene.",
            anonymous_by_default: Some(true),
            source: SourceRequirements {
                portable_file_names: Some(true),
                exact_case_paths: Some(true),
                require_abstract: Some(true),
                ..SourceRequirements::default()
            },
            pdf: PdfRequirements {
                require_embedded_fonts: Some(true),
                max_main_pages: Some(10),
                ..PdfRequirements::default()
            },
        },
        SubmissionProfile {
            id: SubmissionProfileId::Icml,
            label: "ICML (anonymous submission)",
            description:
                "Double-blind ICML checks: 8-page main-body cap, embedded fonts, portable source, and blind-review hygiene.",
            anonymous_by_default: Some(true),
            source: SourceRequirements {
                portable_file_names: Some(true),
                exact_case_paths: Some(true),
                require_abstract: Some(true),
                ..SourceRequirements::default()
            },
            pdf: PdfRequirements {
                require_embedded_fonts: Some(true),
                max_main_pages: Some(8),
                ..PdfRequirements::default()
            },
        },
        SubmissionProfile {
            id: SubmissionProfileId::Ieee,
            label: "IEEE conference / journal",
            description:
                "IEEEtran source plus the PDF constraints checked for IEEE Xplore publication.",
            anonymous_by_default: None,
            source: SourceRequirements {
                exact_case_paths: Some(true),
                recommended_document_classes: Some(&["IEEEtran"]),
                require_abstract: Some(true),
                require_keywords: Some(true),
                ..SourceRequirements::default()
            },
            pdf: PdfRequirements {
                minimum_version: Some("1.4"),
                require_embedded_fonts: Some(true),
                forbid_bookmarks: Some(true),
                forbid_links: Some(true),
                forbid_attachments: Some(true),
                forbid_restrictions: Some(true),
                max_main_pages: None,
            },
        },
        SubmissionProfile {
            id: SubmissionProfileId::Acm,
            label: "ACM conference / journal",
            description: "ACM acmart source structure and publication-ready research metadata.",
            anonymous_by_default: None,
            source: SourceRequirements {
                exact_case_paths: Some(true),
                recommended_document_classes: Some(&["acmart"]),
                require_abstract: Some(true),
                require_keywords: Some(true),
                ..SourceRequirements::default()
            },
            pdf: PdfRequirements {
                require_embedded_fonts: Some(true),
                ..PdfRequirements::default()
            },
        },
    ]
});

pub fn submission_profile(id: SubmissionProfileId) -> &'static SubmissionProfile {
    PROFILES
        .iter()
        .find(|profile| profile.id == id)
        .unwrap_or(&PROFILES[0])
}

pub fn submission_profiles() -> &'static [SubmissionProfile] {
    &PROFILES
}

fn skip_whitespace(source: &str, from: usize) -> usize {
    let mut cursor = from;
    while let Some(ch) = source[cursor..].chars().next() {
        if !is_js_space(ch) {
            break;
        }
        cursor += ch.len_utf8();
    }
    cursor
}

fn skip_class_options(source: &str, from: usize) -> Option<usize> {
    if !source[from..].starts_with('[') {
        return Some(from);
    }
    let options_end = source[from + 1..].find(']')? + from + 1;
    Some(skip_whitespace(source, options_end + 1))
}

pub fn extract_document_class(source: &str) -> Option<String> {
    const COMMAND: &str = "\\documentclass";
    let mut search_from = 0;
    while search_from < source.len() {
        let command_at = source[search_from..].find(COMMAND)? + search_from;
        let cursor =
            skip_class_options(source, skip_whitespace(source, command_at + COMMAND.len()))?;
        if source[cursor..].starts_with('{') {
            let class_end = source[cursor + 1..].find('}')? + cursor + 1;
            let name = js_trim(&source[cursor + 1..class_end]);
            return (!name.is_empty()).then(|| name.to_string());
        }
        search_from = command_at + COMMAND.len();
    }
    None
}

static NEURIPS_PACKAGE: LazyLock<JsRegex> = LazyLock::new(|| {
    JsRegex::std(r"(?i)\\usepackage(?:\[[^\]]*\])?\{[^}]*(?-u:\b)neurips(?:_\d{4})?(?-u:\b)[^}]*\}")
});
static ICLR_PACKAGE: LazyLock<JsRegex> = LazyLock::new(|| {
    JsRegex::std(
        r"(?i)\\usepackage(?:\[[^\]]*\])?\{[^}]*(?-u:\b)iclr\d{4}(?:_conference)?(?-u:\b)[^}]*\}",
    )
});
static ICML_PACKAGE: LazyLock<JsRegex> = LazyLock::new(|| {
    JsRegex::std(r"(?i)\\usepackage(?:\[[^\]]*\])?\{[^}]*(?-u:\b)icml\d{0,4}(?-u:\b)[^}]*\}")
});

pub fn detect_submission_profile(source: &str) -> SubmissionProfileId {
    if NEURIPS_PACKAGE.is_match(source) {
        return SubmissionProfileId::Neurips;
    }
    if ICLR_PACKAGE.is_match(source) {
        return SubmissionProfileId::Iclr;
    }
    if ICML_PACKAGE.is_match(source) {
        return SubmissionProfileId::Icml;
    }
    let class_name = extract_document_class(source).map(|name| name.to_lowercase());
    match class_name.as_deref() {
        Some("ieeetran") => SubmissionProfileId::Ieee,
        Some("acmart") => SubmissionProfileId::Acm,
        _ => SubmissionProfileId::Generic,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_profiles_from_classes_and_templates() {
        assert_eq!(
            detect_submission_profile("\\documentclass{article}\n\\usepackage{neurips_2025}"),
            SubmissionProfileId::Neurips
        );
        assert_eq!(
            detect_submission_profile(
                "\\documentclass{article}\n\\usepackage{iclr2026_conference}"
            ),
            SubmissionProfileId::Iclr
        );
        assert_eq!(
            detect_submission_profile("\\documentclass{article}\n\\usepackage{icml2025}"),
            SubmissionProfileId::Icml
        );
        assert_eq!(
            detect_submission_profile("\\documentclass[conference]{IEEEtran}"),
            SubmissionProfileId::Ieee
        );
        assert_eq!(
            detect_submission_profile("\\documentclass{memoir}"),
            SubmissionProfileId::Generic
        );
        assert_eq!(
            detect_submission_profile("plain"),
            SubmissionProfileId::Generic
        );
    }

    #[test]
    fn document_class_skips_options_and_requires_a_brace() {
        assert_eq!(
            extract_document_class("\\documentclass [a4paper] { article }").as_deref(),
            Some("article")
        );
        assert_eq!(extract_document_class("\\documentclass[x{y}"), None);
        assert_eq!(extract_document_class("\\documentclass{  }"), None);
    }
}
