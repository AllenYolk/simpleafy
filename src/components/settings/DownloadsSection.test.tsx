// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AssetProgress, ComponentInfo } from "@/lib/tauri";

const mocks = vi.hoisted(() => ({
  listen: vi.fn(),
  unlisten: vi.fn(),
  listFontComponents: vi.fn(),
  installFontComponent: vi.fn(),
  removeFontComponent: vi.fn(),
  addFontPackToProject: vi.fn(),
  downloadAllFonts: vi.fn(),
  success: vi.fn(),
  notifyError: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));
vi.mock("@/lib/tauri", async (importOriginal) => ({
  withAssetProgress: (await importOriginal<typeof import("@/lib/tauri")>()).withAssetProgress,
  listFontComponents: mocks.listFontComponents,
  installFontComponent: mocks.installFontComponent,
  removeFontComponent: mocks.removeFontComponent,
  addFontPackToProject: mocks.addFontPackToProject,
  downloadAllFonts: mocks.downloadAllFonts,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: mocks.success },
  notifyError: mocks.notifyError,
}));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));
import enCommon from "@/i18n/locales/en/common.json" with { type: "json" };
import enSettings from "@/i18n/locales/en/settings.json" with { type: "json" };
import { i18n } from "@/i18n";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { DownloadsSection } from "./DownloadsSection";

const downloads = enSettings.downloads;

const errors = {
  fontDownload: () => i18n.t(($) => $.settings.downloads.errors.fontDownloadFailed),
  fontsDownload: () => i18n.t(($) => $.settings.downloads.errors.fontsDownloadFailed),
  fontRemove: () => i18n.t(($) => $.settings.downloads.errors.fontRemoveFailed),
};

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const component = (over: Partial<ComponentInfo> = {}): ComponentInfo => ({
  id: "lato",
  label: "Lato",
  description: "font",
  approx_bytes: 2_400_000,
  license: { spdx: "OFL-1.1" } as ComponentInfo["license"],
  installed: false,
  kind: "font",
  ...over,
});

let emit: ((event: { payload: AssetProgress }) => void) | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  emit = null;
  mocks.listen.mockImplementation(
    async (_name: string, handler: (event: { payload: AssetProgress }) => void) => {
      emit = handler;
      return mocks.unlisten;
    },
  );
  mocks.listFontComponents.mockResolvedValue([]);
  mocks.installFontComponent.mockResolvedValue(undefined);
  mocks.removeFontComponent.mockResolvedValue(undefined);
  mocks.downloadAllFonts.mockResolvedValue(undefined);
  useSettingsStore.setState({ settingsScrollTarget: null });
});

describe("DownloadsSection fonts tab", () => {
  it("shows the empty state when nothing is downloadable", async () => {
    render(<DownloadsSection />);

    expect(await screen.findByText(downloads.fonts.empty)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: downloads.fonts.heading }),
    ).toBeInTheDocument();
    expect(screen.getByText(downloads.fonts.engineNote)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: downloads.actions.downloadAll }),
    ).toBeEnabled();
  });

  it("labels known font packs from the catalog and formats their size", async () => {
    mocks.listFontComponents.mockResolvedValue([
      component(),
      component({ id: "ptserif", installed: true, approx_bytes: 400_000 }),
      component({
        id: "vendor-face",
        label: "Vendor Face",
        description: "other",
        approx_bytes: 0,
        license: null,
      }),
    ]);
    render(<DownloadsSection />);

    expect(
      await screen.findByText(downloads.fontPacks.lato.label),
    ).toBeInTheDocument();
    expect(
      screen.getByText(downloads.fontPacks.lato.description, { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(downloads.fontPacks.ptserif.label),
    ).toBeInTheDocument();
    expect(screen.getByText("Vendor Face")).toBeInTheDocument();
    expect(
      screen.getByText(downloads.size.megabytes.replace("{{value}}", "2.4")),
    ).toBeInTheDocument();
    expect(
      screen.getByText(downloads.size.kilobytes.replace("{{value}}", "400")),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: enCommon.actions.remove }),
    ).toBeInTheDocument();
  });

  it("lists Typst font packs in their own group and leaves them out of download all", async () => {
    mocks.listFontComponents.mockResolvedValue([
      component({ installed: true }),
      component({
        id: "typst-cjk",
        label: "CJK",
        kind: "typst-font",
        approx_bytes: 120_000_000,
        families: ["Noto Serif CJK SC"],
      }),
    ]);
    render(<DownloadsSection />);

    expect(await screen.findByText(downloads.typstFonts.heading)).toBeInTheDocument();
    expect(screen.getByText(downloads.fontPacks["typst-cjk"].label)).toBeInTheDocument();
    expect(
      screen.getByText(downloads.fontPacks["typst-cjk"].description, { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: downloads.actions.allDownloaded }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: downloads.actions.download })).toBeEnabled();
  });

  it("disables the bulk button once everything is installed", async () => {
    mocks.listFontComponents.mockResolvedValue([component({ installed: true })]);
    render(<DownloadsSection />);

    expect(
      await screen.findByRole("button", { name: downloads.actions.allDownloaded }),
    ).toBeDisabled();
  });

  it("streams progress while a single font downloads", async () => {
    const user = userEvent.setup();
    let release: () => void = () => {};
    mocks.installFontComponent.mockReturnValue(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    mocks.listFontComponents.mockResolvedValue([component()]);
    render(<DownloadsSection />);

    await user.click(
      await screen.findByRole("button", { name: downloads.actions.download }),
    );
    await waitFor(() => expect(mocks.installFontComponent).toHaveBeenCalledWith("lato"));

    emit?.({
      payload: {
        component: "lato",
        label: "Lato Regular",
        file: "lato.ttf",
        index: 1,
        total: 4,
        received: 10,
        file_total: 100,
      },
    });
    expect(
      await screen.findByText(
        downloads.progress
          .replace("{{label}}", "Lato Regular")
          .replace("{{index}}", "1")
          .replace("{{total}}", "4"),
      ),
    ).toBeInTheDocument();

    release();
    await waitFor(() => expect(mocks.unlisten).toHaveBeenCalled());
  });

  it("downloads every font and reports a failure in plain words", async () => {
    const user = userEvent.setup();
    const failure = new Error("download failed: error sending request for url");
    mocks.downloadAllFonts.mockRejectedValue(failure);
    mocks.listFontComponents.mockResolvedValue([component()]);
    render(<DownloadsSection />);

    await user.click(
      await screen.findByRole("button", { name: downloads.actions.downloadAll }),
    );
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "download the fonts",
        failure,
        errors.fontsDownload(),
      ),
    );
    expect(mocks.notifyError).toHaveBeenCalledOnce();
  });

  it("reports a single font download failure in plain words", async () => {
    const user = userEvent.setup();
    const failure = new Error("No such file or directory (os error 2)");
    mocks.installFontComponent.mockRejectedValue(failure);
    mocks.listFontComponents.mockResolvedValue([component()]);
    render(<DownloadsSection />);

    await user.click(
      await screen.findByRole("button", { name: downloads.actions.download }),
    );
    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(
        "download the font",
        failure,
        errors.fontDownload(),
      ),
    );
  });

  it("adds an installed template font to the open project and says how to use it", async () => {
    const user = userEvent.setup();
    const refreshTree = vi.fn().mockResolvedValue(true);
    const refreshEngine = vi.fn().mockResolvedValue(undefined);
    const initial = useFilesStore.getState();
    useFilesStore.setState({
      projectId: "paper",
      engine: { ...initial.engine, source_format: "latex" },
      refreshTree,
      refreshEngine,
    });
    mocks.addFontPackToProject.mockResolvedValueOnce({
      family: "PT Serif",
      copied: ["fonts/PTSerif-Regular.ttf"],
      fontspec: "PTSerif.fontspec",
    });
    mocks.addFontPackToProject.mockResolvedValueOnce({ family: "PT Serif", copied: [], fontspec: null });
    mocks.listFontComponents.mockResolvedValue([
      component({ id: "ptserif", installed: true }),
      component({ id: "lato" }),
      component({ id: "typst-cjk", kind: "typst-font", installed: true }),
    ]);
    try {
      render(<DownloadsSection />);
      const add = await screen.findByRole("button", { name: downloads.actions.addToProject });
      expect(screen.getAllByRole("button", { name: downloads.actions.addToProject })).toHaveLength(1);
      await user.click(add);
      await waitFor(() => expect(refreshTree).toHaveBeenCalledWith({ keepUnchanged: true }));
      expect(mocks.addFontPackToProject).toHaveBeenCalledWith("paper", "ptserif");
      expect(refreshEngine).toHaveBeenCalled();
      expect(mocks.success).toHaveBeenCalledWith(
        i18n.t(($) => $.settings.downloads.fontAddedToProject, {
          family: "PT Serif",
          example: String.raw`\setmainfont{PT Serif}`,
        }),
      );
      await user.click(screen.getByRole("button", { name: downloads.actions.addToProject }));
      await waitFor(() =>
        expect(mocks.success).toHaveBeenLastCalledWith(
          i18n.t(($) => $.settings.downloads.fontAlreadyInProject, { family: "PT Serif" }),
        ),
      );
    } finally {
      useFilesStore.setState({
        projectId: initial.projectId,
        engine: initial.engine,
        refreshTree: initial.refreshTree,
        refreshEngine: initial.refreshEngine,
      });
    }
  });

  it("offers no Add to project where the fonts cannot be used", async () => {
    const initial = useFilesStore.getState();
    mocks.listFontComponents.mockResolvedValue([component({ id: "ptserif", installed: true })]);
    try {
      for (const engine of [
        { ...initial.engine, source_format: "latex" as const, tex_flavor: "pdflatex" as const },
        { ...initial.engine, source_format: "markdown" as const },
      ]) {
        useFilesStore.setState({ projectId: "paper", engine });
        const { unmount } = render(<DownloadsSection />);
        expect(await screen.findByRole("button", { name: enCommon.actions.remove })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: downloads.actions.addToProject })).not.toBeInTheDocument();
        unmount();
      }
    } finally {
      useFilesStore.setState({ projectId: initial.projectId, engine: initial.engine });
    }
  });

  it("offers no Add to project without an open project", async () => {
    mocks.listFontComponents.mockResolvedValue([component({ id: "ptserif", installed: true })]);
    render(<DownloadsSection />);
    expect(await screen.findByRole("button", { name: enCommon.actions.remove })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: downloads.actions.addToProject })).not.toBeInTheDocument();
  });

  it("removes an installed font and reports a failure", async () => {
    const user = userEvent.setup();
    const failure = new Error("locked");
    mocks.removeFontComponent.mockRejectedValue(failure);
    mocks.listFontComponents.mockResolvedValue([component({ installed: true })]);
    render(<DownloadsSection />);

    await user.click(
      await screen.findByRole("button", { name: enCommon.actions.remove }),
    );
    await waitFor(() => expect(mocks.removeFontComponent).toHaveBeenCalledWith("lato"));
    expect(mocks.notifyError).toHaveBeenCalledWith(
      "remove the font",
      failure,
      errors.fontRemove(),
    );
  });

  it("keeps a running font download busy after the section remounts", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    mocks.installFontComponent.mockReturnValue(pending.promise);
    mocks.listFontComponents.mockResolvedValue([
      component(),
      component({ id: "ptserif", installed: true }),
    ]);
    const first = render(<DownloadsSection />);

    await user.click(
      await screen.findByRole("button", { name: downloads.actions.download }),
    );
    await waitFor(() => expect(mocks.installFontComponent).toHaveBeenCalledWith("lato"));
    first.unmount();

    render(<DownloadsSection />);
    const remove = await screen.findByRole("button", { name: enCommon.actions.remove });
    expect(remove).toBeDisabled();
    expect(
      screen.getByRole("button", { name: downloads.actions.downloadAll }),
    ).toBeDisabled();
    emit?.({
      payload: {
        component: "lato",
        label: "Lato Bold",
        file: "lato-bold.ttf",
        index: 2,
        total: 4,
        received: 10,
        file_total: 100,
      },
    });
    expect(
      await screen.findByText(
        downloads.progress
          .replace("{{label}}", "Lato Bold")
          .replace("{{index}}", "2")
          .replace("{{total}}", "4"),
      ),
    ).toBeInTheDocument();

    const listsBefore = mocks.listFontComponents.mock.calls.length;
    mocks.listFontComponents.mockResolvedValue([
      component({ installed: true }),
      component({ id: "ptserif", installed: true }),
    ]);
    pending.resolve();
    expect(
      await screen.findByRole("button", { name: downloads.actions.allDownloaded }),
    ).toBeDisabled();
    expect(mocks.listFontComponents.mock.calls.length).toBeGreaterThan(listsBefore);
    expect(mocks.installFontComponent).toHaveBeenCalledOnce();
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });

  it("logs a failed catalog read instead of rendering rows", async () => {
    mocks.listFontComponents.mockRejectedValue(new Error("no catalog"));
    render(<DownloadsSection />);

    await waitFor(() => expect(mocks.logError).toHaveBeenCalledTimes(1));
    expect(screen.getByText(downloads.fonts.empty)).toBeInTheDocument();
  });
});

