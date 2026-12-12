use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use biblatex::{ChunksExt, Entry};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use simpleafy_core::citation_contract::{
    UnverifiedReason as Reason, VerificationTier as Tier, VERIFIED_FIELDS,
    VERIFY_TITLE_MATCH_THRESHOLD,
};
use simpleafy_doctools::bib_parse::parse_library;

use crate::commands::CommandModule;
use crate::contract::{CliError, Context, ErrorKind, Outcome};
use crate::literature::sources::{
    arxiv_id, normalize_doi, parse_arxiv, parse_crossref, LiteratureRecord,
};
use crate::similarity::{normalize_title, title_match_score};

const CACHE_DIR: &str = "cache/citation-verification-v1";

fn entry_hash(entry: &Entry) -> String {
    format!("{:x}", Sha256::digest(entry.to_biblatex_string()))
}

type Fields = BTreeMap<String, String>;

#[derive(Debug, clap::Subcommand)]
pub enum Commands {
    /// Verify the entries in a BibTeX file against published records
    VerifyBib { file: PathBuf },
}

impl CommandModule for Commands {
    fn name(&self) -> &'static str {
        "verify-bib"
    }

    async fn run(self, ctx: &Context) -> Result<Outcome, CliError> {
        let Self::VerifyBib { file } = self;
        let text = std::fs::read_to_string(ctx.project().join(file))?;
        let report = verify_library(&text, None, None, ctx.data_root()).await?;
        if !ctx.json() {
            for result in &report.entries {
                crate::human::out_line(&json!(result).to_string());
            }
            if report.unchecked > 0 {
                crate::human::out_line(&format!(
                    "{} entries unchecked (online verification is off).",
                    report.unchecked
                ));
            }
        }
        Ok(Outcome::success(json!(report)))
    }
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct LibraryVerification {
    pub entries: Vec<Verification>,
    pub unchecked: usize,
}

pub async fn verify_library(
    text: &str,
    before: Option<&str>,
    captured: Option<&str>,
    data_root: Option<&Path>,
) -> Result<LibraryVerification, CliError> {
    let parse = |text: &str| {
        parse_library(text)
            .map_err(|error| CliError::new(ErrorKind::InvalidInput, "citation.invalid_bib", error))
    };
    let library = parse(text)?;
    let baseline = before.map(parse).transpose()?;
    let captured = captured.map(parse).transpose()?;
    let mut changed = library.iter().filter(|entry| {
        if let Some(captured) = &captured {
            if captured
                .get(&entry.key)
                .is_none_or(|agent| agent.to_biblatex_string() != entry.to_biblatex_string())
            {
                return false;
            }
        }

        baseline
            .as_ref()
            .and_then(|bib| bib.get(&entry.key))
            .is_none_or(|old| old.to_biblatex_string() != entry.to_biblatex_string())
    });
    let mut report = LibraryVerification::default();
    let client =
        super::client().map_err(|e| CliError::new(ErrorKind::System, "citation.client", e))?;
    let online = || {
        data_root
            .map(crate::app_config::citation_verification_online)
            .transpose()
            .map(|value| value.unwrap_or(true))
            .map_err(|error| {
                CliError::new(ErrorKind::InvalidInput, "citation.invalid_config", error)
            })
    };
    let cache = data_root.map(|root| root.join(CACHE_DIR));
    while let Some(entry) = changed.next() {
        let request = |source: &str, query: &str| match source {
            "doi" => super::doi_request(&client, query),
            "crossref-doi" => super::crossref_doi_request(&client, query),
            "arxiv" => super::arxiv_request(&client, query),
            _ => super::crossref_request(&client, query),
        };
        if let Some(result) = verify_entry(entry, cache.as_deref(), online, request).await? {
            report.entries.push(result);
        } else {
            report.unchecked = 1 + changed.count();
            break;
        }
    }
    Ok(report)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Verdict {
    tier: Tier,
    source: String,
    fields: Fields,
    differences: Vec<String>,
    reason: Option<Reason>,
}

impl Verdict {
    fn unresolved(source: &str, reason: Reason) -> Self {
        Self {
            tier: Tier::Unverified,
            source: source.into(),
            fields: Fields::new(),
            differences: vec![],
            reason: Some(reason),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Verification {
    key: String,
    content_hash: String,
    #[serde(flatten)]
    verdict: Verdict,
}

fn field(entry: &Entry, key: &str) -> Option<String> {
    entry
        .get(key)
        .map(|value| value.format_verbatim())
        .filter(|value| !value.trim().is_empty())
}

fn bib_fields(entry: &Entry) -> Fields {
    VERIFIED_FIELDS
        .into_iter()
        .filter_map(|name| {
            let value = match name {
                "venue" => ["journaltitle", "journal", "booktitle", "publisher"]
                    .into_iter()
                    .find_map(|key| field(entry, key)),
                "year" => field(entry, "year").or_else(|| {
                    field(entry, "date").and_then(|date| date.get(..4).map(str::to_owned))
                }),
                _ => field(entry, name),
            }?;
            Some((name.into(), value))
        })
        .collect()
}

fn record_fields(record: LiteratureRecord) -> Fields {
    [
        ("title", Some(record.title)),
        (
            "author",
            (!record.authors.is_empty()).then(|| record.authors.join(" and ")),
        ),
        ("year", record.year.map(|year| year.to_string())),
        ("venue", record.venue),
        ("doi", record.doi),
    ]
    .into_iter()
    .filter_map(|(name, value)| Some((name.into(), value?)))
    .collect()
}

fn normalized_author(author: &str) -> String {
    author
        .split(" and ")
        .map(|name| {
            let ordered = match name.split_once(',') {
                Some((family, given)) => format!("{given} {family}"),
                None => name.to_owned(),
            };
            normalize_title(&ordered)
        })
        .collect::<Vec<_>>()
        .join(" and ")
}

fn compare(source: &str, local: &Fields, fields: Fields) -> Verdict {
    let differences: Vec<_> = VERIFIED_FIELDS
        .into_iter()
        .filter(|name| {
            let Some(value) = fields.get(*name) else {
                return false;
            };
            let Some(current) = local.get(*name) else {
                return true;
            };
            match *name {
                "doi" => !normalize_doi(current)
                    .unwrap_or_else(|| current.clone())
                    .eq_ignore_ascii_case(value),
                "author" => normalized_author(current) != normalized_author(value),
                _ => normalize_title(current) != normalize_title(value),
            }
        })
        .map(str::to_owned)
        .collect();
    Verdict {
        tier: if differences.is_empty() {
            Tier::Consistent
        } else {
            Tier::FieldMismatch
        },
        source: source.into(),
        fields,
        differences,
        reason: None,
    }
}

enum FetchFailure {
    Offline,
    Config(CliError),
    Service(Reason),
}

async fn fetch(
    request: reqwest::RequestBuilder,
    online: &impl Fn() -> Result<bool, CliError>,
) -> Result<Option<String>, FetchFailure> {
    for attempt in 0..3 {
        if !online().map_err(FetchFailure::Config)? {
            return Err(FetchFailure::Offline);
        }
        let response = request
            .try_clone()
            .expect("citation GET request")
            .send()
            .await;
        let (reason, delay) = match response {
            Ok(response) if response.status().is_success() => {
                return super::response_text(response)
                    .await
                    .map(Some)
                    .map_err(|_| FetchFailure::Service(Reason::NetworkFailure))
            }
            Ok(response) if response.status() == reqwest::StatusCode::NOT_FOUND => return Ok(None),
            Ok(response) if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS => {
                let delay = response
                    .headers()
                    .get("retry-after")
                    .and_then(|value| value.to_str().ok())
                    .and_then(|value| value.parse::<u64>().ok());
                if delay.is_some_and(|seconds| seconds > 8) {
                    return Err(FetchFailure::Service(Reason::RateLimited));
                }
                (Reason::RateLimited, delay.map(Duration::from_secs))
            }
            Ok(response) if !response.status().is_server_error() => {
                return Err(FetchFailure::Service(Reason::NetworkFailure))
            }
            _ => (Reason::NetworkFailure, None),
        };
        if attempt == 2 {
            return Err(FetchFailure::Service(reason));
        }
        tokio::time::sleep(delay.unwrap_or(Duration::from_millis(400 << attempt))).await;
    }
    unreachable!()
}

fn title_matches(local: &Fields, fields: &Fields) -> bool {
    local
        .get("title")
        .zip(fields.get("title"))
        .is_some_and(|(a, b)| title_match_score(a, b, None) >= VERIFY_TITLE_MATCH_THRESHOLD)
}

fn search_fields(body: &str, local: &Fields) -> Result<Option<Fields>, Reason> {
    let json: serde_json::Value = serde_json::from_str(body).map_err(|_| Reason::NetworkFailure)?;
    if !json["message"]["items"].is_array() {
        return Err(Reason::NetworkFailure);
    }
    let best = super::best_crossref_match(&local["title"], &json);
    if !best.verified {
        return Ok(None);
    }
    let mut candidates: Vec<_> = parse_crossref(body)
        .into_iter()
        .map(record_fields)
        .filter(|fields| title_matches(local, fields))
        .collect();
    if let Some(doi) = local.get("doi").and_then(|value| normalize_doi(value)) {
        if let Some(index) = candidates.iter().position(|fields| {
            fields
                .get("doi")
                .is_some_and(|id| doi.eq_ignore_ascii_case(id))
        }) {
            return Ok(Some(candidates.swap_remove(index)));
        }
    }
    if let Some(author) = local.get("author") {
        let exact: Vec<_> = candidates
            .iter()
            .filter(|fields| {
                fields
                    .get("author")
                    .is_some_and(|other| normalized_author(author) == normalized_author(other))
            })
            .cloned()
            .collect();
        if !exact.is_empty() {
            candidates = exact;
        }
    }
    if candidates.len() > 1 {
        let first = &candidates[0];
        if candidates[1..].iter().any(|other| other != first) {
            return Err(Reason::VersionAmbiguity);
        }
    }
    Ok(candidates.into_iter().next())
}

fn parse_record(
    body: &str,
    source: &str,
    query: &str,
    local: &Fields,
) -> Result<Option<Fields>, Reason> {
    match source {
        "doi" => {
            let bib = parse_library(body).map_err(|_| Reason::TitleUnreadable)?;
            let mut fields = bib
                .iter()
                .next()
                .map(bib_fields)
                .ok_or(Reason::TitleUnreadable)?;
            fields
                .entry("doi".to_owned())
                .or_insert_with(|| query.to_owned());
            Ok(Some(fields))
        }
        "crossref-doi" => {
            let data: serde_json::Value =
                serde_json::from_str(body).map_err(|_| Reason::NetworkFailure)?;
            let record = crate::literature::sources::crossref_record(&data["message"], 0)
                .ok_or(Reason::TitleUnreadable)?;
            Ok(Some(record_fields(record)))
        }
        "arxiv" => {
            let xml = roxmltree::Document::parse(body).map_err(|_| Reason::NetworkFailure)?;
            if xml.root_element().tag_name().name() != "feed" {
                return Err(Reason::NetworkFailure);
            }
            let records = parse_arxiv(body);
            if records.is_empty() && xml.descendants().any(|node| node.has_tag_name("entry")) {
                return Err(Reason::TitleUnreadable);
            }
            Ok(records
                .into_iter()
                .find(|record| record.arxiv_id.as_deref() == Some(query))
                .map(record_fields))
        }
        _ => search_fields(body, local),
    }
}

async fn verify_entry(
    entry: &Entry,
    cache: Option<&Path>,
    online: impl Fn() -> Result<bool, CliError>,
    request: impl Fn(&str, &str) -> reqwest::RequestBuilder,
) -> Result<Option<Verification>, CliError> {
    if !online()? {
        return Ok(None);
    }
    let local = bib_fields(entry);
    let doi = local.get("doi").and_then(|doi| normalize_doi(doi));
    let arxiv = field(entry, "eprint")
        .filter(|_| {
            field(entry, "eprinttype")
                .or_else(|| field(entry, "archiveprefix"))
                .is_none_or(|kind| kind.eq_ignore_ascii_case("arxiv"))
        })
        .or_else(|| {
            field(entry, "url").filter(|url| {
                url.starts_with("https://arxiv.org/abs/")
                    || url.starts_with("http://arxiv.org/abs/")
            })
        })
        .and_then(|id| arxiv_id(&id));
    let identified = doi.is_some() || arxiv.is_some();
    let content_hash = entry_hash(entry);
    let mut inconclusive = None;
    let mut verdict = if identified {
        Verdict::unresolved("none", Reason::TitleUnreadable)
    } else {
        Verdict::unresolved("none", Reason::NoIdentifier)
    };
    for (source, query) in [
        ("doi", doi.as_ref()),
        ("crossref-doi", doi.as_ref()),
        ("arxiv", arxiv.as_ref()),
        ("title-author", local.get("title")),
    ] {
        let Some(query) = query else { continue };
        let path = cache.map(|dir| dir.join(format!("{content_hash}-{source}.json")));
        let cached: Option<Option<Fields>> = match path.as_ref().map(std::fs::read).transpose() {
            Ok(bytes) => bytes.and_then(|bytes| serde_json::from_slice(&bytes).ok()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.into()),
        };
        let fields = if let Some(fields) = cached {
            Ok(fields)
        } else {
            let fields = match fetch(request(source, query), &online).await {
                Ok(Some(body)) => parse_record(&body, source, query, &local),
                Ok(None) => Ok(None),
                Err(FetchFailure::Service(reason)) => Err(reason),
                Err(FetchFailure::Config(error)) => return Err(error),
                Err(FetchFailure::Offline) => return Ok(None),
            };
            if let (Some(dir), Some(path), Ok(value)) = (cache, &path, &fields) {
                std::fs::create_dir_all(dir)?;
                let file = tempfile::NamedTempFile::new_in(dir)?;
                serde_json::to_writer(file.as_file(), value).map_err(std::io::Error::other)?;
                file.persist(path).map_err(|error| error.error)?;
            }
            fields
        };
        match fields {
            Ok(Some(fields)) if !fields.contains_key("title") || !local.contains_key("title") => {
                inconclusive = Some(Verdict {
                    fields,
                    ..Verdict::unresolved(source, Reason::TitleUnreadable)
                });
            }
            Ok(Some(fields)) if title_matches(&local, &fields) => {
                verdict = compare(source, &local, fields);
                inconclusive = None;
                break;
            }
            Ok(fields) => {
                if let Some(fields) = fields {
                    verdict.fields = fields;
                    verdict.source = source.into();
                }
                if source == "title-author" {
                    if verdict.fields.is_empty() {
                        verdict.source = source.into();
                    }
                    verdict.tier = if identified {
                        Tier::NotFound
                    } else {
                        Tier::Unverified
                    };
                    verdict.reason = (!identified).then_some(Reason::SourceCoverage);
                }
            }
            Err(reason) => inconclusive = Some(Verdict::unresolved(source, reason)),
        }
    }
    Ok(Some(Verification {
        key: entry.key.clone(),
        content_hash,
        verdict: inconclusive.unwrap_or(verdict),
    }))
}

/// Apply evidence from the same source and entry version the author reviewed.
pub fn apply_verified_fields(
    text: &str,
    key: &str,
    expected_hash: &str,
    source: &str,
    data_root: &Path,
) -> Result<String, String> {
    let bib = parse_library(text)?;
    let entry = bib
        .get(key)
        .ok_or("The bibliography entry no longer exists.")?;
    let hash = entry_hash(entry);
    if hash != expected_hash || !matches!(source, "doi" | "crossref-doi" | "arxiv" | "title-author")
    {
        return Err("Verify this entry again before updating it.".into());
    }
    let bytes = std::fs::read(
        data_root
            .join(CACHE_DIR)
            .join(format!("{hash}-{source}.json")),
    )
    .map_err(|e| e.to_string())?;
    let fields: Fields = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    let local = bib_fields(entry);
    if !title_matches(&local, &fields) {
        return Err("The record does not match this entry.".into());
    }
    let verdict = compare(source, &local, fields);
    let raw = biblatex::RawBibliography::parse(text).map_err(|e| e.to_string())?;
    let target = raw
        .entries
        .iter()
        .find(|e| e.v.key.v == key)
        .ok_or("Missing bibliography entry.")?;
    let mut edits = Vec::new();
    let mut added = String::new();
    for name in &verdict.differences {
        let aliases: &[&str] = match name.as_str() {
            "venue" => &["journaltitle", "journal", "booktitle", "publisher"],
            "year" => &["year", "date"],
            _ => &[name.as_str()],
        };
        let existing = aliases.iter().find_map(|alias| {
            target
                .v
                .fields
                .iter()
                .find(|f| f.key.v.eq_ignore_ascii_case(alias))
        });
        let mut value = verdict.fields[name].clone();
        if existing.is_some_and(|f| f.key.v.eq_ignore_ascii_case("date")) {
            if let Some(date) = field(entry, "date") {
                if let Some(suffix) =
                    date.strip_prefix(local.get("year").map(String::as_str).unwrap_or(""))
                {
                    value.push_str(suffix);
                }
            }
        }
        let encoded = format!(
            "{{{}}}",
            biblatex::Chunk::Normal(value).to_biblatex_string(name == "doi")
        );
        if let Some(f) = existing {
            let span = f.value.span.clone();
            let end = span.start + text[span.clone()].trim_end().len();
            edits.push((span.start..end, encoded));
        } else {
            let dest = match (name.as_str(), target.v.kind.v.to_ascii_lowercase().as_str()) {
                ("venue", "inproceedings" | "incollection" | "conference") => "booktitle",
                ("venue", "article") => "journal",
                ("venue", _) => "publisher",
                _ => name,
            };
            added.push_str(&format!(",\n  {dest} = {encoded}"));
        }
    }
    edits.push((target.v.key.span.end..target.v.key.span.end, added));
    edits.sort_by_key(|(span, _)| span.start);
    let mut updated = text.to_owned();
    for (span, value) in edits.into_iter().rev() {
        updated.replace_range(span, &value);
    }
    parse_library(&updated)?;
    Ok(updated)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::StatusCode, routing::get, Router};
    use std::sync::{Arc, Mutex};

    #[test]
    fn applies_cached_differences_only_to_the_reviewed_entry_version() {
        let root = tempfile::tempdir().unwrap();
        let original = "% Keep comment\n@article{old, title={The paper}, date={2023-08-12}}\n@misc{keep,note={exact original}}";
        let bib = parse_library(original).unwrap();
        let hash = format!(
            "{:x}",
            Sha256::digest(bib.get("old").unwrap().to_biblatex_string())
        );
        let cache = root.path().join(CACHE_DIR);
        std::fs::create_dir_all(&cache).unwrap();
        std::fs::write(
            cache.join(format!("{hash}-doi.json")),
            r#"{"title":"The paper","year":"2024","author":"Ada Lovelace"}"#,
        )
        .unwrap();
        let updated = apply_verified_fields(original, "old", &hash, "doi", root.path()).unwrap();
        assert_eq!(
            updated,
            original
                .replace("old,", "old,\n  author = {Ada Lovelace},")
                .replace("2023-", "2024-")
        );
        assert!(apply_verified_fields(&updated, "old", &hash, "doi", root.path()).is_err());
    }

    #[tokio::test]
    async fn only_surviving_new_or_changed_entries_are_verified_and_offline_only_counts_them() {
        let root = tempfile::tempdir().unwrap();
        let before = "@misc{keep,note={a}} @misc{edit,note={b}} @misc{gone,note={z}}";
        let captured = "@misc{keep,note={a}} @misc{edit,note={c}} @misc{new,note={d}}";
        let current = "@misc{keep, note = {a}} @misc{edit,note={c}} @misc{new,note={e}}";
        let check = || verify_library(current, Some(before), Some(captured), Some(root.path()));
        let result = check().await.unwrap();
        assert_eq!(result.entries.len(), 1);
        assert_eq!(result.entries[0].key, "edit");
        std::fs::write(
            root.path().join("config.json"),
            r#"{"citation_verification_online":false}"#,
        )
        .unwrap();
        let offline = check().await.unwrap();
        assert!(offline.entries.is_empty());
        assert_eq!(offline.unchecked, 1);
        let manual = verify_library(
            "@article{x,doi={10.1/test},title={Example}}",
            None,
            None,
            Some(root.path()),
        )
        .await
        .unwrap();
        assert_eq!(manual.unchecked, 1);
        assert!(manual.entries.is_empty());
        assert!(!root.path().join("cache").exists());
    }

    #[tokio::test]
    async fn switching_off_during_rate_limit_backoff_prevents_every_later_request() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let calls = Arc::new(AtomicUsize::new(0));
        let seen = Arc::clone(&calls);
        let app = Router::new().route(
            "/",
            get(move || {
                seen.fetch_add(1, Ordering::SeqCst);
                async { (StatusCode::TOO_MANY_REQUESTS, [("retry-after", "0")], "") }
            }),
        );
        let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = socket.local_addr().unwrap();
        let server = tokio::spawn(async move { axum::serve(socket, app).await.unwrap() });
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let bib = parse_library("@article{key,doi={10.1/example},title={A title}}").unwrap();
        let result = verify_entry(
            bib.get("key").unwrap(),
            None,
            || Ok(calls.load(Ordering::SeqCst) == 0),
            |_, _| client.get(format!("http://{address}/")),
        )
        .await
        .unwrap();
        assert!(result.is_none());
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        server.abort();
    }

    #[tokio::test]
    async fn batch_resolves_identifiers_then_titles_and_reuses_only_unchanged_records() {
        let authority = "@article{remote, title={An example}, author={Ada Lovelace}, year={2024}, doi={10.1/test}}";
        let atom = r#"<feed><entry><id>https://arxiv.org/abs/2401.12345v1</id><title>Example preprint</title><published>2024-01-01</published><author><name>Ada Lovelace</name></author></entry></feed>"#;
        let app = Router::new()
            .route("/doi", get(move || async move { authority }))
            .route("/arxiv", get(move || async move { atom }))
            .route(
                "/title-author",
                get(|| async { r#"{"message":{"items":[]}}"# }),
            )
            .route(
                "/limited",
                get(|| async { (StatusCode::TOO_MANY_REQUESTS, [("retry-after", "120")], "") }),
            );
        let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = socket.local_addr().unwrap();
        let server = tokio::spawn(async move { axum::serve(socket, app).await.unwrap() });
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let request = |source: &str, query: &str| {
            requests
                .lock()
                .unwrap()
                .push((source.to_owned(), query.to_owned()));
            let path = if query == "10.1/limited" {
                "limited"
            } else {
                source
            };
            client.get(format!("http://{address}/{path}"))
        };
        let cache = tempfile::tempdir().unwrap();
        let library = parse_library(r#"
            @article{correct,title={An example},author={Lovelace, Ada},year={2024},doi={10.1/test}}
            @article{drift,title={An example},author={Ada Lovelace},year={2023},doi={10.1/test}}
            @article{wrong,title={A different work},doi={10.1/test}}
            @misc{unknown,title={Without identifier}}
            @article{pre,title={Example preprint},author={Ada Lovelace},year={2024},journal={arXiv},eprint={2401.12345}}
            @misc{limited,title={Limited work},doi={10.1/limited}}
        "#).unwrap();
        let mut results = Vec::new();
        for entry in library.iter() {
            results.push(
                verify_entry(entry, Some(cache.path()), || Ok(true), request)
                    .await
                    .unwrap()
                    .unwrap()
                    .verdict,
            );
        }
        assert_eq!(results[0].tier, Tier::Consistent);
        assert_eq!(results[1].tier, Tier::FieldMismatch);
        assert_eq!(results[1].differences, ["year"]);
        assert_eq!(results[1].fields["year"], "2024");
        assert_eq!(results[2].tier, Tier::NotFound);
        assert_eq!(results[2].fields["title"], "An example");
        assert_eq!(results[3].reason, Some(Reason::SourceCoverage));
        assert_eq!(results[4].source, "arxiv");
        assert_eq!(results[4].tier, Tier::Consistent);
        assert_eq!(results[5].reason, Some(Reason::RateLimited));
        assert_eq!(
            requests
                .lock()
                .unwrap()
                .iter()
                .map(|(s, _)| s.clone())
                .collect::<Vec<_>>(),
            [
                "doi",
                "doi",
                "doi",
                "crossref-doi",
                "title-author",
                "title-author",
                "arxiv",
                "doi",
                "crossref-doi",
                "title-author"
            ]
        );
        requests.lock().unwrap().clear();
        verify_entry(
            library.get("correct").unwrap(),
            Some(cache.path()),
            || Ok(true),
            request,
        )
        .await
        .unwrap();
        assert!(requests.lock().unwrap().is_empty());
        let changed = parse_library(
            &authority
                .replace("remote", "correct")
                .replace("2024", "2025"),
        )
        .unwrap();
        let result = verify_entry(
            changed.get("correct").unwrap(),
            Some(cache.path()),
            || Ok(true),
            request,
        )
        .await
        .unwrap();
        assert_eq!(result.unwrap().verdict.differences, ["year"]);
        assert_eq!(requests.lock().unwrap().len(), 1);
        let crossref = Router::new().route("/crossref-doi", get(|| async {
            r#"{"message":{"title":["An example"],"DOI":"10.1/test","issued":{"date-parts":[[2024]]}}}"#
        }));
        let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = socket.local_addr().unwrap();
        let exact = tokio::spawn(async move { axum::serve(socket, crossref).await.unwrap() });
        let result = verify_entry(
            library.get("correct").unwrap(),
            None,
            || Ok(true),
            |source, _| client.get(format!("http://{address}/{source}")),
        )
        .await
        .unwrap();
        let result = result.unwrap();
        assert_eq!(result.verdict.tier, Tier::Consistent);
        assert_eq!(result.verdict.source, "crossref-doi");
        exact.abort();
        server.abort();
    }

    #[test]
    fn title_search_distinguishes_an_author_match_from_ambiguous_versions() {
        let local = Fields::from([
            ("title".into(), "Example".into()),
            ("author".into(), "Ada Lovelace".into()),
        ]);
        let candidate = |doi: &str, author: &str| json!({"title":["Example"],"DOI":doi,"author":[{"name":author}]});
        let body = |first, second| json!({"message":{"items":[first,second]}}).to_string();
        let pre = candidate("10.1/pre", "Ada Lovelace");
        let conference = candidate("10.1/conf", "Ada Lovelace");
        assert_eq!(
            search_fields(&body(pre.clone(), conference), &local),
            Err(Reason::VersionAmbiguity)
        );
        let found = search_fields(&body(pre, candidate("10.1/other", "Someone Else")), &local)
            .unwrap()
            .unwrap();
        assert_eq!(found["doi"], "10.1/pre");
    }
}
