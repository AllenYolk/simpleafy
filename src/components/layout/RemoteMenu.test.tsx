// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };
import { RemoteMenu } from "./RemoteMenu";

const copy = enShell.remoteMenu;
const onOpen = vi.fn();
const onCopyLink = vi.fn();

function fill(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{{${name}}}`, value), template);
}

function renderMenu(props: Partial<{ webUrl: string | null; host: string }> = {}) {
  return render(
    <RemoteMenu
      webUrl={props.webUrl === undefined ? "https://gitlab.example.org/lab/paper" : props.webUrl}
      host={props.host ?? "gitlab.example.org"}
      onOpen={onOpen}
      onCopyLink={onCopyLink}
    />,
  );
}

beforeEach(() => {
  onOpen.mockClear();
  onCopyLink.mockClear();
});

describe("RemoteMenu", () => {
  it("opens the repository on a self-hosted GitLab", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByLabelText(copy.actions));
    await user.click(
      await screen.findByRole("menuitem", { name: fill(copy.openOnHost, { host: "gitlab.example.org" }) }),
    );
    expect(onOpen).toHaveBeenCalled();
  });

  it("copies the repository link", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByLabelText(copy.actions));
    await user.click(await screen.findByRole("menuitem", { name: copy.copyRepositoryLink }));
    expect(onCopyLink).toHaveBeenCalled();
  });

  it("disables the repository actions without a web address", async () => {
    const user = userEvent.setup();
    renderMenu({ webUrl: null });

    await user.click(screen.getByLabelText(copy.actions));
    expect(
      await screen.findByRole("menuitem", { name: fill(copy.openOnHost, { host: "gitlab.example.org" }) }),
    ).toHaveAttribute("aria-disabled", "true");
  });
});
