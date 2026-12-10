#[tauri::command]
pub async fn verify_citation(
    doi: Option<String>,
    title: Option<String>,
) -> Result<simpleafy_cli::citation::CitationCheck, String> {
    simpleafy_cli::citation::verify_citation(doi.as_deref(), title.as_deref()).await
}
