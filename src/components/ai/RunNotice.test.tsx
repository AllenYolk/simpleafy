// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/ai.json" with { type: "json" };
import { useSettingsStore } from "@/store/settings";
import { RunNotice } from "./RunNotice";

beforeEach(() => {
  useSettingsStore.setState({ settingsOpen: false, settingsInitialSection: "general", settingsScrollTarget: null });
});

describe("RunNotice", () => {
  it("renders the no-search notice as plain text without a dead settings button", () => {
    render(<RunNotice text={en.web.searchUnavailable} />);
    expect(screen.getByTestId("agent-notice")).toHaveTextContent(en.web.searchUnavailable);
    expect(screen.queryByRole("button")).toBeNull();
    expect(useSettingsStore.getState()).toMatchObject({
      settingsOpen: false,
      settingsScrollTarget: null,
    });
  });

  it("shows any other notice as plain text", () => {
    render(<RunNotice text="page1.png was not sent." />);
    expect(screen.getByTestId("agent-notice")).toHaveTextContent("page1.png was not sent.");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
