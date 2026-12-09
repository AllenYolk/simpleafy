// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import enCommon from "@/i18n/locales/en/common.json" with { type: "json" };
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import { open as openExternal } from "@tauri-apps/plugin-shell";
import { simpleafyBibtex, SIMPLEAFY_REPOSITORY_URL, UPSTREAM_REPOSITORY_URL } from "@/lib/cite-simpleafy";
import { CiteSimpleafyCard, UpstreamAcknowledgmentCard } from "./CiteSimpleafyCard";

vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn().mockResolvedValue(undefined) }));

describe("CiteSimpleafyCard", () => {
  it("shows only the Simpleafy citation without embedding the upstream acknowledgment", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<CiteSimpleafyCard version="0.4.0" />);

    expect(
      screen.getByRole("heading", { name: enSettings.cite.title }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("cite-simpleafy-card").textContent).toContain(
      enSettings.cite.description.replace(/<\/?citeKey>/g, ""),
    );
    expect(screen.getByTestId("cite-simpleafy-bibtex").textContent).toBe(simpleafyBibtex("0.4.0"));
    expect(screen.queryByTestId("upstream-acknowledgment")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: enCommon.actions.copy }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(simpleafyBibtex("0.4.0")));
    expect(
      await screen.findByRole("button", { name: enCommon.actions.copied }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: enSettings.cite.apa }));
    await waitFor(() => {
      expect(openExternal).toHaveBeenCalledWith(SIMPLEAFY_REPOSITORY_URL);
    });
  });
});

describe("UpstreamAcknowledgmentCard", () => {
  it("presents the Simpleafy upstream acknowledgment and GitHub link independently", async () => {
    render(<UpstreamAcknowledgmentCard />);

    const ack = screen.getByTestId("upstream-acknowledgment");
    expect(ack).toHaveTextContent(enSettings.cite.acknowledgment.title);
    expect(ack).toHaveTextContent(enSettings.cite.acknowledgment.description);

    fireEvent.click(screen.getByRole("button", { name: enSettings.cite.acknowledgment.link }));
    await waitFor(() => {
      expect(openExternal).toHaveBeenCalledWith(UPSTREAM_REPOSITORY_URL);
    });
  });
});
