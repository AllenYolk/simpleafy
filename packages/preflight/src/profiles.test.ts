import { describe, expect, it } from "vitest";
import { detectSubmissionProfile, extractDocumentClass, SUBMISSION_PROFILES } from "./profiles";

describe("submission profiles", () => {
  it("detects ML conference packages and official IEEE/ACM classes without thesis fallback", () => {
    expect(detectSubmissionProfile("\\documentclass{article}\n\\usepackage{neurips_2025}")).toBe("neurips");
    expect(detectSubmissionProfile("\\documentclass{article}\n\\usepackage{iclr2026_conference}")).toBe("iclr");
    expect(detectSubmissionProfile("\\documentclass{article}\n\\usepackage[accepted]{icml2025}")).toBe("icml");
    expect(detectSubmissionProfile("\\documentclass[conference]{IEEEtran}")).toBe("ieee");
    expect(detectSubmissionProfile("\\documentclass[sigconf]{acmart}")).toBe("acm");
    expect(detectSubmissionProfile("\\documentclass{memoir}")).toBe("generic");
  });

  it("extracts a class without regular-expression backtracking", () => {
    expect(extractDocumentClass("before \\documentclass [ draft, onecolumn ] { memoir } after")).toBe("memoir");
    expect(extractDocumentClass("\\documentclass[unfinished")).toBeNull();
    expect(extractDocumentClass("\\documentclass nope \\documentclass{article}")).toBe("article");
  });

  it("keeps venue requirements declarative", () => {
    expect(SUBMISSION_PROFILES.ieee.pdf).toMatchObject({
      requireEmbeddedFonts: true,
      forbidBookmarks: true,
      forbidLinks: true,
      forbidAttachments: true,
    });
    expect(SUBMISSION_PROFILES.arxiv.source.portableFileNames).toBe(true);
    expect(SUBMISSION_PROFILES.neurips).toMatchObject({
      anonymousByDefault: true,
      source: { requireAbstract: true, requireChecklist: true, portableFileNames: true },
      pdf: { requireEmbeddedFonts: true, maxMainPages: 9 },
    });
    expect(SUBMISSION_PROFILES.iclr.pdf.maxMainPages).toBe(10);
    expect(SUBMISSION_PROFILES.icml.pdf.maxMainPages).toBe(8);
  });
});
