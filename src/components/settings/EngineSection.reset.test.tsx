// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import type { EngineInfo } from "@/lib/tauri";
import { useEngineStore } from "@/store/engine";
import { useSettingsStore } from "@/store/settings";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false }));

import { EngineSection } from "./EngineSection";

const engineInfo: EngineInfo = {
  kind: "tinytex",
  lualatex: "/test/tinytex/bin/lualatex",
  tlmgr: "/test/tinytex/bin/tlmgr",
  version: "TeX Live test",
  latexmk: "/test/tinytex/bin/latexmk",
};

describe("Engines latexmk badge", () => {
  it("says MiKTeX needs Perl instead of calling latexmk missing or ready", () => {
    useEngineStore.setState({
      info: {
        ...engineInfo,
        kind: "system",
        latexmk_blocker: { code: "tex.latexmk_needs_perl", params: {} },
      },
      loaded: true,
    });
    render(<EngineSection />);
    expect(screen.getByText(enSettings.engine.latexmkNeedsPerl)).toBeInTheDocument();
    expect(screen.queryByText(enSettings.engine.latexmkMissing)).toBeNull();
  });

  it("keeps the missing badge when there is no latexmk at all", () => {
    useEngineStore.setState({
      info: {
        ...engineInfo,
        latexmk: null,
        latexmk_blocker: { code: "tex.latexmk_missing", params: {} },
      },
      loaded: true,
    });
    render(<EngineSection />);
    expect(screen.getByText(enSettings.engine.latexmkMissing)).toBeInTheDocument();
    expect(screen.queryByText(enSettings.engine.latexmkNeedsPerl)).toBeNull();
  });
});

describe("Engines reset", () => {
  beforeEach(() => {
    localStorage.clear();
    useSettingsStore.getState().setDefaultLatexEngine("tectonic");
    useSettingsStore.getState().setAccentColor("#db2777");
    useEngineStore.setState({
      info: engineInfo,
      installed: ["biblatex", "fontspec"],
      loaded: true,
      partialDownloadBytes: 42_000,
    });
  });

  it("resets the default engine and latexdiff after confirmation and preserves installed engine state", () => {
    useSettingsStore.getState().setDefaultLatexEngine("latexmk");

    useSettingsStore.getState().setLatexdiffMarkupStyle("CFONT");
    render(<EngineSection />);

    const reset = screen.getByRole("button", { name: enSettings.reset.button });
    expect(reset).toHaveAccessibleDescription(enSettings.reset.changed);
    fireEvent.click(reset);

    const confirmation = screen.getByRole("alertdialog", {
      name: enSettings.reset.confirmTitle.replace(
        "{{sectionName}}",
        enSettings.engine.sectionName,
      ),
    });
    expect(confirmation).toHaveTextContent(
      enSettings.engine.resetDescription,
    );
    expect(useSettingsStore.getState().defaultLatexEngine).toBe("latexmk");

    fireEvent.click(
      within(confirmation).getByRole("button", { name: enSettings.reset.button }),
    );

    expect(useSettingsStore.getState().defaultLatexEngine).toBe("tectonic");
    expect(useSettingsStore.getState().latexdiffMarkupStyle).toBe("UNDERLINE");
    expect(localStorage.getItem("simpleafy.defaultLatexEngine")).toBe("tectonic");
    expect(reset).not.toHaveAccessibleDescription();
    expect(useEngineStore.getState()).toMatchObject({
      info: engineInfo,
      installed: ["biblatex", "fontspec"],
      loaded: true,
      partialDownloadBytes: 42_000,
    });
    expect(useSettingsStore.getState().accentColor).toBe("#db2777");
    expect(localStorage.getItem("simpleafy.accent")).toBe("#db2777");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
