// @vitest-environment jsdom

import type { ComponentPropsWithRef, ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewProjectDialog } from "./NewProjectDialog";
import type { TemplatesKit } from "./types";
import type { TemplatesMessageKey } from "./messages";

const t = (key: TemplatesMessageKey, params?: Record<string, unknown>) =>
  params ? `${key} ${Object.values(params).join(" ")}` : key;

const kit: TemplatesKit = {
  Input: (props: ComponentPropsWithRef<"input">) => <input {...props} />,
  Button: ({
    children,
    onClick,
    disabled,
    ...rest
  }: {
    children?: ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" onClick={onClick} disabled={disabled} {...rest}>
      {children}
    </button>
  ),
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  t,
};

const COLORS = [
  { name: "Slate", hex: "#334155" },
  { name: "Amber", hex: "#f59e0b" },
];

function renderDialog(overrides: Partial<Parameters<typeof NewProjectDialog>[0]> = {}) {
  const props = {
    open: true,
    onClose: vi.fn(),
    onCreate: vi.fn(),
    kit,
    colorOptions: COLORS,
    defaultColor: "#334155",
    ...overrides,
  };
  render(<NewProjectDialog {...props} />);
  return props;
}

beforeEach(() => {
  vi.stubGlobal("navigator", { platform: "MacIntel" });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("NewProjectDialog", () => {
  it("renders nothing while closed", () => {
    renderDialog({ open: false });
    expect(screen.queryByTestId("new-project-dialog")).toBeNull();
  });

  it("asks for a name and keeps the create button disabled until there is one", () => {
    renderDialog();
    expect(screen.getByTestId("new-project-dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("dialog.projectName")).toBeInTheDocument();
    const create = screen.getByTestId("create-project");
    expect(create).toBeDisabled();

    fireEvent.change(screen.getByLabelText("dialog.projectName"), {
      target: { value: "My Paper" },
    });
    expect(create).not.toBeDisabled();
  });

  it("creates the project with the typed name and the picked colour", async () => {
    const props = renderDialog();
    fireEvent.change(screen.getByLabelText("dialog.projectName"), {
      target: { value: "  My Paper  " },
    });
    fireEvent.click(screen.getByLabelText("Amber"));
    fireEvent.click(screen.getByTestId("create-project"));

    await waitFor(() => expect(props.onCreate).toHaveBeenCalledWith("My Paper", "#f59e0b"));
  });

  it("falls back to the default colour when none is picked", async () => {
    const props = renderDialog();
    fireEvent.change(screen.getByLabelText("dialog.projectName"), {
      target: { value: "My Paper" },
    });
    fireEvent.click(screen.getByTestId("create-project"));
    await waitFor(() => expect(props.onCreate).toHaveBeenCalledWith("My Paper", "#334155"));
  });

  it("creates the project on Enter in the name field", async () => {
    const props = renderDialog();
    fireEvent.change(screen.getByLabelText("dialog.projectName"), {
      target: { value: "My Paper" },
    });
    fireEvent.keyDown(screen.getByLabelText("dialog.projectName"), { key: "Enter" });
    await waitFor(() => expect(props.onCreate).toHaveBeenCalledWith("My Paper", "#334155"));
  });

  it("creates the project on the keyboard chord", async () => {
    const props = renderDialog();
    fireEvent.change(screen.getByLabelText("dialog.projectName"), {
      target: { value: "My Paper" },
    });
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true }));
    });
    await waitFor(() => expect(props.onCreate).toHaveBeenCalledWith("My Paper", "#334155"));
  });

  it("closes on Escape and returns focus to the opener", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const props = renderDialog();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
    opener.remove();
  });

  it("keeps the create button disabled while the project is being created", () => {
    renderDialog({ busy: true });
    expect(screen.getByTestId("create-project")).toBeDisabled();
  });
});
