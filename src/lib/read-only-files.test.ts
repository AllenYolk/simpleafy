// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import enEditor from "@/i18n/locales/en/editor.json" with { type: "json" };
import { i18n } from "@/i18n";
import { useFilesStore } from "@/store/files";
import {
  activeFileReadOnly,
  readOnlyEditMessage,
  useActiveFileReadOnly,
  useLinkedFileNotice,
} from "./read-only-files";

const copy = enEditor.shell;
const fill = (template: string, values: Record<string, string>) =>
  Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{{${name}}}`, value),
    template,
  );

beforeEach(async () => {
  await i18n.changeLanguage("en");
  useFilesStore.setState({ projectId: "paper", activePath: "main.tex", manifestHome: "library", tree: [] });
});

describe("read-only files", () => {
  it("leaves an ordinary file editable", () => {
    expect(activeFileReadOnly()).toBe(false);
    expect(renderHook(() => useActiveFileReadOnly()).result.current).toBe(false);
  });

  it("makes a symbolic link read-only and says what it points to", () => {
    useFilesStore.setState({
      activePath: "preamble.tex",
      tree: [
        { path: "preamble.tex", is_dir: false, read_only: true, link: "shared/preamble.tex" },
        { path: "dangling.tex", is_dir: false, read_only: true, link: "" },
        { path: "refs.bib", is_dir: false, read_only: true },
      ],
    });

    expect(activeFileReadOnly()).toBe(true);
    expect(readOnlyEditMessage("preamble.tex")).toBe(
      fill(copy.symbolicLinkReadOnly, {
        file: "preamble.tex",
        target: "shared/preamble.tex",
      }),
    );
    expect(readOnlyEditMessage("dangling.tex")).toBe(
      fill(copy.symbolicLinkReadOnlyUnnamed, { file: "dangling.tex" }),
    );
    expect(readOnlyEditMessage("refs.bib")).toBe(
      fill(copy.linkedFileReadOnly, { file: "refs.bib" }),
    );
    expect(readOnlyEditMessage("main.tex")).toBeNull();
  });

  it("follows a link that is retargeted while its file is open", () => {
    useFilesStore.setState({
      activePath: "preamble.tex",
      tree: [{ path: "preamble.tex", is_dir: false, read_only: true, link: "shared/preamble.tex" }],
    });
    const { result } = renderHook(() => useLinkedFileNotice("preamble.tex"));
    expect(result.current).toBe(
      fill(copy.symbolicLinkReadOnly, { file: "preamble.tex", target: "shared/preamble.tex" }),
    );

    act(() =>
      useFilesStore.setState({
        tree: [{ path: "preamble.tex", is_dir: false, read_only: true, link: "shared/other.tex" }],
      }),
    );

    expect(result.current).toBe(
      fill(copy.symbolicLinkReadOnly, { file: "preamble.tex", target: "shared/other.tex" }),
    );
  });
});
