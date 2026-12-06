// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ openProjectLocation: vi.fn(async () => undefined) }));

vi.mock("@/lib/open-location", () => ({ openProjectLocation: mocks.openProjectLocation }));

import { navigateToProjectRange } from "./navigation";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("navigateToProjectRange", () => {
  it("opens the file at its range and leaves the PDF-only view for the editor", async () => {
    await navigateToProjectRange({ path: "chapters/intro.tex", range: { from: 5, to: 9 } });

    expect(mocks.openProjectLocation).toHaveBeenCalledExactlyOnceWith(
      { path: "chapters/intro.tex", range: { from: 5, to: 9 } },
      { pdfView: "editor" },
    );
  });

  it("keeps the source a jump came from out of the request", async () => {
    await navigateToProjectRange({ path: "main.tex", range: { from: 0, to: 1 }, source: "outline" });

    expect(mocks.openProjectLocation).toHaveBeenCalledExactlyOnceWith(
      { path: "main.tex", range: { from: 0, to: 1 } },
      { pdfView: "editor" },
    );
  });
});
