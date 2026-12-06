// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { readLocalSnapshot } from "@/lib/settings-file/transfer";
import { useSettingsStore } from "@/store/settings";
import { readCloudSettings, withoutLocalOnlySettings } from "./cloud-settings";

describe("settings that stay on each computer", () => {
  it("returns a document without them unchanged", () => {
    const document = { experimentation: { notes: true } };
    expect(withoutLocalOnlySettings(document)).toBe(document);
  });

  it("keeps the default LaTeX engine on each computer, since latexmk needs TeX installed there", () => {
    expect(
      withoutLocalOnlySettings({
        engine: { defaultLatexEngine: "latexmk" },
        experimentation: { notes: true },
      }),
    ).toEqual({ experimentation: { notes: true } });
    useSettingsStore.setState({ defaultLatexEngine: "tectonic", notes: false });
    const read = readCloudSettings(
      { engine: { defaultLatexEngine: "latexmk" }, experimentation: { notes: true } },
      readLocalSnapshot(null, "system"),
    );
    if (!read.ok) throw new Error("expected readable settings");
    expect(read.changed).toEqual(["experimentation.notes"]);
  });

  it("applies a 0.4.7 cloud document and drops its browser keys", () => {
    useSettingsStore.setState({ notes: false });
    const read = readCloudSettings(
      {
        experimentation: { webBrowser: true, notes: true },
        appearance: { browser: { homePage: "https://x.org/" } },
      },
      readLocalSnapshot(null, "system"),
    );
    if (!read.ok) throw new Error("expected readable settings");
    expect(read.changed).toEqual(["experimentation.notes"]);
    expect(read.ignored).toEqual([]);
  });

  it("keeps the shell choice on this computer", () => {
    expect(
      withoutLocalOnlySettings({
        appearance: { terminal: { shell: "wsl", shellPath: "C:\\x.exe", fontSize: 14 } },
      }),
    ).toEqual({ appearance: { terminal: { fontSize: 14 } } });
    expect(
      withoutLocalOnlySettings({
        general: { language: "fr" },
        appearance: { terminal: { shell: "wsl", shellPath: "C:\\x.exe" } },
      }),
    ).toEqual({ general: { language: "fr" } });
    const document = { appearance: { terminal: { fontSize: 14 } } };
    expect(withoutLocalOnlySettings(document)).toBe(document);
  });

  it("never applies a shell synced from another computer", () => {
    useSettingsStore.setState({ terminalShell: "auto", terminalShellPath: "", terminalScrollback: 5000 });
    const read = readCloudSettings(
      { appearance: { terminal: { shell: "wsl", shellPath: "C:\\x.exe", scrollback: 10000 } } },
      readLocalSnapshot(null, "system"),
    );
    if (!read.ok) throw new Error("expected readable settings");
    expect(read.changed).toEqual(["appearance.terminal.scrollback"]);
  });
});
