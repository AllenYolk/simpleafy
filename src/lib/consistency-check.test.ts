import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectContext } from "@simpleafy/preflight";
import type { AppConfig } from "@/lib/tauri";

const tauri = vi.hoisted(() => ({
  getConfig: vi.fn(async (): Promise<Partial<AppConfig>> => ({})),
}));
const backend = vi.hoisted(() => ({
  completeViaBackend: vi.fn(async () => ({
    text: '{"findings":[]}',
    usage: { input_tokens: 10, output_tokens: 10 },
    provider_id: "openai",
    model_id: "gpt-4o",
  })),
}));

vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri")>()),
  ...tauri,
}));
vi.mock("@/lib/agent-backend", () => backend);

import {
  assembleManuscript,
  ConsistencyMissingApiKeyError,
  locateFindingRange,
  parseConsistencyFindings,
  runConsistencyCheckRequest,
} from "./consistency-check";

beforeEach(() => {
  tauri.getConfig.mockReset();
  backend.completeViaBackend.mockReset();
});

describe("assembleManuscript", () => {
  it("stitches included LaTeX files in reading order while ignoring commented includes and cycles", () => {
    const project: ProjectContext = {
      mainFile: "main.tex",
      files: [
        {
          path: "main.tex",
          content: [
            "\\documentclass{article}",
            "% \\input{sections/commented}",
            "\\begin{document}",
            "\\input{sections/intro}",
            "\\include{sections/method}",
            "\\end{document}",
          ].join("\n"),
        },
        { path: "sections/method.tex", content: "We evaluate on ImageNet.\\input{main}" },
        { path: "sections/intro.tex", content: "Intro text about transformer models." },
        { path: "sections/appendix.tex", content: "Extra proofs." },
        { path: "sections/commented.tex", content: "Should appear after active includes." },
        { path: "refs.bib", content: "@article{a, title={A}}" },
      ],
    };

    const assembled = assembleManuscript(project);
    expect(assembled.orderedFiles).toEqual([
      "main.tex",
      "sections/intro.tex",
      "sections/method.tex",
      "sections/appendix.tex",
      "sections/commented.tex",
    ]);
    expect(assembled.text).toContain("=== FILE: sections/intro.tex ===");
    expect(assembled.text).toContain("L1: Intro text about transformer models.");
    expect(assembled.text).not.toContain("refs.bib");
    expect(assembled.truncated).toBe(false);
  });
});

describe("locateFindingRange", () => {
  it("locates an exact quote near the reported line and falls back to the line span when absent", () => {
    const content = [
      "First line of text.",
      "Our sparse-attention module is fast.",
      "Later we call it sparse attention without hyphen.",
    ].join("\n");

    const hit = locateFindingRange(content, 3, "sparse attention");
    expect(content.slice(hit.from, hit.to)).toBe("sparse attention");

    const fallback = locateFindingRange(content, 2, "nonexistent phrase");
    expect(content.slice(fallback.from, fallback.to)).toBe("Our sparse-attention module is fast.");
  });
});

describe("parseConsistencyFindings", () => {
  it("maps JSON issues into read-only preflight Findings with exact source offsets", () => {
    const intro = "Abstract claims 95.1% accuracy on CIFAR-10.";
    const method = "Table 1 reports 92.4% accuracy on CIFAR-10.";
    const files = new Map([
      ["sections/intro.tex", intro],
      ["sections/method.tex", method],
    ]);

    const raw = [
      "```json",
      JSON.stringify({
        findings: [
          {
            category: "contradiction",
            severity: "error",
            file: "sections/method.tex",
            line: 1,
            quote: "92.4% accuracy",
            title: "CIFAR-10 accuracy differs from intro",
            detail: "Intro states 95.1% while Table 1 reports 92.4%.",
          },
          {
            category: "unsupported_claim",
            severity: "warning",
            file: "sections/intro.tex",
            line: 1,
            quote: "95.1% accuracy",
            title: "Claim lacks experiment reference",
            detail: "Link this headline metric to the evaluation section or table.",
          },
        ],
      }),
      "```",
    ].join("\n");

    const findings = parseConsistencyFindings(raw, files, "sections/intro.tex");
    expect(findings).toHaveLength(2);
    expect(findings[0]).toMatchObject({
      id: "consistency-contradiction",
      lens: "writing",
      severity: "error",
      file: "sections/method.tex",
      certainty: "advisory",
      machineCheckable: false,
    });
    expect(findings[0].fix).toBeUndefined();
    expect(method.slice(findings[0].from, findings[0].to)).toBe("92.4% accuracy");
    expect(intro.slice(findings[1].from, findings[1].to)).toBe("95.1% accuracy");
  });
});

describe("runConsistencyCheckRequest", () => {
  const project: ProjectContext = {
    mainFile: "main.tex",
    files: [{ path: "main.tex", content: "Our model always outperforms every baseline." }],
  };

  it("fails explicitly with ConsistencyMissingApiKeyError when no direct API provider is configured", async () => {
    tauri.getConfig.mockResolvedValueOnce({
      ai_provider: "openai",
      ai_keys: {},
      ai_tools_model: { provider: "acp:pi", model: "default", label: "pi" },
    });

    await expect(runConsistencyCheckRequest({ project })).rejects.toBeInstanceOf(
      ConsistencyMissingApiKeyError,
    );
    expect(backend.completeViaBackend).not.toHaveBeenCalled();
  });

  it("calls the direct model backend when a provider API key is configured", async () => {
    tauri.getConfig.mockResolvedValueOnce({
      ai_provider: "openai",
      ai_model: "gpt-4o",
      ai_keys: { openai: "sk-live-test" },
    });
    backend.completeViaBackend.mockResolvedValueOnce({
      text: JSON.stringify({
        findings: [
          {
            category: "unsupported_claim",
            severity: "warning",
            file: "main.tex",
            line: 1,
            quote: "always outperforms every baseline",
            title: "Universal claim lacks citation or evidence",
            detail: "Qualify the scope or reference experimental results.",
          },
        ],
      }),
      usage: { input_tokens: 50, output_tokens: 30 },
      provider_id: "openai",
      model_id: "gpt-4o",
    });

    const result = await runConsistencyCheckRequest({ project });
    expect(backend.completeViaBackend).toHaveBeenCalledTimes(1);
    expect(result.filesChecked).toEqual(["main.tex"]);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].id).toBe("consistency-unsupported-claim");
  });
});
