// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useFilesStore } from "@/store/files";
import { useSharedBibliographyStore, addSharedEntry, saveSharedBibliography } from "@/features/shared-bibliography";
import { SharedBibliographyDialog } from "./SharedBibliographyDialog";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => false }));
vi.mock("@/features/shared-bibliography", async importOriginal => ({
  ...await importOriginal<typeof import("@/features/shared-bibliography")>(),
  addSharedEntry: vi.fn(async () => "stable"),
  saveSharedBibliography: vi.fn(async () => {}),
}));

const entry = { key: "stable", title: "Shared paper", author: "Ada Smith", year: "2024", doi: null, bibtex: "@misc{stable}" };
beforeEach(() => {
  vi.clearAllMocks();
  useFilesStore.setState({ projectId: "paper" });
  useSharedBibliographyStore.setState({ open: true, error: null, data: { exists: true, content: entry.bibtex, contentHash: "revision", entries: [entry] } });
});

it("adds a selected shared entry through the command dialog", async () => {
  render(<SharedBibliographyDialog />);
  fireEvent.click(screen.getByRole("button", { name: "stable Shared paper" }));
  expect(addSharedEntry).toHaveBeenCalledWith(entry);
  await screen.findByRole("button", { name: "Edit shared bibliography" });
});

it("shows the missing-library hint and saves a new library with its reviewed revision", async () => {
  useSharedBibliographyStore.setState({ data: { exists: false, content: "", contentHash: "empty", entries: [] } });
  render(<SharedBibliographyDialog />);
  expect(screen.getByText(/No shared library yet/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Edit shared bibliography" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Edit shared bibliography" }), { target: { value: entry.bibtex } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(saveSharedBibliography).toHaveBeenCalledWith(entry.bibtex, "empty");
});
