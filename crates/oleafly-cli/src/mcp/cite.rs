use crate::contract::{CliError, ErrorKind};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum InputKind {
    Doi,
    Arxiv,
    Isbn,
    Pmid,
    Title,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Detected {
    kind: InputKind,
    value: String,
}

fn detected(kind: InputKind, value: impl Into<String>) -> Detected {
    Detected {
        kind,
        value: value.into(),
    }
}

fn find_doi(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut from = 0;
    while let Some(offset) = text[from..].find("10.") {
        let at = from + offset;
        let mut index = at + 3;
        while index < bytes.len() && bytes[index].is_ascii_digit() {
            index += 1;
        }
        let digits = index - (at + 3);
        if (4..=9).contains(&digits) && bytes.get(index) == Some(&b'/') {
            let rest = index + 1;
            let end = text[rest..]
                .find(|character: char| {
                    character.is_whitespace() || matches!(character, '"' | '<' | '>')
                })
                .map_or(text.len(), |offset| rest + offset);
            if end > rest {
                return Some(
                    text[at..end]
                        .trim_end_matches(['.', ',', ';', ':'])
                        .to_string(),
                );
            }
        }
        from = at + 1;
    }
    None
}

fn strip_version(id: &str) -> &str {
    let Some(at) = id.rfind(['v', 'V']) else {
        return id;
    };
    let digits = &id[at + 1..];
    if at > 0 && !digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit()) {
        &id[..at]
    } else {
        id
    }
}

fn strip_prefix_ignore_case<'a>(text: &'a str, prefix: &str) -> Option<&'a str> {
    let head = text.get(..prefix.len())?;
    head.eq_ignore_ascii_case(prefix)
        .then(|| &text[prefix.len()..])
}

fn arxiv_from_url(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let at = ["arxiv.org/abs/", "arxiv.org/pdf/"]
        .iter()
        .filter_map(|marker| lower.find(marker).map(|at| at + marker.len()))
        .min()?;
    let mut rest = &text[at..];
    if rest.is_empty()
        || !rest.chars().all(|character: char| {
            character.is_ascii_alphanumeric() || matches!(character, '_' | '.' | '/' | '-')
        })
    {
        return None;
    }
    if rest.len() > 4 && rest[rest.len() - 4..].eq_ignore_ascii_case(".pdf") {
        rest = &rest[..rest.len() - 4];
    }
    let id = strip_version(rest);
    Some(if id.is_empty() { rest } else { id }.to_string())
}

/// `1706.03762` (with an optional version).
fn modern_arxiv(text: &str) -> Option<String> {
    let id = strip_version(text);
    let (year, number) = id.split_once('.')?;
    let ok = year.len() == 4
        && year.bytes().all(|byte| byte.is_ascii_digit())
        && (4..=5).contains(&number.len())
        && number.bytes().all(|byte| byte.is_ascii_digit());
    ok.then(|| id.to_string())
}

fn old_arxiv(text: &str) -> Option<String> {
    let id = strip_version(text);
    let (archive, number) = id.split_once('/')?;
    if number.len() != 7 || !number.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let (name, class) = match archive.split_once('.') {
        Some((name, class)) => (name, Some(class)),
        None => (archive, None),
    };
    let name_ok = !name.is_empty()
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphabetic() || byte == b'-');
    let class_ok = class.is_none_or(|class| {
        class.len() == 2 && class.bytes().all(|byte| byte.is_ascii_alphabetic())
    });
    (name_ok && class_ok).then(|| id.to_string())
}

fn isbn_candidate(text: &str) -> Option<String> {
    let mut rest = text;
    if let Some(after) = strip_prefix_ignore_case(rest, "isbn") {
        let after = after
            .strip_prefix("-10")
            .or_else(|| after.strip_prefix("-13"))
            .unwrap_or(after);
        if let Some(value) = after.trim_start().strip_prefix(':') {
            rest = value.trim_start();
        }
    }
    let candidate: String = rest
        .chars()
        .filter(|character| !matches!(character, '-' | ' '))
        .collect::<String>()
        .to_ascii_uppercase();
    let thirteen = candidate.len() == 13
        && candidate.bytes().all(|byte| byte.is_ascii_digit())
        && (candidate.starts_with("978") || candidate.starts_with("979"));
    let ten = candidate.len() == 10
        && candidate.is_ascii()
        && candidate[..9].bytes().all(|byte| byte.is_ascii_digit())
        && (candidate.as_bytes()[9].is_ascii_digit() || candidate.as_bytes()[9] == b'X');
    (thirteen || ten).then_some(candidate)
}

fn pubmed_number(text: &str, max_digits: usize, min_digits: usize) -> Option<String> {
    let ok = (min_digits..=max_digits).contains(&text.len())
        && text.bytes().all(|byte| byte.is_ascii_digit())
        && !text.starts_with('0');
    ok.then(|| text.to_string())
}

fn pmid(text: &str) -> Option<String> {
    if let Some(rest) = strip_prefix_ignore_case(text, "pmid:") {
        return pubmed_number(rest.trim_start(), 9, 1);
    }
    for prefix in [
        "https://pubmed.ncbi.nlm.nih.gov/",
        "http://pubmed.ncbi.nlm.nih.gov/",
    ] {
        if let Some(rest) = strip_prefix_ignore_case(text, prefix) {
            let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
            let tail = &rest[end..];
            let tail_ok = tail.is_empty()
                || tail.starts_with(['?', '#'])
                || tail == "/"
                || tail.starts_with("/?")
                || tail.starts_with("/#");
            return if tail_ok {
                pubmed_number(&rest[..end], 9, 1)
            } else {
                None
            };
        }
    }
    pubmed_number(text, 9, 6)
}

fn detect_input(raw: &str) -> Detected {
    let text = raw.trim();
    if let Some(doi) = find_doi(text) {
        return detected(InputKind::Doi, doi);
    }
    if let Some(id) = arxiv_from_url(text) {
        return detected(InputKind::Arxiv, id);
    }
    let bare = strip_prefix_ignore_case(text, "arxiv:").map_or(text, str::trim_start);
    if let Some(id) = modern_arxiv(bare).or_else(|| old_arxiv(bare)) {
        return detected(InputKind::Arxiv, id);
    }
    if let Some(isbn) = isbn_candidate(text) {
        return detected(InputKind::Isbn, isbn);
    }
    if let Some(id) = pmid(text) {
        return detected(InputKind::Pmid, id);
    }
    detected(InputKind::Title, text)
}

fn decode_xml_entities(text: &str) -> String {
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

fn escape_latex(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for character in text.chars() {
        match character {
            '\\' => out.push_str("\\textbackslash{}"),
            '~' => out.push_str("\\textasciitilde{}"),
            '^' => out.push_str("\\textasciicircum{}"),
            '&' | '%' | '$' | '#' | '_' | '{' | '}' => {
                out.push('\\');
                out.push(character);
            }
            other => out.push(other),
        }
    }
    out
}

fn clean_field(text: &str) -> String {
    escape_latex(&decode_xml_entities(text))
}

fn collapse_spaces(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn to_bib_name(name: &str) -> String {
    let name = name.trim();
    if name.contains(',') {
        return name.to_string();
    }
    let parts: Vec<&str> = name.split_whitespace().collect();
    match parts.split_last() {
        Some((family, given)) if !given.is_empty() => format!("{family}, {}", given.join(" ")),
        _ => name.to_string(),
    }
}

fn element_text<'a>(xml: &'a str, tag: &str) -> Option<&'a str> {
    let mut from = 0;
    while let Some(offset) = xml[from..].find(&format!("<{tag}")) {
        let at = from + offset + tag.len() + 1;
        let next = xml[at..].chars().next()?;
        if next == '>' || next.is_whitespace() {
            let start = at + xml[at..].find('>')? + 1;
            let end = start + xml[start..].find(&format!("</{tag}>"))?;
            return Some(&xml[start..end]);
        }
        from = at;
    }
    None
}

fn arxiv_atom_to_bibtex(xml: &str) -> String {
    let Some(start) = xml.find("<entry") else {
        return String::new();
    };
    let Some(length) = xml[start..].find("</entry>") else {
        return String::new();
    };
    let entry = &xml[start..start + length + "</entry>".len()];
    let id_text = element_text(entry, "id").unwrap_or_default().trim();
    let id_text = ["https://arxiv.org/abs/", "http://arxiv.org/abs/"]
        .iter()
        .find_map(|prefix| id_text.strip_prefix(prefix))
        .unwrap_or(id_text);
    let id = strip_version(id_text);
    let title =
        clean_field(collapse_spaces(element_text(entry, "title").unwrap_or_default()).trim());
    let year: String = element_text(entry, "published")
        .map(str::trim)
        .filter(|published| {
            published.len() >= 4 && published.as_bytes()[..4].iter().all(u8::is_ascii_digit)
        })
        .map(|published| published[..4].to_string())
        .unwrap_or_default();
    let mut authors = Vec::new();
    let mut rest = entry;
    while let Some(at) = rest.find("<author>") {
        rest = &rest[at + "<author>".len()..];
        let body = rest.trim_start();
        if let Some(name) = body
            .strip_prefix("<name>")
            .and_then(|name| name.split_once("</name>"))
            .map(|(name, _)| name)
        {
            if !name.contains('<') && !name.trim().is_empty() {
                authors.push(to_bib_name(&clean_field(name.trim())));
            }
        }
    }
    let doi = element_text(entry, "arxiv:doi")
        .map(str::trim)
        .filter(|doi| !doi.is_empty() && !doi.contains('<'));
    let key: String = id
        .chars()
        .filter(|character| character.is_ascii_alphanumeric() || *character == '_')
        .collect();
    let key = if key.is_empty() {
        "arxiv".to_string()
    } else {
        key
    };
    let mut fields = vec![
        format!("  title = {{{title}}}"),
        format!("  author = {{{}}}", authors.join(" and ")),
        format!("  year = {{{year}}}"),
        format!("  eprint = {{{id}}}"),
        "  archivePrefix = {arXiv}".to_string(),
    ];
    if let Some(doi) = doi {
        fields.push(format!("  doi = {{{doi}}}"));
    }
    format!("@misc{{{key},\n{}\n}}", fields.join(",\n"))
}

fn lookup_error(message: String) -> CliError {
    let not_found = message.starts_with("No ")
        || message.starts_with("Not a valid")
        || message.contains("returned no");
    if not_found {
        CliError::new(ErrorKind::InvalidInput, "cite.not_found", message)
    } else {
        CliError::new(
            ErrorKind::Network,
            "cite.lookup_failed",
            format!("The citation lookup failed: {message}"),
        )
        .hint("Check your internet connection, then try again.")
        .retryable()
    }
}

async fn lookup_detected(input: &Detected) -> Result<(String, &'static str), CliError> {
    use crate::citation as registry;
    let result = match input.kind {
        InputKind::Doi => registry::fetch_doi_bibtex(&input.value)
            .await
            .map(|bibtex| (bibtex.trim().to_string(), "doi")),
        InputKind::Arxiv => registry::fetch_arxiv(&input.value).await.and_then(|xml| {
            let bibtex = arxiv_atom_to_bibtex(&xml);
            if bibtex.is_empty() {
                Err("No arXiv entry has that id.".to_string())
            } else {
                Ok((bibtex, "arxiv"))
            }
        }),
        InputKind::Isbn => registry::fetch_isbn_bibtex(&input.value)
            .await
            .map(|bibtex| (bibtex.trim().to_string(), "isbn")),
        InputKind::Pmid => registry::fetch_pmid_bibtex(&input.value)
            .await
            .map(|bibtex| (bibtex.trim().to_string(), "pubmed")),
        InputKind::Title => {
            return Err(CliError::new(
                ErrorKind::InvalidInput,
                "cite.not_an_identifier",
                "That isn't a DOI, arXiv id, ISBN or PubMed id.",
            )
            .hint("Look the paper up by its identifier, not its title."))
        }
    };
    result.map_err(lookup_error)
}

/// The BibTeX the MCP `cite_lookup` tool answers with.
pub(crate) async fn lookup_bibtex(id: &str) -> Result<(String, &'static str), CliError> {
    lookup_detected(&detect_input(id)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kind(input: &str) -> (InputKind, String) {
        let found = detect_input(input);
        (found.kind, found.value)
    }

    #[test]
    fn identifiers_are_detected_like_the_app() {
        assert_eq!(
            kind("10.1145/3292500"),
            (InputKind::Doi, "10.1145/3292500".into())
        );
        assert_eq!(
            kind("https://doi.org/10.1000/xyz123"),
            (InputKind::Doi, "10.1000/xyz123".into())
        );
        assert_eq!(
            kind("see 10.1000/xyz123."),
            (InputKind::Doi, "10.1000/xyz123".into())
        );
        assert_eq!(
            kind("arXiv:1706.03762v5"),
            (InputKind::Arxiv, "1706.03762".into())
        );
        assert_eq!(
            kind("https://arxiv.org/abs/1706.03762"),
            (InputKind::Arxiv, "1706.03762".into())
        );
        assert_eq!(
            kind("https://arxiv.org/pdf/1706.03762v2.pdf"),
            (InputKind::Arxiv, "1706.03762".into())
        );
        assert_eq!(
            kind("hep-th/9901001v2"),
            (InputKind::Arxiv, "hep-th/9901001".into())
        );
        assert_eq!(
            kind("arXiv:math.GT/0309136"),
            (InputKind::Arxiv, "math.GT/0309136".into())
        );
        assert_eq!(
            kind("Attention is all you need"),
            (InputKind::Title, "Attention is all you need".into())
        );
        assert_eq!(
            kind("978-0-262-03561-3"),
            (InputKind::Isbn, "9780262035613".into())
        );
        assert_eq!(
            kind("isbn:020163361X"),
            (InputKind::Isbn, "020163361X".into())
        );
        assert_eq!(
            kind("ISBN-10: 0-8044-2957-x"),
            (InputKind::Isbn, "080442957X".into())
        );
        assert_eq!(kind("32172672"), (InputKind::Pmid, "32172672".into()));
        assert_eq!(kind("PMID: 33077593"), (InputKind::Pmid, "33077593".into()));
        assert_eq!(kind("42"), (InputKind::Title, "42".into()));
        assert_eq!(kind("PMID: 42"), (InputKind::Pmid, "42".into()));
        assert_eq!(
            kind("https://pubmed.ncbi.nlm.nih.gov/32172672/?source=share"),
            (InputKind::Pmid, "32172672".into())
        );
    }

    #[test]
    fn arxiv_atom_becomes_bibtex() {
        let feed = r#"<feed><entry>
  <id>http://arxiv.org/abs/1706.03762v7</id>
  <published>2017-06-12T17:57:34Z</published>
  <title>Attention Is All
   You Need &amp; More_</title>
  <author>
    <name>Ashish Vaswani</name>
  </author>
  <author><name>Noam Shazeer</name></author>
  <arxiv:doi xmlns:arxiv="http://arxiv.org/schemas/atom">10.48550/arXiv.1706.03762</arxiv:doi>
</entry></feed>"#;
        let bibtex = arxiv_atom_to_bibtex(feed);
        assert!(bibtex.starts_with("@misc{170603762,"), "{bibtex}");
        assert!(
            bibtex.contains("title = {Attention Is All You Need \\& More\\_}"),
            "{bibtex}"
        );
        assert!(bibtex.contains("author = {Vaswani, Ashish and Shazeer, Noam}"));
        assert!(bibtex.contains("year = {2017}"));
        assert!(bibtex.contains("eprint = {1706.03762}"));
        assert!(bibtex.contains("doi = {10.48550/arXiv.1706.03762}"));
        assert_eq!(arxiv_atom_to_bibtex("<feed></feed>"), "");
    }

    #[test]
    fn ten_byte_titles_with_wide_letters_are_titles_not_a_panic() {
        for title in ["Книга", "Programmé", "A机器学", "ΑΒΓΔΕ"] {
            assert_eq!(title.len(), 10, "{title}");
            assert_eq!(
                kind(title),
                (InputKind::Title, title.into()),
                "{title}"
            );
        }
        assert_eq!(
            kind("0-8044-2957-X"),
            (InputKind::Isbn, "080442957X".into())
        );
    }
}
