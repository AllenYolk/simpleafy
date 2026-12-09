// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const core = vi.hoisted(() => ({
  props: null as null | Record<string, unknown>,
}));

vi.mock("@simpleafy/templates", () => ({
  NewProjectDialog: ({
    open,
    onCreate,
    ...rest
  }: {
    open: boolean;
    onCreate: (name: string, color: string) => void;
  }) => {
    core.props = rest as never;
    return open ? (
      <div data-testid="templates-core">
        <button
          type="button"
          data-testid="templates-core-create"
          onClick={() => onCreate("Paper", "#123456")}
        >
          <span>{"create"}</span>
        </button>
      </div>
    ) : null;
  },
  modalCoordinator: { add: () => 1, remove: () => null },
}));

vi.mock("@/components/library/ProjectImportDialog", () => ({
  ProjectImportDialog: ({ open, onImported }: { open: boolean; onImported?: () => void }) =>
    open ? (
      <div data-testid="import-dialog">
        <button type="button" data-testid="import-dialog-imported" onClick={() => onImported?.()}>
          <span>{"imported"}</span>
        </button>
      </div>
    ) : null,
}));

import { NewProjectDialog } from "@/components/library/NewProjectDialog";

const onClose = vi.fn();
const onCreate = vi.fn();
const onProjectOpened = vi.fn();

function dialog(open: boolean, overrides: Record<string, unknown> = {}) {
  return (
    <NewProjectDialog
      open={open}
      onClose={onClose}
      onCreate={onCreate}
      onProjectOpened={onProjectOpened}
      {...overrides}
    />
  );
}

function renderDialog(open = true, overrides: Record<string, unknown> = {}) {
  const view = render(dialog(false, overrides));
  if (open) view.rerender(dialog(true, overrides));
  return view;
}

beforeEach(() => {
  onClose.mockReset();
  onCreate.mockReset();
  onProjectOpened.mockReset();
});

describe("NewProjectDialog flow", () => {
  it("renders nothing while closed", () => {
    renderDialog(false);
    expect(
      screen.queryByTestId("project-kind-chooser"),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("templates-core")).not.toBeInTheDocument();
  });

  it("opens on the starting-point chooser", async () => {
    renderDialog();
    expect(
      await screen.findByTestId("project-kind-chooser"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("templates-core")).not.toBeInTheDocument();
  });

  it("hands off to the blank project form", async () => {
    renderDialog();
    fireEvent.click(await screen.findByTestId("project-kind-blank"));
    expect(screen.getByTestId("templates-core")).toBeInTheDocument();
    expect(
      screen.queryByTestId("project-kind-chooser"),
    ).not.toBeInTheDocument();
  });

  it("hands off to the import dialog", async () => {
    renderDialog();
    fireEvent.click(await screen.findByTestId("project-kind-import"));
    expect(screen.getByTestId("import-dialog")).toBeInTheDocument();
  });

  it("reports an imported project as the end of the flow", async () => {
    renderDialog();
    fireEvent.click(await screen.findByTestId("project-kind-import"));
    fireEvent.click(screen.getByTestId("import-dialog-imported"));
    expect(onProjectOpened).toHaveBeenCalledTimes(1);
  });

  it("stays inert when it mounts already open, then arms on close", async () => {
    const { rerender } = render(dialog(true));
    expect(
      screen.queryByTestId("project-kind-chooser"),
    ).not.toBeInTheDocument();

    rerender(dialog(false));
    rerender(dialog(true));
    expect(
      await screen.findByTestId("project-kind-chooser"),
    ).toBeInTheDocument();
  });

  it("returns focus to whatever opened the flow", async () => {
    const opener = document.createElement("button");
    opener.type = "button";
    document.body.append(opener);
    opener.focus();

    const view = render(dialog(false));
    view.rerender(dialog(true));
    await screen.findByTestId("project-kind-chooser");
    view.rerender(dialog(false));
    await waitFor(() => expect(document.activeElement).toBe(opener));
    opener.remove();
  });

  it("refuses to close the chooser while closing is held back", async () => {
    renderDialog(true, { allowClose: false });
    await screen.findByTestId("project-kind-chooser");
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves focus with a control that took it after the flow closed", async () => {
    const opener = document.createElement("button");
    const other = document.createElement("input");
    document.body.append(opener, other);
    opener.focus();

    const view = render(dialog(false));
    view.rerender(dialog(true));
    await screen.findByTestId("project-kind-chooser");
    view.rerender(dialog(false));
    other.focus();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    expect(document.activeElement).toBe(other);
    opener.remove();
    other.remove();
  });
});
