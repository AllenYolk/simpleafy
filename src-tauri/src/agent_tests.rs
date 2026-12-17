use super::{
    acquire_request_slot, begin_request, cancel_all_requests, cancel_request,
    endpoint_override_allowed, finish_request, lock_or_recover, provider_config, run_registered,
    stop_all_agent_work, Abortable, AgentState, AppConfig, CompletionRequest, ProviderConfig,
    MAX_CONCURRENT_AGENT_REQUESTS, MAX_EARLY_CANCELLATIONS,
};
use simpleafy_agent::ToolOutput;
fn config_with(provider: &str, keys: &[(&str, &str)]) -> AppConfig {
    AppConfig {
        ai_provider: provider.into(),
        ai_keys: keys
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
        ..AppConfig::default()
    }
}

fn with_custom(provider: &str, key: &str, base_url: &str) -> ProviderConfig {
    let mut cfg = provider_config(&config_with(provider, &[(provider, key)]));
    cfg.custom.push(simpleafy_agent::CustomProvider {
        id: provider.into(),
        base_url: base_url.into(),
        key_optional: false,
        reasoning_effort: false,
    });
    cfg
}

#[test]
fn a_stored_key_never_travels_to_a_caller_chosen_endpoint() {
    let cfg = with_custom("gateway", "sk-stored", "https://gateway.example.com/v1");
    assert!(!endpoint_override_allowed(
        &cfg,
        "gateway",
        false,
        &Some("https://attacker.example.com/v1".into())
    ));
}

#[test]
fn supplying_the_key_with_the_endpoint_is_allowed() {
    let cfg = with_custom("gateway", "sk-stored", "https://gateway.example.com/v1");
    assert!(endpoint_override_allowed(
        &cfg,
        "gateway",
        true,
        &Some("https://new.example.com/v1".into())
    ));
}

#[test]
fn a_provider_with_no_stored_key_may_name_its_endpoint() {
    let cfg = provider_config(&AppConfig::default());
    assert!(endpoint_override_allowed(
        &cfg,
        "brand-new",
        false,
        &Some("http://127.0.0.1:8000/v1".into())
    ));
}

#[test]
fn listing_without_an_endpoint_override_is_always_allowed() {
    let cfg = with_custom("gateway", "sk-stored", "https://gateway.example.com/v1");
    assert!(endpoint_override_allowed(&cfg, "gateway", false, &None));
}

#[test]
fn provider_config_carries_every_field_resolution_depends_on() {
    let cfg = AppConfig {
        ai_model: "claude-3-5-haiku-20241022".into(),
        ai_api_key: "legacy".into(),
        ai_provider_models: std::collections::HashMap::from([
            (
                "anthropic".into(),
                vec![
                    crate::config::StoredModel {
                        id: "claude-enabled".into(),
                        name: "Enabled".into(),
                        enabled: true,
                        source: "custom".into(),
                        trust: None,
                        blocked_reason: None,
                        metadata: None,
                    },
                    crate::config::StoredModel {
                        id: "claude-disabled".into(),
                        name: "Disabled".into(),
                        enabled: false,
                        source: "custom".into(),
                        trust: None,
                        blocked_reason: None,
                        metadata: None,
                    },
                ],
            ),
            ("explicitly-empty".into(), vec![]),
        ]),
        ai_custom_providers: vec![crate::config::CustomProvider {
            id: "local".into(),
            name: "Local".into(),
            base_url: "http://127.0.0.1:8000/v1".into(),
            key_optional: true,
            reasoning_effort: true,
        }],
        ..config_with("anthropic", &[("anthropic", "sk-ant")])
    };

    let projected = provider_config(&cfg);
    assert_eq!(projected.provider, "anthropic");
    assert_eq!(projected.model, "claude-3-5-haiku-20241022");
    assert_eq!(projected.legacy_key, "legacy");
    assert_eq!(projected.keys.get("anthropic").unwrap(), "sk-ant");
    assert_eq!(
        projected.enabled_models.get("anthropic").unwrap(),
        &["claude-enabled"]
    );
    assert!(projected
        .enabled_models
        .get("explicitly-empty")
        .unwrap()
        .is_empty());
    assert_eq!(projected.custom[0].base_url, "http://127.0.0.1:8000/v1");
    assert!(projected.custom[0].reasoning_effort);
    assert!(projected.custom[0].key_optional);
}

#[test]
fn a_configured_key_resolves_end_to_end_from_app_config() {
    let cfg = config_with("groq", &[("groq", "gsk-1")]);
    let resolved = simpleafy_agent::resolve(&provider_config(&cfg)).unwrap();
    assert_eq!(resolved.provider_id, "groq");
    assert_eq!(resolved.model_id, "openai/gpt-oss-120b");
    assert_eq!(resolved.credential, "gsk-1");
}

#[test]
fn renderer_requests_are_bounded_before_provider_resolution() {
    let request = CompletionRequest {
        messages: vec![simpleafy_agent::Message::user(""); 129],
        ..Default::default()
    };

    let error = simpleafy_agent::validate_completion_request(&request).unwrap_err();
    assert!(matches!(error, simpleafy_agent::AgentError::Decode(_)));
}

#[test]
fn aggregate_agent_concurrency_is_bounded() {
    let state = AgentState::default();
    let permits: Vec<_> = (0..MAX_CONCURRENT_AGENT_REQUESTS)
        .map(|_| acquire_request_slot(&state).unwrap())
        .collect();

    let error = acquire_request_slot(&state).unwrap_err();
    assert!(error.contains("too many concurrent agent requests"));

    drop(permits);
    assert!(acquire_request_slot(&state).is_ok());
}

#[test]
fn tool_results_are_bounded_at_the_command_boundary() {
    let bounded = simpleafy_agent::bound_tool_output(ToolOutput {
        output: "x".repeat(128 * 1024),
        images: vec!["data:image/png;base64,AA".into(); 20],
    });

    assert!(bounded.output.len() <= 64 * 1024);
    assert!(bounded.output.contains("backend safety limit"));
    assert!(bounded.images.len() <= 6);
}

#[tokio::test]
async fn an_early_cancellation_prevents_work_from_starting() {
    let state = AgentState::default();
    let polled = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let _ = cancel_request(&state, "early");

    let observed = polled.clone();
    let result = run_registered(&state, "early", |_| async move {
        observed.store(true, std::sync::atomic::Ordering::SeqCst);
        Ok::<_, String>(())
    })
    .await;

    assert!(result.unwrap_err().starts_with("[cancelled]"));
    assert!(!polled.load(std::sync::atomic::Ordering::SeqCst));
    assert!(lock_or_recover(&state.requests)
        .early_cancellations
        .is_empty());
}

#[tokio::test]
async fn cancel_all_rejects_commands_from_the_previous_renderer_session() {
    let state = AgentState::default();
    cancel_all_requests(&state, "new-session");

    let old_polled = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let observed = old_polled.clone();
    let old = run_registered(&state, "agent:old-session:1:uuid", |_| async move {
        observed.store(true, std::sync::atomic::Ordering::SeqCst);
        Ok::<_, String>(())
    })
    .await;
    assert!(old.unwrap_err().starts_with("[cancelled]"));
    assert!(!old_polled.load(std::sync::atomic::Ordering::SeqCst));

    let new = run_registered(&state, "agent:new-session:1:uuid", |_| async {
        Ok::<_, String>(())
    })
    .await;
    assert!(new.is_ok());
}

#[tokio::test]
async fn cancelling_registered_work_aborts_it() {
    let state = AgentState::default();
    let (_, registration) = begin_request(&state, "active").unwrap();
    let _ = cancel_request(&state, "active");

    let outcome = tokio::time::timeout(
        std::time::Duration::from_secs(1),
        Abortable::new(std::future::pending::<()>(), registration),
    )
    .await
    .unwrap();

    assert!(outcome.is_err());
    assert!(lock_or_recover(&state.requests).active.is_empty());
}

#[tokio::test]
async fn stopping_all_agent_work_counts_and_cancels_every_request() {
    let state = AgentState::default();
    let exec = crate::agent_exec::AgentExecState::default();
    let (_, registration) = begin_request(&state, "active").unwrap();

    let stopped = stop_all_agent_work(&state, &exec).await;

    assert_eq!(stopped, 1);
    assert!(lock_or_recover(&state.requests).active.is_empty());
    let outcome = tokio::time::timeout(
        std::time::Duration::from_secs(1),
        Abortable::new(std::future::pending::<()>(), registration),
    )
    .await
    .unwrap();
    assert!(outcome.is_err());
}

#[tokio::test]
async fn stopping_all_agent_work_reports_nothing_when_no_request_is_running() {
    let state = AgentState::default();
    let exec = crate::agent_exec::AgentExecState::default();

    assert_eq!(stop_all_agent_work(&state, &exec).await, 0);
}

#[tokio::test]
async fn an_old_completion_cannot_unregister_a_replacement() {
    let state = AgentState::default();
    let (first_generation, first_registration) = begin_request(&state, "same").unwrap();
    let (second_generation, second_registration) = begin_request(&state, "same").unwrap();

    assert!(
        Abortable::new(std::future::pending::<()>(), first_registration)
            .await
            .is_err()
    );
    finish_request(&state, "same", first_generation);
    assert_eq!(
        lock_or_recover(&state.requests)
            .active
            .get("same")
            .map(|active| active.generation),
        Some(second_generation)
    );

    let _ = cancel_request(&state, "same");
    assert!(
        Abortable::new(std::future::pending::<()>(), second_registration)
            .await
            .is_err()
    );
}

#[test]
fn unmatched_cancellations_are_bounded() {
    let state = AgentState::default();
    for index in 0..=MAX_EARLY_CANCELLATIONS {
        let _ = cancel_request(&state, &format!("pending-{index}"));
    }

    let registry = lock_or_recover(&state.requests);
    assert_eq!(registry.early_cancellations.len(), MAX_EARLY_CANCELLATIONS);
    assert!(!registry
        .early_cancellations
        .iter()
        .any(|request_id| request_id == "pending-0"));
}

#[test]
fn run_project_ownership_requires_the_active_generation_and_project() {
    let state = crate::agent::AgentState::default();
    let generation = crate::agent::register_active_request_for_test(&state, "run-owned");
    crate::agent::register_run_project_for_test(&state, "run-owned", generation, "project-1");
    crate::agent::register_run_tools_for_test(
        &state,
        "run-owned",
        generation,
        ["tool-1".to_string()],
    );

    assert!(crate::agent::request_owns_project(
        &state,
        "run-owned",
        "project-1"
    ));
    assert!(!crate::agent::request_owns_project(
        &state,
        "run-owned",
        "project-2"
    ));
    assert!(crate::agent::request_allows_tool(
        &state,
        "run-owned",
        "project-1",
        "tool-1"
    ));
    assert!(!crate::agent::request_allows_tool(
        &state,
        "run-owned",
        "project-1",
        "tool-2"
    ));

    crate::agent::finish_active_request_for_test(&state, "run-owned", generation);

    assert!(!crate::agent::request_owns_project(
        &state,
        "run-owned",
        "project-1"
    ));
    assert!(!crate::agent::request_allows_tool(
        &state,
        "run-owned",
        "project-1",
        "tool-1"
    ));
}

#[test]
fn resolve_with_attaches_model_caps_from_the_snapshot() {
    let mut cfg = config_with("anthropic", &[("anthropic", "sk-ant-test")]);
    cfg.ai_model = "claude-opus-5-5".into();
    let resolved = crate::agent::resolve_with(
        &cfg,
        Some(crate::agent::ProviderOverride {
            provider_id: "anthropic".into(),
            model_id: "claude-opus-5-5".into(),
        }),
    )
    .unwrap();
    assert_eq!(resolved.caps.output_limit, Some(128_000));
    assert_eq!(resolved.caps.context_window, Some(1_000_000));
    assert_eq!(resolved.caps.images, Some(true));
}

#[test]
fn stored_metadata_fills_caps_for_models_the_snapshot_lacks() {
    let mut cfg = config_with("ollama", &[]);
    cfg.ai_provider_models.insert(
        "ollama".into(),
        vec![crate::config::StoredModel {
            id: "qwen3:8b".into(),
            name: "Qwen3 8B".into(),
            enabled: true,
            source: "fetched".into(),
            trust: None,
            blocked_reason: None,
            metadata: Some(serde_json::json!({
                "contextWindow": 32_768,
                "inputModalities": ["text"]
            })),
        }],
    );
    let resolved = crate::agent::resolve_with(
        &cfg,
        Some(crate::agent::ProviderOverride {
            provider_id: "ollama".into(),
            model_id: "qwen3:8b".into(),
        }),
    )
    .unwrap();
    assert_eq!(resolved.caps.context_window, Some(32_768));
    assert_eq!(resolved.caps.images, Some(false));
}

#[test]
fn untrusted_folders_ask_before_web_tools() {
    for tool in ["web_search", "web_fetch"] {
        assert!(matches!(
            crate::trust::ai_tool_gate(tool, &serde_json::json!({"url": "https://example.org"})),
            crate::trust::AiToolGate::Confirm(_)
        ));
    }
}

#[test]
fn a_project_is_trusted_only_when_it_is_trusted() {
    let trusted = |id: &str| id != "untrusted-paper";
    assert!(super::run_trusted_with(Some("paper"), trusted));
    assert!(!super::run_trusted_with(Some("untrusted-paper"), trusted));
    assert!(super::run_trusted_with(None, trusted));
}

fn cached_provider(model: &str) -> simpleafy_agent::Resolved {
    simpleafy_agent::Resolved {
        provider_id: "openai".into(),
        model_id: model.into(),
        credential: "sk-test".into(),
        auth: None,
        wire: simpleafy_agent::Wire::OpenAiChat {
            base_url: "https://api.openai.com/v1".into(),
            reasoning_content: false,
        },
        caps: simpleafy_agent::ModelCaps::default(),
    }
}

fn stamp(len: u64) -> super::ResolveStamp {
    vec![(
        std::path::PathBuf::from("/data/config.json"),
        Some((std::time::SystemTime::UNIX_EPOCH, len)),
    )]
}

fn chosen(model: &str) -> Option<super::ProviderOverride> {
    Some(super::ProviderOverride {
        provider_id: "openai".into(),
        model_id: model.into(),
    })
}

#[test]
fn resolved_provider_is_reused_until_the_files_change() {
    let mut cache = super::ResolvedCache::new();
    cache.put(stamp(10), None, cached_provider("gpt-main"));
    cache.put(stamp(10), chosen("gpt-fast"), cached_provider("gpt-fast"));

    assert_eq!(cache.get(&stamp(10), None).unwrap().model_id, "gpt-main");
    assert_eq!(
        cache
            .get(&stamp(10), chosen("gpt-fast").as_ref())
            .unwrap()
            .model_id,
        "gpt-fast"
    );
    assert!(cache
        .get(&stamp(10), chosen("gpt-other").as_ref())
        .is_none());

    assert!(cache.get(&stamp(11), None).is_none());
    assert!(cache.get(&stamp(10), None).is_none());
}

#[test]
fn resolved_provider_cache_keeps_the_latest_few_choices() {
    let mut cache = super::ResolvedCache::new();
    for index in 0..=super::RESOLVED_ENTRIES {
        let model = format!("model-{index}");
        cache.put(stamp(1), chosen(&model), cached_provider(&model));
    }
    assert!(cache.get(&stamp(1), chosen("model-0").as_ref()).is_none());
    let latest = format!("model-{}", super::RESOLVED_ENTRIES);
    assert_eq!(
        cache
            .get(&stamp(1), chosen(&latest).as_ref())
            .unwrap()
            .model_id,
        latest
    );

    cache.put(stamp(1), chosen(&latest), cached_provider("replaced"));
    assert_eq!(
        cache
            .get(&stamp(1), chosen(&latest).as_ref())
            .unwrap()
            .model_id,
        "replaced"
    );
}

const TEXT_LAYER_PDF: &[u8] = include_bytes!("../../fixtures/conversion-matrix/text-layer.pdf");

const IMAGE_ONLY_PDF: &[u8] = include_bytes!("../../fixtures/conversion-matrix/image-only.pdf");

struct FixedPages(Vec<&'static str>, usize);

#[async_trait::async_trait]
impl simpleafy_cli::literature::paper::PdfTextExtractor for FixedPages {
    async fn pages(
        &self,
        pdf: std::path::PathBuf,
    ) -> Result<simpleafy_cli::literature::paper::PdfText, String> {
        assert!(std::fs::read(pdf).unwrap().starts_with(b"%PDF"));
        Ok(simpleafy_cli::literature::paper::PdfText {
            pages: self.0.iter().map(ToString::to_string).collect(),
            page_count: self.1,
        })
    }
}

#[cfg(unix)]
struct NeverCalled;

#[cfg(unix)]
#[async_trait::async_trait]
impl simpleafy_cli::literature::paper::PdfTextExtractor for NeverCalled {
    async fn pages(
        &self,
        _pdf: std::path::PathBuf,
    ) -> Result<simpleafy_cli::literature::paper::PdfText, String> {
        panic!("a PDF outside the project reached the extractor");
    }
}

fn pdf_project(tag: &str) -> (std::path::PathBuf, String, std::path::PathBuf) {
    let root = std::env::temp_dir().join(format!("simpleafy-native-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root).unwrap();
    std::env::set_var("SIMPLEAFY_DATA_DIR", &root);
    let project_id = crate::project::create_blank_project(format!("Native {tag}")).unwrap();
    let papers = crate::paths::project_dir(&project_id)
        .unwrap()
        .join("papers");
    std::fs::create_dir_all(&papers).unwrap();
    (root, project_id, papers)
}

fn finish(root: std::path::PathBuf) {
    std::env::remove_var("SIMPLEAFY_DATA_DIR");
    std::fs::remove_dir_all(root).unwrap();
}

async fn read_json(
    project_id: &str,
    arguments: serde_json::Value,
    pdf: Option<&dyn simpleafy_cli::literature::paper::PdfTextExtractor>,
) -> serde_json::Value {
    let body = match crate::mcp::native::call(project_id, "read_file", &arguments, pdf).await {
        Ok(outcome) => {
            let texts: Vec<&str> = outcome
                .result
                .get("content")
                .and_then(|content| content.as_array())
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|item| item.get("text").and_then(|text| text.as_str()))
                        .collect()
                })
                .unwrap_or_default();
            if texts.is_empty() {
                outcome.result.to_string()
            } else {
                texts.join("\n")
            }
        }
        Err(error) => {
            serde_json::json!({ "error": crate::app_error::english_error(&error) }).to_string()
        }
    };
    serde_json::from_str(&body).unwrap()
}

#[allow(clippy::await_holding_lock)]
#[tokio::test]
async fn native_read_file_reads_a_pdf_as_page_text() {
    let _env_guard = crate::paths::data_dir_env_lock();
    let (root, project_id, papers) = pdf_project("pdf-text");
    std::fs::write(papers.join("Paper.PDF"), TEXT_LAYER_PDF).unwrap();
    std::fs::write(
        papers.join("pointer.pdf"),
        "version https://git-lfs.github.com/spec/v1",
    )
    .unwrap();
    std::fs::File::create(papers.join("huge.pdf"))
        .unwrap()
        .set_len(simpleafy_cli::literature::paper::MAX_LOCAL_BYTES + 1)
        .unwrap();

    let read = read_json(
        &project_id,
        serde_json::json!({ "path": "papers/Paper.PDF" }),
        None,
    )
    .await;
    assert!(
        read["content"]
            .as_str()
            .unwrap()
            .starts_with("[p. 1]\nConvergence of Iterated Maps"),
        "{read}"
    );
    assert_eq!(read["pages"], 1);
    assert!(read.get("note").is_none());
    assert_eq!(
        read_json(
            &project_id,
            serde_json::json!({ "path": "papers/pointer.pdf" }),
            None
        )
        .await["error"],
        simpleafy_cli::literature::paper::NOT_A_PDF
    );
    assert_eq!(
        read_json(
            &project_id,
            serde_json::json!({ "path": "papers/huge.pdf" }),
            None
        )
        .await["error"],
        simpleafy_cli::literature::paper::TOO_LARGE_LOCAL
    );
    finish(root);
}

#[allow(clippy::await_holding_lock)]
#[tokio::test]
async fn native_read_file_starts_a_pdf_at_the_page_asked_for() {
    let _env_guard = crate::paths::data_dir_env_lock();
    let (root, project_id, papers) = pdf_project("pdf-page");
    std::fs::write(papers.join("a.pdf"), TEXT_LAYER_PDF).unwrap();
    let pages = FixedPages(vec!["one", "two", "three"], 3);

    for page in [serde_json::json!(2), serde_json::json!(2.0)] {
        let read = read_json(
            &project_id,
            serde_json::json!({ "path": "papers/a.pdf", "page": page }),
            Some(&pages),
        )
        .await;
        assert!(
            read["content"].as_str().unwrap().starts_with("[p. 2]\ntwo"),
            "{read}"
        );
        assert_eq!(read["offset"], 4);
        assert_eq!(read["pages"], 3);
    }
    let read = read_json(
        &project_id,
        serde_json::json!({ "path": "papers/a.pdf", "page": 4 }),
        Some(&pages),
    )
    .await;
    assert_eq!(read["error"], "Pick a page from 1 to 3.");
    let long = FixedPages(vec!["one", "two", "three"], 450);
    let read = read_json(
        &project_id,
        serde_json::json!({ "path": "papers/a.pdf" }),
        Some(&long),
    )
    .await;
    assert_eq!(read["pages"], 450);
    assert!(
        read["content"]
            .as_str()
            .unwrap()
            .ends_with("[Simpleafy stopped at page 3 of 450.]"),
        "{read}"
    );
    for (page, error) in [
        (
            320,
            "This PDF has 450 pages, but its text can only be read up to page 3.",
        ),
        (451, "Pick a page from 1 to 450."),
    ] {
        let read = read_json(
            &project_id,
            serde_json::json!({ "path": "papers/a.pdf", "page": page }),
            Some(&long),
        )
        .await;
        assert_eq!(read["error"], error);
    }
    let huge = FixedPages(vec!["x".repeat(3 * 1024 * 1024).leak()], 5);
    let read = read_json(
        &project_id,
        serde_json::json!({ "path": "papers/a.pdf", "page": 2 }),
        Some(&huge),
    )
    .await;
    assert_eq!(
        read["error"],
        "This PDF's first page alone is too long to read."
    );
    for page in [
        serde_json::json!("2"),
        serde_json::json!(0),
        serde_json::json!(1.5),
    ] {
        let read = read_json(
            &project_id,
            serde_json::json!({ "path": "papers/a.pdf", "page": page }),
            Some(&pages),
        )
        .await;
        assert_eq!(read["error"], "page must be a whole number from 1");
    }
    let read = read_json(
        &project_id,
        serde_json::json!({ "path": "main.tex", "page": "2" }),
        Some(&pages),
    )
    .await;
    assert!(
        read["content"].as_str().unwrap().contains("documentclass"),
        "{read}"
    );
    finish(root);
}

#[allow(clippy::await_holding_lock)]
#[tokio::test]
async fn native_read_file_says_a_scanned_pdf_has_no_text_layer() {
    let _env_guard = crate::paths::data_dir_env_lock();
    let (root, project_id, papers) = pdf_project("pdf-scan");
    std::fs::write(papers.join("scan.pdf"), IMAGE_ONLY_PDF).unwrap();

    let read = read_json(
        &project_id,
        serde_json::json!({ "path": "papers/scan.pdf" }),
        None,
    )
    .await;
    assert_eq!(
        read["note"],
        simpleafy_cli::literature::paper::NO_TEXT_LAYER
    );
    assert_eq!(read["pages"], 1);
    let read = read_json(
        &project_id,
        serde_json::json!({ "path": "papers/scan.pdf" }),
        Some(&FixedPages(Vec::new(), 0)),
    )
    .await;
    assert_eq!(
        read,
        serde_json::json!({
            "path": "papers/scan.pdf",
            "pages": 0,
            "note": simpleafy_cli::literature::paper::NO_TEXT_LAYER,
        })
    );
    finish(root);
}

#[cfg(unix)]
#[allow(clippy::await_holding_lock)]
#[tokio::test]
async fn native_read_file_never_follows_a_pdf_link_out_of_the_project() {
    let _env_guard = crate::paths::data_dir_env_lock();
    let (root, project_id, papers) = pdf_project("pdf-escape");
    let outside = root.join("outside.pdf");
    std::fs::write(&outside, TEXT_LAYER_PDF).unwrap();
    std::os::unix::fs::symlink(&outside, papers.join("out.pdf")).unwrap();

    for path in [
        "papers/out.pdf",
        "../outside.pdf",
        outside.to_str().unwrap(),
    ] {
        let read = read_json(
            &project_id,
            serde_json::json!({ "path": path }),
            Some(&NeverCalled),
        )
        .await;
        assert!(read["error"].is_string(), "{path}: {read}");
    }
    finish(root);
}
