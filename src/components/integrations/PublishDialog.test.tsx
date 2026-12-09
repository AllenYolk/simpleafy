// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enCommon from "@/i18n/locales/en/common.json" with { type: "json" };
import enErrors from "@/i18n/locales/en/errors.json" with { type: "json" };
import enLibrary from "@/i18n/locales/en/library.json" with { type: "json" };
import { toast } from "@/lib/toast";
import { PublishDialog } from "./PublishDialog";

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

const ADDRESS = "https://github.com/prajwal/research-notes.git";

const mocks = vi.hoisted(() => ({
  gitPreparePublish: vi.fn(),
  gitPublishPreflight: vi.fn(),
  gitPush: vi.fn(),
  gitSetRemote: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/log", () => ({ logError: mocks.logError }));

vi.mock("@/lib/tauri", () => ({
  gitPreparePublish: mocks.gitPreparePublish,
  gitPublishPreflight: mocks.gitPublishPreflight,
  gitPush: mocks.gitPush,
  gitSetRemote: mocks.gitSetRemote,
}));

beforeEach(() => {
  mocks.gitPreparePublish
    .mockReset()
    .mockResolvedValue({ committed: true, hasCommit: true, leftOut: [] });
  mocks.gitPublishPreflight.mockReset().mockResolvedValue({ trackedSecretFiles: [] });
  mocks.gitPush.mockReset().mockResolvedValue("Pushed");
  mocks.gitSetRemote.mockReset().mockResolvedValue(undefined);
  mocks.logError.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderDialog(
  overrides: Partial<{
    projectId: string;
    currentRemote: string | null;
    onClose: () => void;
    onPublished: (remote: string) => void;
  }> = {},
) {
  return render(
    <PublishDialog
      open
      onClose={overrides.onClose ?? vi.fn()}
      projectId={overrides.projectId ?? "project-1"}
      currentRemote={overrides.currentRemote ?? null}
      onPublished={overrides.onPublished ?? vi.fn()}
    />,
  );
}

async function typeAddress(user: ReturnType<typeof userEvent.setup>, address: string) {
  const input = screen.getByTestId("publish-url-input");
  await user.clear(input);
  await user.type(input, address);
  await user.click(screen.getByTestId("publish-url-submit"));
}

describe("PublishDialog", () => {
  it("does not let project A's publish completion update project B's dialog", async () => {
    const projectAPush = deferred<string>();
    mocks.gitPush.mockReturnValueOnce(projectAPush.promise);
    const onPublished = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    const view = render(
      <PublishDialog open onClose={onClose} projectId="project-a" onPublished={onPublished} />,
    );

    await typeAddress(user, ADDRESS);
    expect(screen.getByTestId("publish-url-submit")).toBeDisabled();

    view.rerender(
      <PublishDialog open onClose={onClose} projectId="project-b" onPublished={onPublished} />,
    );

    expect(screen.getByTestId("publish-url-input")).toHaveValue("");
    expect(screen.getByTestId("publish-url-submit")).toBeDisabled();

    await act(async () => {
      projectAPush.resolve("Pushed");
      await projectAPush.promise;
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.gitPreparePublish).toHaveBeenCalledWith("project-a", "Initial commit", {
      allowTrackedSecrets: [],
    });
    expect(mocks.gitSetRemote).toHaveBeenCalledWith("project-a", ADDRESS);
    expect(mocks.gitPush).toHaveBeenCalledWith("project-a");
    expect(onPublished).not.toHaveBeenCalled();
    expect(screen.queryByText(/Linked and pushed to/)).toBeNull();
  });

  it("does not run project A's delayed close after project B opens", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const publishFinished = deferred<string>();
    mocks.gitPush.mockReturnValueOnce(publishFinished.promise);
    const onClose = vi.fn();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const view = render(
      <PublishDialog open onClose={onClose} projectId="project-a" onPublished={vi.fn()} />,
    );

    await typeAddress(user, ADDRESS);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mocks.gitPush).toHaveBeenCalledWith("project-a");

    await act(async () => {
      publishFinished.resolve("Pushed");
      await publishFinished.promise;
      await Promise.resolve();
    });

    view.rerender(
      <PublishDialog open onClose={onClose} projectId="project-b" onPublished={vi.fn()} />,
    );
    act(() => vi.advanceTimersByTime(900));

    expect(onClose).not.toHaveBeenCalled();
  });

  it("names the close button", () => {
    const onClose = vi.fn();
    renderDialog({ onClose });

    fireEvent.click(screen.getByRole("button", { name: enCommon.actions.close }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("retries a failed push against the remote it already linked", async () => {
    const user = userEvent.setup();
    mocks.gitPush.mockRejectedValueOnce(new Error("network down")).mockResolvedValue("Pushed");
    const onPublished = vi.fn();
    const props = { open: true, onClose: vi.fn(), projectId: "project-1", onPublished };
    const view = render(<PublishDialog {...props} currentRemote={null} />);

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/network down/)).toBeInTheDocument();
    expect(onPublished).toHaveBeenCalledWith(ADDRESS);

    view.rerender(<PublishDialog {...props} currentRemote={ADDRESS} />);
    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/Linked and pushed to/)).toBeInTheDocument();
    expect(mocks.gitPush).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Replace that link/)).toBeNull();
  });

  it("still reports a publish that finishes after the dialog was closed", async () => {
    const pushed = deferred<string>();
    mocks.gitPush.mockReturnValueOnce(pushed.promise);
    const success = vi.spyOn(toast, "success").mockReturnValue(1);
    const onPublished = vi.fn();
    const props = { onClose: vi.fn(), projectId: "project-1", onPublished };
    const user = userEvent.setup();
    try {
      const view = render(<PublishDialog open {...props} />);
      await typeAddress(user, ADDRESS);
      await waitFor(() => expect(mocks.gitPush).toHaveBeenCalledWith("project-1"));

      view.rerender(<PublishDialog open={false} {...props} />);
      await act(async () => {
        pushed.resolve("Pushed");
        await pushed.promise;
      });

      await waitFor(() => expect(onPublished).toHaveBeenCalledWith(ADDRESS));
      expect(success).toHaveBeenCalledWith("Linked and pushed to https://github.com/prajwal/research-notes.git.");
    } finally {
      success.mockRestore();
    }
  });

  it("keeps the link action at the bottom of the form", () => {
    renderDialog();

    const action = screen.getByTestId("publish-url-submit");
    expect(action).toHaveClass("w-full");
    expect(action.closest("div")).toHaveClass("mt-auto");
  });

  it("prepares Git only after the user chooses Link and push", async () => {
    const user = userEvent.setup();
    renderDialog();

    expect(mocks.gitPreparePublish).not.toHaveBeenCalled();

    await typeAddress(user, ADDRESS);

    expect(mocks.gitPreparePublish).toHaveBeenCalledWith("project-1", "Initial commit", {
      allowTrackedSecrets: [],
    });
  });

  it("links the typed address, pushes, and dismisses itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onClose = vi.fn();
    const onPublished = vi.fn();
    renderDialog({ onClose, onPublished });

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/Linked and pushed to/)).toBeInTheDocument();
    expect(mocks.gitPreparePublish).toHaveBeenCalledWith("project-1", "Initial commit", {
      allowTrackedSecrets: [],
    });
    expect(mocks.gitSetRemote).toHaveBeenCalledWith("project-1", ADDRESS);
    expect(mocks.gitPush).toHaveBeenCalledWith("project-1");
    expect(onPublished).toHaveBeenCalledWith(ADDRESS);
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("records the remote but asks for a pull when the first push is rejected", async () => {
    const user = userEvent.setup();
    mocks.gitPush.mockRejectedValue(new Error("fetch first"));
    const onClose = vi.fn();
    const onPublished = vi.fn();
    renderDialog({ onClose, onPublished });

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/push needs a pull first/)).toBeInTheDocument();
    expect(onPublished).toHaveBeenCalledWith(ADDRESS);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("publish-url-submit")).toBeEnabled();
  });

  it("shows the translated push error when a pull is needed first", async () => {
    const user = userEvent.setup();
    mocks.gitPush.mockRejectedValue('@simpleafy/error:{"code":"git.push_rejected","params":{"host":"GitHub"}}');
    renderDialog();

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/push needs a pull first/)).toHaveTextContent(enErrors.git.push_rejected);
    expect(screen.queryByText(/@simpleafy\/error/)).toBeNull();
  });

  it("reports a remote that could not be set at all", async () => {
    const user = userEvent.setup();
    mocks.gitSetRemote.mockRejectedValue(new Error("not a git repository"));
    const onPublished = vi.fn();
    renderDialog({ onPublished });

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/not a git repository/)).toBeInTheDocument();
    expect(mocks.gitPush).not.toHaveBeenCalled();
    expect(onPublished).not.toHaveBeenCalled();
  });

  it("links nothing for a project inside another repository", async () => {
    const user = userEvent.setup();
    mocks.gitPublishPreflight.mockRejectedValue('@simpleafy/error:{"code":"git.nested_repository","params":{}}');
    renderDialog();

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/inside another Git repository/)).toBeInTheDocument();
    expect(mocks.gitPublishPreflight).toHaveBeenCalledWith("project-1");
    expect(mocks.gitPreparePublish).not.toHaveBeenCalled();
    expect(mocks.gitSetRemote).not.toHaveBeenCalled();
    expect(screen.getByTestId("publish-url-submit")).toBeEnabled();
  });

  it("asks before replacing the remote the project already pushes to", async () => {
    const user = userEvent.setup();
    renderDialog({ currentRemote: "https://github.com/prajwal/old-notes.git" });

    await typeAddress(user, ADDRESS);

    expect(screen.getByText(/linked to https:\/\/github\.com\/prajwal\/old-notes\.git/)).toBeInTheDocument();
    expect(mocks.gitPreparePublish).not.toHaveBeenCalled();
    expect(mocks.gitSetRemote).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Replace link" }));

    await waitFor(() =>
      expect(mocks.gitSetRemote).toHaveBeenCalledWith("project-1", ADDRESS, {
        replace: true,
      }),
    );
    expect(mocks.gitPush).toHaveBeenCalledWith("project-1");
  });

  it("links nothing until the user confirms replacing the current link", async () => {
    const user = userEvent.setup();
    renderDialog({ currentRemote: "https://github.com/prajwal/old-notes.git" });

    await typeAddress(user, ADDRESS);
    expect(mocks.gitSetRemote).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("button", { name: "Replace link" })).toBeNull();
    expect(mocks.gitSetRemote).not.toHaveBeenCalled();
  });

  it("relinks the same remote without asking", async () => {
    const user = userEvent.setup();
    renderDialog({ currentRemote: ADDRESS });

    await typeAddress(user, ADDRESS);

    await waitFor(() => expect(mocks.gitSetRemote).toHaveBeenCalledWith("project-1", ADDRESS));
    expect(screen.queryByRole("button", { name: "Replace link" })).toBeNull();
  });

  it("shows the translated refusal instead of the raw backend envelope", async () => {
    const user = userEvent.setup();
    mocks.gitSetRemote.mockRejectedValue(
      '@simpleafy/error:{"code":"git.remote_exists","params":{"remote":"https://gitlab.com/lab/paper.git"}}',
    );
    renderDialog();

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/already linked to https:\/\/gitlab\.com\/lab\/paper\.git/)).toBeInTheDocument();
    expect(screen.queryByText(/@simpleafy\/error/)).toBeNull();
    expect(mocks.gitPush).not.toHaveBeenCalled();
  });

  it("mounts the overlay on the document body so it covers the whole window", () => {
    const view = renderDialog();

    const overlay = screen.getByRole("dialog").parentElement as HTMLElement;
    expect(overlay).toHaveClass("fixed", "inset-0", "z-[80]");
    expect(overlay.parentElement).toBe(document.body);
    expect(view.container.contains(overlay)).toBe(false);
  });

  it("leaves the document body untouched while it is closed", () => {
    const view = render(
      <PublishDialog open={false} onClose={vi.fn()} projectId="project-1" onPublished={vi.fn()} />,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(view.container).toBeEmptyDOMElement();
  });

  it("names secret-looking files in the history before linking a remote", async () => {
    const user = userEvent.setup();
    mocks.gitPublishPreflight.mockResolvedValue({
      trackedSecretFiles: [".env", "deploy/server.pem"],
    });
    renderDialog();

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/Git history: \.env and deploy\/server\.pem\./)).toBeInTheDocument();
    expect(mocks.gitPreparePublish).not.toHaveBeenCalled();
    expect(screen.getByTestId("publish-url-submit")).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("button", { name: "Publish anyway" })).toBeNull();
    expect(screen.queryByText(/Git history/)).toBeNull();
    expect(mocks.gitPreparePublish).not.toHaveBeenCalled();
  });

  it("publishes the listed history files only after Publish anyway", async () => {
    const user = userEvent.setup();
    mocks.gitPublishPreflight.mockResolvedValue({ trackedSecretFiles: [".env"] });
    renderDialog();

    await typeAddress(user, ADDRESS);
    expect(
      await screen.findByText(
        "This file may hold keys or passwords, and it is already in this project's Git history: .env. Publishing uploads that history, so GitHub would get it too.",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Publish anyway" }));

    await waitFor(() => expect(mocks.gitPush).toHaveBeenCalledWith("project-1"));
    expect(mocks.gitPreparePublish).toHaveBeenCalledWith("project-1", "Initial commit", {
      allowTrackedSecrets: [".env"],
    });
    expect(screen.queryByRole("button", { name: "Publish anyway" })).toBeNull();
  });

  it("names the files it left out and stays open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mocks.gitPreparePublish.mockResolvedValue({
      committed: true,
      hasCommit: true,
      leftOut: [".env", "keys/server.pem"],
    });
    const onClose = vi.fn();
    const onPublished = vi.fn();
    renderDialog({ onClose, onPublished });

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/Linked and pushed to/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Left out because they may hold keys or passwords: .env and keys/server.pem.",
    );
    expect(onPublished).toHaveBeenCalledWith(ADDRESS);
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shortens a long list of left-out files", async () => {
    const user = userEvent.setup();
    mocks.gitPreparePublish.mockResolvedValue({
      committed: true,
      hasCommit: true,
      leftOut: [".env", "a.pem", "b.pem", "c.pem", "d.pem", "e.pem", "f.pem"],
    });
    renderDialog();

    await typeAddress(user, ADDRESS);

    const note = await screen.findByRole("status");
    expect(note).toHaveTextContent(".env, a.pem, b.pem, c.pem, d.pem and 2 more.");
    expect(note).not.toHaveTextContent("e.pem");
  });

  it("checks the history before linking a remote", async () => {
    const user = userEvent.setup();
    mocks.gitPublishPreflight.mockResolvedValue({ trackedSecretFiles: [".env"] });
    renderDialog();

    await typeAddress(user, ADDRESS);

    expect(await screen.findByRole("button", { name: "Publish anyway" })).toBeInTheDocument();
    expect(mocks.gitPublishPreflight).toHaveBeenCalledWith("project-1");
    expect(mocks.gitPreparePublish).not.toHaveBeenCalled();
    expect(mocks.gitSetRemote).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Publish anyway" }));

    await waitFor(() => expect(mocks.gitSetRemote).toHaveBeenCalledWith("project-1", ADDRESS));
    expect(mocks.gitPreparePublish).toHaveBeenCalledWith("project-1", "Initial commit", {
      allowTrackedSecrets: [".env"],
    });
  });

  it("drops the history question when another project opens", async () => {
    const user = userEvent.setup();
    mocks.gitPublishPreflight.mockResolvedValue({ trackedSecretFiles: [".env"] });
    const view = renderDialog();

    await typeAddress(user, ADDRESS);
    expect(await screen.findByRole("button", { name: "Publish anyway" })).toBeInTheDocument();

    view.rerender(
      <PublishDialog open onClose={vi.fn()} projectId="project-2" onPublished={vi.fn()} />,
    );

    expect(screen.queryByRole("button", { name: "Publish anyway" })).toBeNull();
    expect(screen.queryByText(/Git history/)).toBeNull();
  });

  it("pushes nothing when every file was left out", async () => {
    const user = userEvent.setup();
    mocks.gitPreparePublish.mockResolvedValue({
      committed: false,
      hasCommit: false,
      leftOut: [".env"],
    });
    const onPublished = vi.fn();
    renderDialog({ onPublished });

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText("Nothing was pushed because this project has no commits yet.")).toBeInTheDocument();
    expect(mocks.gitSetRemote).toHaveBeenCalledWith("project-1", ADDRESS);
    expect(mocks.gitPush).not.toHaveBeenCalled();
    expect(onPublished).toHaveBeenCalledWith(ADDRESS);
    expect(screen.getByRole("status")).toHaveTextContent(".env");
  });

  it("clears the left-out note from an earlier attempt", async () => {
    const user = userEvent.setup();
    mocks.gitPreparePublish.mockResolvedValueOnce({
      committed: true,
      hasCommit: true,
      leftOut: [".env"],
    });
    mocks.gitPush.mockRejectedValueOnce(new Error("network is down"));
    renderDialog();

    await typeAddress(user, ADDRESS);
    expect(await screen.findByText(/network is down/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(".env");

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/Linked and pushed to/)).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the left-out note when the push needs a pull first", async () => {
    const user = userEvent.setup();
    mocks.gitPreparePublish.mockResolvedValue({
      committed: true,
      hasCommit: true,
      leftOut: [".env"],
    });
    mocks.gitPush.mockRejectedValue(new Error("fetch first"));
    renderDialog();

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText(/push needs a pull first/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(".env");
  });
});

describe("PublishDialog addresses", () => {
  it("names the dialog after the project it publishes", () => {
    renderDialog();

    expect(screen.getByRole("heading", { name: enLibrary.github.titleAny })).toBeInTheDocument();
    expect(screen.getByTestId("publish-url-input")).toBeInTheDocument();
  });

  it("links and pushes a typed SSH address", async () => {
    const user = userEvent.setup();
    const onPublished = vi.fn();
    renderDialog({ onPublished });

    await typeAddress(user, "git@codeberg.org:me/paper.git");

    await waitFor(() => expect(mocks.gitPush).toHaveBeenCalledWith("project-1"));
    expect(mocks.gitSetRemote).toHaveBeenCalledWith("project-1", "git@codeberg.org:me/paper.git");
    expect(onPublished).toHaveBeenCalledWith("git@codeberg.org:me/paper.git");
  });

  it("refuses an address that carries a password", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByTestId("publish-url-input"), "https://u:pw@h.org/x.git");

    expect(screen.getByRole("alert")).toHaveTextContent(enErrors.git.remote_has_password);
    expect(screen.getByTestId("publish-url-submit")).toBeDisabled();
    expect(mocks.gitSetRemote).not.toHaveBeenCalled();
  });

  it("refuses an address that is not a Git remote", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByTestId("publish-url-input"), "not a url");

    expect(screen.getByTestId("publish-url-submit")).toBeDisabled();
    expect(mocks.gitSetRemote).not.toHaveBeenCalled();
  });

  it("names the host in the history question", async () => {
    const user = userEvent.setup();
    mocks.gitPublishPreflight.mockResolvedValue({ trackedSecretFiles: [".env"] });
    renderDialog();

    await typeAddress(user, "https://gitlab.example.org/lab/paper.git");

    expect(await screen.findByText(/so gitlab\.example\.org would get it too/)).toBeInTheDocument();
    expect(mocks.gitSetRemote).not.toHaveBeenCalled();
  });

  it("links the remote but pushes nothing when the project has no commits", async () => {
    const user = userEvent.setup();
    mocks.gitPreparePublish.mockResolvedValue({ committed: false, hasCommit: false, leftOut: [] });
    const onPublished = vi.fn();
    renderDialog({ onPublished });

    await typeAddress(user, ADDRESS);

    expect(await screen.findByText("Nothing was pushed because this project has no commits yet.")).toBeInTheDocument();
    expect(mocks.gitSetRemote).toHaveBeenCalledWith("project-1", ADDRESS);
    expect(mocks.gitPush).not.toHaveBeenCalled();
    expect(onPublished).toHaveBeenCalledWith(ADDRESS);
  });
});
