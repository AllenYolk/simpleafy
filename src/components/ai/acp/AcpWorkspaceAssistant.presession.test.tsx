import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render as renderWithoutProviders, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const { restore } = await vi.hoisted(async () => {
  vi.resetModules();
  const { initTestI18n, installUiDom } = await import("./tests/ui-fixtures");
  await initTestI18n();
  return installUiDom();
});

vi.mock("@/lib/acp", async (original) => ({
  ...(await original<typeof import("@/lib/acp")>()),
  acpCatalog: vi.fn(),
  acpSessions: vi.fn(),
  acpSnapshot: vi.fn(),
  acpEvents: vi.fn(),
  acpStart: vi.fn(),
  acpDisconnect: vi.fn(),
  acpSetModel: vi.fn(),
  acpSetMode: vi.fn(),
  acpSetConfigOption: vi.fn(),
  acpPrompt: vi.fn(),
  acpAgentPreferences: vi.fn(),
  onAcpEvent: vi.fn(),
  onAcpResync: vi.fn(),
  onAcpSession: vi.fn(async () => () => {}),
  onAcpBufferRequest: vi.fn(async () => () => {}),
}));
vi.mock("@/lib/skills", async (original) => ({
  ...(await original<typeof import("@/lib/skills")>()),
  useSkills: () => ({ data: [], isPending: false, isFetching: false }),
}));
vi.mock("@/lib/tauri", async (original) => ({
  ...(await original<typeof import("@/lib/tauri")>()),
  gitIsInitialized: vi.fn(async () => false),
}));
vi.mock("@/lib/external-file-changes", async (original) => ({
  ...(await original<typeof import("@/lib/external-file-changes")>()),
  flushOpenFilesToDisk: vi.fn(async () => {}),
}));

import {
  acpAgentPreferences,
  acpCatalog,
  acpDisconnect,
  acpEvents,
  acpPrompt,
  acpSessions,
  acpSetConfigOption,
  acpSetMode,
  acpSetModel,
  acpStart,
  onAcpEvent,
  onAcpResync,
  type AcpAgentRuntimeInfo,
  type AcpAgentStatus,
  type AcpSession,
} from "@/lib/acp";
import enAi from "@/i18n/locales/en/ai.json" with { type: "json" };
import { useAcpSessionsStore } from "@/store/acp-sessions";
import { useComposerDrafts } from "@/store/composer-drafts";
import { AcpWorkspaceAssistant } from "./AcpWorkspaceAssistant";
import {
  agent,
  choice,
  chooseOption,
  claudeOptions,
  codexOptions,
  deferred,
  selectOption,
  session,
} from "./tests/ui-fixtures";

function render(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithoutProviders(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

function runtimeWithModels(models: { modelId: string; name: string }[] | null): AcpAgentRuntimeInfo {
  return {
    protocol: 1,
    protocolLabel: "ACP v1",
    providers: false,
    providersSupported: [],
    steering: false,
    sessionList: false,
    sessionFork: false,
    sessionDelete: false,
    logout: false,
    authMethods: [],
    checkedAt: 1,
    models,
  };
}

function typeMessage(input: HTMLElement, value: string) {
  fireEvent.focusIn(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.keyUp(input, { key: "a" });
}

async function openModelPicker(ui: ReturnType<typeof render>): Promise<HTMLElement> {
  fireEvent.click(ui.getByTestId("acp-model-picker"));
  return await waitFor(() => {
    const listbox = document.querySelector<HTMLElement>('[role="listbox"][aria-label="Agent model"]');
    if (!listbox) throw new Error("The model picker did not open.");
    return listbox;
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  useAcpSessionsStore.setState({
    catalog: [],
    catalogStatus: "idle",
    catalogError: null,
    sessions: {},
    events: {},
    permissions: {},
    elicitations: {},
    activeByProject: {},
    composers: {},
    queues: {},
    errors: {},
    sessionErrors: {},
    starting: {},
    pendingSessionControls: {},
  });
  useComposerDrafts.setState({ drafts: {} });
  vi.mocked(acpSessions).mockResolvedValue([]);
  vi.mocked(acpEvents).mockResolvedValue({ events: [], hasMore: false });
  vi.mocked(acpDisconnect).mockResolvedValue();
  vi.mocked(acpAgentPreferences).mockResolvedValue({ effort: null, mode: null, model: null, provider: null });
  vi.mocked(onAcpEvent).mockResolvedValue(() => {});
  vi.mocked(onAcpResync).mockResolvedValue(() => {});
});

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

afterAll(restore);

describe("ACP start screen pre-session model & controls", () => {
  it("connects for Full access confirmation before sending anything and keeps the draft", async () => {
    vi.mocked(acpCatalog).mockResolvedValue([agent("codex")]);
    const live = session("live", {
      agentId: "codex",
      controls: { models: [], modelId: "gpt-5.5", modelConfigId: "model", options: codexOptions() },
    });
    vi.mocked(acpSessions).mockResolvedValue([{ ...live, id: "past", status: "disconnected" }]);
    vi.mocked(acpStart).mockResolvedValue({ session: live, permissions: [] });
    vi.mocked(acpSetMode).mockResolvedValue({
      session: { ...live, controls: { ...live.controls, options: codexOptions("agent-full-access") } },
      permissions: [],
    });
    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);
    const trigger = await ui.findByTestId("acp-mode-picker");
    expect(acpAgentPreferences).toHaveBeenCalledWith("codex", "paper");
    typeMessage(ui.getByLabelText(enAi.acp.composerAriaLabel), "Check citations");
    await chooseOption(trigger, "Full access");
    await waitFor(() => expect(acpSetMode).toHaveBeenCalledExactlyOnceWith("paper", "live", "agent-full-access"));
    await waitFor(() => expect(ui.getByTestId("acp-mode-picker")).toHaveTextContent("Full access"));
    expect(ui.getByLabelText(enAi.acp.composerAriaLabel)).toHaveValue("Check citations");
    expect(acpPrompt).not.toHaveBeenCalled();
  });

  it("shows a loading state while the agent catalog is pending, then reveals pre-session model controls", async () => {
    const pendingCatalog = deferred<AcpAgentStatus[]>();
    vi.mocked(acpCatalog).mockReturnValueOnce(pendingCatalog.promise);

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    expect(await ui.findByTestId("acp-catalog-loading")).toHaveTextContent(enAi.shell.loadingAgents);
    expect(ui.queryByTestId("acp-model-picker")).toBeNull();
    expect(ui.queryByTestId("acp-model-label")).toBeNull();
    typeMessage(ui.getByLabelText(enAi.acp.composerAriaLabel), "Draft while loading");
    expect(ui.getByRole("button", { name: enAi.acp.send })).toBeDisabled();

    await act(async () => {
      pendingCatalog.resolve([
        agent("fixture", {
          runtime: runtimeWithModels([
            { modelId: "first", name: "First model" },
            { modelId: "chosen", name: "Chosen model" },
          ]),
        }),
      ]);
    });

    await waitFor(() => expect(ui.queryByTestId("acp-catalog-loading")).toBeNull());
    expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("First model");
    expect(ui.getByRole("button", { name: enAi.acp.send })).toBeEnabled();
    expect(acpStart).not.toHaveBeenCalled();
  });

  it("shows a catalog error with a retry action and recovers without rendering a broken model picker", async () => {
    vi.mocked(acpCatalog)
      .mockRejectedValueOnce(new Error("Catalog service unreachable."))
      .mockResolvedValueOnce([
        agent("fixture", {
          runtime: runtimeWithModels([
            { modelId: "first", name: "First model" },
            { modelId: "chosen", name: "Chosen model" },
          ]),
        }),
      ]);

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    expect(await ui.findByRole("alert")).toHaveTextContent("Catalog service unreachable.");
    expect(ui.queryByTestId("acp-model-picker")).toBeNull();
    expect(ui.queryByTestId("acp-model-label")).toBeNull();

    fireEvent.click(ui.getByTestId("acp-catalog-retry"));

    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("First model"));
    expect(ui.queryByRole("alert")).toBeNull();
  });

  it("shows a managed model label when the agent reports no selectable models and still sends the first message", async () => {
    vi.mocked(acpCatalog).mockResolvedValue([
      agent("managed", {
        definition: { ...agent().definition, id: "managed", name: "Managed CLI" },
        runtime: runtimeWithModels([]),
      }),
    ]);
    const started = session("new", {
      agentId: "managed",
      controls: { models: [], modelId: null, modelConfigId: null, options: [] },
    });
    vi.mocked(acpStart).mockResolvedValue({ session: started, permissions: [] });
    vi.mocked(acpPrompt).mockResolvedValue({ session: { ...started, status: "running", lastSequence: 1 }, permissions: [] });

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    await waitFor(() => expect(ui.getByTestId("acp-model-label")).toHaveTextContent(enAi.acp.modelManaged));
    expect(ui.queryByTestId("acp-model-picker")).toBeNull();
    expect(ui.queryByTestId("acp-connect-agent")).toBeNull();

    const composer = ui.getByLabelText(enAi.acp.composerAriaLabel);
    typeMessage(composer, "Review the abstract");
    fireEvent.click(ui.getByRole("button", { name: enAi.acp.send }));

    await waitFor(() => expect(acpStart).toHaveBeenCalledExactlyOnceWith("paper", "managed"));
    await waitFor(() => expect(acpPrompt).toHaveBeenCalledExactlyOnceWith("paper", "new", {
      text: "Review the abstract",
      images: [],
      files: [],
      selections: [],
      skillId: null,
    }));
    expect(acpSetModel).not.toHaveBeenCalled();
    expect(acpSetConfigOption).not.toHaveBeenCalled();
  });

  it("offers an optional Connect action when an agent has never reported models and carries the draft across connect", async () => {
    vi.mocked(acpCatalog).mockResolvedValue([agent("fixture", { runtime: null })]);
    const started = session("live-1");
    vi.mocked(acpStart).mockResolvedValue({ session: started, permissions: [] });

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    await waitFor(() => expect(ui.getByTestId("acp-model-label")).toHaveTextContent(enAi.acp.modelManaged));
    const composer = ui.getByLabelText(enAi.acp.composerAriaLabel);
    expect(ui.getByTestId("acp-empty-state")).toHaveTextContent(enAi.acp.preSessionConnectHint);
    typeMessage(composer, "Draft before connect");

    fireEvent.click(ui.getByTestId("acp-connect-agent"));

    await waitFor(() => expect(acpStart).toHaveBeenCalledExactlyOnceWith("paper", "fixture"));
    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("First model"));
    expect(ui.queryByTestId("acp-empty-state")).toBeNull();
    expect(ui.getByLabelText(enAi.acp.composerAriaLabel)).toHaveValue("Draft before connect");
  });

  it("falls back to a static label when all saved models for the agent are blocked", async () => {
    vi.mocked(acpCatalog).mockResolvedValue([agent("fixture", { runtime: null })]);
    vi.mocked(acpSessions).mockResolvedValue([
      session("old", {
        status: "disconnected",
        controls: {
          models: [],
          modelId: "locked",
          modelConfigId: "model",
          options: [selectOption("model", "Model", "model", "locked", [choice("locked", "Locked Model", { blocked: true })])],
        },
      }),
    ]);

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    await waitFor(() => expect(ui.getByTestId("acp-model-label")).toHaveTextContent("Locked Model"));
    expect(ui.queryByTestId("acp-model-picker")).toBeNull();
  });

  it("lets the user pick a model before the first message and applies it before sending the prompt", async () => {
    vi.mocked(acpCatalog).mockResolvedValue([
      agent("fixture", {
        runtime: runtimeWithModels([
          { modelId: "first", name: "First model" },
          { modelId: "chosen", name: "Chosen model" },
        ]),
      }),
    ]);
    const callOrder: string[] = [];
    const started = session("new");
    vi.mocked(acpStart).mockImplementation(async () => {
      callOrder.push("start");
      return { session: started, permissions: [] };
    });
    vi.mocked(acpSetModel).mockImplementation(async (_project, id, modelId) => {
      callOrder.push(`setModel:${modelId}`);
      return { session: { ...started, id, controls: { ...started.controls, modelId }, lastSequence: 1 }, permissions: [] };
    });
    vi.mocked(acpPrompt).mockImplementation(async (_project, id, input) => {
      callOrder.push(`prompt:${input.text}`);
      return { session: { ...started, id, status: "running", lastSequence: 2 }, permissions: [] };
    });

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("First model"));
    const listbox = await openModelPicker(ui);
    fireEvent.click(within(listbox).getByRole("option", { name: "Chosen model" }));
    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("Chosen model"));
    expect(acpStart).not.toHaveBeenCalled();

    typeMessage(ui.getByLabelText(enAi.acp.composerAriaLabel), "Check the proofs");
    fireEvent.click(ui.getByRole("button", { name: enAi.acp.send }));

    await waitFor(() => expect(acpPrompt).toHaveBeenCalledOnce());
    expect(callOrder).toEqual(["start", "setModel:chosen", "prompt:Check the proofs"]);
    expect(acpSetModel).toHaveBeenCalledExactlyOnceWith("paper", "new", "chosen");
  });

  it("lets the user configure model, model options, effort, and mode before the first message and sends them in order", async () => {
    vi.mocked(acpCatalog).mockResolvedValue([
      agent("claude", {
        definition: { ...agent().definition, id: "claude", name: "Claude Code" },
        runtime: runtimeWithModels([
          { modelId: "default", name: "Default (recommended)" },
          { modelId: "opus", name: "Opus" },
        ]),
      }),
    ]);
    const savedClaude: AcpSession = session("prev-claude", {
      agentId: "claude",
      status: "disconnected",
      controls: { models: [], modelId: "default", modelConfigId: "model", options: claudeOptions() },
    });
    vi.mocked(acpSessions).mockResolvedValue([savedClaude]);

    const callOrder: string[] = [];
    const liveSession: AcpSession = session("live-claude", {
      agentId: "claude",
      status: "ready",
      controls: { models: [], modelId: "default", modelConfigId: "model", options: claudeOptions() },
    });
    vi.mocked(acpStart).mockImplementation(async () => {
      callOrder.push("start");
      return { session: liveSession, permissions: [] };
    });
    vi.mocked(acpSetConfigOption).mockImplementation(async (_project, _id, configId, value) => {
      callOrder.push(`config:${configId}=${typeof value === "string" ? value : value.value}`);
      return { session: { ...liveSession, lastSequence: callOrder.length }, permissions: [] };
    });
    vi.mocked(acpPrompt).mockImplementation(async (_project, _id, input) => {
      callOrder.push(`prompt:${input.text}`);
      return { session: { ...liveSession, status: "running", lastSequence: 20 }, permissions: [] };
    });

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("Default (recommended)"));
    const listbox = await openModelPicker(ui);
    fireEvent.click(within(listbox).getByRole("option", { name: "Opus" }));
    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("Opus"));

    await openModelPicker(ui);
    fireEvent.click(ui.getByRole("switch", { name: "Fast" }));

    await chooseOption(ui.getByTestId("acp-effort-picker"), "High");
    await chooseOption(ui.getByTestId("acp-mode-picker"), "Plan");

    expect(acpStart).not.toHaveBeenCalled();
    expect(acpSetConfigOption).not.toHaveBeenCalled();

    typeMessage(ui.getByLabelText(enAi.acp.composerAriaLabel), "Polish section 2");
    fireEvent.click(ui.getByRole("button", { name: enAi.acp.send }));

    await waitFor(() => expect(acpPrompt).toHaveBeenCalledOnce());
    expect(callOrder).toEqual([
      "start",
      "config:model=opus",
      "config:mode=plan",
      "config:fast=true",
      "config:effort=high",
      "prompt:Polish section 2",
    ]);
  });

  it("isolates pre-selected model and controls when switching agents before the first message", async () => {
    const claudeAgent = agent("claude", {
      definition: { ...agent().definition, id: "claude", name: "Claude Code" },
      runtime: runtimeWithModels([
        { modelId: "default", name: "Default (recommended)" },
        { modelId: "opus", name: "Opus" },
      ]),
    });
    const codexAgent = agent("codex", {
      definition: { ...agent().definition, id: "codex", name: "Codex" },
      runtime: runtimeWithModels([
        { modelId: "gpt-5.5", name: "GPT-5.5" },
        { modelId: "gpt-5.5-mini", name: "GPT-5.5 mini" },
      ]),
    });
    const managedAgent = agent("managed", {
      definition: { ...agent().definition, id: "managed", name: "Managed CLI" },
      runtime: runtimeWithModels([]),
    });
    vi.mocked(acpCatalog).mockResolvedValue([claudeAgent, codexAgent, managedAgent]);
    vi.mocked(acpSessions).mockResolvedValue([
      session("prev-claude", {
        agentId: "claude",
        status: "disconnected",
        controls: { models: [], modelId: "default", modelConfigId: "model", options: claudeOptions() },
      }),
      session("prev-codex", {
        agentId: "codex",
        status: "disconnected",
        controls: { models: [], modelId: "gpt-5.5", modelConfigId: "model", options: codexOptions() },
      }),
    ]);

    const codexLive = session("live-codex", {
      agentId: "codex",
      status: "ready",
      controls: { models: [], modelId: "gpt-5.5", modelConfigId: "model", options: codexOptions() },
    });
    vi.mocked(acpStart).mockResolvedValue({ session: codexLive, permissions: [] });
    vi.mocked(acpPrompt).mockResolvedValue({ session: { ...codexLive, status: "running", lastSequence: 1 }, permissions: [] });

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("Default (recommended)"));
    const listbox = await openModelPicker(ui);
    fireEvent.click(within(listbox).getByRole("option", { name: "Opus" }));
    await chooseOption(ui.getByTestId("acp-effort-picker"), "High");
    expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("Opus");
    expect(ui.getByTestId("acp-effort-picker")).toHaveTextContent("High");

    // Switch to Managed CLI (no model list): picker disappears and managed label shows
    fireEvent.click(ui.getByTestId("agent-picker-managed"));
    await waitFor(() => expect(ui.getByTestId("acp-model-label")).toHaveTextContent(enAi.acp.modelManaged));
    expect(ui.queryByTestId("acp-model-picker")).toBeNull();
    expect(ui.queryByTestId("acp-effort-picker")).toBeNull();

    // Switch back to Claude: Claude's pre-selected model & effort are preserved
    fireEvent.click(ui.getByTestId("agent-picker-claude"));
    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("Opus"));
    expect(ui.getByTestId("acp-effort-picker")).toHaveTextContent("High");

    // Switch to Codex: shows Codex's own defaults and does not leak Claude's Opus or High effort
    fireEvent.click(ui.getByTestId("agent-picker-codex"));
    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("GPT-5.5"));
    expect(ui.getByTestId("acp-effort-picker")).toHaveTextContent("Medium");

    typeMessage(ui.getByLabelText(enAi.acp.composerAriaLabel), "Check bibliography");
    fireEvent.click(ui.getByRole("button", { name: enAi.acp.send }));

    await waitFor(() => expect(acpStart).toHaveBeenCalledExactlyOnceWith("paper", "codex"));
    await waitFor(() => expect(acpPrompt).toHaveBeenCalledOnce());
    expect(acpSetConfigOption).not.toHaveBeenCalled();
    expect(acpSetModel).not.toHaveBeenCalled();
  });

  it("pre-selects the remembered model from agent preferences before the first message", async () => {
    vi.mocked(acpCatalog).mockResolvedValue([
      agent("fixture", {
        runtime: runtimeWithModels([
          { modelId: "first", name: "First model" },
          { modelId: "chosen", name: "Chosen model" },
        ]),
      }),
    ]);
    vi.mocked(acpAgentPreferences).mockResolvedValue({
      effort: null,
      mode: null,
      model: { value: "chosen", name: "Chosen model" },
      provider: null,
    });

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("Chosen model"));
    expect(acpStart).not.toHaveBeenCalled();
  });

  it("restores the first message draft and blocks sending when applying the pre-selected model fails", async () => {
    vi.mocked(acpCatalog).mockResolvedValue([
      agent("fixture", {
        runtime: runtimeWithModels([
          { modelId: "first", name: "First model" },
          { modelId: "chosen", name: "Chosen model" },
        ]),
      }),
    ]);
    vi.mocked(acpStart).mockResolvedValue({ session: session("new"), permissions: [] });
    vi.mocked(acpSetModel).mockRejectedValue(new Error("Chosen model is temporarily unavailable."));

    const ui = render(<AcpWorkspaceAssistant projectId="paper" />);

    await waitFor(() => expect(ui.getByTestId("acp-model-picker")).toHaveTextContent("First model"));
    const listbox = await openModelPicker(ui);
    fireEvent.click(within(listbox).getByRole("option", { name: "Chosen model" }));

    typeMessage(ui.getByLabelText(enAi.acp.composerAriaLabel), "Do not send on wrong model");
    fireEvent.click(ui.getByRole("button", { name: enAi.acp.send }));

    expect(await ui.findByRole("alert")).toHaveTextContent("Chosen model is temporarily unavailable.");
    expect(acpPrompt).not.toHaveBeenCalled();
    expect(ui.getByLabelText(enAi.acp.composerAriaLabel)).toHaveValue("Do not send on wrong model");
  });
});
