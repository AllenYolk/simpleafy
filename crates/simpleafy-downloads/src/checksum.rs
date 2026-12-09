//! Checksum comparison shared by the download paths.
//!
//! The template packs are gone; the font packs still verify every file they
//! download, so the comparison lives here on its own.

pub fn checksum_matches(expected: Option<&str>, actual: &[u8]) -> bool {
    let Some(expected) = expected else {
        return true;
    };
    let actual: String = actual.iter().map(|byte| format!("{byte:02x}")).collect();
    expected.trim().eq_ignore_ascii_case(&actual)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    #[test]
    fn checksums_compare_as_hex_ignoring_case() {
        let digest = Sha256::digest(b"x");
        let hex: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
        assert!(checksum_matches(Some(&hex.to_uppercase()), &digest));
        assert!(checksum_matches(None, &digest));
        assert!(!checksum_matches(Some("00"), &digest));
    }
}
