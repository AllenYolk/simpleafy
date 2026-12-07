// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import enLibrary from "@/i18n/locales/en/library.json" with { type: "json" };

vi.mock("@/features/project-import", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/project-import")>(),
  importSelectedFile: vi.fn(),
}));

import { ProjectImportMenu } from "./ProjectImportMenu";

describe("ProjectImportMenu", () => {
  it("shows the shared import choices", () => {
    render(
      <ProjectImportMenu
        trigger={() => <button type="button">{"Open import menu"}</button>}
      />,
    );

    fireEvent.pointerDown(screen.getByRole("button", { name: "Open import menu" }), {
      button: 0,
      ctrlKey: false,
    });

    expect(screen.getByText(enLibrary.import.menu.local)).toBeInTheDocument();
    expect(screen.getByText(enLibrary.import.menu.cloud)).toBeInTheDocument();
    expect(screen.getByText(enLibrary.import.menu.project)).toBeInTheDocument();
    expect(screen.getByTestId("import-git")).toHaveTextContent(enLibrary.import.menu.git);
    expect(screen.getByTestId("import-arxiv")).toBeInTheDocument();
    expect(screen.getByTestId("import-overleaf")).toBeInTheDocument();
  });

  it("shows a tooltip when the trigger requests one", () => {
    vi.useFakeTimers();
    render(
      <ProjectImportMenu
        triggerTooltip="Import"
        trigger={() => (
          <button type="button" aria-label={"Import"}>
            {"Icon"}
          </button>
        )}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Import" });
    fireEvent.mouseEnter(trigger.parentElement as HTMLElement);
    act(() => vi.advanceTimersByTime(300));

    expect(screen.getByRole("tooltip")).toHaveTextContent("Import");
    fireEvent.mouseLeave(trigger.parentElement as HTMLElement);
    vi.useRealTimers();
  });

});
