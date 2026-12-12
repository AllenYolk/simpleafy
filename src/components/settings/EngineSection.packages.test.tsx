// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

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

function toastCount(): number {
  return [
    mocks.error,
    mocks.info,
    mocks.success,
    mocks.errorUnique,
    mocks.infoUnique,
    mocks.successUnique,
  ].reduce(
    (total, fn) => total + fn.mock.calls.length,
    0,
  );
}
import enCommon from "@/i18n/locales/en/common.json" with { type: "json" };
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import { packageErrorMessage, useEngineStore } from "@/store/engine";
import { EngineSection } from "@/components/settings/EngineSection";

const detail = "tlmgr install: package tikz not present in repository.";
const engine = {
  kind: "system" as const,
  lualatex: "/test/lualatex",
  tlmgr: "/test/tlmgr",
  latexmk: "/test/latexmk",
  version: "test",
};

function openPackages() {
  const view = render(<EngineSection />);
  fireEvent.click(screen.getByRole("button", { name: /TeX environment…/ }));
  fireEvent.click(screen.getByRole("button", { name: enSettings.engine.packages.open }));
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "latex_engine_info") return engine;
    if (command === "tlmgr_installed" || command === "tex_distributions") return [];
    if (command === "tinytex_install_state") return { partial_download_bytes: 0 };
    if (command === "tlmgr_install") throw detail;
    return null;
  });
  useEngineStore.setState({
    info: engine,
    installed: [],
    userInstalled: [],
    systemInstalled: [],
    busyPkg: null,
    packageNotice: null,
    loaded: true,
    installing: false,
    packageError: null,
  });
});

it("preserves the installer failure reason in the visible error", async () => {
  await useEngineStore.getState().addPackage("tikz");
  const failure = useEngineStore.getState().packageError;
  if (!failure) throw new Error("expected an inline package error");
  expect(packageErrorMessage(failure)).toContain(detail);
  expect(toastCount()).toBe(0);
});

it("uses the TeX Live package owning tikz.sty when the Settings Add button is clicked", async () => {
  const owner = "pgf";
  openPackages();
  fireEvent.change(screen.getByPlaceholderText(enSettings.engine.packages.filterPlaceholder), { target: { value: "tikz" } });
  fireEvent.click(await screen.findByRole("button", { name: enCommon.actions.add }));
  await waitFor(() => expect(mocks.invoke.mock.calls.some(([cmd]) => cmd === "tlmgr_install")).toBe(true));
  const actual = mocks.invoke.mock.calls.find(([cmd]) => cmd === "tlmgr_install");
  expect(actual).toEqual(["tlmgr_install", { packages: [owner] }]);
});

it("searches TeX Live for packages beyond the suggested list", async () => {
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "tlmgr_search") return [{ name: "classicthesis", description: "A thesis package" }];
    if (command === "latex_engine_info") return engine;
    if (command === "tlmgr_installed" || command === "tex_distributions") return [];
    return null;
  });
  openPackages();
  fireEvent.change(screen.getByPlaceholderText(enSettings.engine.packages.filterPlaceholder), { target: { value: "classicthesis" } });
  fireEvent.click(screen.getByRole("button", { name: enSettings.engine.packages.search }));
  await screen.findByText("classicthesis");
  fireEvent.click(await screen.findByRole("button", { name: enCommon.actions.add }));
  await waitFor(() =>
    expect(mocks.invoke).toHaveBeenCalledWith("tlmgr_install", { packages: ["classicthesis"] }),
  );
});

it("recognizes installed packages under their TeX Live names and removes the shared package", async () => {
  mocks.invoke.mockImplementation(async (command: string, args?: { userTree?: boolean }) => {
    if (command === "latex_engine_info") return engine;
    if (command === "tlmgr_installed") return args?.userTree ? [] : ["pgf", "caption", "tools"];
    if (command === "tex_distributions") return [];
    return null;
  });
  openPackages();
  fireEvent.change(screen.getByPlaceholderText(enSettings.engine.packages.filterPlaceholder), { target: { value: "tikz" } });
  await screen.findByRole("button", { name: enCommon.actions.remove });
  fireEvent.click(screen.getByRole("button", { name: enCommon.actions.remove }));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("tlmgr_remove", { packages: ["pgf"] }));
});

it("shows where a personal-tree installation landed", async () => {
  const notice =
    "[Simpleafy] The system TeX tree is not writable, so the packages went into your personal tree at /Users/t/Library/texmf.";
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "latex_engine_info") return engine;
    if (command === "tlmgr_installed" || command === "tex_distributions") return [];
    if (command === "tlmgr_install") return `${notice}\ntlmgr: installing pgf`;
    return null;
  });
  openPackages();
  fireEvent.change(screen.getByPlaceholderText(enSettings.engine.packages.filterPlaceholder), { target: { value: "tikz" } });
  fireEvent.click(await screen.findByRole("button", { name: enCommon.actions.add }));
  expect(
    await screen.findByText(/personal tree at \/Users\/t\/Library\/texmf/, undefined, {
      timeout: 12000,
    }),
  ).toBeInTheDocument();
  expect(useEngineStore.getState().packageNotice).toContain(
    "personal tree at /Users/t/Library/texmf",
  );
  expect(toastCount()).toBe(0);
}, 20000);

it("lists personal-tree packages and removes them from that tree", async () => {
  mocks.invoke.mockImplementation(async (command: string, args?: { userTree?: boolean }) => {
    if (command === "latex_engine_info") return engine;
    if (command === "tlmgr_installed") return args?.userTree ? ["pgf"] : ["tools"];
    if (command === "tex_distributions") return [];
    return null;
  });
  openPackages();
  fireEvent.change(screen.getByPlaceholderText(enSettings.engine.packages.filterPlaceholder), { target: { value: "tikz" } });
  await screen.findByText(enSettings.engine.packages.tree.user);
  expect(useEngineStore.getState().installed).toEqual(["tools", "pgf"]);
  fireEvent.click(screen.getByRole("button", { name: enCommon.actions.remove }));
  await waitFor(() =>
    expect(mocks.invoke).toHaveBeenCalledWith("tlmgr_remove", {
      packages: ["pgf"],
      userTree: true,
    }),
  );
});

it("marks a package installed in both trees and removes the personal copy first", async () => {
  mocks.invoke.mockImplementation(async (command: string, args?: { userTree?: boolean }) => {
    if (command === "latex_engine_info") return engine;
    if (command === "tlmgr_installed") return args?.userTree ? ["pgf"] : ["pgf", "tools"];
    if (command === "tex_distributions") return [];
    return null;
  });
  openPackages();
  fireEvent.change(screen.getByPlaceholderText(enSettings.engine.packages.filterPlaceholder), { target: { value: "tikz" } });
  await screen.findByText(enSettings.engine.packages.tree.both);
  fireEvent.click(screen.getByRole("button", { name: enCommon.actions.remove }));
  await waitFor(() =>
    expect(mocks.invoke).toHaveBeenCalledWith("tlmgr_remove", {
      packages: ["pgf"],
      userTree: true,
    }),
  );

  mocks.invoke.mockImplementation(async (command: string, args?: { userTree?: boolean }) => {
    if (command === "latex_engine_info") return engine;
    if (command === "tlmgr_installed") return args?.userTree ? [] : ["pgf", "tools"];
    if (command === "tex_distributions") return [];
    return null;
  });
  await act(async () => {
    await useEngineStore.getState().refreshPackages();
  });
  await screen.findByText(enSettings.engine.packages.tree.system);
  fireEvent.click(screen.getByRole("button", { name: enCommon.actions.remove }));
  await waitFor(() =>
    expect(mocks.invoke).toHaveBeenCalledWith("tlmgr_remove", { packages: ["pgf"] }),
  );
});

it("omits unavailable package actions when the distribution has no tlmgr", async () => {
  const noManager = { ...engine, tlmgr: null };
  mocks.invoke.mockImplementation(async (command: string) =>
    command === "latex_engine_info" ? noManager : [],
  );
  useEngineStore.setState({ info: noManager });
  openPackages();
  fireEvent.change(screen.getByPlaceholderText(enSettings.engine.packages.filterPlaceholder), { target: { value: "tikz" } });
  expect(screen.queryByRole("button", { name: enCommon.actions.add })).toBeNull();
  expect(screen.queryByRole("button", { name: enSettings.engine.packages.search })).toBeNull();
});

it("points a distro TeX at its own package manager", async () => {
  const distro = { ...engine, tlmgr: null, system_package_manager: "apt", tex_complete: false };
  mocks.invoke.mockImplementation(async (command: string) =>
    command === "latex_engine_info" ? distro : [],
  );
  useEngineStore.setState({ info: distro });
  const { rerender } = openPackages();
  expect(
    screen.getByText(enSettings.engine.packages.intro.systemManaged.replace("{{manager}}", "apt")),
  ).toBeInTheDocument();
  expect(screen.queryByText(enSettings.engine.packages.intro.unavailable)).toBeNull();
  expect(screen.queryByRole("button", { name: enCommon.actions.add })).toBeNull();
  useEngineStore.setState({ info: { ...distro, system_package_manager: "dnf", tex_complete: true } });
  rerender(<EngineSection />);
  expect(
    screen.getByText(enSettings.engine.packages.intro.systemManaged.replace("{{manager}}", "dnf")),
  ).toBeInTheDocument();
});

it("keeps installer details visible after the toast and supports retry", async () => {
  openPackages();
  fireEvent.change(screen.getByPlaceholderText(enSettings.engine.packages.filterPlaceholder), { target: { value: "tikz" } });
  fireEvent.click(await screen.findByRole("button", { name: enCommon.actions.add }));
  expect(await screen.findByRole("alert")).toHaveTextContent(detail);
  mocks.invoke.mockImplementation(async (command: string) =>
    command === "tlmgr_installed" ? ["pgf", "dependency"] : null,
  );
  fireEvent.click(await screen.findByRole("button", { name: enCommon.actions.add }));
  await screen.findByRole("button", { name: enCommon.actions.remove });
  expect(useEngineStore.getState().installed).toEqual(["pgf", "dependency"]);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("does not replace a newer search with a stale response", async () => {
  let resolve!: (value: unknown) => void;
  const first = new Promise((done) => {
    resolve = done;
  });
  mocks.invoke.mockImplementation(async (command: string, args: { query?: string }) => {
    if (command === "tlmgr_search")
      return args.query === "old" ? first : [{ name: "newthesis", description: "New thesis" }];
    if (command === "latex_engine_info") return engine;
    if (command === "tex_distributions" || command === "tlmgr_installed") return [];
    return null;
  });
  openPackages();
  const input = screen.getByPlaceholderText(enSettings.engine.packages.filterPlaceholder);
  fireEvent.change(input, { target: { value: "old" } });
  fireEvent.click(screen.getByRole("button", { name: enSettings.engine.packages.search }));
  fireEvent.change(input, { target: { value: "new" } });
  fireEvent.click(screen.getByRole("button", { name: enSettings.engine.packages.search }));
  await screen.findByText("newthesis");
  await act(async () => resolve([{ name: "oldthesis", description: "Old" }]));
  expect(screen.queryByText("oldthesis")).toBeNull();
  expect(screen.getByText("newthesis")).toBeVisible();
});

it("does not let an older package-list read hide a newer install error", async () => {
  let resolve!: (value: string[]) => void;
  const pending = new Promise<string[]>((done) => {
    resolve = done;
  });
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "tlmgr_installed") return pending;
    if (command === "tlmgr_install") throw detail;
    return null;
  });
  const refreshing = useEngineStore.getState().refreshPackages();
  await useEngineStore.getState().addPackage("pgf");
  resolve(["pgf"]);
  await refreshing;
  expect(useEngineStore.getState().packageError).toMatchObject({
    kind: "install",
    name: "pgf",
    detail,
  });
});

it("opens installed packages on demand, refreshes the list and searches by keyboard", async () => {
  const user = userEvent.setup();
  const packages = enSettings.engine.packages;
  let installed = ["local-only", "amsmath"];
  mocks.invoke.mockImplementation(async (command: string, args?: { userTree?: boolean }) => {
    if (command === "latex_engine_info") return engine;
    if (command === "tex_distributions") return [{ active: true, label: "TeX Live 2026", tlmgr: engine.tlmgr }];
    if (command === "tlmgr_installed") return args?.userTree ? installed : [];
    if (command === "tlmgr_search") return [{ name: "fresh", description: "Updated" }];
    return null;
  });
  openPackages();
  await screen.findByText("TeX Live 2026");
  await screen.findByText(packages.suggested);
  expect(screen.queryByText("local-only")).toBeNull();
  expect(screen.queryByText("amsmath")).toBeNull();
  await user.click(screen.getByRole("button", { name: /Installed packages/ }));
  expect(screen.getByText("local-only")).toBeVisible();
  installed = ["fresh"];
  await user.click(screen.getByRole("button", { name: packages.refreshInstalled }));
  expect(await screen.findByText("fresh")).toBeVisible();
  expect(screen.queryByText("local-only")).toBeNull();
  await user.type(screen.getByLabelText(packages.filterAriaLabel), "fresh{Enter}");
  expect(await screen.findByText("Updated")).toBeVisible();
  expect(screen.getByText(packages.tree.user)).toBeVisible();
  expect(screen.getByRole("button", { name: enCommon.actions.remove })).toHaveAccessibleDescription("fresh");
});

it("explains a missing environment and returns to its setup controls", async () => {
  const info = { ...engine, kind: "none" as const, tlmgr: null, latexmk: null, lualatex: null };
  useEngineStore.setState({ info });
  mocks.invoke.mockImplementation(async (command: string) => command === "latex_engine_info" ? info : []);
  openPackages();
  expect(screen.getByText(enSettings.engine.packages.intro.noEnvironment)).toBeVisible();
  expect(screen.queryByRole("button", { name: enCommon.actions.add })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Back to TeX environment" }));
  expect(screen.getByRole("button", { name: enSettings.engine.packages.open })).toHaveFocus();
  expect(await screen.findByText(enSettings.engine.tinytex.download)).toBeVisible();
});

it("separates an unreadable tree, an empty installed list and an empty repository search", async () => {
  let fail = true;
  mocks.invoke.mockImplementation(async (cmd: string, args?: { userTree?: boolean }) => {
    if (cmd === "latex_engine_info") return engine;
    if (cmd === "tlmgr_installed" && args?.userTree && fail) throw new Error("Tree unreadable");
    return [];
  });
  openPackages();
  expect(screen.getByText(enSettings.engine.packages.loading)).toBeVisible();
  expect(await screen.findByRole("alert")).toHaveTextContent("Tree unreadable");
  expect(screen.queryByRole("button", { name: enCommon.actions.add })).toBeNull();
  fail = false;
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: enSettings.engine.packages.refreshInstalled }));
  await user.click(screen.getByRole("button", { name: /Installed packages/ }));
  expect(await screen.findByText(enSettings.engine.packages.emptyInstalled)).toBeVisible();
  fail = true;
  await user.click(screen.getByRole("button", { name: enSettings.engine.packages.refreshInstalled }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Tree unreadable");
  expect(screen.queryByText(enSettings.engine.packages.emptyInstalled)).toBeNull();
  fail = false;
  await user.click(screen.getByRole("button", { name: enSettings.engine.packages.refreshInstalled }));
  await user.type(screen.getByLabelText(enSettings.engine.packages.filterAriaLabel), "missing{Enter}");
  expect(await screen.findByText(enSettings.engine.packages.emptySearch)).toBeVisible();
});

it("drops results, notices and late replies when the active distribution changes", async () => {
  let finish!: (rows: unknown[]) => void;
  const pending = new Promise<unknown[]>((resolve) => { finish = resolve; });
  let info = engine;
  mocks.invoke.mockImplementation(async (cmd: string) => {
    if (cmd === "latex_engine_info") return info;
    if (cmd === "tlmgr_search") return pending;
    if (cmd === "tlmgr_installed" && info === engine) return ["pgf"];
    return [];
  });
  useEngineStore.setState({ packageNotice: "Old tree" });
  openPackages();
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(enSettings.engine.packages.filterAriaLabel), "tikz{Enter}");
  expect(screen.getByText(enSettings.engine.packages.searching)).toBeVisible();
  info = { ...engine, tlmgr: "/new/tlmgr" };
  await act(async () => useEngineStore.getState().refresh());
  await act(async () => finish([{ name: "stale-result", description: "Old" }]));
  expect(screen.queryByText("stale-result")).toBeNull();
  expect(screen.queryByText("Old tree")).toBeNull();
  expect(screen.queryByText(enSettings.engine.packages.tree.both)).toBeNull();
  expect(screen.getByLabelText(enSettings.engine.packages.filterAriaLabel)).toHaveValue("");
  expect(useEngineStore.getState().installed).toEqual([]);
});
