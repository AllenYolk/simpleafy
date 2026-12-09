// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSnippetStore } from "@/features/snippets/store";
import { useDictionary } from "@/lib/dictionary";
import { installStorageSync } from "@/lib/storage-sync";
import { useAssistantRuntimeStore } from "./assistant-runtime";
import { useCompileRootStore } from "./compile-root";
import { useDiffStore } from "./diff";
import { useEditorKeymapStore } from "./editor-keymap";
import { useFavoritesStore } from "./favorites";
import { useOverleafImportStore } from "./overleaf-import";
import { useProjectColorsStore } from "./project-colors";
import { useSearchModeStore } from "./search-modes";
import { useShortcutStore } from "./shortcuts";
import { createTourState, useTourStore } from "./tours";

function changeElsewhere(write: () => void, ...keys: string[]): number {
  write();
  const writes = vi.spyOn(Storage.prototype, "setItem");
  for (const key of keys) window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  const written = writes.mock.calls.length;
  writes.mockRestore();
  return written;
}

let uninstall: () => void = () => {};

beforeEach(() => {
  localStorage.clear();
  uninstall = installStorageSync(window);
});

afterEach(() => uninstall());

describe("stores following another window", () => {
  it("reload persisted stores without saving them again", () => {
    const heard = vi.fn();
    window.addEventListener("simpleafy:proofreading-settings-changed", heard);

    const written = changeElsewhere(
      () => {
        localStorage.setItem(
          "simpleafy.assistant-runtime.v1",
          JSON.stringify({ state: { runtime: "acp", runtimeByScope: { "note:1": "acp" } }, version: 0 }),
        );
        localStorage.setItem(
          "simpleafy.dictionary",
          JSON.stringify({ state: { global: ["Simpleafy"], ignored: { p1: ["tectonic"] } }, version: 0 }),
        );
      },
      "simpleafy.assistant-runtime.v1",
      "simpleafy.dictionary",
    );
    window.removeEventListener("simpleafy:proofreading-settings-changed", heard);

    expect(written).toBe(0);
    expect(useAssistantRuntimeStore.getState()).toMatchObject({ runtime: "acp", runtimeByScope: { "note:1": "acp" } });
    expect(useDictionary.getState()).toMatchObject({ global: ["Simpleafy"], ignored: { p1: ["tectonic"] } });
    expect(heard).toHaveBeenCalledOnce();
  });

  it("keeps the tour running here when another window finishes a different one", () => {
    expect(useTourStore.getState().restart("home", 1)).toBe(true);

    changeElsewhere(() => createTourState(localStorage).getState().complete("workspace"), "simpleafy.tours");

    expect(useTourStore.getState()).toMatchObject({ activeTourId: "home", activeStepIndex: 1 });
    expect(useTourStore.getState().tours.workspace.status).toBe("completed");
    useTourStore.getState().stop();
  });

  it("re-read shortcuts and editor keys", () => {
    const bindings = { ...useShortcutStore.getState().bindings, openSettings: { key: "k", mod: true } };

    const written = changeElsewhere(
      () => {
        localStorage.setItem("simpleafy.shortcuts", JSON.stringify(bindings));
        localStorage.setItem("simpleafy.editorKeymap", JSON.stringify({ ...useEditorKeymapStore.getState().keys, toggleComment: "" }));
      },
      "simpleafy.shortcuts",
      "simpleafy.editorKeymap",
    );

    expect(written).toBe(0);
    expect(useShortcutStore.getState().bindings.openSettings).toEqual({ key: "k", mod: true });
    expect(useEditorKeymapStore.getState().keys.toggleComment).toBe("");
  });

  it("re-read the favorites, Notes, compile and import choices", () => {
    const stored: Record<string, unknown> = {
      "simpleafy.favorites": ["p1"],
      "simpleafy.projectColors": { p1: "#ff0000" },
      "simpleafy.diffMode": "unified",
      "simpleafy.search.modes": { files: "exact" },
      "simpleafy:compile:follow-open-file": false,
      "simpleafy.cloudSync.auto": "off",
      "simpleafy.overleaf.importLayout": "grid",
      "simpleafy.snippets.uses": { frac: 3 },
    };
    const raw = (value: unknown) => (typeof value === "boolean" ? (value ? "1" : "0") : typeof value === "string" ? value : JSON.stringify(value));

    const written = changeElsewhere(
      () => {
        for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, raw(value));
      },
      ...Object.keys(stored),
    );

    expect(written).toBe(0);
    expect(useFavoritesStore.getState().favs).toEqual(["p1"]);
    expect(useProjectColorsStore.getState().colors).toEqual({ p1: "#ff0000" });
    expect(useDiffStore.getState().mode).toBe("unified");
    expect(useSearchModeStore.getState()).toMatchObject({ files: "exact" });
    expect(useCompileRootStore.getState().followOpenFile).toBe(false);
    expect(useOverleafImportStore.getState().layout).toBe("grid");
    expect(useSnippetStore.getState().useCounts).toEqual({ frac: 3 });
  });
});
