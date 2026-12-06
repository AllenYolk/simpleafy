import type { EditorView } from "@codemirror/view";
import { i18n } from "@/i18n";
import {
  currentInteractiveDocument,
  interactiveRequestStillCurrent,
  type CurrentInteractiveDocument,
} from "@/lib/analysis/interactive-document";
import { currentInteractiveLanguageService } from "@/lib/analysis/interactive-language-service";
import { offsetEdits } from "@/lib/analysis/language-service-results";
import { TextPositionIndex } from "@/lib/language-service";
import { logError } from "@/lib/log";
import { toast } from "@/lib/toast";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";

export type FormatScope = "document" | "selection";

export type FormatOutcome =
  | "formatted"
  | "unchanged"
  | "unavailable"
  | "stale"
  | "failed";

export const LANGUAGE_SERVICE_FORMAT_TOAST_KEY = "language-service:format";

const FORMAT_TIMEOUT_MS = 8_000;
const LANGUAGE_SERVICE_PATH = /\.(?:tex|latex|ltx|sty|cls)$/i;

function formattingFeature(
  view: EditorView,
  scope: FormatScope,
): "formatting" | "rangeFormatting" {
  return scope === "selection" && !view.state.selection.main.empty
    ? "rangeFormatting"
    : "formatting";
}

export function languageServiceFormattingAvailable(): boolean {
  const files = useFilesStore.getState();
  const path = files.activePath;
  const session = currentInteractiveLanguageService();
  return Boolean(
    path &&
      LANGUAGE_SERVICE_PATH.test(path) &&
      session &&
      session.projectId === files.projectId &&
      session.client.supports("formatting") &&
      session.documentForPath(path),
  );
}

function reportFormatProblem(outcome: "unavailable" | "failed"): void {
  toast.infoUnique(
    LANGUAGE_SERVICE_FORMAT_TOAST_KEY,
    outcome === "unavailable"
      ? i18n.t(($) => $.editor.languageService.formatUnavailable)
      : i18n.t(($) => $.editor.languageService.formatFailed),
  );
}

function formatProblem(outcome: "unavailable" | "failed", quiet: boolean): FormatOutcome {
  if (!quiet) reportFormatProblem(outcome);
  return outcome;
}

function sendFormattingRequest(
  view: EditorView,
  current: CurrentInteractiveDocument,
  feature: "formatting" | "rangeFormatting",
  text: string,
): Promise<unknown> {
  const { session, document } = current;
  const textDocument = { uri: document.uri };
  const options = {
    tabSize: useSettingsStore.getState().editorTabSize,
    insertSpaces: true,
  };
  const requestOptions = {
    timeoutMs: FORMAT_TIMEOUT_MS,
    projectRevision: session.projectRevision,
    documentUri: document.uri,
    documentVersion: document.version,
  };
  if (feature !== "rangeFormatting") {
    return session.client.requestFormatting(
      { textDocument, options },
      requestOptions,
    );
  }
  const encoding = session.positionEncoding;
  const positions = new TextPositionIndex(text);
  const { from, to } = view.state.selection.main;
  return session.client.requestRangeFormatting(
    {
      textDocument,
      options,
      range: {
        start: positions.offsetToPosition(from, encoding),
        end: positions.offsetToPosition(to, encoding),
      },
    },
    requestOptions,
  );
}

async function requestFormattingEdits(
  view: EditorView,
  scope: FormatScope,
  quiet: boolean,
): Promise<FormatOutcome> {
  const path = useFilesStore.getState().activePath;
  const text = view.state.doc.toString();
  const current =
    path && LANGUAGE_SERVICE_PATH.test(path)
      ? currentInteractiveDocument(path, text)
      : null;
  const feature = formattingFeature(view, scope);
  if (!current?.session.client.supports(feature)) {
    return formatProblem("unavailable", quiet);
  }
  const { session, document } = current;
  const encoding = session.positionEncoding;
  let response: unknown;
  try {
    response = await sendFormattingRequest(view, current, feature, text);
  } catch (error) {
    if (view.state.doc.toString() !== text) return "stale";
    void logError("language-service format", error);
    return formatProblem("failed", quiet);
  }
  if (
    view.state.doc.toString() !== text ||
    !interactiveRequestStillCurrent(session, document, text)
  ) {
    return "stale";
  }
  const edits = offsetEdits(response, text, encoding);
  if (!edits) return formatProblem("failed", quiet);
  const changes = edits
    .filter((edit) => text.slice(edit.from, edit.to) !== edit.insert)
    .sort((left, right) => left.from - right.from);
  if (changes.length === 0) return "unchanged";
  view.dispatch({ changes, userEvent: "input.format" });
  return "formatted";
}

export function formatWithLanguageService(
  view: EditorView,
  scope: FormatScope = "document",
  options: { quiet?: boolean } = {},
): Promise<FormatOutcome> {
  return requestFormattingEdits(view, scope, options.quiet === true);
}
