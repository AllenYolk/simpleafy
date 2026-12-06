// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enPreview from "@/i18n/locales/en/preview.json" with { type: "json" };
import enShell from "@/i18n/locales/en/shell.json" with { type: "json" };

const actions = vi.hoisted(() => ({
  acceptCompileOffer: vi.fn(),
  installMissingTex: vi.fn(async () => {}),
  switchToTectonic: vi.fn(async () => {}),
}));

vi.mock("@/store/compile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/compile")>()),
  ...actions,
}));

import { LATEX_ENGINE } from "@/lib/document-engine";
import { useCompileStore } from "@/store/compile";
import { useEngineStore } from "@/store/engine";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { CompileOfferButton } from "./CompileOfferButton";

const copy = enPreview.actions;

function useEngine(id: string) {
  useFilesStore.setState({
    projectId: "paper",
    engine: { ...LATEX_ENGINE, id } as never,
  });
}

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockClear();
  useCompileStore.setState({ offer: null });
  useEngine("latex");
});

describe("CompileOfferButton", () => {
  it("shows nothing without a matching offer", () => {
    const { container, rerender } = render(<CompileOfferButton placement="preview" />);
    expect(container).toBeEmptyDOMElement();

    useCompileStore.setState({ offer: { kind: "engine-gap", projectId: "other", findings: [] } });
    rerender(<CompileOfferButton placement="preview" />);
    expect(container).toBeEmptyDOMElement();

    useEngine("latexmk");
    useCompileStore.setState({ offer: { kind: "engine-gap", projectId: "paper", findings: [] } });
    rerender(<CompileOfferButton placement="preview" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("offers an engine choice for the bundled engine", () => {
    const offer = { kind: "engine-gap" as const, projectId: "paper", findings: [] };
    useCompileStore.setState({ offer });
    render(<CompileOfferButton placement="toolbar" />);

    fireEvent.click(screen.getByTestId("toolbar-compile-offer"));

    expect(screen.getByTestId("toolbar-compile-offer")).toHaveTextContent(copy.chooseEngine);
    expect(actions.acceptCompileOffer).toHaveBeenCalledWith(offer);
  });

  it("offers Japanese support on a TeX that can install it", () => {
    useEngine("latexmk");
    const offer = {
      kind: "tex-packages",
      projectId: "paper",
      packages: ["collection-langjapanese"],
    } as const;
    useCompileStore.setState({ offer: { ...offer, packages: [...offer.packages] } });
    render(<CompileOfferButton placement="preview" />);
    fireEvent.click(screen.getByTestId("preview-compile-offer"));
    expect(screen.getByTestId("preview-compile-offer")).toHaveTextContent(copy.installJapanese);
    expect(actions.acceptCompileOffer).toHaveBeenCalled();
  });

  it("names the compiler an Auto build should switch to", () => {
    useEngine("latexmk");
    useCompileStore.setState({
      offer: { kind: "switch-compiler", projectId: "paper", compiler: "lualatex", label: "LuaLaTeX" },
    });
    render(<CompileOfferButton placement="log" />);
    fireEvent.click(screen.getByTestId("log-compile-offer"));
    expect(screen.getByTestId("log-compile-offer")).toHaveTextContent(
      copy.useCompiler.replace("{{compiler}}", "LuaLaTeX"),
    );
    expect(actions.acceptCompileOffer).toHaveBeenCalled();
  });

  it("offers to install the missing packages for a system TeX", () => {
    useEngine("latexmk");
    useCompileStore.setState({ offer: { kind: "missing-packages", projectId: "paper", packages: ["siunitx"] } });
    const { rerender } = render(<CompileOfferButton placement="log" />);
    expect(screen.getByTestId("log-compile-offer")).toHaveTextContent(
      copy.installPackages_one.replace("{{name}}", "siunitx"),
    );

    useCompileStore.setState({ offer: { kind: "missing-packages", projectId: "paper", packages: ["a", "b"] } });
    rerender(<CompileOfferButton placement="log" />);
    expect(screen.getByTestId("log-compile-offer")).toHaveTextContent(
      copy.installPackages_other.replace("{{count}}", "2"),
    );
  });

  it("ignores an offer for another project", () => {
    useEngine("latexmk");
    useCompileStore.setState({
      offer: { kind: "missing-packages", projectId: "other", packages: ["siunitx"] },
    });
    const { container } = render(<CompileOfferButton placement="preview" />);
    expect(container).toBeEmptyDOMElement();
  });

  describe("missing TeX", () => {
    const offer = { kind: "tex-missing" as const, projectId: "paper" };

    beforeEach(() => {
      useEngine("latexmk");
      useCompileStore.setState({ offer });
      useEngineStore.setState({
        info: null,
        loaded: true,
        installing: false,
        installPhase: null,
        progress: null,
        partialDownloadBytes: 0,
      });
      useSettingsStore.setState({ settingsOpen: false, settingsInitialSection: "general" });
    });

    it("installs TinyTeX, goes back to Tectonic or opens the engine settings", () => {
      render(<CompileOfferButton placement="preview" />);

      const install = screen.getByTestId("preview-compile-offer");
      expect(install).toHaveTextContent(enShell.enginePicker.tinytex.download);
      fireEvent.click(install);
      fireEvent.click(screen.getByTestId("preview-compile-offer-tectonic"));
      fireEvent.click(screen.getByTestId("preview-compile-offer-settings"));

      expect(actions.installMissingTex).toHaveBeenCalledWith("paper");
      expect(actions.switchToTectonic).toHaveBeenCalledWith("paper");
      expect(useSettingsStore.getState().settingsOpen).toBe(true);
      expect(useSettingsStore.getState().settingsInitialSection).toBe("engine");
    });
    it("shows the download progress and resumes a partial download", () => {
      useEngineStore.setState({ partialDownloadBytes: 42_000_000 });
      const { rerender } = render(<CompileOfferButton placement="toolbar" />);
      expect(screen.getByTestId("toolbar-compile-offer")).toHaveTextContent(
        enShell.enginePicker.tinytex.resume.replace("{{megabytes}}", "42"),
      );
      expect(screen.queryByTestId("toolbar-compile-offer-tectonic")).toBeNull();

      useEngineStore.setState({ installing: true, installPhase: "extract" });
      rerender(<CompileOfferButton placement="toolbar" />);
      expect(screen.getByTestId("toolbar-compile-offer")).toBeDisabled();
    });

    it("leaves only the settings when TinyTeX is already what's running", () => {
      useEngineStore.setState({ info: { kind: "tinytex" } as never });
      render(<CompileOfferButton placement="log" />);
      expect(screen.queryByTestId("log-compile-offer")).toBeNull();
      expect(screen.getByTestId("log-compile-offer-settings")).toBeInTheDocument();
    });

    it("hides the download when TinyTeX can't take over from a complete distribution", () => {
      useEngineStore.setState({
        info: { kind: "system", tex_complete: true, latexmk_blocker: null } as never,
      });
      render(<CompileOfferButton placement="preview" />);
      expect(screen.queryByTestId("preview-compile-offer")).toBeNull();
      expect(screen.getByTestId("preview-compile-offer-settings")).toBeInTheDocument();
    });

    it("keeps the download for a complete MiKTeX that can't run latexmk without Perl", () => {
      useEngineStore.setState({
        info: {
          kind: "system",
          tex_complete: true,
          latexmk_blocker: { code: "tex.latexmk_needs_perl", params: {} },
        } as never,
      });
      render(<CompileOfferButton placement="preview" />);
      expect(screen.getByTestId("preview-compile-offer")).toHaveTextContent(enShell.enginePicker.tinytex.download);
    });

    it("keeps the download for a distribution that isn't complete", () => {
      useEngineStore.setState({
        info: { kind: "system", tex_complete: false, latexmk_blocker: null } as never,
      });
      render(<CompileOfferButton placement="preview" />);
      expect(screen.getByTestId("preview-compile-offer")).toBeInTheDocument();
    });

    it("disappears once the project leaves latexmk", () => {
      useEngine("latex");
      const { container } = render(<CompileOfferButton placement="preview" />);
      expect(container).toBeEmptyDOMElement();
    });
  });
});
