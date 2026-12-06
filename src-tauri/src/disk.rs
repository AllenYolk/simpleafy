use std::borrow::Cow;

use oleafly_core::exclude::is_oleafly_owned_name;
use ring::digest::{digest, SHA256};

/// The largest a file may be before it stops being read as text.
pub const MAX_TEXT_BYTES: usize = 4 * 1024 * 1024;

/// The hex digest of some bytes, in lower case.
pub fn sha256_hex(bytes: &[u8]) -> String {
    oleafly_core::encoding::hex_lower(digest(&SHA256, bytes).as_ref())
}

/// The text of some bytes, with its line endings made uniform.
pub fn as_text(bytes: &[u8]) -> Option<String> {
    if bytes.len() > MAX_TEXT_BYTES || bytes.contains(&0) {
        return None;
    }
    std::str::from_utf8(bytes)
        .ok()
        .map(|text| lf_text(text).into_owned())
}

fn lf_text(text: &str) -> Cow<'_, str> {
    if text.contains('\r') {
        Cow::Owned(text.replace("\r\n", "\n").replace('\r', "\n"))
    } else {
        Cow::Borrowed(text)
    }
}

/// The name of an editor's scratch file, which never belongs to the author.
pub fn scratch_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [".swp", ".swo", ".swx"]
        .iter()
        .any(|swap| lower.ends_with(swap))
        || name.ends_with('~')
        || (name.len() > 1 && name.starts_with('#') && name.ends_with('#'))
        || name.starts_with(".#")
        || (name.starts_with(".~lock.") && name.ends_with('#'))
        || name.starts_with("~$")
        || name == "4913"
        || is_oleafly_owned_name(name)
}
