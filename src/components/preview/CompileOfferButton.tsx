import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { acceptCompileOffer, useCompileStore, type CompileOffer } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { TexMissingOffer } from "./TexMissingOffer";

export type CompileOfferPlacement = "preview" | "log" | "toolbar";

const TEST_IDS: Record<CompileOfferPlacement, string> = {
  preview: "preview-compile-offer",
  log: "log-compile-offer",
  toolbar: "toolbar-compile-offer",
};

function offerMatchesEngine(offer: CompileOffer, engineId: string): boolean {
  return offer.kind === "engine-gap" ? engineId === "latex" : engineId === "latexmk";
}

export function CompileOfferButton({ placement }: Readonly<{ placement: CompileOfferPlacement }>) {
  const { t } = useTranslation(["preview"]);
  const offer = useCompileStore((s) => s.offer);
  const projectId = useFilesStore((s) => s.projectId);
  const engineId = useFilesStore((s) => s.engine.id);
  if (
    projectId &&
    offer?.kind === "tex-missing" &&
    offer.projectId === projectId &&
    engineId === "latexmk"
  ) {
    return (
      <TexMissingOffer
        compact={placement !== "preview"}
        testId={TEST_IDS[placement]}
        projectId={projectId}
        offerTectonic
      />
    );
  }
  if (
    !offer ||
    offer.kind === "tex-missing" ||
    offer.projectId !== projectId ||
    !offerMatchesEngine(offer, engineId)
  ) {
    return null;
  }
  let label: string = t(($) => $.preview.actions.chooseEngine);
  if (offer.kind === "missing-packages") {
    label = t(($) => $.preview.actions.installPackages, {
      count: offer.packages.length,
      name: offer.packages[0],
    });
  } else if (offer.kind === "tex-packages") {
    label = t(($) => $.preview.actions.installJapanese);
  } else if (offer.kind === "switch-compiler") {
    label = t(($) => $.preview.actions.useCompiler, { compiler: offer.label });
  }
  const compact = placement !== "preview";
  return (
    <Button
      size={compact ? "xs" : "sm"}
      variant={compact ? "ghostPrimary" : "outline"}
      data-testid={TEST_IDS[placement]}
      onClick={() => acceptCompileOffer(offer)}
    >
      {label}
    </Button>
  );
}
