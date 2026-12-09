// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { UPSTREAM_REPOSITORY_URL } from "@/lib/cite-simpleafy";

const mocks = vi.hoisted(() => ({
  appVersion: vi.fn(),
  open: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-shell", () => ({ open: mocks.open }));
vi.mock("@/lib/tauri", () => ({
  appVersion: mocks.appVersion,
}));

import { AboutModal } from "./AboutModal";

describe("AboutModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.appVersion.mockResolvedValue("0.3.9");
    mocks.open.mockResolvedValue(undefined);
  });

  it("presents Simpleafy links and Simpleafy upstream acknowledgment without Discord or Simpleafy social links", async () => {
    render(<AboutModal open onClose={vi.fn()} />);

    expect(screen.getByRole("dialog", { name: "Simpleafy" })).toBeInTheDocument();
    expect(screen.getByText(enShell.about.tagline)).toBeInTheDocument();
    expect(
      await screen.findByText(i18n.t(($) => $.shell.about.version, { version: "0.3.9" })),
    ).toBeInTheDocument();

    expect(screen.queryByTestId("about-join-discord")).toBeNull();
    expect(screen.queryByRole("button", { name: /Discord/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Follow releases and development/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: enShell.about.star }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(enShell.about.links.docs.description) }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(enShell.about.links.license.description) }));

    const ack = screen.getByTestId("about-upstream-acknowledgment");
    expect(ack).toHaveTextContent(enSettings.cite.acknowledgment.description);
    fireEvent.click(screen.getByRole("button", { name: enSettings.cite.acknowledgment.link }));

    await waitFor(() => {
      expect(mocks.open).toHaveBeenCalledWith("https://github.com/AllenYolk/simpleafy");
      expect(mocks.open).toHaveBeenCalledWith("https://github.com/AllenYolk/simpleafy/blob/main/LICENSE");
      expect(mocks.open).toHaveBeenCalledWith(UPSTREAM_REPOSITORY_URL);
    });
  });
});
