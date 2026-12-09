use simpleafy_preflight::text::SourceText;

use crate::diagnostic::{LintDiagnostic, LintSource, SuggestionKind};
use crate::prose::ProseInput;

pub const SAFE_FIX_KINDS: &[&str] = &[
    "Repetition",
    "Typo",
    "Punctuation",
    "Capitalization",
    "Formatting",
];

pub fn is_safe_fix_kind(kind: &str) -> bool {
    SAFE_FIX_KINDS.contains(&kind)
}

pub(crate) fn source_matches_prose(
    source: &SourceText,
    input: &ProseInput,
    from: usize,
    to: usize,
) -> bool {
    let prose = input.prose.units();
    let units = source.units();
    if to > units.len() || to > prose.len() {
        return false;
    }
    units[from..to] == prose[from..to]
}

pub fn safe_fix(
    diagnostic: &LintDiagnostic,
    source: &SourceText,
    input: &ProseInput,
) -> Option<(usize, usize, String)> {
    if diagnostic.source != LintSource::Harper
        || !diagnostic.fixable
        || diagnostic.suggestions.len() != 1
    {
        return None;
    }
    let (from, to) = (diagnostic.from, diagnostic.to);
    if !source_matches_prose(source, input, from, to) {
        return None;
    }
    let suggestion = &diagnostic.suggestions[0];
    let replacement = match suggestion.kind {
        SuggestionKind::Replace => suggestion.text.clone(),
        SuggestionKind::Remove => String::new(),
        SuggestionKind::InsertAfter => format!("{}{}", source.slice(from, to), suggestion.text),
    };
    Some((from, to, replacement))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::diagnostic::{FixSuggestion, LintMessage};
    use crate::prose::{prose_for, ProseFormat};
    use simpleafy_preflight::types::Severity;

    fn harper(from: usize, to: usize, kind: SuggestionKind, text: &str) -> LintDiagnostic {
        LintDiagnostic {
            from,
            to,
            severity: Severity::Warning,
            message: LintMessage::Text("Did you mean…".into()),
            source: LintSource::Harper,
            rule_id: "harper/Test".into(),
            suggestions: vec![FixSuggestion {
                kind,
                text: text.into(),
            }],
            fixable: true,
        }
    }

    #[test]
    fn a_fix_is_refused_when_prose_differs_from_source() {
        let text = SourceText::new("See \\cite{knuth} now.".to_string());
        let input = prose_for(ProseFormat::Latex, &text);
        assert_eq!(
            safe_fix(
                &harper(4, 9, SuggestionKind::Replace, "Dumb"),
                &text,
                &input
            ),
            None
        );
        let fix = safe_fix(
            &harper(17, 20, SuggestionKind::Replace, "then"),
            &text,
            &input,
        );
        assert_eq!(fix, Some((17, 20, "then".to_string())));
    }

    #[test]
    fn removals_and_insertions_build_the_replacement() {
        let text = SourceText::new("We compare the the results.".to_string());
        let input = prose_for(ProseFormat::Latex, &text);
        assert_eq!(
            safe_fix(&harper(11, 18, SuggestionKind::Remove, ""), &text, &input),
            Some((11, 18, String::new()))
        );
        assert_eq!(
            safe_fix(
                &harper(3, 10, SuggestionKind::InsertAfter, "d"),
                &text,
                &input
            ),
            Some((3, 10, "compared".to_string()))
        );
        let mut unfixable = harper(11, 18, SuggestionKind::Replace, "the");
        unfixable.fixable = false;
        assert_eq!(safe_fix(&unfixable, &text, &input), None);
    }
}
