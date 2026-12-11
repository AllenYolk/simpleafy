//! The contract for what happens to `.bib` entries after an AI turn.
//!
//! ADR-0009 fixes the behaviour; this module is the single source for the
//! values every crate reads: the verification tiers, the reasons an entry
//! stays unverified, the fields a check compares, and the two title
//! thresholds that answer different questions.

use serde::{Deserialize, Serialize};

/// The fields a verification compares against the authoritative record.
pub const VERIFIED_FIELDS: [&str; 5] = ["title", "author", "year", "venue", "doi"];

/// The order sources are consulted in. A step that yields nothing is not
/// proof that the entry does not exist.
pub const RESOLUTION_ORDER: [&str; 3] = ["doi", "arxiv", "title-author"];

/// Title similarity above which two titles count as the same paper.
pub const VERIFY_TITLE_MATCH_THRESHOLD: f32 = 0.92;

/// Title similarity above which two `.bib` entries count as duplicates.
///
/// Deliberately not the verification threshold: deciding that two entries are
/// the same record is a looser question than deciding that an entry matches
/// the paper its identifier points at.
pub const DEDUPE_TITLE_SIMILARITY_THRESHOLD: f64 = 0.9;

/// How many years apart two duplicate candidates may be.
pub const DEDUPE_YEAR_WINDOW: i64 = 1;

/// What a verification concluded about one entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum VerificationTier {
    /// An authoritative record was found and no compared field conflicts.
    /// This says the entry does not contradict the record; it does not prove
    /// the entry is the same paper.
    Consistent,
    /// The same paper was found, but a compared field differs.
    FieldMismatch,
    /// The identifier does not resolve, or resolves to another title, and a
    /// title search found no match either. Suspected fabrication.
    NotFound,
    /// No conclusion could be drawn. Never an error on its own.
    Unverified,
}

/// Why an entry stays unverified. Coverage gaps and transport failures are
/// not evidence that an entry is wrong.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UnverifiedReason {
    NetworkFailure,
    RateLimited,
    /// No identifier, and a title search returned no candidate.
    SourceCoverage,
    /// A preprint and a published version both match and cannot be told apart.
    VersionAmbiguity,
    /// The identifier resolves, but the record's title could not be read.
    TitleUnreadable,
    /// The entry carries no identifier to resolve.
    NoIdentifier,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn round_trip<T>(value: T, name: &str)
    where
        T: Serialize + serde::de::DeserializeOwned + PartialEq + std::fmt::Debug,
    {
        let json = serde_json::to_string(&value).expect("serialize");
        assert_eq!(json, format!("\"{name}\""));
        let back: T = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(back, value);
    }

    #[test]
    fn tiers_use_stable_camel_case_names() {
        round_trip(VerificationTier::Consistent, "consistent");
        round_trip(VerificationTier::FieldMismatch, "fieldMismatch");
        round_trip(VerificationTier::NotFound, "notFound");
        round_trip(VerificationTier::Unverified, "unverified");
    }

    #[test]
    fn unverified_reasons_use_stable_camel_case_names() {
        round_trip(UnverifiedReason::NetworkFailure, "networkFailure");
        round_trip(UnverifiedReason::RateLimited, "rateLimited");
        round_trip(UnverifiedReason::SourceCoverage, "sourceCoverage");
        round_trip(UnverifiedReason::VersionAmbiguity, "versionAmbiguity");
        round_trip(UnverifiedReason::TitleUnreadable, "titleUnreadable");
        round_trip(UnverifiedReason::NoIdentifier, "noIdentifier");
    }

    #[test]
    fn the_compared_fields_and_resolution_order_are_fixed() {
        assert_eq!(VERIFIED_FIELDS, ["title", "author", "year", "venue", "doi"]);
        assert_eq!(RESOLUTION_ORDER, ["doi", "arxiv", "title-author"]);
    }

    #[test]
    fn verification_is_stricter_than_dedupe() {
        assert!(f64::from(VERIFY_TITLE_MATCH_THRESHOLD) > DEDUPE_TITLE_SIMILARITY_THRESHOLD);
    }
}
