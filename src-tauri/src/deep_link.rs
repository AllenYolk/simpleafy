//! The URL scheme the app registers itself as a handler for.

/// The scheme the installers register the app under.
pub(crate) const SCHEME: &str = "simpleafy";

/// Whether this launch argument is a deep link for this app.
pub(crate) fn is_deep_link_arg(text: &str) -> bool {
    text.get(..=SCHEME.len())
        .and_then(|prefix| prefix.strip_suffix(':'))
        .is_some_and(|scheme| scheme.eq_ignore_ascii_case(SCHEME))
}
