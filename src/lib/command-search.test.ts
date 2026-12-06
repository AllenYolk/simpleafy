import { describe, expect, it } from "vitest";
import { commandAliasSearchText } from "@/lib/command-search";

describe("command palette slash aliases", () => {
  it("indexes every alias with its leading slash", () => {
    const searchText = commandAliasSearchText(["compile", "check"]);
    expect(searchText).toContain("compile");
    expect(searchText).toContain("/compile");
    expect(searchText).toContain("check");
    expect(searchText).toContain("/check");
  });

  it("returns an empty search value when no aliases are registered", () => {
    expect(commandAliasSearchText(undefined)).toBe("");
  });
});
