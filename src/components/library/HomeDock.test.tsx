// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { HomeDock } from "./HomeDock";

vi.mock("@/components/layout/ThemeControls", () => ({
  ThemeMenu: () => <button type="button" data-testid="home-theme-menu" />,
}));

beforeEach(() => {
  useSettingsStore.setState({
    dockPlacement: "left",
    newProjectOpen: false,
    settingsOpen: false,
    searchOpen: false,
  });
  useFilesStore.setState({ projects: [] });
});

describe("HomeDock Direction A floating surface (#243)", () => {
  it("aligns dock material with floating card surface tokens and keeps the primary new-project entry", () => {
    render(<HomeDock />);

    const dock = screen.getByTestId("home-dock");
    expect(dock).toHaveClass(
      "bg-[var(--surface-card)]",
      "border-[var(--surface-card-border)]",
      "shadow-[var(--surface-card-shadow)]",
    );

    const newProjectBtn = screen.getByTestId("new-project");
    fireEvent.click(newProjectBtn);
    expect(useSettingsStore.getState().newProjectOpen).toBe(true);
    expect(screen.queryByTestId("open-deadlines")).toBeNull();
  });
});
