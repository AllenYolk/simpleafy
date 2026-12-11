import { describe, expect, it } from "vitest";
import { SETTINGS_FIELDS } from "./schema";

function field(path: string) {
  const found = SETTINGS_FIELDS.find((entry) => entry.path === path);
  if (!found) throw new Error(`Missing settings field ${path}`);
  return found;
}

describe("settings schema for studio editor theme (#241)", () => {
  it("accepts studio for light and dark editor theme preferences", () => {
    expect(field("appearance.editor.theme.light").parse("studio")).toEqual({ ok: true, value: "studio" });
    expect(field("appearance.editor.theme.dark").parse("studio")).toEqual({ ok: true, value: "studio" });
  });

  it("accepts per-mode studio color overrides and rejects bare studio key", () => {
    const colorsField = field("appearance.editor.colors");
    expect(
      colorsField.parse({
        "studio-light": { command: "#112233" },
        "studio-dark": { math: "#445566" },
      }),
    ).toEqual({
      ok: true,
      value: {
        "studio-light": { command: "#112233" },
        "studio-dark": { math: "#445566" },
      },
    });

    const invalid = colorsField.parse({ studio: { command: "#112233" } });
    expect(invalid.ok).toBe(false);
  });
});
