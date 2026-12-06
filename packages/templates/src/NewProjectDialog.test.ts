import { afterEach, describe, expect, it, vi } from "vitest";
import { wrappedModalFocus } from "./NewProjectDialog";
import { visibleFocusable } from "./modal-coordinator";

describe("modal focus wrapping", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("wraps Tab at both boundaries without disturbing middle focus", () => {
    const first = {};
    const last = {};
    expect(wrappedModalFocus(last, first, last, false)).toBe("first");
    expect(wrappedModalFocus(first, first, last, true)).toBe("last");
    expect(wrappedModalFocus({}, first, last, false)).toBeNull();
  });

  it("excludes hidden controls from the focus cycle", () => {
    const visible = { hidden: false, closest: () => null } as unknown as HTMLElement;
    const hidden = { hidden: true, closest: () => null } as unknown as HTMLElement;
    expect(visibleFocusable([visible, hidden])).toEqual([visible]);
  });

  it("excludes controls inside CSS-hidden ancestors", () => {
    const parent = { hidden: false, closest: () => null, parentElement: null } as unknown as HTMLElement;
    const child = { hidden: false, closest: () => null, parentElement: parent } as unknown as HTMLElement;
    vi.stubGlobal("window", {
      getComputedStyle: (element: HTMLElement) => ({
        display: element === parent ? "none" : "block",
        visibility: "visible",
      }),
    });
    expect(visibleFocusable([child])).toEqual([]);
  });
});
