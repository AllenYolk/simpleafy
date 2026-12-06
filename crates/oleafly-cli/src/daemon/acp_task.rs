//! The credential files an ACP agent keeps in its home. The app copies them when it
//! moves an agent's home; the research-task ACP adapter that used to live here went
//! away with Research Tasks.

pub fn credential_files(agent_id: &str) -> &'static [&'static str] {
    match agent_id {
        "claude" => &[".claude/.credentials.json"],
        "codex" => &[".codex/auth.json"],
        "gemini" => &[".gemini/oauth_creds.json", ".gemini/google_accounts.json"],
        "pi" => &[
            ".pi/agent/auth.json",
            ".pi/agent/settings.json",
            ".pi/agent/models.json",
        ],
        _ => &[],
    }
}
