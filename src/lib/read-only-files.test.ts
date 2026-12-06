// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useFilesStore } from "@/store/files";
import { activeFileReadOnly, useActiveFileReadOnly } from "./read-only-files";

beforeEach(() => {
  useFilesStore.setState({ projectId: "paper", activePath: "main.tex", manifestHome: "library", tree: [] });
});

describe("read-only files", () => {
  it("leaves an ordinary file editable", () => {
    expect(activeFileReadOnly()).toBe(false);
    expect(renderHook(() => useActiveFileReadOnly()).result.current).toBe(false);
  });
});
