// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import enErrors from "@/i18n/locales/en/errors.json" with { type: "json" };
import enLibrary from "@/i18n/locales/en/library.json" with { type: "json" };
import { GitImportView } from "./GitImportView";

function renderView(onClone = vi.fn(), busy = false) {
  return render(<GitImportView busy={busy} onClone={onClone} />);
}

describe("GitImportView", () => {
  it("clones a repository by its address", async () => {
    const user = userEvent.setup();
    const onClone = vi.fn();
    renderView(onClone);

    await user.type(screen.getByTestId("project-import-clone-url"), "  git@github.com:o/r.git  ");
    await user.click(screen.getByRole("button", { name: enLibrary.import.cloneAction }));

    expect(onClone).toHaveBeenCalledWith("git@github.com:o/r.git");
  });

  it("refuses an address that is not a Git remote", async () => {
    const user = userEvent.setup();
    const onClone = vi.fn();
    renderView(onClone);

    const button = screen.getByRole("button", { name: enLibrary.import.cloneAction });
    expect(button).toBeDisabled();

    await user.type(screen.getByTestId("project-import-clone-url"), "not a url");
    expect(button).toBeDisabled();
    expect(onClone).not.toHaveBeenCalled();
  });

  it("warns when the address carries a password and refuses to clone it", async () => {
    const user = userEvent.setup();
    const onClone = vi.fn();
    renderView(onClone);

    await user.type(screen.getByTestId("project-import-clone-url"), "https://user:pw@github.com/o/r.git");

    expect(screen.getByRole("alert")).toHaveTextContent(enErrors.git.remote_has_password);
    expect(screen.getByRole("button", { name: enLibrary.import.cloneAction })).toBeDisabled();
    expect(onClone).not.toHaveBeenCalled();
  });

  it("turns the clone button off while an import runs", () => {
    renderView(vi.fn(), true);
    expect(screen.getByRole("button", { name: enLibrary.import.cloneAction })).toBeDisabled();
  });
});
