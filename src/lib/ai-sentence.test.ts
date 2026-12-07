import { beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({
  completeText: vi.fn(async (_args: { system?: string; user: string }) => ""),
}));

vi.mock("@/lib/agent-backend", () => backend);

import { LATEX_ENGINE } from "@/lib/document-engine";
import {
  extractSentenceContext,
  parseSentenceAnnotateResponse,
  parseSentenceSuggestionResponse,
  runSentenceTrack,
} from "./ai-sentence";

beforeEach(() => {
  backend.completeText.mockReset();
});

describe("extractSentenceContext", () => {
  it("extracts bounded surrounding context around the selected range", () => {
    const doc = "Before context here. Target sentence. After context here.";
    const from = doc.indexOf("Target");
    const to = from + "Target sentence.".length;
    expect(extractSentenceContext(doc, from, to)).toEqual({
      before: "Before context here.",
      after: "After context here.",
    });
  });
});

describe("parseSentenceSuggestionResponse", () => {
  it("parses JSON wrapped in markdown fences and normalizes deltas", () => {
    const raw = [
      "```json",
      JSON.stringify({
        restatement: "States the main empirical gain over the baseline.",
        candidates: [
          {
            text: "Our method improves top-1 accuracy by 3.2% over the baseline.",
            rationale: "Tightens the subject and removes filler.",
            information: "same",
            tone: "direct",
            length: "shorter",
          },
          {
            text: "Across all benchmarks, our method improves top-1 accuracy by 3.2%.",
            rationale: "Broadens scope slightly while keeping the numeric claim.",
            information: "added",
            tone: "formal",
            length: "expanded",
          },
          {
            text: "Top-1 accuracy rises by 3.2%.",
            rationale: "Drops the comparison target for brevity.",
            information: "reduced",
            tone: "punchy",
            length: "concise",
          },
          {
            text: "Fourth candidate should be truncated.",
            rationale: "Ignored beyond three options.",
            information: "same",
            tone: "neutral",
            length: "same",
          },
        ],
      }),
      "```",
    ].join("\n");

    const parsed = parseSentenceSuggestionResponse(raw);
    expect(parsed.mode).toBe("suggest");
    expect(parsed.restatement).toBe("States the main empirical gain over the baseline.");
    expect(parsed.candidates).toHaveLength(3);
    expect(parsed.candidates[0]).toMatchObject({
      information: "same",
      tone: "direct",
      length: "shorter",
    });
    expect(parsed.candidates[1]).toMatchObject({
      information: "more",
      tone: "formal",
      length: "longer",
    });
    expect(parsed.candidates[2]).toMatchObject({
      information: "less",
      tone: "punchy",
      length: "shorter",
    });
  });

  it("throws when restatement or usable candidates are missing", () => {
    expect(() => parseSentenceSuggestionResponse("not json")).toThrow(/valid JSON/i);
    expect(() => parseSentenceSuggestionResponse(JSON.stringify({ candidates: [] }))).toThrow(/restatement/i);
    expect(() =>
      parseSentenceSuggestionResponse(JSON.stringify({ restatement: "Role.", candidates: [] })),
    ).toThrow(/candidate/i);
  });
});

describe("parseSentenceAnnotateResponse", () => {
  it("parses restatement and issue annotations without rewrites", () => {
    const raw = JSON.stringify({
      restatement: "Introduces the convergence claim.",
      annotations: [
        {
          category: "overclaim",
          issue: "Says 'always converges' without stating the convexity assumption.",
          excerpt: "always converges",
        },
      ],
    });
    expect(parseSentenceAnnotateResponse(raw)).toEqual({
      mode: "annotate",
      restatement: "Introduces the convergence claim.",
      annotations: [
        {
          category: "overclaim",
          issue: "Says 'always converges' without stating the convexity assumption.",
          excerpt: "always converges",
        },
      ],
    });
  });

  it("allows an empty annotation list when no issue is flagged", () => {
    const raw = JSON.stringify({
      restatement: "Defines the training objective.",
      annotations: [],
    });
    expect(parseSentenceAnnotateResponse(raw).annotations).toEqual([]);
  });
});

describe("runSentenceTrack", () => {
  it("sends a single writing-channel request for suggest mode", async () => {
    backend.completeText.mockResolvedValueOnce(
      JSON.stringify({
        restatement: "Motivates the ablation study.",
        candidates: [
          {
            text: "We ablate each component to isolate its contribution.",
            rationale: "Uses active voice and trims hedging.",
            information: "same",
            tone: "direct",
            length: "shorter",
          },
          {
            text: "To isolate each component's contribution, we conduct an ablation study.",
            rationale: "Leads with purpose for smoother transition.",
            information: "same",
            tone: "formal",
            length: "same",
          },
        ],
      }),
    );

    const result = await runSentenceTrack({
      mode: "suggest",
      selection: "An ablation study is conducted in order to understand each component.",
      context: { before: "Section 4 presents experiments.", after: "Table 2 summarizes the results." },
      engine: LATEX_ENGINE,
    });

    expect(backend.completeText).toHaveBeenCalledTimes(1);
    const call = backend.completeText.mock.calls[0]?.[0] as { system: string; user: string };
    expect(call.system).toContain("2 to 3 distinct candidate revisions");
    expect(call.system).toContain("\\cite");
    expect(call.user).toContain("Context before:");
    expect(call.user).toContain("Selected sentence:");
    expect(result.mode).toBe("suggest");
    if (result.mode === "suggest") {
      expect(result.candidates).toHaveLength(2);
    }
  });

  it("instructs the model to annotate only with no rewrites in annotate mode", async () => {
    backend.completeText.mockResolvedValueOnce(
      JSON.stringify({
        restatement: "Summarizes runtime cost.",
        annotations: [{ category: "ambiguity", issue: "'Fast' lacks a concrete timing number." }],
      }),
    );

    const result = await runSentenceTrack({
      mode: "annotate",
      selection: "Our solver is very fast in practice.",
      engine: LATEX_ENGINE,
    });

    expect(backend.completeText).toHaveBeenCalledTimes(1);
    const call = backend.completeText.mock.calls[0]?.[0] as { system: string; user: string };
    expect(call.system).toContain("Do NOT propose any rewrite");
    expect(result.mode).toBe("annotate");
    if (result.mode === "annotate") {
      expect(result.annotations).toHaveLength(1);
    }
  });
});
