import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { restore } = await vi.hoisted(async () => {
  vi.resetModules();
  const { initTestI18n, installUiDom } = await import("@/components/ai/acp/tests/ui-fixtures");
  await initTestI18n();
  return installUiDom();
});

vi.mock("@/lib/acp", async (original) => ({
  ...await original<typeof import("@/lib/acp")>(),
  acpPreferences: vi.fn(),
  acpSetPreferences: vi.fn(),
  acpAgentPreferences: vi.fn(),
  acpSetAgentPreferences: vi.fn(),
  acpSetAgentPreference: vi.fn(),
  acpProviderChoices: vi.fn(),
}));

import {
  acpAgentPreferences, acpPreferences, acpProviderChoices,
  acpSetAgentPreference, acpSetAgentPreferences, acpSetPreferences,
  type AcpAgentPreferences, type AcpPreferences,
} from "@/lib/acp";
import { chooseOption } from "@/components/ai/acp/tests/ui-fixtures";
import { AcpAgentPreferenceSections } from "./AcpAgentPreferenceSections";
import { AcpExperimentalSection } from "./AcpExperimentalSection";

function storeAgentPreferences(initial: AcpAgentPreferences) {
  let stored = initial;
  vi.mocked(acpAgentPreferences).mockImplementation(async () => stored);
  vi.mocked(acpSetAgentPreference).mockImplementation(async (_agent, slot, value) => {
    stored = { ...stored, [slot]: value } as AcpAgentPreferences;
    return stored;
  });
  return () => stored;
}

const prefs = (overrides: Partial<AcpPreferences> = {}): AcpPreferences => ({
  experimentalV2: false, experimentalProviders: false, inactivityMinutes: 20, ...overrides,
});

async function openExperimental() {
  render(<AcpExperimentalSection />);
  fireEvent.click(screen.getByTestId("acp-experimental-toggle"));
  await waitFor(() => expect(screen.getByRole("switch", { name: "Use ACP v2 when available" })).not.toHaveAttribute("aria-disabled"));
}

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
afterAll(restore);

describe("Experimental agent settings", () => {
  it("turns the experimental switches on and keeps them after reload", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs());
    vi.mocked(acpSetPreferences).mockImplementation(async (value) => value);
    await openExperimental();
    fireEvent.click(screen.getByRole("switch", { name: "Use ACP v2 when available" }));
    await waitFor(() => expect(acpSetPreferences).toHaveBeenCalledWith(prefs({ experimentalV2: true })));
    fireEvent.click(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" }));
    await waitFor(() => expect(acpSetPreferences).toHaveBeenLastCalledWith(prefs({ experimentalV2: true, experimentalProviders: true })));
    cleanup();
    vi.mocked(acpPreferences).mockResolvedValue(prefs({ experimentalV2: true, experimentalProviders: true }));
    await openExperimental();
    expect(screen.getByRole("switch", { name: "Use ACP v2 when available" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" })).toHaveAttribute("aria-checked", "true");
  });

  it("saves the inactivity limit", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs());
    vi.mocked(acpSetPreferences).mockImplementation(async (value) => value);
    await openExperimental();
    const trigger = screen.getByTestId("acp-inactivity");
    expect(trigger).toHaveTextContent("20 minutes");
    await chooseOption(trigger, "60 minutes");
    await waitFor(() => expect(acpSetPreferences).toHaveBeenCalledWith(prefs({ inactivityMinutes: 60 })));
  });

  it("lists a saved limit that is not one of the usual choices", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs({ inactivityMinutes: 45 }));
    await openExperimental();
    expect(screen.getByTestId("acp-inactivity")).toHaveTextContent("45 minutes");
  });

  it("names a saved one-minute limit in the singular", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs({ inactivityMinutes: 1 }));
    await openExperimental();
    const trigger = screen.getByTestId("acp-inactivity");
    expect(trigger).toHaveTextContent("1 minute");
    expect(trigger).not.toHaveTextContent("1 minutes");
  });

  it("shows why the settings could not be read or saved, and puts the switch back", async () => {
    vi.mocked(acpPreferences).mockRejectedValueOnce(new Error("Settings are locked."));
    render(<AcpExperimentalSection />);
    fireEvent.click(screen.getByTestId("acp-experimental-toggle"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Settings are locked.");
    expect(screen.getByRole("switch", { name: "Use ACP v2 when available" })).toHaveAttribute("aria-disabled", "true");
    cleanup();
    vi.mocked(acpPreferences).mockResolvedValue(prefs());
    vi.mocked(acpSetPreferences).mockRejectedValue(new Error("Disk full."));
    await openExperimental();
    const v2 = screen.getByRole("switch", { name: "Use ACP v2 when available" });
    fireEvent.click(v2);
    expect(await screen.findByRole("alert")).toHaveTextContent("Disk full.");
    expect(v2).toHaveAttribute("aria-checked", "false");
  });

  it("keeps a newer change when an earlier save fails", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs());
    let failFirst: (error: Error) => void = () => {};
    vi.mocked(acpSetPreferences)
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { failFirst = reject; }))
      .mockImplementation(async (value) => value);
    await openExperimental();
    fireEvent.click(screen.getByRole("switch", { name: "Use ACP v2 when available" }));
    await waitFor(() => expect(acpSetPreferences).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" }));
    await waitFor(() => expect(acpSetPreferences).toHaveBeenLastCalledWith(prefs({ experimentalV2: true, experimentalProviders: true })));
    failFirst(new Error("Disk full."));
    expect(await screen.findByRole("alert")).toHaveTextContent("Disk full.");
    expect(screen.getByRole("switch", { name: "Use ACP v2 when available" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" })).toHaveAttribute("aria-checked", "true");
  });

  it("keeps a newer switch when the answer to an earlier save arrives late", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs());
    let answerFirst: (value: AcpPreferences) => void = () => {};
    vi.mocked(acpSetPreferences)
      .mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve; }))
      .mockImplementation(async (value) => value);
    await openExperimental();
    fireEvent.click(screen.getByRole("switch", { name: "Use ACP v2 when available" }));
    await waitFor(() => expect(acpSetPreferences).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" }));
    await waitFor(() => expect(acpSetPreferences).toHaveBeenCalledTimes(2));
    answerFirst(prefs({ experimentalV2: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole("switch", { name: "Use ACP v2 when available" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" })).toHaveAttribute("aria-checked", "true");
  });

  it("shows the stored values after two saves in a row fail", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs());
    const failures: ((error: Error) => void)[] = [];
    vi.mocked(acpSetPreferences).mockImplementation(() => new Promise((_resolve, reject) => { failures.push(reject); }));
    await openExperimental();
    fireEvent.click(screen.getByRole("switch", { name: "Use ACP v2 when available" }));
    fireEvent.click(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" }));
    await waitFor(() => expect(failures).toHaveLength(2));
    failures[0](new Error("Disk full."));
    failures[1](new Error("Disk full."));
    expect(await screen.findByRole("alert")).toHaveTextContent("Disk full.");
    await waitFor(() => expect(acpPreferences).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Use ACP v2 when available" })).toHaveAttribute("aria-checked", "false"),
    );
    expect(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" })).toHaveAttribute("aria-checked", "false");
  });
});

describe("Remembered agent choices", () => {
  it("forgets a remembered effort", async () => {
    const remembered = { effort: { value: "high", name: "High" }, mode: { value: "plan", name: "Plan" }, provider: null };
    storeAgentPreferences(remembered);
    render(<AcpAgentPreferenceSections agentId="claude" providers={false} />);
    expect(await screen.findByText("Effort: High")).toBeInTheDocument();
    expect(screen.getByText("Mode: Plan")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Forget" })[0]);
    await waitFor(() => expect(acpSetAgentPreference).toHaveBeenCalledWith("claude", "effort", null));
    await waitFor(() => expect(screen.queryByText("Effort: High")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Forget" }));
    await waitFor(() => expect(acpSetAgentPreference).toHaveBeenLastCalledWith("claude", "mode", null));
    await waitFor(() => expect(screen.getByText("New conversations use the agent's defaults.")).toBeInTheDocument());
    expect(acpSetAgentPreferences).not.toHaveBeenCalled();
  });

  it("reports a failure to read or forget a choice", async () => {
    vi.mocked(acpAgentPreferences).mockRejectedValueOnce(new Error("No such agent."));
    render(<AcpAgentPreferenceSections agentId="ghost" providers={false} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No such agent.");
    cleanup();
    vi.mocked(acpAgentPreferences).mockResolvedValue({ effort: null, mode: { value: "plan", name: "Plan" }, provider: null });
    vi.mocked(acpSetAgentPreference).mockRejectedValue(new Error("Could not save."));
    render(<AcpAgentPreferenceSections agentId="claude" providers={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Forget" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save.");
    expect(screen.getByText("Mode: Plan")).toBeInTheDocument();
  });
});

describe("One agent card's remembered choices and key routing", () => {
  const high = { value: "high", name: "High" };

  beforeEach(() => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs({ experimentalProviders: true }));
    vi.mocked(acpProviderChoices).mockResolvedValue([{ id: "openai", label: "OpenAI", apiType: "openai" }]);
  });

  it("keeps the chosen key when the effort is forgotten afterwards", async () => {
    const stored = storeAgentPreferences({ effort: high, mode: null, provider: null });
    render(<AcpAgentPreferenceSections agentId="claude" providers />);
    const trigger = await screen.findByRole("combobox", { name: "Use my Simpleafy API key" });
    await chooseOption(trigger, "OpenAI");
    await waitFor(() => expect(stored().provider).toBe("openai"));

    fireEvent.click(screen.getByRole("button", { name: "Forget" }));
    await waitFor(() => expect(screen.getByText("New conversations use the agent's defaults.")).toBeInTheDocument());
    expect(stored()).toEqual({ effort: null, mode: null, provider: "openai" });
    expect(screen.getByRole("combobox", { name: "Use my Simpleafy API key" })).toHaveTextContent("OpenAI");
  });

  it("does not bring a forgotten effort back when a key is chosen afterwards", async () => {
    const stored = storeAgentPreferences({ effort: high, mode: null, provider: null });
    render(<AcpAgentPreferenceSections agentId="claude" providers />);
    fireEvent.click(await screen.findByRole("button", { name: "Forget" }));
    await waitFor(() => expect(screen.getByText("New conversations use the agent's defaults.")).toBeInTheDocument());

    await chooseOption(await screen.findByRole("combobox", { name: "Use my Simpleafy API key" }), "OpenAI");
    await waitFor(() => expect(stored()).toEqual({ effort: null, mode: null, provider: "openai" }));
    expect(screen.getByText("New conversations use the agent's defaults.")).toBeInTheDocument();
  });
});

describe("Routing an agent through a Simpleafy key", () => {
  it("routes an agent through a Simpleafy key when the switch is on", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs({ experimentalProviders: true }));
    storeAgentPreferences({ effort: null, mode: null, provider: null });
    vi.mocked(acpProviderChoices).mockResolvedValue([{ id: "openrouter", label: "OpenRouter", apiType: "openai" }]);
    render(<AcpAgentPreferenceSections agentId="claude" providers />);
    const trigger = await screen.findByRole("combobox", { name: "Use my Simpleafy API key" });
    expect(trigger).toHaveTextContent("Off (the agent signs in on its own)");
    await chooseOption(trigger, "OpenRouter");
    await waitFor(() => expect(acpSetAgentPreference).toHaveBeenCalledWith("claude", "provider", "openrouter"));
    await chooseOption(trigger, "Off (the agent signs in on its own)");
    await waitFor(() => expect(acpSetAgentPreference).toHaveBeenLastCalledWith("claude", "provider", null));
  });

  it("stays hidden while the experimental switch is off", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs());
    vi.mocked(acpAgentPreferences).mockResolvedValue({ effort: null, mode: null, provider: null });
    vi.mocked(acpProviderChoices).mockResolvedValue([]);
    render(<AcpAgentPreferenceSections agentId="claude" providers />);
    await waitFor(() => expect(acpProviderChoices).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId("acp-agent-providers-claude")).toBeNull();
  });

  it("shows and hides the key picker on an open card as the Experimental switch changes", async () => {
    let global = prefs();
    vi.mocked(acpPreferences).mockImplementation(async () => global);
    vi.mocked(acpSetPreferences).mockImplementation(async (value) => {
      global = value;
      return value;
    });
    vi.mocked(acpAgentPreferences).mockResolvedValue({ effort: null, mode: null, provider: null });
    vi.mocked(acpProviderChoices).mockResolvedValue([{ id: "openrouter", label: "OpenRouter", apiType: "openai" }]);
    render(<AcpAgentPreferenceSections agentId="claude" providers />);
    await openExperimental();
    expect(screen.queryByTestId("acp-agent-providers-claude")).toBeNull();

    fireEvent.click(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" }));
    expect(await screen.findByRole("combobox", { name: "Use my Simpleafy API key" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Let agents use my Simpleafy API keys" }));
    await waitFor(() => expect(screen.queryByTestId("acp-agent-providers-claude")).toBeNull());
  });

  it("asks for an API key when there is none to route through", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs({ experimentalProviders: true }));
    vi.mocked(acpAgentPreferences).mockResolvedValue({ effort: null, mode: null, provider: null });
    vi.mocked(acpProviderChoices).mockResolvedValue([]);
    render(<AcpAgentPreferenceSections agentId="claude" providers />);
    expect(
      await screen.findByText("Add an API key in Settings, AI Assistant, Providers and keys to use it here."),
    ).toBeInTheDocument();
  });

  it("reports a failure to save the key choice and shows the stored one", async () => {
    vi.mocked(acpPreferences).mockResolvedValue(prefs({ experimentalProviders: true }));
    vi.mocked(acpAgentPreferences).mockResolvedValue({ effort: null, mode: null, provider: "openrouter" });
    vi.mocked(acpProviderChoices).mockResolvedValue([{ id: "openrouter", label: "OpenRouter", apiType: "openai" }, { id: "groq", label: "Groq", apiType: "openai" }]);
    vi.mocked(acpSetAgentPreference).mockRejectedValue(new Error("This agent cannot use Groq."));
    render(<AcpAgentPreferenceSections agentId="claude" providers />);
    const trigger = await screen.findByRole("combobox", { name: "Use my Simpleafy API key" });
    await chooseOption(trigger, "Groq");
    expect(await screen.findByRole("alert")).toHaveTextContent("This agent cannot use Groq.");
    expect(trigger).toHaveTextContent("OpenRouter");
  });

  it("says why the key choices could not be read", async () => {
    vi.mocked(acpPreferences).mockRejectedValue(new Error("Agent settings are locked."));
    vi.mocked(acpAgentPreferences).mockResolvedValue({ effort: null, mode: null, provider: null });
    vi.mocked(acpProviderChoices).mockResolvedValue([]);
    render(<AcpAgentPreferenceSections agentId="claude" providers />);
    const section = await screen.findByTestId("acp-agent-providers-claude");
    expect(section).toHaveTextContent("Use my Simpleafy API key");
    expect(screen.getByRole("alert")).toHaveTextContent("Agent settings are locked.");
  });
});
