import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EDITOR_THEME_IDS, editorThemeSurface } from "../lib/editor-themes";

const styles = readFileSync(new URL("./globals.css", import.meta.url), "utf8").replace(/\r\n/gu, "\n");

function sourceFiles(root: URL): string[] {
  const directory = fileURLToPath(root);
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.(css|tsx?)$/.test(path) && !path.includes("node_modules") && !/\.test\.tsx?$/.test(path))
    .map((path) => join(directory, path));
}

describe("desktop scrollbars", () => {
  it("draws one thin, light thumb that shows only over its own scroller", () => {
    expect(styles).toContain(":where(body, body *)::-webkit-scrollbar {\n  width: 8px;\n  height: 8px;");
    expect(styles).toContain(":where(body, body *) {\n  --ofl-scroll-thumb: transparent;\n}");
    expect(styles).toContain(
      ":root {\n  --ofl-scroll-thumb-ink: oklch(0.5 0.04 250);\n  --ofl-scroll-thumb-mix: 14%;\n  --ofl-scroll-thumb-active-mix: 28%;\n}",
    );
    expect(styles).toContain(
      ".dark {\n  --ofl-scroll-thumb-ink: var(--foreground);\n  --ofl-scroll-thumb-mix: 16%;\n  --ofl-scroll-thumb-active-mix: 30%;\n}",
    );
    expect(styles).toContain(
      ":where(body, body *):hover {\n  --ofl-scroll-thumb: color-mix(in srgb, var(--ofl-scroll-thumb-ink) var(--ofl-scroll-thumb-mix), transparent);",
    );
    expect(styles).toContain(
      "border-width: 2px;\n  background-color: color-mix(in srgb, var(--ofl-scroll-thumb-ink) var(--ofl-scroll-thumb-active-mix), transparent);",
    );
    expect(styles).toContain("border: 3.5px solid transparent;\n  border-radius: 999px;\n  background: var(--ofl-scroll-thumb) padding-box;");
    expect(styles).toContain(":where(body, body *)::-webkit-scrollbar-thumb:hover,");
  });

  it("never sets the standard scrollbar properties that switch WebKit back to the native scroller", () => {
    const offenders = [new URL("../", import.meta.url), new URL("../../packages/", import.meta.url)]
      .flatMap(sourceFiles)
      .filter((path) => /scrollbar-width:\s*thin|scrollbar-color\s*:|scrollbarWidth:\s*"thin"|scrollbarColor\s*:/.test(readFileSync(path, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("assistant composer container queries", () => {
  it("shows labels by default and collapses them as space narrows, the approval label with Plan and Web", () => {
    const promptsBreakpoint = styles.indexOf(
      "@container ai-composer (max-width: 34rem)",
    );
    const modelBreakpoint = styles.indexOf(
      "@container ai-composer (max-width: 28rem)",
    );

    expect(promptsBreakpoint).toBeGreaterThan(-1);
    expect(modelBreakpoint).toBeGreaterThan(promptsBreakpoint);
    const promptsRules = styles.slice(promptsBreakpoint, modelBreakpoint);

    expect(promptsRules).toMatch(/\.ai-composer-prompts-value\s*\{\s*display: none;/u);
    expect(promptsRules).toMatch(/\.ai-composer-prompts-icon\s*\{\s*display: block;/u);
    expect(promptsRules).toMatch(/\.ai-composer-prompts-trigger\s*\{[^}]*width: 2\.5rem;/su);
    expect(styles.match(/\.ai-composer-prompts-value\s*\{[^}]*display:\s*none;/gsu)).toHaveLength(1);
    const planBreakpoint = styles.indexOf("@container ai-composer (max-width: 43rem)");
    expect(planBreakpoint).toBeGreaterThan(-1);
    expect(promptsBreakpoint).toBeGreaterThan(planBreakpoint);
    expect(styles.slice(planBreakpoint, promptsBreakpoint)).toMatch(
      /\.ai-composer-web-value,\s*\.ai-composer-approval-value\s*\{\s*display: none;/u,
    );
    expect(styles.match(/\.ai-composer-approval-value\s*\{[^}]*display:\s*none;/gsu)).toHaveLength(1);
    expect(styles).not.toContain(
      ".ai-composer-persona .ai-composer-persona-trigger > svg:last-child",
    );
  });

  it("compacts persistent controls before the narrow horizontal-scroll fallback", () => {
    const compactBreakpoint = styles.indexOf(
      "@container ai-composer (max-width: 24rem)",
    );
    const compactRules = styles.slice(
      compactBreakpoint,
      styles.indexOf("@media (prefers-reduced-motion: reduce)", compactBreakpoint),
    );

    expect(compactBreakpoint).toBeGreaterThan(-1);
    expect(compactRules).toMatch(
      /\.ai-composer-controls-left,\s*\.ai-composer-controls-right\s*\{\s*gap: 0\.125rem;/u,
    );
    expect(compactRules).toMatch(
      /\.ai-composer-attach,\s*\.ai-composer-plan,\s*\.ai-composer-figure,\s*\.ai-composer-mic,\s*\.ai-composer-web,\s*\.ai-composer-effort \.ai-composer-effort-trigger,\s*\.ai-composer-usage\s*\{[^}]*width: 1\.5rem;/su,
    );
    expect(compactRules).toMatch(/\.ai-composer-attach[^}]*width: 1\.5rem;/su);
    expect(compactRules).toMatch(
      /\.ai-composer-approval-trigger[^}]*width: 2\.75rem;[^}]*padding-left: 0\.375rem;[^}]*padding-right: 0\.125rem;/su,
    );
    expect(compactRules).toMatch(/\.ai-composer-prompts-trigger[^}]*width: 1\.5rem;/su);
    expect(compactRules).toMatch(/\.ai-composer-prompts-chevron\s*\{\s*display: none;/u);
    expect(compactRules).toMatch(/\.ai-model-selector-trigger[^}]*width: 2\.25rem;/su);
    expect(compactRules).toMatch(/\.ai-composer-submit[^}]*width: 1\.75rem;/su);

  });
});

describe("resizable panels", () => {
  it("drops the percentage max-height react-resizable-panels sets inline", () => {
    expect(styles).toMatch(
      /\[data-panel\],\s*\[data-panel\] > div\s*\{\s*max-height: none !important;\s*\}/u,
    );
  });
});

describe("app font", () => {
  it("leads every interface font stack with the chosen app font", () => {
    const stacks = [...styles.matchAll(/--font-sans:\s*([^;]+);/gu)].map(([, stack]) => stack);
    expect(stacks).toHaveLength(5);
    for (const stack of stacks) expect(stack.startsWith('var(--app-font, "Geist"), ')).toBe(true);
  });
});

describe("Direction A dual-layer surface tokens", () => {
  it("defines exact Layer 0 and Layer 1 semantic tokens for light and dark defaults", () => {
    expect(styles).toContain("--workspace-shell: #ECEEF2;");
    expect(styles).toContain("--sidebar: #ECEEF2;");
    expect(styles).toContain("--surface-card: #FFFFFF;");
    expect(styles).toContain("--surface-card-border: rgba(15, 23, 42, 0.085);");
    expect(styles).toContain("--nav-track: rgba(15, 23, 42, 0.055);");
    expect(styles).toContain("--nav-rail-active: #FFFFFF;");
    expect(styles).toContain("--nav-item-active: #FFFFFF;");
    expect(styles).toContain("--pdf-well: #F2F4F7;");
    expect(styles).toContain("--pdf-page-border: rgba(15, 23, 42, 0.07);");
    expect(styles).toContain("--composer-surface: #F6F7FA;");
    expect(styles).toContain("--signal: #355E85;");

    expect(styles).toContain("--workspace-shell: #0D0E12;");
    expect(styles).toContain("--sidebar: #0D0E12;");
    expect(styles).toContain("--surface-card: #15171C;");
    expect(styles).toContain("--surface-card-border: rgba(255, 255, 255, 0.085);");
    expect(styles).toContain("--nav-track: rgba(255, 255, 255, 0.055);");
    expect(styles).toContain("--nav-rail-active: #1D2028;");
    expect(styles).toContain("--nav-item-active: #1C1F26;");
    expect(styles).toContain("--pdf-well: #101216;");
    expect(styles).toContain("--pdf-dark-page: #1D1F25;");
    expect(styles).toContain("--pdf-dark-text: #ECEEF2;");
    expect(styles).toContain("--pdf-page-border: rgba(255, 255, 255, 0.09);");
    expect(styles).toContain("--composer-surface: #1B1E25;");
    expect(styles).toContain("--signal: #8DB4DC;");
  });

  it("restores classic high-contrast syntax colors for system default and scopes muted studio palette to [data-editor-theme=\"studio\"] (#224/#241)", () => {
    expect(styles).toContain('[data-editor-theme="system"] {');
    expect(styles).toContain('.dark [data-editor-theme="system"]');
    // System theme must never declare --cm-theme-* overrides so it inherits the classic :root / .dark palette
    const systemAndRootBlock = styles.slice(0, styles.indexOf('[data-editor-theme="studio"]'));
    expect(systemAndRootBlock).not.toContain("--cm-theme-");
    // Classic Light & Dark high-contrast syntax palette remains intact in :root and .dark
    expect(systemAndRootBlock).toContain("--cm-keyword: #cf222e;");
    expect(systemAndRootBlock).toContain("--cm-tag: #116329;");
    expect(systemAndRootBlock).toContain("--cm-meta: #6639ba;");
    expect(systemAndRootBlock).toContain("--cm-keyword: #ff7b72;");
    expect(systemAndRootBlock).toContain("--cm-tag: #7ee787;");
    expect(systemAndRootBlock).toContain("--cm-meta: #d2a8ff;");
    // Direction A muted syntax palette is strictly scoped to [data-editor-theme="studio"]
    expect(styles).toContain('[data-editor-theme="studio"] {');
    expect(styles).toContain('.dark [data-editor-theme="studio"]');
    const studioBlock = styles.slice(
      styles.indexOf('[data-editor-theme="studio"]'),
      styles.indexOf('[data-editor-theme="linear"]'),
    );
    expect(studioBlock).toContain("--cm-theme-structure: #355E85;");
    expect(studioBlock).toContain("--cm-theme-environment: #387062;");
    expect(studioBlock).toContain("--cm-theme-math: #296964;");
    expect(studioBlock).toContain("--cm-theme-reference: #675796;");
    expect(studioBlock).toContain("--cm-theme-value: #8F6130;");
    expect(studioBlock).toContain("--cm-theme-structure: #8DB4DC;");
    expect(studioBlock).toContain("--cm-theme-environment: #85B5A6;");
    expect(studioBlock).toContain("--cm-theme-math: #83BFB8;");
    expect(studioBlock).toContain("--cm-theme-reference: #B3A6DE;");
    expect(studioBlock).toContain("--cm-theme-value: #D4AE80;");
    expect(studioBlock).toContain("--font-smoothing: auto;");
    expect(studioBlock).toContain("--font-smoothing: antialiased;");
    // Every built-in non-system theme still defines its own palette untouched
    for (const theme of EDITOR_THEME_IDS.filter((id) => id !== "system")) {
      expect(styles).toContain(`[data-editor-theme="${theme}"] {`);
    }
  });

  it("drops floating card chrome in Zen mode and fullscreen", () => {
    expect(styles).toContain(".workspace-card {");
    expect(styles).toContain('[data-zen="true"] .workspace-card');
    expect(styles).toContain(".workspace-card:fullscreen");
  });
});

describe("Zen mode editor width", () => {
  it("never narrows the editor to a centered column", () => {
    expect(styles).not.toMatch(/\[data-zen[^\]]*\][^{]*\.cm-(scroller|content)[^{]*\{[^}]*(padding-inline|max-width)/u);
  });
});

describe("text selection policy", () => {
  const unlayered = (() => {
    let depth = 0;
    let layerDepth = -1;
    let out = "";
    for (let index = 0; index < styles.length; index += 1) {
      const char = styles[index];
      if (char === "{") {
        if (layerDepth < 0 && /@layer[^;{]*$/u.test(styles.slice(Math.max(0, index - 80), index))) {
          layerDepth = depth;
        }
        depth += 1;
      } else if (char === "}") {
        depth -= 1;
        if (depth === layerDepth) {
          layerDepth = -1;
          continue;
        }
      }
      if (layerDepth < 0) out += char;
    }
    return out;
  })();

  const block = (selector: RegExp) => selector.exec(unlayered)?.[1] ?? "";

  it("makes interface text unselectable by default", () => {
    const rule = block(/(?:^|\n)html,\s*body\s*\{([^}]*)\}/u);
    expect(rule).toMatch(/-webkit-user-select:\s*none;/u);
    expect(rule).toMatch(/(?:^|[^-])user-select:\s*none;/u);
  });

  it("keeps every editable surface selectable", () => {
    const rule = block(
      /input,\s*textarea,\s*\[contenteditable\]:not\(\[contenteditable="false"\]\),\s*\.cm-editor \.cm-content\s*\{([^}]*)\}/u,
    );
    expect(rule).toMatch(/-webkit-user-select:\s*text;/u);
    expect(rule).toMatch(/(?:^|[^-])user-select:\s*text;/u);
  });

  it("writes the WebKit prefix next to every user-select declaration", () => {
    const plain = styles.match(/(?:^|[^-])user-select:\s*[a-z]+/gu) ?? [];
    const prefixed = styles.match(/-webkit-user-select:\s*[a-z]+/gu) ?? [];
    expect(plain.length).toBeGreaterThan(0);
    expect(prefixed).toHaveLength(plain.length);
  });

  it("shows the arrow over interface text and the I-beam only where text can be selected", () => {
    expect(styles).toMatch(/body\s*\{[^}]*cursor:\s*default;/u);
    expect(styles).toMatch(
      /\.select-text,\s*\.select-all,\s*\.cm-editor \.cm-content\[contenteditable="false"\]\s*\{\s*cursor:\s*auto;\s*\}/u,
    );
  });

  it("uses no outline, ring or shadow ring in the selection rules", () => {
    expect(block(/(?:^|\n)html,\s*body\s*\{([^}]*)\}/u)).not.toMatch(/outline|ring|box-shadow/u);
  });
});

describe("text smoothing", () => {
  const smoothingOn = { light: "auto", dark: "antialiased" } as const;

  it("keeps the system's smoothing for dark text on light surfaces and thins only light text on dark ones", () => {
    expect(styles).toMatch(/\n {2}body \{[^}]*-webkit-font-smoothing: var\(--font-smoothing\);/u);
    expect(styles).toMatch(/\n {2}:root \{[^}]*--font-smoothing: auto;/u);
    expect(styles).toMatch(/\n {2}\.dark \{[^}]*--font-smoothing: antialiased;/u);
  });

  it("gives every editor theme the smoothing of the surface it draws on", () => {
    for (const theme of EDITOR_THEME_IDS.filter((id) => id !== "system")) {
      const block = new RegExp(`\\[data-editor-theme="${theme}"\\] \\{([^}]*)\\}`, "u").exec(styles)?.[1] ?? "";
      expect(block, theme).toContain(`--font-smoothing: ${smoothingOn[editorThemeSurface(theme, "light")]};`);
    }
  });

  it("never fixes the smoothing outside the surface tokens", () => {
    const fixed =
      /-webkit-font-smoothing:\s*(?!var\()[a-z]|WebkitFontSmoothing:\s*["'`](?!var\()[a-z]|\s(?:subpixel-)?antialiased[\s"'`]|["'`](?:subpixel-)?antialiased\s/u;
    const roots = [new URL("../", import.meta.url), new URL("../../packages/", import.meta.url)];
    const offenders = roots.flatMap(sourceFiles).filter((file) => fixed.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
