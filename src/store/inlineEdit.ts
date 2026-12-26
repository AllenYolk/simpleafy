import { create } from "zustand";
import type { SentenceTrackMode, SentenceTrackResult } from "@/lib/ai-sentence";
import { useTurnTimelineStore, type WritingTimelineStatus } from "@/store/turn-timeline";
import { useAiGateStore } from "@/store/ai-gate";

export type Phase = "idle" | "prompting" | "streaming" | "reviewing" | "error" | "withdrawn";
export type SessionMode = "rewrite" | "sentence";

export interface Session {
  mode: SessionMode;
  phase: Phase;
  from: number;
  to: number;
  original: string;
  instruction: string;
  proposed: string;
  error?: string;
  autoRun?: boolean;
  sentenceMode?: SentenceTrackMode;
  sentenceResult?: SentenceTrackResult | null;
  restatementConfirmed?: boolean;
  selectedCandidateIndex?: number | null;
  timeline?: { projectId: string; id: string };
}

interface InlineEditState {
  session: Session | null;
  picked: string[];
  togglePicked: (id: string) => void;
  open: (r: {
    from: number;
    to: number;
    original: string;
    instruction?: string;
    autoRun?: boolean;
    timeline?: Session["timeline"];
  }) => void;
  openSentence: (r: {
    from: number;
    to: number;
    original: string;
    sentenceMode?: SentenceTrackMode;
    timeline?: Session["timeline"];
  }) => void;
  setInstruction: (s: string) => void;
  setSentenceMode: (mode: SentenceTrackMode) => void;
  startStreaming: (original?: string) => void;
  appendProposed: (full: string) => void;
  finishReviewing: () => void;
  finishSentenceResult: (result: SentenceTrackResult) => void;
  confirmRestatement: () => void;
  selectCandidate: (index: number | null) => void;
  fail: (msg: string) => void;
  relocate: (from: number, to: number, original?: string) => void;
  withdraw: () => void;
  reset: (outcome?: "accepted" | "applied") => void;
}

function active(session: Session | null): session is Session {
  return session !== null && session.phase !== "withdrawn";
}

function recordStatus(
  session: Session,
  status: WritingTimelineStatus,
  summary?: string,
  annotationCount?: number,
) {
  if (!session.timeline) return;
  const count =
    annotationCount ??
    (status === "annotated" && session.sentenceResult?.mode === "annotate"
      ? session.sentenceResult.annotations.length
      : undefined);
  useTurnTimelineStore.getState().updateWritingStatus(session.timeline.projectId, session.timeline.id, {
    status,
    ...(summary ? { summary } : {}),
    ...(session.mode === "sentence" ? { sentenceMode: session.sentenceMode } : {}),
    ...(count !== undefined ? { annotationCount: count } : {}),
  });
}

function closeStatus(session: Session): WritingTimelineStatus {
  if (session.mode === "rewrite") return session.phase === "reviewing" ? "rejected" : "withdrawn";
  if (session.phase !== "reviewing") return "cancelled";
  return session.sentenceMode === "annotate" ? "annotated" : "reviewed_kept";
}

export const useInlineEditStore = create<InlineEditState>((set) => ({
  session: null,
  picked: [],
  togglePicked: (id) =>
    set((st) => ({
      picked: st.picked.includes(id) ? st.picked.filter((entry) => entry !== id) : [...st.picked, id],
    })),
  open: (r) =>
    set({
      session: {
        mode: "rewrite",
        phase: "prompting",
        from: r.from,
        to: r.to,
        original: r.original,
        instruction: r.instruction ?? "",
        proposed: "",
        autoRun: r.autoRun ?? false,
        timeline: r.timeline,
      },
    }),
  openSentence: (r) =>
    set({
      session: {
        mode: "sentence",
        phase: "prompting",
        from: r.from,
        to: r.to,
        original: r.original,
        instruction: "",
        proposed: "",
        autoRun: true,
        sentenceMode: r.sentenceMode ?? "suggest",
        sentenceResult: null,
        restatementConfirmed: false,
        selectedCandidateIndex: null,
        timeline: r.timeline,
      },
    }),
  setInstruction: (instruction) =>
    set((st) => (active(st.session) ? { session: { ...st.session, instruction } } : st)),
  setSentenceMode: (sentenceMode) => {
    const session = useInlineEditStore.getState().session;
    if (active(session) && session.mode === "sentence") recordStatus({ ...session, sentenceMode }, "loading");
    set((st) =>
      active(st.session) && st.session.mode === "sentence"
        ? {
            session: {
              ...st.session,
              sentenceMode,
              proposed: "",
              sentenceResult: null,
              restatementConfirmed: false,
              selectedCandidateIndex: null,
              phase: "prompting",
              autoRun: true,
              error: undefined,
            },
          }
        : st,
    );
  },
  startStreaming: (original) => {
    const session = useInlineEditStore.getState().session;
    if (active(session)) recordStatus(session, session.mode === "rewrite" ? "pending" : "loading", session.instruction);
    set((st) =>
      active(st.session)
        ? {
            session: {
              ...st.session,
              phase: "streaming",
              proposed: "",
              error: undefined,
              original: original ?? st.session.original,
              ...(st.session.mode === "sentence"
                ? { sentenceResult: null, restatementConfirmed: false, selectedCandidateIndex: null }
                : {}),
            },
          }
        : st,
    );
  },
  appendProposed: (full) =>
    set((st) => (active(st.session) ? { session: { ...st.session, proposed: full } } : st)),
  finishReviewing: () =>
    set((st) => (active(st.session) ? { session: { ...st.session, phase: "reviewing" } } : st)),
  finishSentenceResult: (result) => {
    const session = useInlineEditStore.getState().session;
    if (active(session) && session.mode === "sentence") {
      recordStatus(
        { ...session, sentenceMode: result.mode },
        result.mode === "annotate" ? "annotated" : "reviewed_kept",
        result.restatement,
        result.mode === "annotate" ? result.annotations.length : undefined,
      );
    }
    set((st) =>
      active(st.session) && st.session.mode === "sentence"
        ? {
            session: {
              ...st.session,
              phase: "reviewing",
              sentenceMode: result.mode,
              sentenceResult: result,
              restatementConfirmed: false,
              selectedCandidateIndex: null,
              proposed: "",
            },
          }
        : st,
    );
  },
  confirmRestatement: () =>
    set((st) =>
      active(st.session) && st.session.mode === "sentence"
        ? { session: { ...st.session, restatementConfirmed: true } }
        : st,
    ),
  selectCandidate: (index) =>
    set((st) => {
      const s = st.session;
      if (!active(s) || s.mode !== "sentence") return st;
      if (index === null) {
        return { session: { ...s, selectedCandidateIndex: null, proposed: "" } };
      }
      if (!s.restatementConfirmed || s.sentenceResult?.mode !== "suggest") return st;
      const candidate = s.sentenceResult.candidates[index];
      if (!candidate) return st;
      return {
        session: {
          ...s,
          selectedCandidateIndex: index,
          proposed: candidate.text,
        },
      };
    }),
  fail: (error) => {
    const session = useInlineEditStore.getState().session;
    if (active(session)) recordStatus(session, session.mode === "rewrite" ? "withdrawn" : "cancelled");
    set((st) => (active(st.session) ? { session: { ...st.session, phase: "error", error } } : st));
  },
  relocate: (from, to, original) =>
    set((st) => (st.session ? { session: { ...st.session, from, to, original: original ?? st.session.original } } : st)),
  withdraw: () => {
    const session = useInlineEditStore.getState().session;
    if (active(session)) recordStatus(session, session.mode === "rewrite" ? "withdrawn" : "cancelled");
    set((st) => (active(st.session) ? { session: { ...st.session, phase: "withdrawn" } } : st));
  },
  reset: (outcome) => {
    const session = useInlineEditStore.getState().session;
    if (session && (active(session) || outcome)) recordStatus(session, outcome ?? closeStatus(session));
    set({ session: null });
  },
}));

// Turning AI off closes an open rewrite or sentence panel, so the editor is
// left clean and nothing waits to be sent when the switch comes back on.
useAiGateStore.subscribe((state, previous) => {
  if (!state.disabled || previous.disabled) return;
  if (useInlineEditStore.getState().session) useInlineEditStore.getState().reset();
});
