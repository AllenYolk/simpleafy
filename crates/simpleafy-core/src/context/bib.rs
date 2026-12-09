use super::text::Source;
use super::{Def, DefKind, FileFacts};

pub(crate) fn analyze_bibtex(file: &str, text: &str) -> FileFacts {
    let source = Source::new(text);
    let chars = &source.chars;
    let mut facts = FileFacts::default();
    let mut index = 0;
    while index < chars.len() {
        if chars[index] != '@' {
            index += 1;
            continue;
        }
        let mut cursor = index + 1;
        while cursor < chars.len() && (chars[cursor].is_alphanumeric() || chars[cursor] == '_') {
            cursor += 1;
        }
        let entry_type: String = chars[index + 1..cursor]
            .iter()
            .collect::<String>()
            .to_lowercase();
        if entry_type.is_empty() {
            index += 1;
            continue;
        }
        while cursor < chars.len() && chars[cursor].is_whitespace() {
            cursor += 1;
        }
        if chars.get(cursor) != Some(&'{') && chars.get(cursor) != Some(&'(') {
            index = cursor;
            continue;
        }
        cursor += 1;
        while cursor < chars.len() && chars[cursor].is_whitespace() {
            cursor += 1;
        }
        let key_start = cursor;
        while cursor < chars.len()
            && !chars[cursor].is_whitespace()
            && !matches!(chars[cursor], ',' | '}' | ')')
        {
            cursor += 1;
        }
        if cursor > key_start && !matches!(entry_type.as_str(), "comment" | "string" | "preamble") {
            facts.defs.push(Def {
                kind: DefKind::Bibentry,
                name: chars[key_start..cursor].iter().collect(),
                file: file.to_string(),
                from: key_start,
                line: source.line_of(key_start),
                level: None,
                explicit: true,
            });
        }
        index = cursor.max(index + 1);
    }
    facts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bibtex_keys_skip_strings_and_comments() {
        let facts = analyze_bibtex(
            "refs.bib",
            "@string{x = \"y\"}\n@comment{nothing}\n@article{knuth1984,\n  title={T}}\n@Book( lamport ,title={L})\n",
        );
        let keys: Vec<&str> = facts.defs.iter().map(|def| def.name.as_str()).collect();
        assert_eq!(keys, ["knuth1984", "lamport"]);
        assert_eq!(facts.defs[0].line, 3);
    }
}
