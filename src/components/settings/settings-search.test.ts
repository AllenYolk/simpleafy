import { describe, expect, it } from "vitest";
import enCloud from "@/i18n/locales/en/cloud.json" with { type: "json" };
import enCore from "@/i18n/locales/en/core.json" with { type: "json" };
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { SHORTCUT_DEFINITIONS } from "@/store/shortcuts";
import {
  bestSettingsHit,
  buildSettingsIndex,
  cleanCatalogText,
  matchSettingsSections,
  normalizeSearchText,
  searchSettings,
  SETTINGS_SEARCH_EXCLUDED,
  SETTINGS_SEARCH_SECTIONS,
  SETTINGS_SEARCH_SOURCES,
  SETTINGS_SEARCH_TABS,
  settingsTabFor,
  type CatalogPath,
  type SettingsSearchHit,
  type SettingsSearchIndex,
} from "./settings-search";

const BUNDLES: Record<string, unknown> = {
  cloud: enCloud,
  core: enCore,
  settings: enSettings,
  shell: enShell,
};

const SETTINGS_CATALOGS: ReadonlySet<string> = new Set(["core", "settings", "shell"]);

function lookup(path: CatalogPath): unknown {
  const [namespace, ...keys] = path;
  let node: unknown = BUNDLES[namespace];
  for (const key of keys) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

const nav = enShell.settings.nav as Record<string, string>;
const SECTIONS = SETTINGS_SEARCH_SECTIONS.filter((id) => id !== "developer").map((id) => ({
  id,
  label: nav[id] ?? id,
}));
const index = buildSettingsIndex(lookup, "en", "linux");

function rowLabels(entries: SettingsSearchIndex, section?: string): string[] {
  return [...entries]
    .filter(([id]) => section === undefined || id === section)
    .flatMap(([, entry]) => entry.rows.map((row) => row.label));
}

function samePath(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, position) => key === b[position]);
}

describe("settings search index", () => {
  it("does not send authors to removed editing modes", () => {
    for (const query of ["typst", "visual mode", "visual editing"]) {
      expect(matchSettingsSections(index, SECTIONS, query), query).toEqual([]);
    }
  });

  it("does not index the removed accent picker", () => {
    expect(rowLabels(index, "appearance")).not.toContain("Accent color");
  });

  it("does not search removed tour controls or restart links", () => {
    expect(matchSettingsSections(index, SECTIONS, "guided tours")).toEqual([]);
    expect(matchSettingsSections(index, SECTIONS, "start tour")).toEqual([]);
  });

  it("finds a setting by its row label", () => {
    expect(matchSettingsSections(index, SECTIONS, "font size")).toEqual(["appearance"]);
    expect(matchSettingsSections(index, SECTIONS, "zotero")).toEqual(["integrations"]);
    expect(matchSettingsSections(index, SECTIONS, "cloud sync")).toContain("integrations");
    expect(bestSettingsHit(searchSettings(index, SECTIONS, "cloud sync"))).toBe("integrations");
    expect(matchSettingsSections(index, SECTIONS, "dropbox")).toEqual(["integrations"]);
    expect(settingsTabFor(["auto", "label"])).toBe("cloud");
    expect(settingsTabFor(["computer", "label"])).toBe("cloud");
    expect(settingsTabFor(["s3", "bucket"])).toBe("cloud");
  });

  it("does not index the removed Snippets settings section", () => {
    expect([...index.keys()]).not.toContain("snippets");
    expect(matchSettingsSections(index, SECTIONS, "fast math")).toEqual([]);
    expect(matchSettingsSections(index, SECTIONS, "tab expands a trigger")).toEqual([]);
  });

  it("does not index the removed settings file card", () => {
    expect(matchSettingsSections(index, SECTIONS, "export settings")).toEqual([]);
    expect(matchSettingsSections(index, SECTIONS, "settings json")).not.toContain("general");
    expect(rowLabels(index, "general")).not.toContain("Application Settings");
    expect(matchSettingsSections(index, SECTIONS, "whole number steps")).toEqual([]);
  });

  it("matches the section title and every word of the query", () => {
    expect(matchSettingsSections(index, SECTIONS, "keyboard shortcuts")).toEqual(["shortcuts"]);
    expect(matchSettingsSections(index, SECTIONS, "zotero qqqzzz")).toEqual([]);
  });

  it("returns every section with no rows when the query is blank", () => {
    expect(searchSettings(index, SECTIONS, "   ")).toEqual(SECTIONS.map(({ id }) => ({ id, rows: [] })));
  });

  it("gives each matching row the catalog path it came from", () => {
    const [appearance] = searchSettings(index, SECTIONS, "editor font size");
    expect(appearance.id).toBe("appearance");
    expect(appearance.rows[0]).toEqual({
      label: enSettings.appearance.editor.fontSize.label,
      path: ["appearance", "editor", "fontSize"],
    });
  });

  it("ignores case, accents and markup", () => {
    expect(normalizeSearchText("  Thème   SOMBRE ")).toBe("theme sombre");
    expect(cleanCatalogText("Open <strong>{{name}}</strong> now")).toBe("Open now");
    expect(cleanCatalogText("Settings > <scr<b>ipt>Shortcuts")).toBe("Settings > Shortcuts");
  });

  it("matches words from their start, so a short query does not match every section", () => {
    const hits = searchSettings(index, SECTIONS, "ai");
    expect(bestSettingsHit(hits)).toBe("ai");
    expect(hits.length).toBeLessThan(SECTIONS.length);
    const rows = hits.flatMap((hit) => hit.rows.map((row) => row.label));
    expect(rows).not.toContain("Theme customization");
    expect(rows).not.toContain("Auto-close math");
  });

  it("opens the section whose title matches, then a row label, then other text", () => {
    expect(bestSettingsHit(searchSettings(index, SECTIONS, "overleaf"))).toBe("integrations");
    expect(bestSettingsHit(searchSettings(index, SECTIONS, "keyboard"))).toBe("shortcuts");
    expect(bestSettingsHit([])).toBeNull();
  });

  it("stays on the open section when it matches as well as the best one", () => {
    const tied: SettingsSearchHit[] = [
      { id: "general", rows: [], match: "keyword" },
      { id: "dictionary", rows: [], match: "keyword" },
      { id: "downloads", rows: [], match: "text" },
    ];
    expect(bestSettingsHit(tied)).toBe("general");
    expect(bestSettingsHit(tied, "dictionary")).toBe("dictionary");
    expect(bestSettingsHit(tied, "downloads")).toBe("general");
  });

  it("still finds text inside words for scripts written without spaces", () => {
    const cjk: SettingsSearchIndex = new Map([
      ["appearance", { text: normalizeSearchText("编辑器字体大小"), keywords: "", rows: [] }],
    ]);
    const sections = [{ id: "appearance" as const, label: "外观" }];
    expect(matchSettingsSections(cjk, sections, "字体")).toEqual(["appearance"]);
    const latin: SettingsSearchIndex = new Map([
      ["appearance", { text: normalizeSearchText("Install and repair"), keywords: "", rows: [] }],
    ]);
    expect(matchSettingsSections(latin, [{ id: "appearance" as const, label: "Look" }], "ai")).toEqual([]);
  });

  it("reads a character outside the Basic Multilingual Plane before a term as one character", () => {
    const sections = [{ id: "appearance" as const, label: "Look" }];
    const entry = (text: string): SettingsSearchIndex =>
      new Map([["appearance", { text: normalizeSearchText(text), keywords: "", rows: [] }]]);
    expect(matchSettingsSections(entry("\u{1D400}ai budget"), sections, "ai")).toEqual([]);
    expect(matchSettingsSections(entry("\u{1F600}ai budget"), sections, "ai")).toEqual(["appearance"]);
    expect(matchSettingsSections(entry("\uDC00ai budget"), sections, "ai")).toEqual(["appearance"]);
    expect(matchSettingsSections(entry("\u{20000}ai budget"), sections, "ai")).toEqual(["appearance"]);
  });

  it("keeps dialog and sign-in titles out of the matching rows", () => {
    const labels = [...index.values()].flatMap((entry) => entry.rows.map((row) => row.label));
    for (const transient of [
      enSettings.proofreading.clear.title,
      enSettings.ai.providers.removeDialog.title,
      enSettings.ai.models.deleteDialog.title,
      enSettings.mcp.servers.remove.title,
      enSettings.mcp.servers.empty.title,
      enSettings.mcp.import.title,
      enSettings.mcp.import.duplicates.overwrite.label,
      enSettings.mcp.registry.title,
    ]) {
      expect(labels, transient).not.toContain(transient);
    }
    expect(labels).toContain(enSettings.appearance.editor.fontSize.label);
    expect(labels).toContain(enSettings.ai.agents.custom.label);
  });

  it("still finds the section from the words of a flow that is not a row", () => {
    expect(bestSettingsHit(searchSettings(index, SECTIONS, "official mcp registry"))).toBe("cliAgents");
  });

  it("files the assistant's MCP servers under CLI Agents and the Simpleafy MCP server under Integrations", () => {
    expect(bestSettingsHit(searchSettings(index, SECTIONS, "agent mcp servers"))).toBe("cliAgents");
    expect(bestSettingsHit(searchSettings(index, SECTIONS, "mcp servers"))).toBe("cliAgents");
    expect(bestSettingsHit(searchSettings(index, SECTIONS, "simpleafy mcp server"))).toBe("integrations");
    expect(rowLabels(index, "cliAgents")).toContain(enSettings.mcp.servers.title);
    expect(rowLabels(index, "integrations")).not.toContain(enSettings.mcp.servers.title);
    expect(rowLabels(index, "integrations")).toContain(enSettings.mcp.section.title);
  });

  it("files the browser sign-in copy under Integrations, with the online LaTeX account", () => {
    expect(rowLabels(index, "integrations")).toContain(enSettings.integrations.cookies.label);
    expect(rowLabels(index, "appearance")).not.toContain(enSettings.integrations.cookies.label);
    expect(settingsTabFor(["integrations", "cookies"])).toBe("overleaf");
  });

  it("indexes only the file manager rows this platform shows", () => {
    const labels = enSettings.systemIntegration;
    const mac = rowLabels(buildSettingsIndex(lookup, "en", "macos"), "general");
    const windows = rowLabels(buildSettingsIndex(lookup, "en", "windows"), "general");
    const linux = rowLabels(index, "general");
    expect(mac).toContain(labels.quickAction.label);
    expect(mac).not.toContain(labels.explorerMenu.label);
    expect(mac).not.toContain(labels.dolphin.label);
    expect(windows).toContain(labels.explorerMenu.label);
    expect(windows).not.toContain(labels.quickAction.label);
    expect(windows).not.toContain(labels.nemo.label);
    expect(linux).toEqual(expect.arrayContaining([labels.dolphin.label, labels.folderOpenWith.label]));
    expect(linux).not.toContain(labels.quickAction.label);
    const macIndex = buildSettingsIndex(lookup, "en", "macos");
    expect(matchSettingsSections(macIndex, SECTIONS, "dolphin")).toEqual([]);
    expect(matchSettingsSections(index, SECTIONS, "dolphin")).toEqual(["general"]);
  });

  it("finds Shift+Enter and the shell picker in Appearance", () => {
    expect(bestSettingsHit(searchSettings(index, SECTIONS, "shift enter"))).toBe("appearance");
    expect(rowLabels(index, "appearance")).toEqual(
      expect.arrayContaining([
        enSettings.appearance.terminal.shell.label,
        enSettings.appearance.terminal.shiftEnter.label,
        enSettings.appearance.terminal.scrollback.label,
        enSettings.appearance.terminal.confirmClose.label,
      ]),
    );
  });

  it("hides the Option-as-Meta row off macOS", () => {
    const label = enSettings.appearance.terminal.optionIsMeta.label;
    const mac = rowLabels(buildSettingsIndex(lookup, "en", "macos"), "appearance");
    const windows = rowLabels(buildSettingsIndex(lookup, "en", "windows"), "appearance");
    expect(mac).toContain(label);
    expect(windows).not.toContain(label);
    expect(rowLabels(index, "appearance")).not.toContain(label);
  });

  it("leaves error and toast text out of the index", () => {
    const failed = enShell.settings.data.storage.error;
    expect(failed).toBeTruthy();
    expect(index.get("data")?.text).not.toContain(normalizeSearchText(failed));
  });

  it("does not index the removed HTML dark mode setting under appearance", () => {
    expect(rowLabels(index, "appearance")).not.toContain("Web page dark mode");
    expect(index.get("appearance")?.text).not.toContain("web page dark mode");
  });

  it("does not index the removed Background pattern setting under appearance", () => {
    expect(rowLabels(index, "appearance")).not.toContain("Background pattern");
    expect(index.get("appearance")?.text).not.toContain("background pattern");
  });

  it("does not index the removed Dock placement setting under appearance", () => {
    expect(rowLabels(index, "appearance")).not.toContain("Dock placement");
    expect(index.get("appearance")?.text).not.toContain("dock placement");
  });

  it("does not index the removed App font size setting under appearance while keeping Zoom", () => {
    expect(rowLabels(index, "appearance")).not.toContain("App font size");
    expect(
      index.get("appearance")?.rows.some((row) => row.path.join(".") === "appearance.app.fontSize"),
    ).toBe(false);
    expect(index.get("appearance")?.text).not.toContain("scale text across menus, panels, and buttons");
    expect(rowLabels(index, "appearance")).toContain(enSettings.appearance.app.zoom.label);
  });

  it("does not index the removed App icon setting under appearance", () => {
    expect(rowLabels(index, "appearance")).not.toContain("App icon");
    expect(index.get("appearance")?.text).not.toContain("app icon");
  });

  it("does not index the removed Editor cursor settings under appearance", () => {
    for (const label of ["Cursor width", "Cursor height", "Cursor blinking", "Cursor color"]) {
      expect(rowLabels(index, "appearance")).not.toContain(label);
    }
    for (const term of ["cursor width", "cursor height", "cursor blinking", "cursor color"]) {
      expect(index.get("appearance")?.text).not.toContain(term);
    }
  });

  it("does not index the removed Terminal appearance controls under appearance while keeping core terminal settings", () => {
    for (const label of [
      "Regular font weight",
      "Bold font weight",
      "Cursor style",
      "Blink cursor",
      "Color theme",
      "Terminal colors",
    ]) {
      expect(rowLabels(index, "appearance")).not.toContain(label);
    }
    expect(rowLabels(index, "appearance")).toContain(enSettings.appearance.terminal.fontSize.label);
    expect(rowLabels(index, "appearance")).toContain(enSettings.appearance.terminal.font.label);
  });

  it("does not index the removed Editor colors section under appearance", () => {
    expect(rowLabels(index, "appearance")).not.toContain("Editor colors");
    expect(
      index.get("appearance")?.rows.some((row) => row.path.join(".").startsWith("appearance.editor.colors")),
    ).toBe(false);
  });

  it("does not index the removed Theme customization section under appearance", () => {
    for (const label of ["Theme customization", "Corner radius", "Scoped CSS declarations"]) {
      expect(rowLabels(index, "appearance")).not.toContain(label);
    }
    expect(
      index.get("appearance")?.rows.some((row) => row.path.join(".").startsWith("appearance.customTheme")),
    ).toBe(false);
    expect(settingsTabFor(["appearance", "customTheme", "radius"])).toBeNull();
  });

  it("does not index the removed Citation Search tab under integrations", () => {
    expect(rowLabels(index, "integrations")).not.toContain("Citations");
    expect(index.get("integrations")?.text).not.toContain("openalex");
    expect(index.get("integrations")?.text).not.toContain("semantic scholar");
  });

  it("does not index the removed alphaXiv tab under integrations", () => {
    expect(index.get("integrations")?.text).not.toContain("alphaxiv");
  });

  it("does not index the removed Web search tab under integrations", () => {
    expect(rowLabels(index, "integrations")).not.toContain("Web search");
    expect(rowLabels(index, "integrations")).not.toContain("Web search provider");
    expect(index.get("integrations")?.text).not.toContain("web search");
    expect(settingsTabFor(["webSearch", "providerLabel"])).toBeNull();
  });
});

describe("settings search sources", () => {
  it("points every source at a catalog subtree that exists", () => {
    for (const section of SETTINGS_SEARCH_SECTIONS) {
      for (const path of SETTINGS_SEARCH_SOURCES[section]) {
        expect(lookup(path), path.join(".")).toBeDefined();
      }
    }
  });

  it("maps or excludes every settings subtree, so moved strings are not lost", () => {
    const listed = [...Object.values(SETTINGS_SEARCH_SOURCES).flat(), ...SETTINGS_SEARCH_EXCLUDED];
    const subtrees: CatalogPath[] = [
      ...Object.keys(enSettings).map((key): CatalogPath => ["settings", key]),
      ...Object.keys(enShell.settings).map((key): CatalogPath => ["shell", "settings", key]),
    ];
    const missing = subtrees.filter((path) => !listed.some((entry) => samePrefix(entry, path)));
    expect(missing.map((path) => path.join("."))).toEqual([]);
  });

  it("maps or excludes every sibling of a subtree it splits", () => {
    const listed = [...Object.values(SETTINGS_SEARCH_SOURCES).flat(), ...SETTINGS_SEARCH_EXCLUDED];
    const covered = (path: CatalogPath) =>
      listed.some((entry) => samePrefix(entry, path) || samePrefix(path, entry));
    const missing = new Set<string>();
    for (const entry of listed) {
      if (!SETTINGS_CATALOGS.has(entry[0])) continue;
      for (let length = entry[0] === "shell" ? 3 : 2; length < entry.length; length += 1) {
        const parent = entry.slice(0, length) as unknown as CatalogPath;
        const node = lookup(parent);
        if (typeof node !== "object" || node === null) continue;
        for (const key of Object.keys(node)) {
          const child: CatalogPath = [...parent, key];
          if (!covered(child)) missing.add(child.join("."));
        }
      }
    }
    expect([...missing]).toEqual([]);
  });

  it("has search keywords for every section a user can pick", () => {
    const keywords = enShell.settings.search.keywords as Record<string, string>;
    for (const { id } of SECTIONS) expect(keywords[id], id).toBeTruthy();
  });
});

describe("settings search tabs", () => {
  it("names the sub-tab of rows whose keys do not name it", () => {
    expect(settingsTabFor(["appearance", "preview", "darkMode"])).toBe("pdf");
    expect(settingsTabFor(["integrations", "cookies"])).toBe("overleaf");
    expect(settingsTabFor(["shortcuts", "editorKeys"])).toBe("editor");
    expect(settingsTabFor(["downloads", "fonts"])).toBe("fonts");
    expect(settingsTabFor(["mcp", "servers"])).toBe("mcp");
    expect(settingsTabFor(["mcp", "section", "port"])).toBe("simpleafy-mcp");
    expect(settingsTabFor(["appearance", "editor", "fontSize"])).toBeNull();
  });

  it("opens the Application tab for every shortcut row", () => {
    for (const { id } of SHORTCUT_DEFINITIONS) {
      expect(settingsTabFor(["shortcuts", "actions", id, "label"]), id).toBe("application");
    }
  });

  it("returns no sub-tab for Engines rows now that Engines renders without tabs", () => {
    expect(settingsTabFor(["engine", "defaultEngine"])).toBeNull();
    expect(settingsTabFor(["engine", "choices", "latexmk"])).toBeNull();
    expect(settingsTabFor(["engine", "distributions"])).toBeNull();
    expect(settingsTabFor(["engine", "packages"])).toBeNull();
    expect(settingsTabFor(["engine", "tagging"])).toBeNull();
  });

  it("returns no sub-tab for Data Storage rows now that Data Storage renders without tabs", () => {
    expect(settingsTabFor(["settings", "data", "storage"])).toBeNull();
    expect(settingsTabFor(["settings", "data", "recycleBin"])).toBeNull();
    expect(settingsTabFor(["settings", "data", "danger"])).toBeNull();
    expect(settingsTabFor(["checkpoints", "afterCompile"])).toBeNull();
  });

  it("names the default tab for rows on it, so they open from another tab", () => {
    expect(settingsTabFor(["ai", "approvals", "file"])).toBe("mcp");
    expect(settingsTabFor(["ai", "cliAgents", "pdfCapture"])).toBe("mcp");
    expect(settingsTabFor(["ai", "models"])).toBe("providers");
  });

  it("points every tab entry at rows the index has", () => {
    const paths = [...buildSettingsIndex(lookup, "en", "linux").values()].flatMap((entry) =>
      entry.rows.map((row) => row.path.join(".")),
    );
    for (const prefix of Object.keys(SETTINGS_SEARCH_TABS)) {
      expect(
        paths.some((path) => path === prefix || path.startsWith(`${prefix}.`)),
        prefix,
      ).toBe(true);
    }
  });
});

function samePrefix(entry: CatalogPath, path: CatalogPath): boolean {
  return samePath(entry.slice(0, path.length), path);
}

describe("Zen mode settings in the search", () => {
  it("finds the group by its name and its options", () => {
    for (const query of ["zen", "zen mode", "full screen", "show the pdf"]) {
      expect(matchSettingsSections(index, SECTIONS, query), query).toContain("appearance");
    }
    const [appearance] = searchSettings(index, SECTIONS, "go full screen");
    expect(appearance.id).toBe("appearance");
    expect(appearance.rows[0]).toEqual({
      label: enSettings.appearance.zen.fullScreen.label,
      path: ["appearance", "zen", "fullScreen"],
    });
  });

  it("opens the Zen rows on the Project tab", () => {
    expect(settingsTabFor(["appearance", "zen"])).toBe("files");
    expect(settingsTabFor(["appearance", "zen", "showPdf"])).toBe("files");
  });

  it("finds the Zen shortcut on the Shortcuts tab", () => {
    const [shortcuts] = searchSettings(index, SECTIONS, "toggle zen mode");
    expect(shortcuts.id === "shortcuts" || shortcuts.id === "appearance").toBe(true);
    expect(matchSettingsSections(index, SECTIONS, "toggle zen mode")).toContain("shortcuts");
    expect(settingsTabFor(["shortcuts", "actions", "toggleZenMode"])).toBe("application");
  });
});
