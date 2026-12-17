import { emitTo } from "@tauri-apps/api/event";
import { childWindowLabel } from "@/lib/child-windows";
import type { CompileSuccessCheckpoint } from "@/lib/compile-checkpoint";
import type { SynctexForwardHit } from "@/lib/tauri";
import type { InverseProblem } from "@/features/synctex-notice";

export const PREVIEW_FORWARD_EVENT = "preview:forward";
export const PREVIEW_INVERSE_FAILED_EVENT = "preview:inverse-failed";

export interface PreviewForwardJump {
  projectId: string;
  checkpoint: CompileSuccessCheckpoint;
  hit: SynctexForwardHit;
  spot: { word: string; before: string; after: string } | null;
  typst: boolean;
}

export interface PreviewInverseFailure {
  projectId: string;
  problem: InverseProblem;
  detail: string;
}

export function sendPreviewForward(jump: PreviewForwardJump): Promise<void> {
  return emitTo(childWindowLabel("preview"), PREVIEW_FORWARD_EVENT, jump);
}

export function sendPreviewInverseFailure(failure: PreviewInverseFailure): Promise<void> {
  return emitTo(childWindowLabel("preview"), PREVIEW_INVERSE_FAILED_EVENT, failure);
}
