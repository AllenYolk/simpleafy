// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TRACK_PERMISSIONS, type TrackPermission } from "@/lib/track-permissions";
import { TrackPermissionBadge } from "./TrackPermissionBadge";

describe("TrackPermissionBadge", () => {
  it.each(Object.keys(TRACK_PERMISSIONS) as TrackPermission[])("shows %s as a semantic neutral label with its full contract", (permission) => {
    render(<TrackPermissionBadge permission={permission} />);
    const contract = TRACK_PERMISSIONS[permission];
    const note = screen.getByRole("note", { name: contract.description });
    expect(note.tagName).toBe("SPAN");
    expect(note).toHaveTextContent(contract.label);
    expect(note).toHaveClass("rounded-[4px]", "h-[18px]", "text-[0.6875rem]");
    expect(note).not.toHaveClass("rounded-full");
    expect(note).not.toHaveAttribute("title");
    expect(note.className).not.toMatch(/bg-|emerald|amber|sky/);
    expect(note).toHaveClass(permission === "paragraph" ? "border-dashed" : "border-solid");
    expect(note.querySelector("svg")).toHaveClass("size-3.5");
    expect(note.querySelector("svg")).toHaveAttribute("stroke-width", "1.75");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
