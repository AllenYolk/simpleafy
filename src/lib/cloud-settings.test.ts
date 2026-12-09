// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { readLocalSnapshot } from "@/lib/settings-file/transfer";
import { useSettingsStore } from "@/store/settings";
import { readCloudSettings, withoutLocalOnlySettings } from "./cloud-settings";

describe("cloud-settings local-only exclusions", () => {
  it("returns a document without local-only paths unchanged", () => {
    const document = { appearance: { editor: { fontSize: 15 } } };
    expect(withoutLocalOnlySettings(document)).toBe(document);
  });

  it("keeps the default LaTeX engine per machine", () => {
    expect(
      withoutLocalOnlySettings({
        engine: { defaultLatexEngine: "latexmk" },
        appearance: { editor: { fontSize: 16 } },
      }),
    ).toEqual({ appearance: { editor: { fontSize: 16 } } });

    useSettingsStore.setState({ defaultLatexEngine: "tectonic", editorFontSize: 14 });
    const read = readCloudSettings(
      { engine: { defaultLatexEngine: "latexmk" }, appearance: { editor: { fontSize: 16 } } },
      readLocalSnapshot(null, "system"),
    );
    if (!read.ok) throw new Error("expected readable settings");
    expect(read.changed).toEqual(["appearance.editor.fontSize"]);
  });

  it("keeps terminal shell choices per machine while syncing other terminal preferences", () => {
    expect(
      withoutLocalOnlySettings({
        appearance: { terminal: { shell: "zsh", shellPath: "/bin/zsh", scrollback: 10000 } },
      }),
    ).toEqual({ appearance: { terminal: { scrollback: 10000 } } });

    useSettingsStore.setState({
      terminalShell: "auto",
      terminalShellPath: "",
      terminalScrollback: 5000,
    });
    const read = readCloudSettings(
      {
        appearance: {
          terminal: { shell: "zsh", shellPath: "/opt/homebrew/bin/zsh", scrollback: 10000 },
        },
      },
      readLocalSnapshot(null, "system"),
    );
    if (!read.ok) throw new Error("expected readable settings");
    expect(read.changed).toEqual(["appearance.terminal.scrollback"]);
  });

  it("strips legacy local-only commandNetwork without affecting other keys", () => {
    expect(
      withoutLocalOnlySettings({
        appearance: { editor: { fontSize: 15 } },
        research: { commandNetwork: true },
      }),
    ).toEqual({ appearance: { editor: { fontSize: 15 } } });
  });
});
