// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import { open as openExternal } from "@tauri-apps/plugin-shell";
import { SIMPLEAFY_REPOSITORY_URL, UPSTREAM_REPOSITORY_URL } from "@/lib/upstream";
import { UpstreamAcknowledgmentCard } from "./UpstreamAcknowledgmentCard";

vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn().mockResolvedValue(undefined) }));

describe("UpstreamAcknowledgmentCard", () => {
  it("presents the upstream acknowledgment and opens the distinct upstream repository URL", async () => {
    expect(SIMPLEAFY_REPOSITORY_URL).toBe("https://github.com/AllenYolk/simpleafy");
    expect(UPSTREAM_REPOSITORY_URL).not.toBe(SIMPLEAFY_REPOSITORY_URL);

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
