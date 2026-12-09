// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

const logError = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@/lib/log", () => ({ logError }));

import { followPersistedStore, followStorage, installStorageSync } from "./storage-sync";

function changeElsewhere(key: string | null, storageArea: Storage = localStorage) {
  window.dispatchEvent(new StorageEvent("storage", { key, storageArea }));
}

let uninstall: () => void = () => {};
const stops: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  logError.mockClear();
  uninstall = installStorageSync(window);
});

afterEach(() => {
  uninstall();
  for (const stop of stops.splice(0)) stop();
});

describe("storage sync", () => {
  it("runs only the follower that owns the changed key, and every follower when storage is cleared", () => {
    const theme = vi.fn();
    const keys = vi.fn();
    stops.push(followStorage(["simpleafy.theme"], theme), followStorage(["simpleafy.shortcuts", "simpleafy.editorKeymap"], keys));

    changeElsewhere("simpleafy.editorKeymap");
    changeElsewhere("simpleafy.workspace.p1.main");
    changeElsewhere(null);

    expect(theme.mock.calls).toEqual([[null]]);
    expect(keys.mock.calls).toEqual([["simpleafy.editorKeymap"], [null]]);
  });

  it("ignores session storage, stopped followers and an uninstalled window", () => {
    const apply = vi.fn();
    const stop = followStorage(["simpleafy.theme"], apply);

    changeElsewhere("simpleafy.theme", sessionStorage);
    stop();
    changeElsewhere("simpleafy.theme");
    const again = followStorage(["simpleafy.theme"], apply);
    stops.push(again);
    uninstall();
    changeElsewhere("simpleafy.theme");

    expect(apply).not.toHaveBeenCalled();
  });

  it("logs a follower that throws and still runs the others", () => {
    const later = vi.fn();
    stops.push(
      followStorage(["simpleafy.theme"], () => {
        throw new Error("bad value");
      }),
      followStorage(["simpleafy.theme"], later),
    );

    changeElsewhere("simpleafy.theme");

    expect(later).toHaveBeenCalledOnce();
    expect(logError).toHaveBeenCalledWith("apply a setting changed in another window", expect.any(Error));
  });

  it("reloads a persisted store from what another window saved without saving it again", () => {
    const makeStore = () =>
      create<{ words: string[]; add: (word: string) => void }>()(
        persist((set) => ({ words: [], add: (word) => set((state) => ({ words: [...state.words, word] })) }), {
          name: "simpleafy.test.words",
          storage: createJSONStorage(() => localStorage),
        }),
      );
    const here = makeStore();
    const elsewhere = makeStore();
    const announce = vi.fn();
    stops.push(followPersistedStore(here, announce));

    elsewhere.getState().add("Simpleafy");
    const writes = vi.spyOn(Storage.prototype, "setItem");
    changeElsewhere("simpleafy.test.words");
    const written = writes.mock.calls.length;
    writes.mockRestore();

    expect(here.getState().words).toEqual(["Simpleafy"]);
    expect(announce).toHaveBeenCalledOnce();
    expect(written).toBe(0);
  });
});
