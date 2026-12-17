use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use futures_util::future::AbortHandle;
#[cfg(test)]
use futures_util::future::Abortable;
use simpleafy_agent::{AgentEvent, CompletionRequest, CompletionResponse, ProviderConfig};
use tauri::State;

use crate::config::{AppConfig, ModelProbe, ProbeVerdict};

mod acp_usage;
pub mod limits;
mod registry;
pub mod usage;
pub mod web;
use registry::{acquire_request_slot, cancel_request, run_registered};
#[cfg(test)]
use registry::{begin_request, cancel_all_requests, finish_request};

const MAX_EARLY_CANCELLATIONS: usize = 256;
const MAX_CONCURRENT_AGENT_REQUESTS: usize = 8;

fn lock_or_recover<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

struct ActiveRequest {
    generation: u64,
    handle: AbortHandle,
}

struct RunResource<T> {
    generation: u64,
    value: T,
}

#[derive(Default)]
struct RequestRegistry {
    active: HashMap<String, ActiveRequest>,
    early_cancellations: VecDeque<String>,
    next_generation: u64,
    session_id: Option<String>,
    paused_for_update: bool,
}

pub struct AgentState {
    client: Mutex<Option<reqwest::Client>>,
    requests: Mutex<RequestRegistry>,
    request_slots: std::sync::Arc<tokio::sync::Semaphore>,
    run_projects: Mutex<HashMap<String, RunResource<Option<String>>>>,
    run_tools: Mutex<HashMap<String, RunResource<HashSet<String>>>>,
}

impl Default for AgentState {
    fn default() -> Self {
        Self {
            client: Mutex::new(None),
            requests: Mutex::new(RequestRegistry::default()),
            request_slots: std::sync::Arc::new(tokio::sync::Semaphore::new(
                MAX_CONCURRENT_AGENT_REQUESTS,
            )),
            run_projects: Mutex::new(HashMap::new()),
            run_tools: Mutex::new(HashMap::new()),
        }
    }
}

impl AgentState {
    pub(crate) fn client(&self) -> Result<reqwest::Client, String> {
        let mut slot = lock_or_recover(&self.client);
        if let Some(client) = slot.as_ref() {
            return Ok(client.clone());
        }
        let client = simpleafy_agent::build_client().map_err(tagged)?;
        *slot = Some(client.clone());
        Ok(client)
    }
}

pub(crate) fn request_is_active(state: &AgentState, request_id: &str) -> bool {
    lock_or_recover(&state.requests)
        .active
        .contains_key(request_id)
}

pub(crate) fn request_owns_project(state: &AgentState, request_id: &str, project_id: &str) -> bool {
    let generation = lock_or_recover(&state.requests)
        .active
        .get(request_id)
        .map(|request| request.generation);
    let projects = lock_or_recover(&state.run_projects);
    generation.is_some_and(|generation| {
        projects.get(request_id).is_some_and(|project| {
            project.generation == generation && project.value.as_deref() == Some(project_id)
        })
    })
}

#[cfg(test)]
pub(crate) fn request_allows_tool(
    state: &AgentState,
    request_id: &str,
    project_id: &str,
    tool_name: &str,
) -> bool {
    request_tool_generation(state, request_id, project_id, tool_name).is_some()
}

pub(crate) fn request_tool_generation(
    state: &AgentState,
    request_id: &str,
    project_id: &str,
    tool_name: &str,
) -> Option<u64> {
    let generation = lock_or_recover(&state.requests)
        .active
        .get(request_id)
        .map(|request| request.generation);
    generation.filter(|generation| {
        let owns_project = lock_or_recover(&state.run_projects)
            .get(request_id)
            .is_some_and(|project| {
                project.generation == *generation && project.value.as_deref() == Some(project_id)
            });
        owns_project
            && lock_or_recover(&state.run_tools)
                .get(request_id)
                .is_some_and(|tools| {
                    tools.generation == *generation && tools.value.contains(tool_name)
                })
    })
}

#[cfg(test)]
pub(crate) fn register_active_request_for_test(state: &AgentState, request_id: &str) -> u64 {
    begin_request(state, request_id)
        .expect("test request must register")
        .0
}

#[cfg(test)]
pub(crate) fn register_run_project_for_test(
    state: &AgentState,
    request_id: &str,
    generation: u64,
    project_id: &str,
) {
    lock_or_recover(&state.run_projects).insert(
        request_id.to_string(),
        RunResource {
            generation,
            value: Some(project_id.to_string()),
        },
    );
}

#[cfg(test)]
pub(crate) fn register_run_tools_for_test(
    state: &AgentState,
    request_id: &str,
    generation: u64,
    tools: impl IntoIterator<Item = String>,
) {
    lock_or_recover(&state.run_tools).insert(
        request_id.to_string(),
        RunResource {
            generation,
            value: tools.into_iter().collect(),
        },
    );
}

#[cfg(test)]
pub(crate) fn finish_active_request_for_test(
    state: &AgentState,
    request_id: &str,
    generation: u64,
) {
    remove_run_resource(&state.run_projects, request_id, generation);
    remove_run_resource(&state.run_tools, request_id, generation);
    finish_request(state, request_id, generation);
}

pub fn provider_config(cfg: &AppConfig) -> ProviderConfig {
    ProviderConfig {
        provider: cfg.ai_provider.clone(),
        model: cfg.ai_model.clone(),
        legacy_key: cfg.ai_api_key.clone(),
        keys: cfg
            .ai_keys
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect(),
        enabled_models: cfg
            .ai_provider_models
            .iter()
            .map(|(provider, models)| {
                (
                    provider.clone(),
                    models
                        .iter()
                        .filter(|model| model.enabled && !model.id.trim().is_empty())
                        .map(|model| model.id.clone())
                        .collect(),
                )
            })
            .collect(),
        custom: cfg
            .ai_custom_providers
            .iter()
            .map(|c| simpleafy_agent::CustomProvider {
                id: c.id.clone(),
                base_url: c.base_url.clone(),
                key_optional: c.key_optional,
                reasoning_effort: c.reasoning_effort,
            })
            .collect(),
    }
}

#[derive(serde::Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ProviderOverride {
    pub provider_id: String,
    #[serde(default)]
    pub model_id: String,
}

fn tagged(error: simpleafy_agent::AgentError) -> String {
    format!("[{}] {error}", error.kind())
}

async fn resolve_off_thread(
    provider_override: Option<ProviderOverride>,
) -> Result<simpleafy_agent::Resolved, String> {
    tauri::async_runtime::spawn_blocking(move || resolve_for_run(provider_override, false))
        .await
        .map_err(|e| e.to_string())?
}

/// The provider id the Tools use for a CLI agent: `acp:claude`.
const ACP_PROVIDER_PREFIX: &str = "acp:";

fn acp_route(provider_override: Option<&ProviderOverride>) -> Option<(&str, &str)> {
    let route = provider_override?;
    let agent = route.provider_id.strip_prefix(ACP_PROVIDER_PREFIX)?;
    Some((agent, route.model_id.as_str()))
}

#[tauri::command]
pub async fn agent_complete(
    state: State<'_, AgentState>,
    acp: State<'_, std::sync::Arc<crate::acp::AcpRuntime>>,
    request_id: String,
    request: CompletionRequest,
    provider_override: Option<ProviderOverride>,
) -> Result<CompletionResponse, String> {
    crate::ai_gate::require_ai()?;
    let agent_state = state.inner();
    let usage_id = request_id.clone();
    run_registered(agent_state, &request_id, |_| async move {
        simpleafy_agent::validate_completion_request(&request).map_err(tagged)?;
        if let Some((agent, model)) = acp_route(provider_override.as_ref()) {
            return acp
                .one_shot(crate::acp::OneShot::new(agent, model, &request)?)
                .await;
        }
        let resolved = resolve_off_thread(provider_override).await?;
        let client = agent_state.client()?;
        let usage = standalone_usage(&usage_id, &resolved)?;
        let result = simpleafy_agent::complete(&client, &resolved, &request).await;
        if let Ok(response) = &result {
            usage.observe(&AgentEvent::usage(response.usage));
        }
        usage.finish(if result.is_ok() {
            "completed"
        } else {
            "failed"
        });
        result.map_err(tagged)
    })
    .await
}

const WARM_TIMEOUT: Duration = Duration::from_secs(10);

#[tauri::command]
pub async fn agent_warm(
    state: State<'_, AgentState>,
    provider_override: Option<ProviderOverride>,
) -> Result<(), String> {
    crate::ai_gate::require_ai()?;
    if acp_route(provider_override.as_ref()).is_some() {
        return Ok(());
    }
    let resolved = resolve_off_thread(provider_override).await?;
    let client = state.inner().client()?;
    let _ = client
        .head(resolved.wire.base_url())
        .timeout(WARM_TIMEOUT)
        .send()
        .await;
    Ok(())
}

#[tauri::command]
pub async fn agent_cancel_all(
    state: State<'_, AgentState>,
    exec_state: State<'_, crate::agent_exec::AgentExecState>,
    app_state: State<'_, crate::state::AppState>,
    session_id: String,
) -> Result<(), String> {
    cancel_session_work(state.inner(), exec_state.inner(), &session_id).await;
    crate::commands::stop_figure_compile(app_state.inner()).await;
    Ok(())
}

pub(crate) async fn cancel_session_work(
    state: &AgentState,
    exec_state: &crate::agent_exec::AgentExecState,
    session_id: &str,
) {
    cancel_all_work(state, exec_state, Some(session_id)).await;
}

/// Stops every direct model request and the shell commands they started, for
/// the Disable AI switch. Returns how many requests were in flight.
pub(crate) async fn stop_all_agent_work(
    state: &AgentState,
    exec_state: &crate::agent_exec::AgentExecState,
) -> usize {
    let in_flight = lock_or_recover(&state.requests).active.len();
    cancel_all_work(state, exec_state, None).await;
    in_flight
}

async fn cancel_all_work(
    state: &AgentState,
    exec_state: &crate::agent_exec::AgentExecState,
    session_id: Option<&str>,
) {
    crate::agent_exec::cancel_all(exec_state);
    lock_or_recover(&state.run_projects).clear();
    lock_or_recover(&state.run_tools).clear();
    registry::cancel_requests(state, session_id);
    crate::agent_exec::cancel_all_and_wait(exec_state).await;
}

#[tauri::command]
pub async fn agent_cancel(
    state: State<'_, AgentState>,
    exec_state: State<'_, crate::agent_exec::AgentExecState>,
    app_state: State<'_, crate::state::AppState>,
    request_id: String,
    stop_figure: bool,
) -> Result<(), String> {
    crate::agent_exec::cancel_run(exec_state.inner(), &request_id);
    cancel_run(state.inner(), &request_id);
    if stop_figure {
        crate::commands::stop_figure_compile(app_state.inner()).await;
    }
    crate::agent_exec::cancel_run_and_wait(exec_state.inner(), &request_id).await;
    Ok(())
}

fn cancel_run(state: &AgentState, request_id: &str) {
    if let Some(generation) = lock_or_recover(&state.requests)
        .active
        .get(request_id)
        .map(|request| request.generation)
    {
        remove_run_resource(&state.run_projects, request_id, generation);
        remove_run_resource(&state.run_tools, request_id, generation);
    }
    let _ = cancel_request(state, request_id);
}

fn remove_run_resource<T>(
    resources: &Mutex<HashMap<String, RunResource<T>>>,
    request_id: &str,
    generation: u64,
) -> Option<T> {
    let mut resources = lock_or_recover(resources);
    if resources
        .get(request_id)
        .is_some_and(|resource| resource.generation == generation)
    {
        resources.remove(request_id).map(|resource| resource.value)
    } else {
        None
    }
}

#[tauri::command]
pub async fn agent_stream(
    state: State<'_, AgentState>,
    acp: State<'_, std::sync::Arc<crate::acp::AcpRuntime>>,
    request_id: String,
    request: CompletionRequest,
    provider_override: Option<ProviderOverride>,
    on_event: tauri::ipc::Channel<simpleafy_agent::AgentEvent>,
) -> Result<(), String> {
    crate::ai_gate::require_ai()?;
    let agent_state = state.inner();
    let usage_id = request_id.clone();
    run_registered(agent_state, &request_id, |_| async move {
        simpleafy_agent::validate_completion_request(&request).map_err(tagged)?;
        if let Some((agent, model)) = acp_route(provider_override.as_ref()) {
            let events = on_event.clone();
            let sink: crate::acp::TextSink = std::sync::Arc::new(move |text: &str| {
                let _ = events.send(AgentEvent::TextDelta {
                    text: text.to_owned(),
                });
            });
            let shot = crate::acp::OneShot::new(agent, model, &request)?.streaming(sink);
            let result = acp.one_shot(shot).await;
            let _ = on_event.send(AgentEvent::RunEnd);
            return result.map(|_| ());
        }
        let resolved = resolve_off_thread(provider_override).await?;
        let client = agent_state.client()?;
        let usage = standalone_usage(&usage_id, &resolved)?;
        let result = simpleafy_agent::stream_completion(&client, &resolved, &request, |event| {
            usage.observe(&event);
            let _ = on_event.send(event);
        })
        .await;
        usage.finish(if result.is_ok() {
            "completed"
        } else {
            "failed"
        });
        let _ = on_event.send(AgentEvent::RunEnd);
        result.map(|_| ()).map_err(tagged)
    })
    .await
}

fn standalone_usage(
    request_id: &str,
    resolved: &simpleafy_agent::Resolved,
) -> Result<usage::NativeUsageGuard, String> {
    Ok(usage::NativeUsageGuard::new(
        crate::paths::simpleafy_root()?,
        usage::UsageScope {
            session_id: request_id.into(),
            turn_id: request_id.into(),
            project_id: None,
            task_id: None,
            parent_session_id: None,
        },
        resolved,
    ))
}

fn endpoint_override_allowed(
    projected: &ProviderConfig,
    provider_id: &str,
    key_supplied: bool,
    base_url: &Option<String>,
) -> bool {
    if base_url.is_none() || key_supplied {
        return true;
    }
    let stored = projected
        .keys
        .get(provider_id)
        .map(|k| !k.trim().is_empty())
        .unwrap_or(false);
    !stored
}

#[tauri::command]
pub async fn agent_list_models(
    state: State<'_, AgentState>,
    provider_id: String,
    key: Option<String>,
    base_url: Option<String>,
) -> Result<Vec<crate::ai_model_registry::ProviderModel>, String> {
    crate::ai_gate::require_ai()?;
    let _request_slot = acquire_request_slot(state.inner())?;
    let (projected, probes) = projected_provider_config(&provider_id, key, base_url).await?;
    let resolved = simpleafy_agent::provider::resolve_for_model_listing(&projected, &provider_id)
        .map_err(|e| e.to_string())?;
    let client = state.client()?;
    let available = simpleafy_agent::list_models(&client, &resolved)
        .await
        .map_err(tagged)?;
    let thinking = crate::ai_model_registry::labelled_thinking(&resolved.provider_id, &available);
    let registry = crate::ai_model_registry::load_registry(&client).await;
    let snapshot = tauri::async_runtime::spawn_blocking(crate::ai_model_metadata::snapshot)
        .await
        .map_err(|e| e.to_string())?;
    crate::ai_model_metadata::schedule_background_refresh(client);
    let mut models = crate::ai_model_registry::classify(
        &registry,
        &resolved.provider_id,
        available,
        &probes,
        &snapshot,
    );
    crate::ai_model_registry::mark_switchable_thinking(&mut models, &thinking);
    Ok(models)
}

async fn projected_provider_config(
    provider_id: &str,
    key: Option<String>,
    base_url: Option<String>,
) -> Result<(ProviderConfig, BTreeMap<String, ModelProbe>), String> {
    let cfg = tauri::async_runtime::spawn_blocking(crate::config::read_config)
        .await
        .map_err(|e| e.to_string())??;
    let mut projected = provider_config(&cfg);
    let supplied_key = key.filter(|k| !k.trim().is_empty());
    let base_url = base_url.filter(|b| !b.trim().is_empty());

    if !endpoint_override_allowed(&projected, provider_id, supplied_key.is_some(), &base_url) {
        return Err(format!(
            "Re-enter the API key to change the endpoint for {provider_id}."
        ));
    }

    if let Some(key) = supplied_key {
        projected.keys.insert(provider_id.to_string(), key);
    }
    if let Some(base_url) = base_url {
        match projected.custom.iter_mut().find(|c| c.id == provider_id) {
            Some(existing) => existing.base_url = base_url,
            None => projected.custom.push(simpleafy_agent::CustomProvider {
                id: provider_id.to_string(),
                base_url,
                key_optional: true,
                reasoning_effort: false,
            }),
        }
    }
    Ok((projected, cfg.ai_model_probes))
}

const PROBE_TOOL: &str = "ping";
const PROBE_MAX_OUTPUT_TOKENS: u32 = 2_048;
const PROBE_TIMEOUT: Duration = Duration::from_secs(30);
const SELF_HOSTED_PROBE_TIMEOUT: Duration = Duration::from_secs(120);
const PROBE_TIMEOUT_REASON: &str = "The model did not answer before the probe timed out.";
const PROBE_UNREACHABLE_REASON: &str = "The provider could not be reached.";
const PROBE_UNREADABLE_REASON: &str = "The provider sent a response the assistant could not read.";
const PROBE_UNCONFIGURED_REASON: &str = "The provider is not configured for this model.";
const PROBE_CANCELLED_REASON: &str = "The probe was cancelled before the model answered.";
const PROBE_REJECTED_PREFIX: &str = "The provider rejected the credential with HTTP ";
const PROBE_STATUS_PREFIX: &str = "The provider answered the probe with HTTP ";
const PROBE_VERIFIED_REASON: &str = "The model called the ping tool.";
const PROBE_OUTPUT_LIMIT_REASON: &str = "The model ran out of output before calling the tool.";
const PROBE_REPLAY_REASON: &str = "The model could not reuse its own reasoning on the next step.";
const PROBE_EFFORT_REASON: &str = "The server rejected the reasoning_effort field. Turn off Send reasoning effort for this provider and test again.";

#[tauri::command]
pub async fn agent_probe_model(
    state: State<'_, AgentState>,
    provider_id: String,
    model_id: String,
    key: Option<String>,
    base_url: Option<String>,
) -> Result<ModelProbe, String> {
    crate::ai_gate::require_ai()?;
    let _request_slot = acquire_request_slot(state.inner())?;
    let model_id = model_id.trim().to_string();
    if model_id.is_empty() {
        return Err("Choose a model to probe.".into());
    }
    let (projected, _) = projected_provider_config(&provider_id, key, base_url).await?;
    let mut resolved =
        simpleafy_agent::provider::resolve_for_probe(&projected, &provider_id, &model_id)
            .map_err(|e| e.to_string())?;
    simpleafy_agent::apply_custom_effort(&mut resolved, &projected.custom);
    let client = state.client()?;
    probe_and_record(&client, &resolved, probe_timeout(&resolved)).await
}

async fn probe_and_record(
    client: &reqwest::Client,
    resolved: &simpleafy_agent::Resolved,
    timeout: Duration,
) -> Result<ModelProbe, String> {
    let probe = probe_model(client, resolved, timeout)
        .await
        .map_err(|error| probe_failure_message(&error))?;
    let stored = probe.clone();
    let probe_key = crate::config::model_probe_key(&resolved.provider_id, &resolved.model_id);
    tauri::async_runtime::spawn_blocking(move || {
        crate::config::update_config(|cfg| {
            cfg.ai_model_probes.insert(probe_key, stored);
            Ok(())
        })
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(probe)
}

fn probe_timeout(resolved: &simpleafy_agent::Resolved) -> Duration {
    if resolved.is_self_hosted() {
        SELF_HOSTED_PROBE_TIMEOUT
    } else {
        PROBE_TIMEOUT
    }
}

#[tauri::command]
pub async fn agent_web_search_ready(
    provider_id: String,
    model_id: String,
    project_id: Option<String>,
) -> Result<bool, String> {
    let model_id = model_id.trim().to_string();
    let (projected, _) = projected_provider_config(&provider_id, None, None).await?;
    let native = simpleafy_agent::provider::resolve_for_probe(&projected, &provider_id, &model_id)
        .map(|resolved| {
            simpleafy_agent::native_web(
                &resolved.provider_id,
                &resolved.wire,
                &resolved.model_id,
                Some(simpleafy_agent::WebTools {
                    search: true,
                    fetch: false,
                }),
            )
            .search
        })
        .unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || {
        let hosted = run_trusted(
            project_id
                .as_deref()
                .filter(|id| crate::paths::validate_project_id(id).is_ok()),
        );
        (native && hosted) || web::configured_search_key().is_some()
    })
    .await
    .map_err(|e| e.to_string())
}

fn run_trusted_with(project: Option<&str>, trusted: impl Fn(&str) -> bool) -> bool {
    project.is_none_or(trusted)
}

fn run_trusted(project: Option<&str>) -> bool {
    run_trusted_with(project, crate::trust::is_trusted)
}

fn probe_request(timeout: Duration) -> CompletionRequest {
    let timeout_ms = u64::try_from(timeout.as_millis()).unwrap_or(u64::MAX);
    CompletionRequest {
        system: Some(
            "You are checking whether tool calls work. Call the ping tool once and write nothing else."
                .into(),
        ),
        messages: vec![simpleafy_agent::Message::user("Call the ping tool now.")],
        max_tokens: Some(PROBE_MAX_OUTPUT_TOKENS),
        effort: Some(simpleafy_agent::Effort::Low),
        timeout_ms: Some(timeout_ms),
        idle_timeout_ms: Some(timeout_ms),
        tools: vec![simpleafy_agent::ToolSchema {
            name: PROBE_TOOL.into(),
            description: "Confirms that tool calls reach the assistant. Takes no arguments.".into(),
            input_schema: serde_json::json!({
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }),
        }],
        session_id: Some(simpleafy_agent::complete::new_session_id()),
        ..CompletionRequest::default()
    }
}

pub(crate) async fn probe_model(
    client: &reqwest::Client,
    resolved: &simpleafy_agent::Resolved,
    timeout: Duration,
) -> Result<ModelProbe, simpleafy_agent::AgentError> {
    let request = probe_request(timeout);
    let outcome = probe_stream(client, resolved, &request, timeout).await?;
    let (verdict, reason) = match outcome {
        Err(error) if turned_down_custom_effort(resolved, &request, &error) => {
            let plain = CompletionRequest {
                effort: None,
                ..request.clone()
            };
            match probe_stream(client, resolved, &plain, timeout).await? {
                Ok(_) => (ProbeVerdict::Blocked, PROBE_EFFORT_REASON.to_string()),
                Err(error) => (
                    ProbeVerdict::Blocked,
                    model_verdict_reason(resolved, error)?,
                ),
            }
        }
        Err(error) => (
            ProbeVerdict::Blocked,
            model_verdict_reason(resolved, error)?,
        ),
        Ok(outcome) => {
            let judged = judge_probe_outcome(&outcome.tool_calls, outcome.stop_reason.as_deref());
            if judged.0 == ProbeVerdict::Verified && replays_reasoning(resolved, &outcome) {
                match probe_follow_up(client, resolved, &request, &outcome, timeout).await? {
                    None => judged,
                    Some(reason) => (ProbeVerdict::Blocked, reason),
                }
            } else {
                judged
            }
        }
    };
    Ok(ModelProbe {
        verdict,
        reason,
        probed_at: unix_time_ms(),
    })
}

async fn probe_stream(
    client: &reqwest::Client,
    resolved: &simpleafy_agent::Resolved,
    request: &CompletionRequest,
    timeout: Duration,
) -> Result<
    Result<simpleafy_agent::StreamOutcome, simpleafy_agent::AgentError>,
    simpleafy_agent::AgentError,
> {
    tokio::time::timeout(
        timeout,
        simpleafy_agent::stream_completion(client, resolved, request, |_| {}),
    )
    .await
    .map_err(|_| simpleafy_agent::AgentError::Timeout)
}

fn turned_down_custom_effort(
    resolved: &simpleafy_agent::Resolved,
    request: &CompletionRequest,
    error: &simpleafy_agent::AgentError,
) -> bool {
    matches!(
        error,
        simpleafy_agent::AgentError::Provider {
            status: 400 | 422,
            ..
        }
    ) && simpleafy_agent::sends_custom_effort(resolved, request.effort)
}

/// Whether the next step would send the model's thinking back to it: the
/// Anthropic wire replays its thinking blocks, and chat wires replay the
/// reasoning text for the providers that expect it.
fn replays_reasoning(
    resolved: &simpleafy_agent::Resolved,
    outcome: &simpleafy_agent::StreamOutcome,
) -> bool {
    use simpleafy_agent::{ContentPart, Wire};
    let content = simpleafy_agent::assistant_message(outcome).content;
    match resolved.wire {
        Wire::Anthropic { .. } => content.iter().any(|part| {
            matches!(
                part,
                ContentPart::Thinking { .. } | ContentPart::RedactedThinking { .. }
            )
        }),
        Wire::OpenAiChat { .. } => {
            simpleafy_agent::replays_reasoning(resolved)
                && content
                    .iter()
                    .any(|part| matches!(part, ContentPart::Reasoning { .. }))
        }
        _ => false,
    }
}

async fn probe_follow_up(
    client: &reqwest::Client,
    resolved: &simpleafy_agent::Resolved,
    first: &CompletionRequest,
    outcome: &simpleafy_agent::StreamOutcome,
    timeout: Duration,
) -> Result<Option<String>, simpleafy_agent::AgentError> {
    let Some(call) = outcome.tool_calls.first() else {
        return Ok(Some(PROBE_REPLAY_REASON.into()));
    };
    let mut request = first.clone();
    request
        .messages
        .push(simpleafy_agent::assistant_message(outcome));
    request.messages.push(simpleafy_agent::Message {
        role: simpleafy_agent::Role::User,
        content: vec![simpleafy_agent::ContentPart::tool_result(
            call.id.clone(),
            call.name.clone(),
            "pong",
        )],
    });
    let next = tokio::time::timeout(
        timeout,
        simpleafy_agent::stream_completion(client, resolved, &request, |_| {}),
    )
    .await;
    match next {
        Err(_) => Err(simpleafy_agent::AgentError::Timeout),
        Ok(Err(error)) => model_verdict_reason(resolved, error).map(Some),
        Ok(Ok(next)) => {
            let dropped = next.input_transformations.iter().any(|entry| {
                entry.get("reason").and_then(serde_json::Value::as_str)
                    == Some("prefix_binding_mismatch")
            });
            Ok(dropped.then(|| PROBE_REPLAY_REASON.to_string()))
        }
    }
}

fn probe_error_reason(error: &simpleafy_agent::AgentError) -> String {
    use simpleafy_agent::AgentError;
    match error {
        AgentError::Timeout => PROBE_TIMEOUT_REASON.into(),
        AgentError::Provider { status, .. } if error.kind() == "auth" => {
            format!("{PROBE_REJECTED_PREFIX}{status}.")
        }
        AgentError::Provider { status, .. } => format!("{PROBE_STATUS_PREFIX}{status}."),
        AgentError::Transport(_) => PROBE_UNREACHABLE_REASON.into(),
        AgentError::Decode(_) => PROBE_UNREADABLE_REASON.into(),
        AgentError::NotConfigured(_) => PROBE_UNCONFIGURED_REASON.into(),
        AgentError::Cancelled => PROBE_CANCELLED_REASON.into(),
    }
}

/// The error a failed probe returns to the webview, tagged like the other
/// agent commands. It carries the plain reason, never the provider's own
/// message, which can echo the credential.
fn probe_failure_message(error: &simpleafy_agent::AgentError) -> String {
    format!("[{}] {}", error.kind(), probe_error_reason(error))
}

fn probe_status_is_transient(status: u16) -> bool {
    matches!(status, 401 | 403 | 404 | 408 | 429) || status >= 500
}

fn probe_error_is_transient(error: &simpleafy_agent::AgentError) -> bool {
    use simpleafy_agent::AgentError;
    match error {
        AgentError::Provider { status, .. } => probe_status_is_transient(*status),
        AgentError::Timeout
        | AgentError::Transport(_)
        | AgentError::Decode(_)
        | AgentError::NotConfigured(_)
        | AgentError::Cancelled => true,
    }
}

fn blocking_probe_reason(
    error: simpleafy_agent::AgentError,
) -> Result<String, simpleafy_agent::AgentError> {
    if probe_error_is_transient(&error) {
        Err(error)
    } else {
        Ok(probe_error_reason(&error))
    }
}

/// OpenCode answers HTTP 400 when its gateway turns a request away, as it did
/// every request without a session id, so a 400 from it says nothing about
/// whether the model can use tools.
fn gateway_refused(
    resolved: &simpleafy_agent::Resolved,
    error: &simpleafy_agent::AgentError,
) -> bool {
    error.status() == Some(400)
        && simpleafy_agent::wire::is_opencode_endpoint(resolved.wire.base_url())
}

fn model_verdict_reason(
    resolved: &simpleafy_agent::Resolved,
    error: simpleafy_agent::AgentError,
) -> Result<String, simpleafy_agent::AgentError> {
    if gateway_refused(resolved, &error) {
        Err(error)
    } else {
        blocking_probe_reason(error)
    }
}

/// The reason a check recorded when the provider answered HTTP 400.
pub(crate) fn is_bad_request_probe_reason(reason: &str) -> bool {
    reason
        .strip_prefix(PROBE_STATUS_PREFIX)
        .is_some_and(|rest| rest == "400.")
}

pub(crate) fn is_transient_probe_reason(reason: &str) -> bool {
    if [
        PROBE_TIMEOUT_REASON,
        PROBE_UNREACHABLE_REASON,
        PROBE_UNREADABLE_REASON,
        PROBE_UNCONFIGURED_REASON,
        PROBE_CANCELLED_REASON,
    ]
    .contains(&reason)
    {
        return true;
    }
    if reason.starts_with(PROBE_REJECTED_PREFIX) {
        return true;
    }
    reason
        .strip_prefix(PROBE_STATUS_PREFIX)
        .and_then(|rest| rest.strip_suffix('.'))
        .and_then(|status| status.parse::<u16>().ok())
        .is_some_and(probe_status_is_transient)
}

fn probe_arguments_are_valid(arguments: &str) -> bool {
    arguments.trim().is_empty()
        || matches!(
            serde_json::from_str::<serde_json::Value>(arguments),
            Ok(serde_json::Value::Object(_))
        )
}

fn judge_probe_outcome(
    calls: &[simpleafy_agent::ToolCall],
    stop_reason: Option<&str>,
) -> (ProbeVerdict, String) {
    if calls.is_empty() && simpleafy_agent::stream::is_output_limit_stop(stop_reason) {
        return (ProbeVerdict::Blocked, PROBE_OUTPUT_LIMIT_REASON.into());
    }
    judge_probe_calls(calls)
}

fn judge_probe_calls(calls: &[simpleafy_agent::ToolCall]) -> (ProbeVerdict, String) {
    match calls {
        [] => (
            ProbeVerdict::Blocked,
            "The model answered without calling the tool.".into(),
        ),
        [call] if call.name != PROBE_TOOL => (
            ProbeVerdict::Blocked,
            "The model called a tool that was not offered.".into(),
        ),
        [call] if !probe_arguments_are_valid(&call.arguments) => (
            ProbeVerdict::Blocked,
            "The model sent a malformed tool call.".into(),
        ),
        [_] => (ProbeVerdict::Verified, PROBE_VERIFIED_REASON.into()),
        _ => (
            ProbeVerdict::Blocked,
            "The model made more than one tool call for a single request.".into(),
        ),
    }
}

fn unix_time_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn resolve_with(
    cfg: &AppConfig,
    provider_override: Option<ProviderOverride>,
) -> Result<simpleafy_agent::Resolved, String> {
    let projected = provider_config(cfg);
    let mut resolved = match provider_override {
        Some(o) => {
            simpleafy_agent::provider::resolve_specific(&projected, &o.provider_id, &o.model_id)
        }
        None => simpleafy_agent::resolve(&projected),
    }
    .map_err(|e| e.to_string())?;
    let stored = cfg
        .ai_provider_models
        .get(&resolved.provider_id)
        .and_then(|models| models.iter().find(|model| model.id == resolved.model_id))
        .and_then(|model| model.metadata.as_ref());
    resolved.caps = crate::ai_model_metadata::model_caps(
        &crate::ai_model_metadata::snapshot(),
        stored,
        &resolved.provider_id,
        &resolved.model_id,
    );
    simpleafy_agent::apply_custom_effort(&mut resolved, &projected.custom);
    Ok(resolved)
}

const RESOLVED_TTL: Duration = Duration::from_secs(30);
const RESOLVED_ENTRIES: usize = 4;

type ResolveStamp = Vec<(std::path::PathBuf, Option<(std::time::SystemTime, u64)>)>;

struct CachedResolve {
    stamp: ResolveStamp,
    provider_override: Option<ProviderOverride>,
    at: std::time::Instant,
    resolved: simpleafy_agent::Resolved,
}

struct ResolvedCache {
    entries: Vec<CachedResolve>,
}

impl ResolvedCache {
    const fn new() -> Self {
        Self {
            entries: Vec::new(),
        }
    }

    fn get(
        &mut self,
        stamp: &ResolveStamp,
        provider_override: Option<&ProviderOverride>,
    ) -> Option<simpleafy_agent::Resolved> {
        self.entries
            .retain(|entry| entry.at.elapsed() < RESOLVED_TTL && &entry.stamp == stamp);
        self.entries
            .iter()
            .find(|entry| entry.provider_override.as_ref() == provider_override)
            .map(|entry| entry.resolved.clone())
    }

    fn put(
        &mut self,
        stamp: ResolveStamp,
        provider_override: Option<ProviderOverride>,
        resolved: simpleafy_agent::Resolved,
    ) {
        self.entries
            .retain(|entry| entry.provider_override != provider_override);
        if self.entries.len() == RESOLVED_ENTRIES {
            self.entries.remove(0);
        }
        self.entries.push(CachedResolve {
            stamp,
            provider_override,
            at: std::time::Instant::now(),
            resolved,
        });
    }
}

static RESOLVED: Mutex<ResolvedCache> = Mutex::new(ResolvedCache::new());

pub(crate) fn forget_resolved_providers() {
    lock_or_recover(&RESOLVED).entries.clear();
}

fn resolve_stamp() -> Result<ResolveStamp, String> {
    let paths = [
        crate::config::config_path()?,
        crate::secrets::store()?.path_of(simpleafy_secrets::SecretFile::Ai),
    ];
    Ok(paths
        .into_iter()
        .map(|path| {
            let seen = std::fs::metadata(&path)
                .ok()
                .and_then(|meta| Some((meta.modified().ok()?, meta.len())));
            (path, seen)
        })
        .collect())
}

fn resolve_for(
    provider_override: Option<ProviderOverride>,
) -> Result<simpleafy_agent::Resolved, String> {
    let stamp = resolve_stamp()?;
    if let Some(resolved) = lock_or_recover(&RESOLVED).get(&stamp, provider_override.as_ref()) {
        return Ok(resolved);
    }
    let cfg = crate::config::read_config()?;
    let resolved = resolve_with(&cfg, provider_override.clone())?;
    lock_or_recover(&RESOLVED).put(stamp, provider_override, resolved.clone());
    Ok(resolved)
}

fn resolve_for_run(
    provider_override: Option<ProviderOverride>,
    has_tools: bool,
) -> Result<simpleafy_agent::Resolved, String> {
    let cfg = crate::config::read_config()?;
    let resolved = resolve_for(provider_override)?;
    let registry = crate::ai_model_registry::current_registry();
    let snapshot = crate::ai_model_metadata::snapshot();
    match crate::ai_model_registry::run_refusal(
        &registry,
        &resolved.provider_id,
        &resolved.model_id,
        &cfg.ai_model_probes,
        &snapshot,
        has_tools,
    ) {
        Some(refusal) => Err(refusal),
        None => Ok(resolved),
    }
}

#[cfg(test)]
#[path = "agent_tests.rs"]
mod tests;

#[cfg(test)]
mod probe_tests {
    use super::*;
    use axum::http::{header, StatusCode};
    use axum::routing::post;
    use axum::{Json, Router};
    use std::sync::Arc;

    const SECRET: &str = "sk-probe-secret-value";
    const SSE: &str = "text/event-stream";
    const JSON: &str = "application/json";

    type SeenRequests = Arc<Mutex<Vec<serde_json::Value>>>;

    async fn serve(
        status: StatusCode,
        content_type: &'static str,
        body: &str,
        delay: Duration,
    ) -> (
        simpleafy_agent::Resolved,
        SeenRequests,
        tokio::task::JoinHandle<()>,
    ) {
        let seen: SeenRequests = Arc::new(Mutex::new(Vec::new()));
        let recorder = seen.clone();
        let body = body.to_string();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let app = Router::new().route(
            "/v1/chat/completions",
            post(move |Json(request): Json<serde_json::Value>| {
                recorder.lock().unwrap().push(request);
                let body = body.clone();
                async move {
                    tokio::time::sleep(delay).await;
                    (status, [(header::CONTENT_TYPE, content_type)], body)
                }
            }),
        );
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let resolved = simpleafy_agent::Resolved {
            provider_id: "gateway".into(),
            model_id: "probe-model".into(),
            credential: SECRET.into(),
            auth: Some(SECRET.into()),
            wire: simpleafy_agent::Wire::OpenAiChat {
                base_url: format!("http://{address}/v1"),
                reasoning_content: false,
            },
            caps: simpleafy_agent::ModelCaps::default(),
        };
        (resolved, seen, task)
    }

    fn tool_call_stream(name: &str, arguments: &str) -> String {
        let first = serde_json::json!({
            "choices": [{ "delta": { "tool_calls": [{
                "index": 0,
                "id": "call_1",
                "type": "function",
                "function": { "name": name, "arguments": arguments }
            }] } }]
        });
        format!(
            "data: {first}\n\ndata: {{\"choices\":[{{\"delta\":{{}},\"finish_reason\":\"tool_calls\"}}]}}\n\ndata: [DONE]\n\n"
        )
    }

    async fn try_probe_against(
        status: StatusCode,
        content_type: &'static str,
        body: &str,
        delay: Duration,
        timeout: Duration,
    ) -> (
        Result<ModelProbe, simpleafy_agent::AgentError>,
        Vec<serde_json::Value>,
    ) {
        let (resolved, seen, server) = serve(status, content_type, body, delay).await;
        let client = simpleafy_agent::build_client().unwrap();
        let probe = probe_model(&client, &resolved, timeout).await;
        server.abort();
        let requests = seen.lock().unwrap().clone();
        (probe, requests)
    }

    async fn probe_against(
        status: StatusCode,
        content_type: &'static str,
        body: &str,
        delay: Duration,
        timeout: Duration,
    ) -> (ModelProbe, Vec<serde_json::Value>) {
        let (probe, requests) = try_probe_against(status, content_type, body, delay, timeout).await;
        (probe.expect("the probe reached a verdict"), requests)
    }

    type SeenHeaders = Arc<Mutex<Vec<axum::http::HeaderMap>>>;

    async fn anthropic_probe_against(
        bodies: [String; 2],
    ) -> (
        ModelProbe,
        Vec<serde_json::Value>,
        Vec<axum::http::HeaderMap>,
    ) {
        let seen: SeenRequests = Arc::default();
        let seen_headers: SeenHeaders = Arc::default();
        let queue = Arc::new(Mutex::new(std::collections::VecDeque::from(bodies)));
        let (recorder, header_recorder) = (seen.clone(), seen_headers.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let app = Router::new().route(
            "/v1/messages",
            post(
                move |headers: axum::http::HeaderMap, Json(request): Json<serde_json::Value>| {
                    recorder.lock().unwrap().push(request);
                    header_recorder.lock().unwrap().push(headers);
                    let body = queue.lock().unwrap().pop_front().unwrap_or_default();
                    async move { (StatusCode::OK, [(header::CONTENT_TYPE, SSE)], body) }
                },
            ),
        );
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let resolved = simpleafy_agent::Resolved {
            provider_id: "anthropic".into(),
            model_id: "claude-opus-5-5".into(),
            credential: SECRET.into(),
            auth: Some(SECRET.into()),
            wire: simpleafy_agent::Wire::Anthropic {
                base_url: format!("http://{address}/v1"),
            },
            caps: simpleafy_agent::ModelCaps::default(),
        };
        let client = simpleafy_agent::build_client().unwrap();
        let probe = probe_model(&client, &resolved, Duration::from_secs(5))
            .await
            .expect("the probe reached a verdict");
        task.abort();
        let requests = seen.lock().unwrap().clone();
        let headers = seen_headers.lock().unwrap().clone();
        (probe, requests, headers)
    }

    fn sse(events: &[serde_json::Value]) -> String {
        events
            .iter()
            .map(|event| {
                format!(
                    "event: {}\ndata: {event}\n\n",
                    event["type"].as_str().unwrap()
                )
            })
            .collect()
    }

    fn thinking_ping_sse() -> String {
        sse(&[
            serde_json::json!({"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"usage":{"input_tokens":12,"output_tokens":0}}}),
            serde_json::json!({"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}),
            serde_json::json!({"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig"}}),
            serde_json::json!({"type":"content_block_stop","index":0}),
            serde_json::json!({"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"ping","input":{}}}),
            serde_json::json!({"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{}"}}),
            serde_json::json!({"type":"content_block_stop","index":1}),
            serde_json::json!({"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":9}}),
            serde_json::json!({"type":"message_stop"}),
        ])
    }

    fn text_sse(transformations: serde_json::Value) -> String {
        sse(&[
            serde_json::json!({"type":"message_start","message":{"id":"msg_2","type":"message","role":"assistant","content":[],"usage":{"input_tokens":30,"output_tokens":0},"input_transformations":transformations}}),
            serde_json::json!({"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}),
            serde_json::json!({"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"pong received"}}),
            serde_json::json!({"type":"content_block_stop","index":0}),
            serde_json::json!({"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}),
            serde_json::json!({"type":"message_stop"}),
        ])
    }

    #[tokio::test]
    async fn anthropic_probes_replay_their_own_thinking_on_a_follow_up() {
        let (probe, requests, headers) =
            anthropic_probe_against([thinking_ping_sse(), text_sse(serde_json::json!([]))]).await;
        assert_eq!(probe.verdict, ProbeVerdict::Verified, "{}", probe.reason);
        assert_eq!(requests.len(), 2);
        assert_eq!(
            requests[1]["messages"][1]["content"][0],
            serde_json::json!({"type":"thinking","thinking":"","signature":"sig"})
        );
        assert_eq!(
            requests[1]["thinking"]["block_binding"]["prefix_mismatch_behavior"],
            "drop_block"
        );
        assert_eq!(
            headers[1].get("anthropic-beta").unwrap(),
            "thinking-binding-controls-2026-08-01"
        );
        assert!(headers[0].get("anthropic-beta").is_none());
    }

    #[tokio::test]
    async fn a_dropped_thinking_block_blocks_the_model() {
        let (probe, _, _) = anthropic_probe_against([
            thinking_ping_sse(),
            text_sse(serde_json::json!([{
                "type": "thinking_dropped",
                "path": "messages.1.content.0",
                "reason": "prefix_binding_mismatch"
            }])),
        ])
        .await;
        assert_eq!(
            (probe.verdict, probe.reason.as_str()),
            (ProbeVerdict::Blocked, PROBE_REPLAY_REASON)
        );
    }

    async fn deepseek_probe_against(
        replies: [(StatusCode, &'static str, String); 2],
    ) -> (ModelProbe, Vec<serde_json::Value>) {
        let seen: SeenRequests = Arc::default();
        let recorder = seen.clone();
        let queue = Arc::new(Mutex::new(std::collections::VecDeque::from(replies)));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let app = Router::new().route(
            "/chat/completions",
            post(move |Json(request): Json<serde_json::Value>| {
                recorder.lock().unwrap().push(request);
                let (status, content_type, body) = queue.lock().unwrap().pop_front().unwrap_or((
                    StatusCode::INTERNAL_SERVER_ERROR,
                    JSON,
                    String::new(),
                ));
                async move { (status, [(header::CONTENT_TYPE, content_type)], body) }
            }),
        );
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let resolved = simpleafy_agent::Resolved {
            provider_id: "deepseek".into(),
            model_id: "deepseek-flash".into(),
            credential: SECRET.into(),
            auth: Some(SECRET.into()),
            wire: simpleafy_agent::Wire::OpenAiChat {
                base_url: format!("http://{address}"),
                reasoning_content: true,
            },
            caps: simpleafy_agent::ModelCaps::from_metadata_json(&serde_json::json!({
                "reasoning": true,
                "reasoningOptions": [{"type":"toggle"},{"type":"effort","values":["low","high","max"]}]
            })),
        };
        let client = simpleafy_agent::build_client().unwrap();
        let probe = probe_model(&client, &resolved, Duration::from_secs(5))
            .await
            .expect("the probe reached a verdict");
        task.abort();
        let requests = seen.lock().unwrap().clone();
        (probe, requests)
    }

    fn reasoned_ping_stream() -> String {
        let reasoning = serde_json::json!({
            "choices": [{ "delta": { "reasoning_content": "The user wants a ping." } }]
        });
        format!("data: {reasoning}\n\n{}", tool_call_stream("ping", "{}"))
    }

    #[tokio::test]
    async fn a_reasoning_chat_model_that_rejects_its_replayed_reasoning_is_blocked() {
        let rejected = serde_json::json!({"error":{"message":"The reasoning_content in the thinking mode must be passed back to the API."}});
        let (probe, requests) = deepseek_probe_against([
            (StatusCode::OK, SSE, reasoned_ping_stream()),
            (StatusCode::BAD_REQUEST, JSON, rejected.to_string()),
        ])
        .await;
        assert_eq!(probe.verdict, ProbeVerdict::Blocked, "{}", probe.reason);
        assert_eq!(requests.len(), 2);
        assert_eq!(
            requests[1]["thinking"],
            serde_json::json!({"type":"enabled"})
        );
        assert_eq!(
            requests[1]["messages"][2]["reasoning_content"],
            "The user wants a ping."
        );
    }

    #[tokio::test]
    async fn a_reasoning_chat_model_that_accepts_its_replayed_reasoning_is_verified() {
        let answer = "data: {\"choices\":[{\"delta\":{\"content\":\"pong received\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n";
        let (probe, requests) = deepseek_probe_against([
            (StatusCode::OK, SSE, reasoned_ping_stream()),
            (StatusCode::OK, SSE, answer.to_string()),
        ])
        .await;
        assert_eq!(probe.verdict, ProbeVerdict::Verified, "{}", probe.reason);
        assert_eq!(requests.len(), 2);
    }

    #[test]
    fn the_probe_request_asks_for_low_effort() {
        assert_eq!(
            probe_request(PROBE_TIMEOUT).effort,
            Some(simpleafy_agent::Effort::Low)
        );
    }

    #[test]
    fn the_probe_request_declares_one_tiny_tool_within_the_limits() {
        let request = probe_request(PROBE_TIMEOUT);
        assert_eq!(request.tools.len(), 1);
        assert_eq!(request.tools[0].name, "ping");
        assert_eq!(
            request.tools[0].input_schema["properties"],
            serde_json::json!({})
        );
        assert_eq!(request.max_tokens, Some(PROBE_MAX_OUTPUT_TOKENS));
        assert_eq!(request.timeout_ms, Some(30_000));
        assert_eq!(request.idle_timeout_ms, Some(30_000));
        assert_eq!(request.messages.len(), 1);
        simpleafy_agent::validate_completion_request(&request).unwrap();
    }

    #[tokio::test]
    async fn a_single_ping_call_verifies_the_model() {
        let (probe, requests) = probe_against(
            StatusCode::OK,
            SSE,
            &tool_call_stream("ping", "{}"),
            Duration::ZERO,
            Duration::from_secs(5),
        )
        .await;

        assert_eq!(probe.verdict, ProbeVerdict::Verified);
        assert_eq!(probe.reason, PROBE_VERIFIED_REASON);
        assert!(probe.probed_at > 0);
        assert_eq!(requests.len(), 1);
        let sent = &requests[0];
        assert_eq!(sent["model"], "probe-model");
        assert_eq!(sent["max_tokens"], PROBE_MAX_OUTPUT_TOKENS);
        assert_eq!(sent["stream"], true);
        assert_eq!(sent["tools"].as_array().unwrap().len(), 1);
        assert_eq!(sent["tools"][0]["function"]["name"], "ping");
        assert!(sent["messages"]
            .as_array()
            .unwrap()
            .iter()
            .any(|message| message["role"] == "user"
                && message["content"].to_string().contains("ping")));
    }

    #[tokio::test]
    async fn an_empty_argument_string_still_counts_as_a_valid_ping() {
        let (probe, _) = probe_against(
            StatusCode::OK,
            SSE,
            &tool_call_stream("ping", ""),
            Duration::ZERO,
            Duration::from_secs(5),
        )
        .await;

        assert_eq!(probe.verdict, ProbeVerdict::Verified);
    }

    #[tokio::test]
    async fn a_text_answer_without_a_tool_call_blocks_the_model() {
        let body = "data: {\"choices\":[{\"delta\":{\"content\":\"pong\"}}]}\n\ndata: [DONE]\n\n";
        let (probe, _) = probe_against(
            StatusCode::OK,
            SSE,
            body,
            Duration::ZERO,
            Duration::from_secs(5),
        )
        .await;

        assert_eq!(probe.verdict, ProbeVerdict::Blocked);
        assert_eq!(probe.reason, "The model answered without calling the tool.");
    }

    #[tokio::test]
    async fn a_ping_written_as_reply_text_verifies_like_a_structured_one() {
        // Bonsai-4B through Lemonade's llama.cpp writes its call as text.
        let text_call = |text: &str| {
            let chunk = serde_json::json!({ "choices": [{ "delta": { "content": text } }] });
            format!(
                "data: {chunk}\n\ndata: {{\"choices\":[{{\"delta\":{{}},\"finish_reason\":\"stop\"}}]}}\n\ndata: [DONE]\n\n"
            )
        };
        for body in [
            text_call(r#"{"name": "ping", "arguments": {}} </tool_call>"#),
            text_call("<tool_call>\n{\"name\": \"ping\", \"arguments\": {}}\n</tool_call>"),
        ] {
            let (probe, _) = probe_against(
                StatusCode::OK,
                SSE,
                &body,
                Duration::ZERO,
                Duration::from_secs(5),
            )
            .await;
            assert_eq!(probe.verdict, ProbeVerdict::Verified, "{}", probe.reason);
        }

        let (probe, _) = probe_against(
            StatusCode::OK,
            SSE,
            &text_call(r#"{"name": "pong", "arguments": {}} </tool_call>"#),
            Duration::ZERO,
            Duration::from_secs(5),
        )
        .await;
        assert_eq!(probe.verdict, ProbeVerdict::Blocked);
        assert_eq!(probe.reason, "The model answered without calling the tool.");
    }

    #[tokio::test]
    async fn running_out_of_output_before_the_call_is_reported_as_such() {
        let body = "data: {\"choices\":[{\"delta\":{\"content\":\"Let me think about\"},\"finish_reason\":\"length\"}]}\n\ndata: [DONE]\n\n";
        let (probe, _) = probe_against(
            StatusCode::OK,
            SSE,
            body,
            Duration::ZERO,
            Duration::from_secs(5),
        )
        .await;

        assert_eq!(probe.verdict, ProbeVerdict::Blocked);
        assert_eq!(probe.reason, PROBE_OUTPUT_LIMIT_REASON);
    }

    #[test]
    fn every_wire_output_limit_stop_is_recognised_and_a_completed_call_still_counts() {
        for reason in ["length", "max_tokens", "max_output_tokens", "MAX_TOKENS"] {
            assert!(
                simpleafy_agent::stream::is_output_limit_stop(Some(reason)),
                "{reason}"
            );
        }
        for reason in [
            "stop",
            "tool_calls",
            "end_turn",
            "tool_use",
            "completed",
            "STOP",
        ] {
            assert!(
                !simpleafy_agent::stream::is_output_limit_stop(Some(reason)),
                "{reason}"
            );
        }
        assert!(!simpleafy_agent::stream::is_output_limit_stop(None));

        let call = simpleafy_agent::ToolCall {
            id: "call_1".into(),
            name: PROBE_TOOL.into(),
            arguments: "{}".into(),
            thought_signature: None,
        };
        assert_eq!(
            judge_probe_outcome(&[call], Some("length")),
            (ProbeVerdict::Verified, PROBE_VERIFIED_REASON.into())
        );
        assert_eq!(
            judge_probe_outcome(&[], Some("stop")),
            (
                ProbeVerdict::Blocked,
                "The model answered without calling the tool.".into()
            )
        );
        assert_eq!(
            judge_probe_outcome(&[], Some("MAX_TOKENS")),
            (ProbeVerdict::Blocked, PROBE_OUTPUT_LIMIT_REASON.into())
        );
    }

    #[tokio::test]
    async fn a_malformed_or_undeclared_tool_call_blocks_the_model() {
        let (malformed, _) = probe_against(
            StatusCode::OK,
            SSE,
            &tool_call_stream("ping", "{oops"),
            Duration::ZERO,
            Duration::from_secs(5),
        )
        .await;
        assert_eq!(malformed.verdict, ProbeVerdict::Blocked);
        assert_eq!(malformed.reason, "The model sent a malformed tool call.");

        let (undeclared, _) = probe_against(
            StatusCode::OK,
            SSE,
            &tool_call_stream("read_file", "{}"),
            Duration::ZERO,
            Duration::from_secs(5),
        )
        .await;
        assert_eq!(undeclared.verdict, ProbeVerdict::Blocked);
        assert_eq!(
            undeclared.reason,
            "The model called a tool that was not offered."
        );
    }

    #[test]
    fn more_than_one_tool_call_is_not_a_verified_probe() {
        let call = |id: &str| simpleafy_agent::ToolCall {
            id: id.into(),
            name: PROBE_TOOL.into(),
            arguments: "{}".into(),
            thought_signature: None,
        };
        let (verdict, reason) = judge_probe_calls(&[call("a"), call("b")]);
        assert_eq!(verdict, ProbeVerdict::Blocked);
        assert!(reason.contains("more than one"));
    }

    #[tokio::test]
    async fn a_provider_that_refuses_the_request_blocks_without_echoing_the_credential() {
        let body =
            format!("{{\"error\":{{\"message\":\"Incorrect API key provided: {SECRET}\"}}}}");
        let (probe, _) = probe_against(
            StatusCode::BAD_REQUEST,
            JSON,
            &body,
            Duration::ZERO,
            Duration::from_secs(5),
        )
        .await;

        assert_eq!(probe.verdict, ProbeVerdict::Blocked);
        assert_eq!(
            probe.reason,
            "The provider answered the probe with HTTP 400."
        );
        assert!(!probe.reason.contains(SECRET));
    }

    #[tokio::test]
    async fn a_failing_or_unwelcoming_provider_is_an_error_without_the_credential() {
        let body =
            format!("{{\"error\":{{\"message\":\"Incorrect API key provided: {SECRET}\"}}}}");
        for (status, expected) in [
            (
                StatusCode::UNAUTHORIZED,
                "[auth] The provider rejected the credential with HTTP 401.",
            ),
            (
                StatusCode::FORBIDDEN,
                "[auth] The provider rejected the credential with HTTP 403.",
            ),
            (
                StatusCode::NOT_FOUND,
                "[provider] The provider answered the probe with HTTP 404.",
            ),
            (
                StatusCode::TOO_MANY_REQUESTS,
                "[provider] The provider answered the probe with HTTP 429.",
            ),
            (
                StatusCode::BAD_GATEWAY,
                "[provider] The provider answered the probe with HTTP 502.",
            ),
        ] {
            let (probe, _) =
                try_probe_against(status, JSON, &body, Duration::ZERO, Duration::from_secs(5))
                    .await;
            let message = probe_failure_message(&probe.expect_err("no verdict"));
            assert_eq!(message, expected);
            assert!(!message.contains(SECRET));
        }
    }

    #[tokio::test]
    async fn a_silent_provider_times_out_without_a_verdict() {
        let silence = crate::test_wait::CHILD_PATIENCE;
        let started = std::time::Instant::now();
        let (probe, _) = try_probe_against(
            StatusCode::OK,
            SSE,
            &tool_call_stream("ping", "{}"),
            silence,
            Duration::from_millis(300),
        )
        .await;

        assert_eq!(probe.unwrap_err(), simpleafy_agent::AgentError::Timeout);
        assert!(started.elapsed() < silence);
    }

    #[test]
    fn an_unreachable_provider_gets_a_plain_reason() {
        let reason = probe_error_reason(&simpleafy_agent::AgentError::Transport(format!(
            "connection refused for {SECRET}"
        )));
        assert_eq!(reason, "The provider could not be reached.");
        assert_eq!(
            probe_error_reason(&simpleafy_agent::AgentError::Decode("bad".into())),
            "The provider sent a response the assistant could not read."
        );
    }

    #[test]
    fn opencode_turning_a_request_away_is_a_failed_check_not_a_verdict() {
        use simpleafy_agent::AgentError;
        let resolved = |base_url: &str| simpleafy_agent::Resolved {
            provider_id: "opencode".into(),
            model_id: "deepseek-v4.1-flash".into(),
            credential: SECRET.into(),
            auth: Some(SECRET.into()),
            wire: simpleafy_agent::Wire::OpenAiChat {
                base_url: base_url.into(),
                reasoning_content: true,
            },
            caps: simpleafy_agent::ModelCaps::default(),
        };
        let go = resolved("https://opencode.ai/zen/go/v1");
        let missing_session = AgentError::provider(400, "Request is missing x-opencode-session");
        assert_eq!(
            model_verdict_reason(&go, missing_session.clone()),
            Err(missing_session.clone())
        );

        let other = resolved("https://llm.example.com/v1");
        let reason = model_verdict_reason(&other, missing_session).unwrap();
        assert_eq!(reason, "The provider answered the probe with HTTP 400.");
        assert!(is_bad_request_probe_reason(&reason));

        let reason = model_verdict_reason(&go, AgentError::provider(422, "no tools")).unwrap();
        assert_eq!(reason, "The provider answered the probe with HTTP 422.");
        assert!(!is_bad_request_probe_reason(&reason));
    }

    #[test]
    fn only_answers_that_say_something_about_the_model_become_verdicts() {
        use simpleafy_agent::AgentError;
        let unresolved = [
            AgentError::Timeout,
            AgentError::Transport("refused".into()),
            AgentError::Decode("<html>".into()),
            AgentError::NotConfigured("no key".into()),
            AgentError::Cancelled,
            AgentError::provider(401, "no"),
            AgentError::provider(403, "no"),
            AgentError::provider(404, "no"),
            AgentError::provider(408, "no"),
            AgentError::provider(429, "slow down"),
            AgentError::provider(500, "boom"),
            AgentError::provider(503, "loading"),
            AgentError::provider(529, "overloaded"),
        ];
        for error in unresolved {
            assert!(probe_error_is_transient(&error), "{error:?}");
            assert_eq!(blocking_probe_reason(error.clone()), Err(error.clone()));
            assert!(
                is_transient_probe_reason(&probe_error_reason(&error)),
                "{error:?}"
            );
        }
        for status in [400, 405, 409, 413, 422] {
            let error = AgentError::provider(status, "no tools");
            assert!(!probe_error_is_transient(&error), "{status}");
            let reason = blocking_probe_reason(error).unwrap();
            assert_eq!(
                reason,
                format!("The provider answered the probe with HTTP {status}.")
            );
            assert!(!is_transient_probe_reason(&reason), "{status}");
        }
    }

    #[test]
    fn a_stored_verdict_about_the_model_is_never_taken_for_a_failed_attempt() {
        let call = |name: &str, arguments: &str| simpleafy_agent::ToolCall {
            id: "call_1".into(),
            name: name.into(),
            arguments: arguments.into(),
            thought_signature: None,
        };
        let mut reasons = vec![
            PROBE_VERIFIED_REASON.to_string(),
            PROBE_OUTPUT_LIMIT_REASON.to_string(),
            PROBE_REPLAY_REASON.to_string(),
            judge_probe_calls(&[]).1,
            judge_probe_calls(&[call("read_file", "{}")]).1,
            judge_probe_calls(&[call(PROBE_TOOL, "{oops")]).1,
            judge_probe_calls(&[call(PROBE_TOOL, "{}"), call(PROBE_TOOL, "{}")]).1,
        ];
        reasons.push("The provider answered the probe with HTTP 400.".into());
        reasons.push("The provider answered the probe with HTTP nonsense.".into());
        for reason in reasons {
            assert!(!is_transient_probe_reason(&reason), "{reason}");
        }
        for reason in [
            "The provider rejected the credential with HTTP 401.",
            "The provider answered the probe with HTTP 404.",
            "The provider answered the probe with HTTP 429.",
            "The provider answered the probe with HTTP 503.",
        ] {
            assert!(is_transient_probe_reason(reason), "{reason}");
        }
    }

    fn resolved_for(provider_id: &str, base_url: &str) -> simpleafy_agent::Resolved {
        simpleafy_agent::Resolved {
            provider_id: provider_id.into(),
            model_id: "probe-model".into(),
            credential: SECRET.into(),
            auth: Some(SECRET.into()),
            wire: simpleafy_agent::Wire::OpenAiChat {
                base_url: base_url.into(),
                reasoning_content: false,
            },
            caps: simpleafy_agent::ModelCaps::default(),
        }
    }

    #[test]
    fn local_and_custom_servers_get_a_longer_probe_window_than_hosted_catalog_ones() {
        assert_eq!(
            probe_timeout(&resolved_for("openai", "https://api.openai.com/v1")),
            Duration::from_secs(30)
        );
        for (provider, base_url) in [
            ("lemonade", "http://localhost:13305/v1"),
            ("lab", "https://gateway.example.com/v1"),
            ("groq", "http://127.0.0.1:9000/v1"),
        ] {
            assert_eq!(
                probe_timeout(&resolved_for(provider, base_url)),
                Duration::from_secs(120),
                "{provider}"
            );
        }
        let request = probe_request(SELF_HOSTED_PROBE_TIMEOUT);
        assert_eq!(request.timeout_ms, Some(120_000));
        assert_eq!(request.idle_timeout_ms, Some(120_000));
    }

    #[tokio::test]
    async fn a_custom_provider_does_not_pay_for_a_reasoning_replay_it_never_gets() {
        let (mut resolved, seen, server) =
            serve(StatusCode::OK, SSE, &reasoned_ping_stream(), Duration::ZERO).await;
        let simpleafy_agent::Wire::OpenAiChat { base_url, .. } = resolved.wire.clone() else {
            unreachable!("the fixture serves a chat wire");
        };
        resolved.wire = simpleafy_agent::Wire::OpenAiChat {
            base_url,
            reasoning_content: true,
        };
        assert!(!simpleafy_agent::replays_reasoning(&resolved));
        let client = simpleafy_agent::build_client().unwrap();

        let probe = probe_model(&client, &resolved, Duration::from_secs(5))
            .await
            .unwrap();
        server.abort();

        assert_eq!(probe.verdict, ProbeVerdict::Verified, "{}", probe.reason);
        assert_eq!(seen.lock().unwrap().len(), 1);
    }

    fn sends_effort(resolved: &mut simpleafy_agent::Resolved, on: bool) {
        simpleafy_agent::apply_custom_effort(
            resolved,
            &[simpleafy_agent::CustomProvider {
                id: resolved.provider_id.clone(),
                reasoning_effort: on,
                ..Default::default()
            }],
        );
    }

    #[tokio::test]
    async fn a_custom_provider_that_sends_effort_is_probed_with_it() {
        let (mut resolved, seen, server) = serve(
            StatusCode::OK,
            SSE,
            &tool_call_stream(PROBE_TOOL, "{}"),
            Duration::ZERO,
        )
        .await;
        sends_effort(&mut resolved, true);
        let client = simpleafy_agent::build_client().unwrap();

        let probe = probe_model(&client, &resolved, Duration::from_secs(5))
            .await
            .unwrap();
        server.abort();

        assert_eq!(probe.verdict, ProbeVerdict::Verified, "{}", probe.reason);
        let requests = seen.lock().unwrap().clone();
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0]["reasoning_effort"], "low");
    }

    #[tokio::test]
    async fn a_server_that_turns_down_reasoning_effort_is_named_as_the_cause() {
        let seen: SeenRequests = Arc::default();
        let recorder = seen.clone();
        let accepted = tool_call_stream(PROBE_TOOL, "{}");
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let app = Router::new().route(
            "/v1/chat/completions",
            post(move |Json(request): Json<serde_json::Value>| {
                let turned_down = request.get("reasoning_effort").is_some();
                recorder.lock().unwrap().push(request);
                let reply = if turned_down {
                    (
                        StatusCode::BAD_REQUEST,
                        [(header::CONTENT_TYPE, "application/json")],
                        r#"{"error":{"message":"Unsupported parameter: reasoning_effort"}}"#
                            .to_string(),
                    )
                } else {
                    (
                        StatusCode::OK,
                        [(header::CONTENT_TYPE, SSE)],
                        accepted.clone(),
                    )
                };
                async move { reply }
            }),
        );
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let mut resolved = simpleafy_agent::Resolved {
            provider_id: "gateway".into(),
            model_id: "probe-model".into(),
            credential: SECRET.into(),
            auth: Some(SECRET.into()),
            wire: simpleafy_agent::Wire::OpenAiChat {
                base_url: format!("http://{address}/v1"),
                reasoning_content: false,
            },
            caps: simpleafy_agent::ModelCaps::default(),
        };
        let client = simpleafy_agent::build_client().unwrap();

        sends_effort(&mut resolved, true);
        let probe = probe_model(&client, &resolved, Duration::from_secs(5))
            .await
            .unwrap();
        assert_eq!(
            (probe.verdict, probe.reason.as_str()),
            (ProbeVerdict::Blocked, PROBE_EFFORT_REASON)
        );
        {
            let requests = seen.lock().unwrap();
            assert_eq!(requests.len(), 2);
            assert_eq!(requests[0]["reasoning_effort"], "low");
            assert!(requests[1].get("reasoning_effort").is_none());
        }

        sends_effort(&mut resolved, false);
        let probe = probe_model(&client, &resolved, Duration::from_secs(5))
            .await
            .unwrap();
        server.abort();
        assert_eq!(probe.verdict, ProbeVerdict::Verified, "{}", probe.reason);
        assert_eq!(seen.lock().unwrap().len(), 3);
    }

    fn with_data_dir<T>(body: impl std::future::Future<Output = T>) -> T {
        let _env_guard = crate::paths::data_dir_env_lock();
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("SIMPLEAFY_DATA_DIR", dir.path());
        let _guard = DataDirGuard;
        crate::config::write_config(&AppConfig::default()).unwrap();
        tauri::async_runtime::block_on(body)
    }

    fn stored_probes() -> BTreeMap<String, ModelProbe> {
        crate::config::read_config().unwrap().ai_model_probes
    }

    #[test]
    fn a_refused_connection_is_an_error_and_stores_no_verdict() {
        let (result, stored) = with_data_dir(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            drop(listener);
            let resolved = resolved_for("lemonade", &format!("http://{address}/v1"));
            let client = simpleafy_agent::build_client().unwrap();
            let result = probe_and_record(&client, &resolved, Duration::from_secs(5)).await;
            (result, stored_probes())
        });

        assert_eq!(
            result.unwrap_err(),
            "[transport] The provider could not be reached."
        );
        assert!(stored.is_empty());
    }

    #[test]
    fn a_timed_out_probe_is_an_error_and_stores_no_verdict() {
        let (result, stored) = with_data_dir(async {
            let (resolved, _, server) = serve(
                StatusCode::OK,
                SSE,
                &tool_call_stream("ping", "{}"),
                crate::test_wait::CHILD_PATIENCE,
            )
            .await;
            let client = simpleafy_agent::build_client().unwrap();
            let result = probe_and_record(&client, &resolved, Duration::from_millis(300)).await;
            server.abort();
            (result, stored_probes())
        });

        assert_eq!(
            result.unwrap_err(),
            "[timeout] The model did not answer before the probe timed out."
        );
        assert!(stored.is_empty());
    }

    #[test]
    fn a_model_that_answers_without_the_tool_is_blocked_and_the_verdict_is_stored() {
        let body = "data: {\"choices\":[{\"delta\":{\"content\":\"pong\"}}]}\n\ndata: [DONE]\n\n";
        let (result, stored) = with_data_dir(async {
            let (resolved, _, server) = serve(StatusCode::OK, SSE, body, Duration::ZERO).await;
            let client = simpleafy_agent::build_client().unwrap();
            let result = probe_and_record(&client, &resolved, Duration::from_secs(5)).await;
            server.abort();
            (result, stored_probes())
        });

        let probe = result.unwrap();
        assert_eq!(probe.verdict, ProbeVerdict::Blocked);
        assert_eq!(probe.reason, "The model answered without calling the tool.");
        assert_eq!(stored.len(), 1);
        assert_eq!(
            stored[&crate::config::model_probe_key("gateway", "probe-model")],
            probe
        );
    }

    struct DataDirGuard;

    impl Drop for DataDirGuard {
        fn drop(&mut self) {
            std::env::remove_var("SIMPLEAFY_DATA_DIR");
        }
    }

    #[test]
    fn the_run_path_refuses_a_catalog_blocked_model_before_any_request() {
        let _env_guard = crate::paths::data_dir_env_lock();
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("SIMPLEAFY_DATA_DIR", dir.path());
        let _guard = DataDirGuard;
        crate::config::write_config(&AppConfig {
            ai_provider: "google".into(),
            ai_model: "gemini-3-flash-preview".into(),
            ai_keys: HashMap::from([
                ("google".to_string(), "AIza-test".to_string()),
                ("openai".to_string(), "sk-test".to_string()),
            ]),
            ..AppConfig::default()
        })
        .unwrap();

        let refusal = resolve_for_run(None, true).unwrap_err();
        assert_eq!(
            refusal,
            "This model is blocked for the assistant: This preview model's thinking output breaks the assistant loop."
        );
        assert_eq!(resolve_for_run(None, false).unwrap_err(), refusal);
        assert!(resolve_for(None).is_ok());

        let allowed = resolve_for_run(
            Some(ProviderOverride {
                provider_id: "openai".into(),
                model_id: "gpt-4o".into(),
            }),
            true,
        )
        .unwrap();
        assert_eq!(allowed.model_id, "gpt-4o");
    }

    #[test]
    fn a_chat_only_model_runs_without_tools_and_is_refused_with_them() {
        let _env_guard = crate::paths::data_dir_env_lock();
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("SIMPLEAFY_DATA_DIR", dir.path());
        let _guard = DataDirGuard;
        crate::config::write_config(&AppConfig {
            ai_provider: "openai".into(),
            ai_model: "gpt-image-2".into(),
            ai_keys: HashMap::from([("openai".to_string(), "sk-test".to_string())]),
            ..AppConfig::default()
        })
        .unwrap();
        let chat_only = || {
            Some(ProviderOverride {
                provider_id: "openai".into(),
                model_id: "gpt-image-2".into(),
            })
        };

        let resolved = resolve_for_run(chat_only(), false).unwrap();
        assert_eq!(resolved.model_id, "gpt-image-2");
        assert_eq!(
            resolve_for_run(None, false).unwrap().model_id,
            "gpt-image-2"
        );
        assert_eq!(
            resolve_for_run(chat_only(), true).unwrap_err(),
            crate::ai_model_registry::NO_TOOLS_RUN_REFUSAL
        );
    }
}
