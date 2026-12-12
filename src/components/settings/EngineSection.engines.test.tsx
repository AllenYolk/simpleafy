// @vitest-environment jsdom
import { act, fireEvent, within, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TexDistribution } from "@/lib/tauri";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  errorUnique: vi.fn(),
  infoUnique: vi.fn(),
  successUnique: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: mocks.invoke }));
vi.mock("@/lib/toast", () => ({
  toast: {
    error: mocks.error,
    info: mocks.info,
    success: mocks.success,
    errorUnique: mocks.errorUnique,
    infoUnique: mocks.infoUnique,
    successUnique: mocks.successUnique,
  },
}));

import enCommon from "@/i18n/locales/en/common.json" with { type: "json" };
import enCore from "@/i18n/locales/en/core.json" with { type: "json" };
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import { useEngineStore } from "@/store/engine";
import { useSettingsStore } from "@/store/settings";
import { resetDisplayHomes } from "@/lib/display-path";
import { EngineSection } from "@/components/settings/EngineSection";

const engineCopy = enSettings.engine;

const systemEngine = {
  kind: "system" as const,
  lualatex: "/usr/bin/lualatex",
  tlmgr: "/usr/bin/tlmgr",
  latexmk: "/usr/bin/latexmk",
  version: "TeX Live 2026",
};

const distro = (over: Partial<TexDistribution> = {}): TexDistribution => ({
  kind: "texlive",
  label: "TeX Live 2026",
  bin_dir: "/usr/local/texlive/2026/bin",
  latexmk: "/usr/local/texlive/2026/bin/latexmk",
  tlmgr: "/usr/local/texlive/2026/bin/tlmgr",
  ...over,
});

function backend(overrides: Record<string, unknown> = {}) {
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command in overrides) return overrides[command];
    if (command === "latex_engine_info") return systemEngine;
    if (command === "tlmgr_installed" || command === "tex_distributions") return [];
    if (command === "tinytex_install_state") return { partial_download_bytes: 0 };
    return null;
  });
}

function packagesReadAfterChoosing(choice = "set_tex_distribution") {
  const commands = mocks.invoke.mock.calls.map(([command]) => command);
  const chosen = commands.lastIndexOf(choice);
  return commands.slice(chosen + 1).filter((command) => command === "tlmgr_installed").length;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetDisplayHomes();
  backend();
  useEngineStore.setState({
    info: systemEngine,
    installed: [],
    userInstalled: [],
    systemInstalled: [],
    busyPkg: null,
    loaded: true,
    installing: false,
    packageError: null,
    installPhase: null,
    installError: null,
    progress: null,
    partialDownloadBytes: 0,
  });
  useSettingsStore.setState({ defaultLatexEngine: "tectonic" });
});

function openEnvironment() {
  render(<EngineSection />);
  fireEvent.click(screen.getByRole("button", { name: /TeX environment…/ }));
}

function openManagement() {
  openEnvironment();
  const manage = screen.queryByRole("button", { name: engineCopy.distributions.heading });
  if (manage) fireEvent.click(manage);
}

describe("EngineSection", () => {
  it("renders LaTeX engine settings directly without a single-item tab bar", () => {
    render(<EngineSection />);

    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByTestId("engines-tab-latex")).not.toBeInTheDocument();
    expect(screen.getByText(engineCopy.defaultEngine.heading)).toBeInTheDocument();
  });

  it("offers both default engines and records the choice", async () => {
    const user = userEvent.setup();
    render(<EngineSection />);

    expect(screen.getByText(engineCopy.defaultEngine.heading)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Tectonic" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "latexmk" })).toHaveAccessibleDescription(engineCopy.available);
    expect(screen.queryByText(engineCopy.latexmkMissing)).not.toBeInTheDocument();

    await user.click(screen.getByText(engineCopy.choices.latexmk.name));
    expect(useSettingsStore.getState().defaultLatexEngine).toBe("latexmk");
  });

  it("flags a missing latexmk on the system", async () => {
    backend({ latex_engine_info: { ...systemEngine, latexmk: null } });
    useEngineStore.setState({ info: { ...systemEngine, latexmk: null } });
    render(<EngineSection />);

    expect(await screen.findByText(engineCopy.latexmkMissing)).toBeInTheDocument();
  });

  it("keeps the saved choice visible if latexmk disappears", async () => {
    const missing = { ...systemEngine, latexmk: null };
    backend({ latex_engine_info: missing });
    useEngineStore.setState({ info: missing });
    useSettingsStore.setState({ defaultLatexEngine: "latexmk" });
    render(<EngineSection />);
    const radio = screen.getByRole("radio", { name: "latexmk" });
    expect(radio).toBeChecked();
    expect(radio).toBeDisabled();
    expect(screen.getByRole("button", { name: engineCopy.environment.setup })).toBeEnabled();
    await userEvent.click(screen.getByRole("radio", { name: "Tectonic" }));
    expect(radio).not.toBeChecked();
    expect(radio).toBeDisabled();
  });

  it("distinguishes detection from missing TeX", async () => {
    useEngineStore.setState({ info: null, loaded: false });
    render(<EngineSection />);
    const radio = screen.getByRole("radio", { name: "latexmk" });
    expect(radio).toHaveAccessibleDescription(engineCopy.checking);
    expect(radio).toBeDisabled();
    await waitFor(() => expect(radio).toBeEnabled());
    expect(radio).toHaveAccessibleDescription(engineCopy.available);
  });

  it.each(["tectonic", "latexmk"] as const)("opens both details without changing %s and restores focus and scroll", async (engine) => {
    useSettingsStore.setState({ defaultLatexEngine: engine });
    const user = userEvent.setup();
    const scrollRef = { current: document.createElement("div") };
    render(<EngineSection scrollRef={scrollRef} />);
    for (const name of [engineCopy.environment.open, "latexdiff"]) {
      scrollRef.current.scrollTop = 89;
      screen.getByRole("button", { name }).focus();
      await user.keyboard("{Enter}");
      const back = screen.getByRole("button", { name: "Back to Engines" });
      expect(back).toHaveFocus();
      expect(scrollRef.current.scrollTop).toBe(0);
      expect(useSettingsStore.getState().defaultLatexEngine).toBe(engine);
      await user.keyboard("{Enter}");
      expect(screen.getByRole("button", { name })).toHaveFocus();
      expect(scrollRef.current.scrollTop).toBe(89);
    }
  });

  it("says when no distribution was detected", async () => {
    openManagement();

    expect(
      await screen.findByText(engineCopy.distributions.empty),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: engineCopy.tinytex.download }),
    ).toBeInTheDocument();
    expect(screen.getByText(engineCopy.tinytex.detail)).toBeInTheDocument();
  });

  it("describes a detected distribution and the tools it ships", async () => {
    backend({ tex_distributions: [distro()] });
    openManagement();

    expect((await screen.findAllByText("TeX Live 2026")).length).toBeGreaterThan(0);
    expect(screen.getByText("/usr/local/texlive/2026/bin")).toBeInTheDocument();
    expect(screen.getByText("latexmk")).toBeInTheDocument();
    expect(screen.getByText("tlmgr")).toBeInTheDocument();
  });

  it("describes a distribution with neither tool", async () => {
    backend({
      tex_distributions: [
        distro({ label: "Bare TeX", latexmk: null, tlmgr: null, bin_dir: "/opt/tex" }),
      ],
    });
    openManagement();

    expect(await screen.findByText("Bare TeX")).toBeInTheDocument();
    expect(screen.getByText("/opt/tex")).toBeInTheDocument();
    expect(screen.queryByText("tlmgr")).not.toBeInTheDocument();
  });

  it("shows paths under the home folder with ~", async () => {
    const user = userEvent.setup();
    const tinytex = "/Users/ada/.simpleafy/tinytex/bin/universal-darwin";
    const managed = { ...systemEngine, kind: "tinytex" as const, latexmk: `${tinytex}/latexmk` };
    backend({
      display_homes: ["/Users/ada"],
      latex_engine_info: managed,
      tex_distributions: [
        distro({
          kind: "simpleafy-tinytex",
          label: "TinyTeX (managed)",
          bin_dir: tinytex,
          latexmk: `${tinytex}/latexmk`,
          tlmgr: `${tinytex}/tlmgr`,
        }),
      ],
    });
    useEngineStore.setState({ info: managed });
    openManagement();

    expect(
      await screen.findByText("~/.simpleafy/tinytex/bin/universal-darwin"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("~/.simpleafy/tinytex/bin/universal-darwin/latexmk"),
    ).toBeInTheDocument();
    await user.hover(screen.getByText("TinyTeX (managed)").nextElementSibling as HTMLElement);
    expect(
      await screen.findByText(/~\/\.simpleafy\/tinytex\/bin\/universal-darwin/, {
        selector: "[role=tooltip]",
      }),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("/Users/ada");
  });

  it("marks the distribution compiles run from and lets another one take over", async () => {
    const user = userEvent.setup();
    const system = distro({ label: "TeX Live 2025", bin_dir: "/usr/local/texlive/2025/bin", active: true, complete: true });
    const managed = distro({
      kind: "simpleafy-tinytex",
      label: "TinyTeX (managed)",
      bin_dir: "/Users/ada/.simpleafy/tinytex/bin",
      latexmk: "/Users/ada/.simpleafy/tinytex/bin/latexmk",
    });
    backend({ tex_distributions: [system, managed] });
    openManagement();

    await screen.findAllByText("TeX Live 2025");
    expect(screen.getAllByText(engineCopy.distributions.inUse)).toHaveLength(1);
    const use = screen.getAllByRole("button", { name: engineCopy.distributions.use });
    expect(use).toHaveLength(1);

    await user.click(use[0]);
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("set_tex_distribution", {
        binDir: "/Users/ada/.simpleafy/tinytex/bin",
      }),
    );
    await waitFor(() => expect(packagesReadAfterChoosing()).toBeGreaterThan(0));
  });

  it("offers the automatic choice only while a distribution is pinned", async () => {
    const user = userEvent.setup();
    backend({
      tex_distributions: [distro({ label: "TeX Live 2025", active: true, preferred: true })],
    });
    openManagement();

    await user.click(await screen.findByRole("button", { name: engineCopy.distributions.automatic }));
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("set_tex_distribution", { binDir: null }),
    );
    await waitFor(() => expect(packagesReadAfterChoosing()).toBeGreaterThan(0));
  });

  it("uses a TeX folder picked by hand", async () => {
    const user = userEvent.setup();
    backend({
      pick_open_paths: ["/opt/mytex"],
      set_custom_tex_folder: "/opt/mytex/bin/universal-darwin",
    });
    openManagement();

    await user.click(await screen.findByRole("button", { name: engineCopy.distributions.folder.label }));
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("set_custom_tex_folder", { folder: "/opt/mytex" }),
    );
    await waitFor(() =>
      expect(packagesReadAfterChoosing("set_custom_tex_folder")).toBeGreaterThan(0),
    );
  });

  it("leaves the TeX choice alone when the folder dialog is closed", async () => {
    const user = userEvent.setup();
    backend({ pick_open_paths: null });
    openManagement();

    await user.click(await screen.findByRole("button", { name: engineCopy.distributions.folder.label }));
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("pick_open_paths", expect.anything()),
    );
    expect(mocks.invoke).not.toHaveBeenCalledWith("set_custom_tex_folder", expect.anything());
  });

  it("explains that TinyTeX will not take over from a full system TeX by itself", async () => {
    backend({ tex_distributions: [distro({ label: "TeX Live 2025", active: true, complete: true })] });
    openManagement();
    expect(await screen.findByText(engineCopy.distributions.tinytexChooseHint, { exact: false })).toBeInTheDocument();
  });

  it("offers a cancel button while TinyTeX downloads", async () => {
    const user = userEvent.setup();
    useEngineStore.setState({ installing: true, installPhase: "download", cancellingInstall: false });
    openManagement();

    await user.click(await screen.findByRole("button", { name: enCommon.actions.cancel }));
    await waitFor(() =>
      expect(mocks.invoke.mock.calls.some(([cmd]) => cmd === "cancel_tinytex_install")).toBe(true),
    );
    useEngineStore.setState({ installing: false, cancellingInstall: false });
  });

  it("removes a managed TinyTeX install", async () => {
    const user = userEvent.setup();
    backend({
      tex_distributions: [distro({ kind: "simpleafy-tinytex", label: "TinyTeX (managed)" })],
    });
    openManagement();

    await screen.findByText("TinyTeX (managed)");
    await user.click(screen.getByRole("button", { name: enCommon.actions.remove }));
    expect(mocks.invoke.mock.calls.some(([cmd]) => cmd === "delete_tinytex")).toBe(false);
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: enCommon.actions.remove }));
    await waitFor(() =>
      expect(mocks.invoke.mock.calls.some(([cmd]) => cmd === "delete_tinytex")).toBe(true),
    );
  });

  it("offers to update a managed TinyTeX from another release", async () => {
    const user = userEvent.setup();
    const outdated = { ...systemEngine, tinytex_outdated: true };
    backend({
      latex_engine_info: outdated,
      tex_distributions: [distro({ kind: "simpleafy-tinytex", label: "TinyTeX (managed)" })],
    });
    const original = useEngineStore.getState().install;
    const install = vi.fn(async () => {});
    useEngineStore.setState({ info: outdated, install });
    openManagement();

    await screen.findByText("TinyTeX (managed)");
    await user.click(screen.getByRole("button", { name: engineCopy.tinytex.update }));
    expect(install).toHaveBeenCalledTimes(1);
    useEngineStore.setState({ install: original });
  });

  it("offers no TinyTeX update when the install matches this release", async () => {
    backend({
      tex_distributions: [distro({ kind: "simpleafy-tinytex", label: "TinyTeX (managed)" })],
    });
    openManagement();

    await screen.findByText("TinyTeX (managed)");
    expect(screen.queryByRole("button", { name: engineCopy.tinytex.update })).not.toBeInTheDocument();
  });

  it("offers to resume a partial download", async () => {
    backend({ tinytex_install_state: { partial_download_bytes: 120_000_000 } });
    useEngineStore.setState({ partialDownloadBytes: 120_000_000 });
    openManagement();

    expect(
      await screen.findByRole("button", {
        name: engineCopy.tinytex.resume.replace("{{size}}", "120"),
      }),
    ).toBeInTheDocument();
  });

  it("names the install phase while TinyTeX installs", async () => {
    useEngineStore.setState({ installing: true, installPhase: "extract", progress: null });
    openManagement();

    expect(
      await screen.findByRole("button", { name: enCore.tinytex.phase.unpacking }),
    ).toBeInTheDocument();
  });

  it.each([true, false])("summarizes the active distribution before expanding maintenance (pinned %s)", async (preferred) => {
    backend({ tex_distributions: [distro({ active: true, preferred })] });
    openEnvironment();
    expect(await screen.findByText("TeX Live 2026")).toBeVisible();
    expect(screen.getByText(preferred ? engineCopy.distributions.manual : engineCopy.distributions.automatic)).toBeVisible();
    expect(screen.getByText(engineCopy.tagging.available)).toBeVisible();
    expect(screen.queryByText(engineCopy.distributions.folder.label)).toBeNull();
    expect(screen.queryByText(engineCopy.packages.heading)).toBeNull();
  });

  it("checks LuaLaTeX independently of latexmk and surfaces setup when missing", async () => {
    const none = { ...systemEngine, lualatex: null, latexmk: null, tlmgr: null };
    backend({ latex_engine_info: none });
    useEngineStore.setState({ info: none });
    openEnvironment();
    expect(screen.getByText(engineCopy.tagging.missing)).toBeVisible();
    expect(await screen.findByText(engineCopy.tinytex.download)).toBeVisible();
    expect(screen.getByText(engineCopy.distributions.folder.label)).toBeVisible();
  });

  it("keeps install progress across navigation, then offers recovery after a failure", async () => {
    useEngineStore.setState({ installing: true, installPhase: "download", progress: null });
    openEnvironment();
    const back = () => fireEvent.click(screen.getByRole("button", { name: "Back to Engines" }));
    const enter = () => fireEvent.click(screen.getByRole("button", { name: engineCopy.environment.open }));
    back();
    expect(screen.getByText(enCore.tinytex.phase.downloading)).toBeVisible();
    expect(screen.queryByText(/%/)).toBeNull();
    act(() => useEngineStore.setState({ progress: 42 }));
    expect(screen.getByText(/42%/)).toBeVisible();
    enter();
    expect(screen.getByRole("button", { name: enCommon.actions.cancel })).toBeEnabled();
    act(() => useEngineStore.setState({ installPhase: "packages" }));
    expect(screen.queryByRole("button", { name: enCommon.actions.cancel })).toBeNull();
    back();
    act(() => useEngineStore.setState({ installing: false, installPhase: null, installError: "Download interrupted" }));
    expect(screen.getByText(engineCopy.tinytex.failed)).toBeVisible();
    enter();
    expect(screen.getByRole("alert")).toHaveTextContent("Download interrupted");
    expect(await screen.findByRole("button", { name: engineCopy.tinytex.download })).toBeEnabled();
    expect(useSettingsStore.getState().defaultLatexEngine).toBe("tectonic");
  });
});

describe("latexdiff settings", () => {
  beforeEach(() => {
    useSettingsStore.getState().resetEnginePreferences();
  });

  function openDiff() {
    render(<EngineSection />);
    fireEvent.click(screen.getByRole("button", { name: "latexdiff" }));
  }

  it.each(["external", "bundled"] as const)("reports the %s tool and hides paths until requested", async (source) => {
    const path = "/opt/tex/live/bin/latexdiff";
    backend({ latexdiff_probe: { available: true, source, version: "1.4.0", latexdiffPath: path } });
    openDiff();
    const badge = screen.getByTestId("latexdiff-probe-badge");
    expect(badge).toHaveTextContent(engineCopy.checking);
    await waitFor(() => expect(badge).toHaveTextContent(source === "external" ? "External latexdiff" : "Bundled script 1.4.0"));
    expect(screen.queryByText(path)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    expect(screen.getByText(path)).toBeVisible();
  });

  it("keeps the missing tool guidance and editing controls available", async () => {
    backend({ latexdiff_probe: { available: false, source: "missing", message: "Install Perl to continue." } });
    openDiff();
    expect(await screen.findByText("Install Perl to continue.")).toBeVisible();
    expect(screen.getByTestId("latexdiff-probe-badge")).toHaveTextContent(engineCopy.latexdiff.sourceMissing);
    expect(screen.getByRole("combobox", { name: "Markup style" })).toBeEnabled();
  });

  it("shows saved values, keeps invalid macros visible and persists corrections", async () => {
    useSettingsStore.setState({
      latexdiffMarkupStyle: "CFONT",
      latexdiffMathMarkup: "whole",
      latexdiffFlatten: false,
      latexdiffExcludeTextcmd: "good, bad-name",
    });
    openDiff();
    const style = screen.getByRole("combobox", { name: "Markup style" });
    const math = screen.getByRole("combobox", { name: "Equation markup" });
    expect(style).toHaveValue("CFONT");
    expect(math).toHaveValue("whole");
    fireEvent.change(style, { target: { value: "CHANGEBAR" } });
    fireEvent.change(math, { target: { value: "off" } });
    const advanced = screen.getByRole("button", { name: "Advanced" });
    const exclude = screen.getByRole("textbox", { name: "Exclude custom macros" });
    expect(exclude).toHaveAccessibleDescription(/bad-name/);
    expect(exclude).toBeInvalid();
    fireEvent.click(advanced);
    expect(screen.getByRole("alert")).toBeVisible();
    fireEvent.change(exclude, { target: { value: "good, todo*" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(exclude).toBeValid();
    const flatten = screen.getByRole("switch", { name: "Expand included files" });
    expect(flatten).not.toBeChecked();
    fireEvent.click(flatten);
    fireEvent.click(advanced);
    expect(advanced).toHaveAttribute("aria-expanded", "false");
    expect(useSettingsStore.getState()).toMatchObject({
      latexdiffMarkupStyle: "CHANGEBAR",
      latexdiffMathMarkup: "off",
      latexdiffFlatten: true,
      latexdiffExcludeTextcmd: "good, todo*",
    });
    expect(localStorage.getItem("simpleafy.latexdiff.excludeTextcmd")).toBe("good, todo*");
  });
});
