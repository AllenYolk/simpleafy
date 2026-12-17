import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SentenceTrackMode } from "@/lib/ai-sentence";
import { useInlineEditStore } from "@/store/inlineEdit";
import { i18n } from "@/i18n";
import { toast } from "@/lib/toast";
import { useFilesStore } from "@/store/files";
import { useTurnTimelineStore } from "@/store/turn-timeline";
import { aiEnabled } from "@/store/ai-gate";
import { createTimelineAnchor, paragraphTimelineId, sentenceTimelineId } from "@/lib/turn-timeline";

function recordOpening(view: EditorView, from: number, to: number, instruction: string, sentenceMode?: SentenceTrackMode) {
  const { projectId, activePath } = useFilesStore.getState();
  if (!projectId || !activePath) return undefined;
  const id = sentenceMode ? sentenceTimelineId(crypto.randomUUID()) : paragraphTimelineId(crypto.randomUUID());
  useTurnTimelineStore.getState().recordWritingEntry({
    projectId, id, track: sentenceMode ? "sentence" : "paragraph", sentenceMode,
    createdAt: Date.now(), status: sentenceMode ? "loading" : "pending", summary: instruction,
    anchor: createTimelineAnchor({ path: activePath, source: view.state.doc.toString(), from, to }),
  });
  return { projectId, id };
}

export function resolveTargetRange(
  state: EditorState,
): { from: number; to: number; original: string } | null {
  const sel = state.selection.main;
  if (!sel.empty) {
    let to = sel.to;
    while (to > sel.from && state.doc.lineAt(to).from === to) to = state.doc.lineAt(to - 1).to;
    return { from: sel.from, to, original: state.sliceDoc(sel.from, to) };
  }
  return null;
}

const ABBREVIATIONS = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|al|Fig|Figs|Sec|Secs|Eq|Eqs|Tab|Tabs|Ref|Refs|Prof|Dr|Mr|Ms|No|Vol)\.$/u;

function isSentenceTerminator(text: string, index: number): boolean {
  const ch = text[index];
  if (ch !== "." && ch !== "?" && ch !== "!") return false;
  const next = text[index + 1];
  if (next !== undefined && !/[\s)\]"'\n]/.test(next)) return false;
  if (ch === ".") {
    const prefix = text.slice(Math.max(0, index - 16), index + 1);
    if (ABBREVIATIONS.test(prefix)) return false;
  }
  return true;
}

export function resolveSentenceRange(
  state: EditorState,
): { from: number; to: number; original: string } {
  const sel = state.selection.main;
  const selected = resolveTargetRange(state);
  if (selected) return selected;

  const doc = state.doc;
  const head = sel.head;
  const curLine = doc.lineAt(head);
  if (!curLine.text.trim()) return { from: curLine.from, to: curLine.to, original: curLine.text };

  let startLine = curLine.number;
  while (startLine > 1 && doc.line(startLine - 1).text.trim() !== "") startLine--;
  let endLine = curLine.number;
  while (endLine < doc.lines && doc.line(endLine + 1).text.trim() !== "") endLine++;

  const paraFrom = doc.line(startLine).from;
  const paraTo = doc.line(endLine).to;
  const paraText = state.sliceDoc(paraFrom, paraTo);
  const relHead = Math.max(0, Math.min(head - paraFrom, paraText.length));

  let sentStart = 0;
  for (let i = Math.min(relHead - 1, paraText.length - 1); i >= 0; i--) {
    if (isSentenceTerminator(paraText, i)) {
      sentStart = i + 1;
      break;
    }
  }
  while (sentStart < paraText.length && /\s/.test(paraText[sentStart] ?? "")) sentStart++;

  let sentEnd = paraText.length;
  for (let i = Math.max(sentStart, relHead); i < paraText.length; i++) {
    if (isSentenceTerminator(paraText, i)) {
      sentEnd = i + 1;
      break;
    }
  }
  while (sentEnd > sentStart && /\s/.test(paraText[sentEnd - 1] ?? "")) sentEnd--;

  if (sentEnd <= sentStart) {
    return { from: curLine.from, to: curLine.to, original: curLine.text };
  }
  const from = paraFrom + sentStart;
  const to = paraFrom + sentEnd;
  return { from, to, original: state.sliceDoc(from, to) };
}

function sessionInFlight(): boolean {
  const session = useInlineEditStore.getState().session;
  return session !== null && session.phase !== "withdrawn";
}

export function openInlineEdit(view: EditorView): void {
  if (!aiEnabled()) return;
  if (view.state.readOnly) return;
  if (sessionInFlight()) return;
  const range = resolveTargetRange(view.state);
  if (!range) {
    toast.info(i18n.t(($) => $.editor.inlineAi.selectionRequired));
    return;
  }
  const { from, to, original } = range;
  if (!original.trim()) return;
  useInlineEditStore.getState().open({ from, to, original, timeline: recordOpening(view, from, to, "") });
}

export function openInlineEditWithInstruction(
  view: EditorView,
  instruction: string,
): boolean {
  if (!aiEnabled()) return false;
  if (view.state.readOnly) return false;
  const store = useInlineEditStore.getState();
  if (sessionInFlight()) return false;
  const range = resolveTargetRange(view.state);
  if (!range) return false;
  const { from, to, original } = range;
  if (!original.trim()) return false;
  store.open({ from, to, original, instruction, autoRun: true, timeline: recordOpening(view, from, to, instruction) });
  return true;
}

export function toggleInlineEdit(view: EditorView): void {
  if (!aiEnabled()) return;
  if (useInlineEditStore.getState().session) {
    useInlineEditStore.getState().reset();
    return;
  }
  openInlineEdit(view);
}

export function openSentenceSuggestions(
  view: EditorView,
  sentenceMode: SentenceTrackMode = "suggest",
): boolean {
  if (!aiEnabled()) return false;
  if (view.state.readOnly) return false;
  if (sessionInFlight()) return false;
  const { from, to, original } = resolveSentenceRange(view.state);
  if (!original.trim()) return false;
  useInlineEditStore.getState().openSentence({ from, to, original, sentenceMode, timeline: recordOpening(view, from, to, "", sentenceMode) });
  return true;
}

export function toggleSentenceSuggestions(
  view: EditorView,
  sentenceMode: SentenceTrackMode = "suggest",
): void {
  if (!aiEnabled()) return;
  const current = useInlineEditStore.getState().session;
  if (current) {
    useInlineEditStore.getState().reset();
    if (current.mode === "sentence" && (current.sentenceMode ?? "suggest") === sentenceMode) {
      return;
    }
  }
  openSentenceSuggestions(view, sentenceMode);
}
