import { i18n } from "@/i18n";
import { toast } from "@/lib/toast";

/** Why the open sources and the compiled PDF cannot be matched. */
export type ContextProblem =
  | "not-compiled"
  | "other-output"
  | "other-project"
  | "main-doc-changed"
  | "stale";

export type ForwardProblem =
  | ContextProblem
  | "unsupported"
  | "no-file"
  | "no-line"
  | "unmapped"
  | "no-hit"
  | "superseded"
  | "failed";

export type InverseProblem =
  | ContextProblem
  | "no-hit"
  | "outside-project"
  | "unmapped"
  | "superseded"
  | "failed";

export const FORWARD_TOAST_KEY = "synctex-forward";
export const INVERSE_TOAST_KEY = "synctex-inverse";

function forwardMessage(problem: ForwardProblem, detail: string): string {
  switch (problem) {
    case "unsupported":
      return i18n.t(($) => $.preview.synctex.forwardUnsupported);
    case "no-file":
      return i18n.t(($) => $.preview.synctex.forwardNoFile);
    case "not-compiled":
      return i18n.t(($) => $.preview.synctex.forwardNotCompiled);
    case "no-line":
      return i18n.t(($) => $.preview.synctex.forwardNoLine);
    case "unmapped":
      return i18n.t(($) => $.preview.synctex.forwardUnmapped);
    case "no-hit":
      return i18n.t(($) => $.preview.synctex.forwardNoHit);
    case "superseded":
      return i18n.t(($) => $.preview.synctex.superseded);
    case "failed":
      return i18n.t(($) => $.preview.synctex.forwardFailed, {
        message: detail,
      });
    default:
      return i18n.t(($) => $.preview.synctex.forwardStale);
  }
}

function inverseMessage(problem: InverseProblem, detail: string): string {
  switch (problem) {
    case "no-hit":
      return i18n.t(($) => $.preview.synctex.inverseNoHit);
    case "outside-project":
      return i18n.t(($) => $.preview.synctex.inverseOutsideProject, {
        file: detail,
      });
    case "unmapped":
      return i18n.t(($) => $.preview.synctex.inverseUnmapped);
    case "superseded":
      return i18n.t(($) => $.preview.synctex.superseded);
    case "failed":
      return i18n.t(($) => $.preview.synctex.inverseFailed, {
        message: detail,
      });
    default:
      return i18n.t(($) => $.preview.synctex.inverseStale);
  }
}

/** Tell the author why a jump from the editor did nothing, and what to do instead. */
export function notifyForwardProblem(
  problem: ForwardProblem,
  detail = "",
): void {
  const message = forwardMessage(problem, detail);
  if (problem === "failed") toast.errorUnique(FORWARD_TOAST_KEY, message);
  else toast.infoUnique(FORWARD_TOAST_KEY, message);
}

/** The same for a jump from the PDF, in whichever window shows the toast. */
export function notifyInverseProblem(
  problem: InverseProblem,
  detail = "",
): void {
  const message = inverseMessage(problem, detail);
  if (problem === "failed") toast.errorUnique(INVERSE_TOAST_KEY, message);
  else toast.infoUnique(INVERSE_TOAST_KEY, message);
}

/** A jump that reached the PDF window but not the PDF it was found in. */
export function notifyForwardDropped(loading: boolean): void {
  toast.infoUnique(
    FORWARD_TOAST_KEY,
    loading
      ? i18n.t(($) => $.preview.synctex.forwardDroppedLoading)
      : i18n.t(($) => $.preview.synctex.forwardDropped),
  );
}
