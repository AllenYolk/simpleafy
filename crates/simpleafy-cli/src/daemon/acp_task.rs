//! The credential files an ACP agent keeps in its home. The app copies them when it
//! moves an agent's home; the research-task ACP adapter that used to live here went
//! away with Research Tasks.

pub fn credential_files(agent_id: &str) -> &'static [&'static str] {
    match agent_id {
        "codex" => &[".codex/auth.json"],
        "pi" => &[
            ".pi/agent/auth.json",
            ".pi/agent/settings.json",
            ".pi/agent/models.json",
        ],
        _ => &[],
    }
}
