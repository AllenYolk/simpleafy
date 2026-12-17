import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const privacy = readFileSync(join(process.cwd(), "docs/Privacy.md"), "utf8");

function cells(feature: string): string[] {
  const line = privacy.split("\n").find((candidate) => candidate.startsWith(`| ${feature}`));
  if (!line) throw new Error(`docs/Privacy.md has no row for ${feature}`);
  return line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
}

describe("docs/Privacy.md", () => {
  it("says that an Ollama Cloud model leaves the Mac", () => {
    const where = cells("Writing AI")[1];
    expect(where).toMatch(/runs on this Mac keeps the request on this Mac/);
    expect(where).toMatch(/Ollama Cloud models/);
    expect(where).toMatch(/forwards their requests/);
    expect(where).not.toMatch(/With Ollama on this Mac the request stays/);
  });

  it("does not offer removing a provider key as a way to stop Writing AI", () => {
    const stop = cells("Writing AI")[4];
    expect(stop).toMatch(/Disable AI/);
    expect(stop).toMatch(/does not stop the requests/);
    expect(stop).toMatch(/another configured provider takes over/);
    expect(stop).toMatch(/CLI agent picked for Tools/);
    expect(stop).not.toMatch(/remove the provider key/i);
  });
});
