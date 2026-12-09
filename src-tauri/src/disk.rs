use simpleafy_core::exclude::is_simpleafy_owned_name;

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
        || is_simpleafy_owned_name(name)
}
